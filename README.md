# staged-breakout-pyramid

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/Idnafaa/staged-breakout-pyramid/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/Idnafaa/staged-breakout-pyramid/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

A long-only trading bot for the four xStocks (NVDAX, QQQX, SPYX, TSLAX) that rides breakouts in stages: a close above the highest close of the last 110 bars opens a position in two tranches (55% at once, 45% next bar if the level holds), fresh 45-bar breakouts add up to three more tranches, a third of the position is banked at +2.8%, and a 1.0% trailing stop ends the ride. At most three rides run at once, and a profit lock plus a drawdown brake guard the account. It speaks the agent-fun/bars-replay/v1 protocol through the vendored make.fun bars SDK and is fully deterministic.

## Run it

```sh
node main.ts < batches.ndjson
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=01tnmm85&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
