// Staged Breakout Pyramid — entry for the make.fun 24h xStocks race.
//
// The bot trades NVDAX, QQQX, SPYX and TSLAX, long only, on one-minute bars.
// Its one idea: ride a breakout in stages instead of betting the whole
// tranche on a single fill.
//
//   open   A close above the best close of the last 110 bars opens a ride.
//          55% of a 26%-of-equity tranche is bought at once; the rest
//          follows on the next batch, but only if the close still holds
//          the level it broke.
//   build  Each later close that clears a fresh 45-bar high adds one more
//          tranche (three at most), with the position capped at 48% of
//          equity.
//   bank   At +2.8% over the position's cost, one third is sold.
//   close  A close 1.0% under the ride's peak close sells everything.
//   again  A winning exit re-arms quickly (10 bars, 45-bar breakouts); a
//          losing one waits 20 bars and needs a full 110-bar breakout.
//          At most three rides run at once, so one bad hour cannot put the
//          whole book on the wrong side of the tape.
//   guard  Equity 2.5% up then 1.0% back from the peak flattens the book
//          for good (profit lock); a 3.5% drawdown from the peak does the
//          same (brake). Entries stop 30 bars before the window ends.
//
// Decisions read only the current batch (hello, batch, orders, bar), so the
// bot is deterministic: the same window always produces the same orders.

