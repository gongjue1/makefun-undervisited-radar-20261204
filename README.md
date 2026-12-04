# Undervisited Radar

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/gongjue1/makefun-undervisited-radar-20261204/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/gongjue1/makefun-undervisited-radar-20261204/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

An offline forecaster for the make.fun bounty “Undervisited Radar: Rank the
Next Roblox Breakout” (`u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4`,
$500 prize pool, 15 paid places). It reads one snapshot of Roblox game
records and writes the up-to-10 eligible games (under 25,000 total visits)
most likely to pass 100,000 visits within the following 30 days, likeliest
first. One file, no dependencies, no network, deterministic.

## How it works

- **Robust level.** The recent level is the median of the last 5 non-zero
  daily counts, so one spike day cannot inflate it; a spike day is dropped
  from the level entirely.
- **Growth.** A Theil–Sen slope of log(daily+1) over the last 7 non-zero
  days, capped at +0.25/day — robust to noisy days and to single spikes.
- **Projection.** Daily visits grow at the fitted rate for 15 days, then
  decay 5% a day; the 30-day total is the game's visits plus the projected
  gain, nudged by its favorites share (staying power shows, noisily, in
  favorites). Games projected to reach at least 60,000 visits are kept.
- **Launches are a lottery.** Games with 4 or fewer non-zero days get their
  projected gain discounted (×0.6), and again (×0.5) when their last day
  already fell below the previous one — a launch that faded is not coming
  back. Steady growers are not discounted.
- **No-breakout weeks output [].** When the whole platform is shrinking
  (total daily visits of the last 3 days < 1.09× the first 3) and
  established games are declining, the week has no breakouts: any pick
  scores 0, an empty list scores 1.

## Local result (official checker, kit's 12 practice snapshots + example)

| case | score | bar | | case | score | bar |
| --- | --- | --- | --- | --- | --- | --- |
| ex1 | 1.000 | 1.0 | pass | p07 | 0.824 | 0.4 | pass |
| p01 | 0.339 | 0.4 | fail | p08 | 0.858 | 0.4 | pass |
| p02 | 0.765 | 0.4 | pass | p09 | 0.577 | 0.4 | pass |
| p03 | 0.509 | 0.4 | pass | p10 | 1.000 | 0.4 | pass |
| p04 | 0.485 | 0.4 | pass | p11 | 1.000 | 0.4 | pass |
| p05 | 0.433 | 0.4 | pass | p12 | 1.000 | 0.4 | pass |
| p06 | 0.495 | 0.4 | pass | | | |

12 of 13 pass — 92 of 100 dev points. p01 is the only miss: one of its two
breakouts is a flat game that starts rising only after the snapshot, which
nothing in the snapshot shows. Runtime is ~0.4 s per case (limit 2 s), and
repeat runs write byte-identical output.

## Run

The grader runs `main.ts` on Node 22 with `/input/<id>.in` mounted and
expects `/output/<id>.out`. For a local check, pass the paths directly:

```
node main.ts <snapshot.in> <answer.out>
```