import { BPS, runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const CFG = {
  openBars: 110,
  buildBars: 45,
  maxBuilds: 3,
  trancheBps: 2_600n,
  capBps: 4_800n,
  firstShare: 55n,
  trailBps: 100n,
  bankBps: 280n,
  coolWin: 10,
  coolLose: 20,
  barsTotal: 1_440,
  freezeTail: 30,
  maxRides: 3,
  slipBps: 500,
  lockArmBps: 250n,
  lockGiveBps: 100n,
  brakeBps: 350n,
};

interface Ride {
  closes: (bigint | null)[];
  peak: bigint | null;
  builds: number;
  banked: boolean;
  rest: { level: bigint; amount: bigint } | null;
  coolTo: number;
  won: boolean;
}

const rides = new Map<string, Ride>();
let equityPeak: bigint | null = null;
let halted = false;

function ride(symbol: string): Ride {
  let r = rides.get(symbol);
  if (r === undefined) {
    r = { closes: [], peak: null, builds: 0, banked: false, rest: null, coolTo: -1, won: false };
    rides.set(symbol, r);
  }
  return r;
}

/** Best close among the n closes right before the latest one; null when incomplete. */
function bestBefore(r: Ride, n: number): bigint | null {
  const len = r.closes.length;
  if (len <= n) return null;
  let best: bigint | null = null;
  for (let k = len - 1 - n; k <= len - 2; k++) {
    const c = r.closes[k];
    if (c === null || c === undefined) return null;
    if (best === null || c > best) best = c;
  }
  return best;
}

function spend3(want: bigint, cash: bigint, room: bigint): bigint {
  let m = want < cash ? want : cash;
  if (room < m) m = room;
  return m;
}

await runBars({
  onBatch(state: BarsState, batch) {
    const minBuy = BigInt(state.hello.fees.min_notional_quote_units);
    const equity = state.equity;
    let cash = state.cash;
    const out: OrderInput[] = [];
    const sellAll = (symbol: string, qty: bigint) =>
      out.push({ side: 'sell', symbol, qty, max_slippage_bps: CFG.slipBps });
    const buy = (symbol: string, amount: bigint) =>
      out.push({ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: CFG.slipBps });

    for (const { symbol } of state.hello.symbols) ride(symbol).closes.push(state.close(symbol));

    // Guards first: lock or brake flatten the whole book and end the day.
    if (equityPeak === null || equity > equityPeak) equityPeak = equity;
    if (!halted && equityPeak !== null) {
      const start = BigInt(state.hello.capital.quote_units);
      const armed = equityPeak * BPS >= start * (BPS + CFG.lockArmBps);
      const locked = armed && equity * BPS <= equityPeak * (BPS - CFG.lockGiveBps);
      const braked = equity * BPS <= equityPeak * (BPS - CFG.brakeBps);
      if (locked || braked) {
        halted = true;
        for (const [symbol, p] of state.positions) sellAll(symbol, p.qty);
        return out;
      }
    }
    if (halted) return [];

    const fresh: { symbol: string; now: bigint; then: bigint }[] = [];

    for (const { symbol } of state.hello.symbols) {
      const r = ride(symbol);
      const close = state.close(symbol);
      if (close === null) continue;
      const held = state.positions.get(symbol);

      if (held === undefined) {
        // Flat: look for an opening breakout.
        if (batch.seq < r.coolTo) continue;
        if (batch.seq >= CFG.barsTotal - CFG.freezeTail) continue;
        if (state.positions.size >= Math.min(CFG.maxRides, state.hello.caps.max_open_positions)) continue;
        const need = r.won ? CFG.buildBars : CFG.openBars;
        const level = bestBefore(r, need);
        if (level === null || close <= level) continue;
        const back = Math.min(batch.seq, 180);
        const then = back > 0 ? r.closes[batch.seq - back] : null;
        fresh.push({ symbol, now: close, then: then ?? close });
        continue;
      }

      // Holding: trail, bank, build — in that order.
      if (r.peak === null || close > r.peak) r.peak = close;
      if (close * BPS < r.peak * (BPS - CFG.trailBps)) {
        sellAll(symbol, held.qty);
        r.won = state.value(symbol, held.qty) > held.cost;
        r.coolTo = batch.seq + (r.won ? CFG.coolWin : CFG.coolLose);
        r.peak = null;
        r.builds = 0;
        r.banked = false;
        r.rest = null;
        continue;
      }
      if (r.rest !== null) {
        const { level, amount } = r.rest;
        r.rest = null;
        if (close >= level) {
          const room = (CFG.capBps * equity) / BPS - state.value(symbol, held.qty);
          const spend = spend3(amount, cash, room);
          if (spend >= minBuy && spend > 0n) {
            buy(symbol, spend);
            cash -= spend;
          }
        }
        continue;
      }
      if (!r.banked && held.cost > 0n && state.value(symbol, held.qty) * BPS >= held.cost * (BPS + CFG.bankBps)) {
        const third = held.qty / 3n;
        if (third > 0n && state.value(symbol, third) >= minBuy) {
          sellAll(symbol, third);
          r.banked = true;
          continue;
        }
      }
      if (r.builds < CFG.maxBuilds) {
        const level = bestBefore(r, CFG.buildBars);
        if (level !== null && close > level) {
          const room = (CFG.capBps * equity) / BPS - state.value(symbol, held.qty);
          const spend = spend3((CFG.trancheBps * equity) / BPS, cash, room);
          if (spend >= minBuy && spend > 0n) {
            buy(symbol, spend);
            cash -= spend;
            r.builds += 1;
          }
        }
      }
    }

    // Open the strongest breakouts first (180-bar return, exact comparison).
    fresh.sort((a, b) => {
      const l = a.now * b.then;
      const rgt = b.now * a.then;
      return l > rgt ? -1 : l < rgt ? 1 : 0;
    });
    for (const f of fresh) {
      const total = spend3((CFG.trancheBps * equity) / BPS, cash, cash);
      if (total < minBuy || total <= 0n) continue;
      const first = (total * CFG.firstShare) / 100n;
      buy(f.symbol, first);
      cash -= first;
      const r = ride(f.symbol);
      const need = r.won ? CFG.buildBars : CFG.openBars;
      const level = bestBefore(r, need);
      r.peak = state.close(f.symbol);
      r.builds = 0;
      r.banked = false;
      r.rest = total - first >= minBuy && level !== null ? { level, amount: total - first } : null;
    }

    return out.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
