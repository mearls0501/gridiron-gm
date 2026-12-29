# NFL reference — the numbers this game is calibrated against

Every figure here was computed from a primary dataset in this session, not
quoted from an article. The computation is reproducible: the source files and
the exact aggregation are named for each block. Where a number does not exist
in public data it says so and the game is left uncalibrated on that axis rather
than tuned toward an invention.

**Why this file exists.** Three targets in `scripts/careers.ts` and one in
`docs/baselines.json` were wrong by 2x–30x, and the sim had been tuned toward
them. A number with no provenance is worse than no number, because it
manufactures confidence. Nothing may be added to `baselines.json` that does not
trace back to a block in this file.

Locked 2026-07-29.

---

## Sources

| id | dataset | what it is |
|---|---|---|
| **T** | [nflverse/nfldata `trades.csv`](https://github.com/nflverse/nfldata) | every NFL trade 2002-03-04 → 2026-04-17, one row per asset, grouped by `trade_id`. 4,975 rows / 1,675 trades. |
| **D** | [nflverse `draft_picks`](https://github.com/nflverse/nflverse-data/releases/tag/draft_picks) | a direct scrape of Pro Football Reference draft tables, 1980–2026, with career AV, games, Pro Bowls, All-Pros and seasons-as-primary-starter per pick. |
| **S** | [nflverse `snap_counts`](https://github.com/nflverse/nflverse-data) | PFR snap counts 2013–2025, used for snap-share starter definitions. |
| **P** | [nflverse `players.csv`](https://github.com/nflverse/nflverse-data/releases/download/players/players.csv) | player metadata, used to attach positions and ages to traded players. |

**Validation.** The trade pipeline reproduces independently reported figures
exactly: 43 draft-weekend trades in 2023 (record), 40 in 2019, 4 first-round
trades in 2025, and the in-season series 8/11/13/19/15 for 2017/18/20/22/23.
The draft pipeline reproduces known PFR rows exactly (Brady 21 seasons started
/ 15 PB / 335 G; Ryan Leaf 25 G / 1 season started).

**A trap worth naming.** In dataset T, `pfr_id` and `pfr_name` are populated on
*pick* rows too — they name whoever was eventually drafted with that pick.
Counting rows with a `pfr_id` to get "players traded" overcounts by ~3x. The
correct rule is: **an asset is a pick if `pick_round` or `pick_season` is set,
otherwise it is a veteran player.**

---

## 1. Trades

### 1.1 Annual volume — source T, confidence HIGH

A "trade" is one `trade_id`. Assets are the rows under it.

| league year | trades | picks moved | veterans moved | assets |
|---|---|---|---|---|
| 2015 | 52 | 124 | 36 | 160 |
| 2016 | 50 | 127 | 29 | 156 |
| 2017 | 81 | 177 | 55 | 232 |
| 2018 | 93 | 214 | 66 | 280 |
| 2019 | 102 | 223 | 79 | 302 |
| 2020 | 71 | 158 | 53 | 211 |
| 2021 | 91 | 211 | 69 | 280 |
| 2022 | 93 | 235 | 68 | 303 |
| 2023 | 90 | 218 | 53 | 271 |
| 2024 | 86 | 203 | 62 | 265 |
| 2025 | 96 | 242 | 75 | 317 |

**Modern-era baseline: 90.2 trades per league year, sd 9.1, range 71–102**
(2018–2025). 2020 is the COVID outlier. There is a real regime change around
2017 — 2015–16 ran at ~50 — so do not pool the older years.

Per trade: **~3.2 assets, ~2.4 picks, ~0.75 veterans.** Most trades move no
veteran at all.

31–32 of 32 clubs trade at least once every year. Mean ~5.6 trades per club per
year; the busiest club makes 11–17.

### 1.2 When trades happen — source T, confidence HIGH on the draft window

Peak 3-day window (the draft) as a share of the year's trades:

| year | draft weekend | share of annual |
|---|---|---|
| 2021 | 28 | 31% |
| 2022 | 37 | 40% |
| 2023 | 43 | 48% |
| 2024 | 29 | 34% |
| 2025 | 35 | 36% |

Approximate full-year shape, pooled 2018–2025:

| window | share | trades/yr |
|---|---|---|
| new league year / March | ~17% | ~15 |
| pre-draft April | ~3% | ~3 |
| **draft weekend** | **~38%** | **~34** |
| post-draft → camp | ~7% | ~6 |
| final cutdowns (late Aug) | ~17% | ~16 |
| in-season → deadline | ~18% | ~16 |

Day 3 of the draft is consistently the busiest single day.

### 1.3 In-season trend — source T, confidence HIGH from 2017

| 2010 | 2011 | 2012 | 2013 | 2014 | 2015 | 2016 | 2017 |
|---|---|---|---|---|---|---|---|
| 8 | 3 | 2 | 6 | 1 | 6 | 5 | 8 |

| 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 |
|---|---|---|---|---|---|---|---|
| 11 | 18 | 13 | 13 | 19 | 15 | 18 | 21 |

2010–2017 mean **4.9**; 2018–2025 mean **16.0**. A 3.3x regime change. The
deadline also moved from after week 8 to **after week 9 effective 2024**.

### 1.3b Within-season timing — source T, confidence HIGH

Distinct in-season trades by NFL week, pooled 2018–2025 (n=128). Computed
from `trades.csv`: distinct `trade_id`s dated between each season's opener
(first Thursday after Labor Day) and the end of November, week =
`(trade_date − opener) // 7 + 1`.

| week | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
|---|---|---|---|---|---|---|---|---|---|
| trades | 4 | 5 | 5 | 5 | 8 | 13 | 20 | 49 | 19 |
| share | 3.1% | 3.9% | 3.9% | 3.9% | 6.2% | 10.2% | 15.6% | 38.3% | 14.8% |

The week-8 spike is the deadline week for 2018–2023; the deadline moved to
after week 9 in 2024, so the pooled weeks 8–9 together (53%) are "deadline
week plus the week before." Expressed as distance from the deadline:
**~40% in the deadline week, ~18% the week before, ~10% two weeks out, and
a September floor of ~3–4% per week.** A real week 1 sees about half a
trade league-wide. `TRADE_WEEK_WEIGHTS` in `lib/core/season/engine.ts`
encodes this shape.

### 1.4 What actually moves — source T, confidence HIGH

Trade composition, 2018–2025 (n=722):

| shape | share |
|---|---|
| pick-for-pick | **36.6%** |
| player-for-pick | 32.1% |
| mixed bundles | 27.6% |
| **player-for-player** | **3.5%** |

Of 1,704 picks moved: 63.6% current-year, 36.4% future, 10.8% conditional.

**Round distribution of traded picks** — the opposite of the media narrative:

| R1 | R2 | R3 | R4 | R5 | R6 | R7 |
|---|---|---|---|---|---|---|
| 8.0% | 10.4% | 12.3% | 13.8% | 17.3% | 19.9% | 18.3% |

**Rounds 5–7 are 55% of every pick that changes hands. Round 1 is 8%.**

**What a traded veteran fetches** — best pick the selling club received, across
394 single-veteran trades:

| R1 | R2 | R3 | R4 | R5 | R6 | R7 |
|---|---|---|---|---|---|---|
| 4.8% | 5.6% | 9.1% | 9.4% | 16.2% | 31.7% | 22.1% |

**70% of traded veterans fetch a fifth-rounder or worse.** The median NFL
player trade is a scrap-heap move. This is probably the single most important
calibration fact in this file, and the one a sim is most likely to get wrong by
modelling trades as blockbusters.

**Position of traded veterans** (n=519, source T joined to P):

WR 17.0% · CB 12.7% · QB 10.4% · DE 8.3% · OT 7.1% · LB 6.7% · G 5.8% ·
RB 5.0% · TE 4.8% · DT 4.6% · then everything else under 3%.

**WR + CB + QB is 40% of all traded players.** Centres, safeties and
specialists barely move.

**Age and experience at the trade** (n=519): mean age **27.1**, median 26.4;
p10 23.9, p90 31.2. Median **4 seasons** of experience, modal bucket **year 3**
(23.9%) — the season before the fourth-year option decision.

### 1.4b In-season composition — source T, confidence HIGH

Of the 128 distinct in-season trades 2018–2025 (the §1.3b set), **128
involved at least one player and 0 were pure pick-for-pick swaps.**
Computed by grouping `trades.csv` rows by `trade_id` and checking for any
row with a `pfr_id`. Pick-for-pick trading is a draft-window phenomenon;
an in-season trade is a veteran moving for picks (or, rarely, players).
`runCpuTrades` sets its pick-swap proposal share to zero during the
regular season on this basis. Independent cross-check available against
Spotrac's dated trade ledger (2011–present).

### 1.5 Draft-day pick trading — source T, confidence HIGH

| draft | trades | picks moved | R1 trades | clubs involved |
|---|---|---|---|---|
| 2018 | 39 | 120 | 7 | 27 |
| 2019 | 40 | 132 | 6 | 30 |
| 2020 | 29 | 92 | 4 | 24 |
| 2021 | 28 | 100 | 3 | 31 |
| 2022 | 37 | 121 | 9 | 28 |
| 2023 | 43 | 139 | 6 | 30 |
| 2024 | 29 | 104 | 5 | 24 |
| 2025 | 35 | 132 | 4 | 26 |

**Typical draft: ~35 trades moving ~115 picks with 24–30 of 32 clubs
participating, of which ~5 involve a first-round pick.**

### 1.6 Not found

- Salary-dump vs talent-acquisition split. Nobody publishes it. Proxy: in 40.9%
  of single-veteran trades the *selling* club also sent a pick out, which is the
  salary-offset signature.
- Contract status (years remaining, cap hit, guarantees) at the trade date.
  Not in T; would need an Over The Cap join.

### 1.7 Sim measurement trap — `trimLog` was deleting `Trade:` rows

Added 2026-09-12. Closed for good 2026-09-13 (Wave 3.7 Packet 2, Matt
SIGNED). This is a harness / save-log caveat, not a new NFL figure.
Wave 3.6 autopsy (#76, do not merge): on tip `7328da1`, `drift.ts`
printed `trades=0` from season 6 onward while `executeTrade` still
returned ok 20–50 times a year. `trimLog` (`LOG_MAX_ENTRIES` 4000)
drops the oldest non-permanent rows; camp-90 / waiver finalize writes
newer `transaction` rows after the year's trades, so the ceiling wiped
the `Trade:` lines the harness counted. Control `190cbd0` does not
hard-zero. The 20-season mean vs `min: 5` hid a front-loaded-then-zero
series. The old known-open **7.8** was that log-trim artifact (#77).

`Trade:` rows stay permanent in `trimLog` for the GM history page.
Volume is no longer a log scan: `executeTrade` increments
`state.seasonCounters.tradesExecuted` (migrate-defaulted, reset at
rollover; drift reads the closed year via `tradesExecutedLast`).
The internal `trades ≤ 20` P0 is deleted. Baseline floor is `min: 30`.
Today ≈ **65** (Mac Studio 5-seed panel ~64.8 at `2752729`); target
**60–120** stays. Do not retune volume knobs toward that band.
`cannot_fit_the_contracts` is a separate leftover.

---

## 2. The draft

All figures from source D, classes **2011–2019** (n=2,289) unless stated.
Post-2011 only, on purpose: the rookie wage scale changed top-of-draft
behaviour, and pooling 2000–2010 inflates every bust rate. Career figures for
2019 are right-censored, so long-career numbers are floors.

### 2.1 Outcomes by pick band — confidence HIGH

`St` is PFR's seasons-as-primary-starter.

| band | n | St≥2 | St≥4 | St=0 | never played | ≥1 Pro Bowl | mean G | median G |
|---|---|---|---|---|---|---|---|---|
| picks 1–5 | 45 | 95.6% | — | 2.2% | 0.0% | 71.1% | 112.6 | 106 |
| picks 6–10 | 45 | 86.7% | — | 4.4% | 0.0% | 51.1% | 106.3 | 107 |
| picks 11–16 | 54 | 94.4% | — | 3.7% | 0.0% | 51.9% | 107.8 | 112 |
| picks 17–32 | 143 | 79.0% | — | 9.1% | 0.0% | 32.2% | 95.4 | 96 |
| **round 1** | 287 | — | **69.3%** | **6.3%** | 0.0% | 44.9% | — | — |
| round 2 | 285 | 67.0% | 47.4% | 21.1% | 0.7% | 21.1% | 86.5 | 88 |
| round 3 | 323 | 49.8% | 32.5% | 34.4% | 2.5% | 14.2% | 74.2 | 73 |
| round 4 | 338 | 35.5% | 19.5% | 47.9% | 4.4% | 6.8% | 61.9 | 55 |
| round 5 | 328 | 30.2% | 16.2% | 58.8% | 8.5% | 7.6% | 54.9 | 42 |
| round 6 | 358 | 15.6% | 8.1% | 74.0% | 15.1% | 3.6% | 40.5 | 26 |
| round 7 | 370 | 10.8% | 5.4% | 81.6% | 24.9% | 1.4% | 29.1 | 12 |

**Bust rate is not monotonic at the top.** Picks 6–10 bust at 13.3% (St≤1)
against 4.4% for picks 1–5 and 5.6% for picks 11–16. With n=45 per cell this is
noise, not signal — do not build a dip into the model.

**Era warning.** Published bust rates for picks 1–10 range 8.8% (The Hog Sty,
2000–2024) to 17% (RotoWire, picks 1–5, 2000–2024) against 8.9% here for
2011–2019. The spread is almost entirely 2000–2010 being worse. For a modern
sim, use this table.

### 2.2 Survival — confidence HIGH

Share still playing in season index *k*, where k=0 is the rookie year. This is
the definition `rosteredInYear(c, k)` uses. Censored so each column only uses
classes with enough elapsed seasons.

| rd | k=0 | k=1 | k=2 | k=3 | k=4 | k=5 | k=6 |
|---|---|---|---|---|---|---|---|
| 1 | 100.0% | 100.0% | 97.9% | 94.4% | 89.5% | 85.4% | 76.7% |
| 2 | 99.3% | 98.6% | 94.0% | 89.5% | 82.8% | 73.7% | 64.9% |
| 3 | 97.5% | 95.7% | 89.8% | 79.6% | 67.8% | 61.3% | 50.5% |
| 4 | 95.6% | 88.8% | 80.8% | 70.7% | 60.4% | 47.6% | 41.4% |
| 5 | 91.5% | 84.8% | 77.1% | 65.2% | 55.5% | 42.7% | 36.3% |
| 6 | 84.9% | 76.0% | 65.9% | 53.6% | 41.9% | 33.2% | 26.0% |
| 7 | 75.4% | 63.8% | 48.6% | 38.1% | 28.6% | 21.6% | 15.4% |

Independently corroborated by [Over The Cap's draft lifecycle
study](https://overthecap.com/the-football-lifecycle-of-an-nfl-draft-pick):
"63% of 7th-rounders are gone by year 4" (this table: 61.9%) and 25.7% never
play (this table: 24.9%).

**Career span in seasons** (0 for never played):

| rd | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| median | 8 | 7 | 7 | 5 | 5 | 4 | 2 |
| mean | 8.10 | 7.20 | 6.28 | 5.50 | 5.13 | 4.23 | 3.16 |

### 2.3 Second contract with the drafting club — confidence MEDIUM

No source publishes a full round-by-round series. What exists:

- Round 1: **31%** ([Daily Norseman](https://www.dailynorseman.com/2022/4/26/23042105/nfl-draft-pick-bust-rate-remains-very-high), 2010–2017) or **40%** (ESPN via
  [JoeBucsFan](https://www.joebucsfan.com/2023/05/hit-rate-of-first-round-draft-picks-getting-second-contracts-with-team/), 2009–2018). The two disagree; they probably
  differ on whether a fifth-year option counts.
- Retention with the original club through year 6, 2011–2013 classes
  ([Optimum Scouting](http://www.optimumscouting.com/news/nfl-draft-study-player-retention), n=749): picks 1–16 **40%**, picks 17–32 **46%**,
  mid-R2 to R3 **14%**, R4 to mid-R6 **8.9%**, mid-R6 to R7 **1.5%**.
- ~32 players per class, all rounds, re-sign with their drafting club — about
  **12.5% league-wide**.

Use ~40% R1, ~14% R2–3, ~9% R4–6, ~2% R7, and treat the tolerance as wide.

### 2.4 Round 1 composition — confidence HIGH

15 drafts, 2011–2025, 478 picks. PFR collapses to generic OL/DL from ~2021, so
this is the coarse grouping that is valid across all 15 years.

| group | mean per draft | sd | min | max | share of R1 |
|---|---|---|---|---|---|
| DL incl. edge | 7.80 | 2.68 | 3 | 12 | 24.5% |
| OL | 6.47 | 2.03 | 2 | 9 | 20.3% |
| DB | 5.33 | 2.06 | 2 | 9 | 16.7% |
| WR | 4.27 | 1.53 | 2 | 7 | 13.4% |
| **QB** | **3.27** | **1.44** | **1** | **6** | **10.3%** |
| LB | 2.47 | 1.55 | 0 | 6 | 7.7% |
| RB | 1.33 | 1.05 | 0 | 3 | 4.2% |
| TE | 0.87 | 0.92 | 0 | 3 | 2.7% |

**Quarterbacks are 10.3% of round 1, or 3.27 per draft.** The spread matters as
much as the mean: RB and TE are near-zero-inflated and should not be modelled
as normal.

### 2.5 Outcomes by position within round 1 — confidence MEDIUM (small cells)

| pos | n | St≥2 | ≥4-season starter | ≥1 Pro Bowl | never primary starter |
|---|---|---|---|---|---|
| OT | 34 | 91.2% | 82.4% | 38.2% | 2.9% |
| interior DL | 29 | 93.1% | 79.3% | 41.4% | 6.9% |
| S | 11 | 100.0% | 81.8% | 36.4% | 0.0% |
| interior OL | 20 | 90.0% | 70.0% | 55.0% | 0.0% |
| edge | 37 | 83.8% | 59.5% | 51.4% | 8.1% |
| CB | 18 | 77.8% | 66.7% | 44.4% | 5.6% |
| LB | 19 | 89.5% | 63.2% | 63.2% | 5.3% |
| RB | 13 | 84.6% | 69.2% | 61.5% | 15.4% |
| **QB** | 28 | 75.0% | 64.3% | 57.1% | 10.7% |
| WR | 32 | 75.0% | 59.4% | 21.9% | 9.4% |

The structural fact, agreed by this data and by
[PFF](https://www.pff.com/news/draft-what-historical-hit-rates-reveal-about-positional-success):
**offensive and interior linemen bust least; QB, WR and RB bust most.** The
levels differ between sources by 10–17 points because PFF's bar is snap share
inside four seasons; the ordering is robust, the levels are not.

Day 2 inverts part of this: round 2–3 **edge (42.3% St≥2, 44.2% never start)**
and **QB (38.1%)** are the worst cells in the draft, while interior OL holds up
best at 81.2%.

### 2.6 Round 1 quarterbacks — the most contested number in football analytics

2000–2019, n=56, source D:

| never a primary starter | 5.4% |
| ≤1 season as primary starter | 21.4% |
| ≥2 seasons as primary starter | 78.6% |
| ≥4 seasons as primary starter | 67.9% |
| ≥1 Pro Bowl | 50.0% |
| ≥1 first-team All-Pro | 10.7% |

Pick position dominates:

| | n | ≥4-season starter | ≥1 Pro Bowl | ≤1 season starter |
|---|---|---|---|---|
| top-10 QBs | 34 | 79.4% | 61.8% | 8.8% |
| picks 11–32 | 22 | 50.0% | 31.8% | 40.9% |

Published "hit rates" range from **24.5%** ("franchise QB",
[Big Blue View](https://www.bigblueview.com/2025/4/7/24400529/how-successful-are-quarterbacks-drafted-in-round-1-2025-edition)) to **67.9%** (four-year starter, here). That is a definitional
spread, not a data dispute. **The game needs both tiers**: "held the job" and
"became the franchise."

### 2.6b Where quarterbacks go in the draft, and against the consensus board (2026-12-11)

Added for playtest 3 m6 (QBs sliding far past their consensus rank).

**Draft slots.** Source D ([nflverse `draft_picks`](https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv),
last-modified 2026-12-09), `position == QB`, classes 2000–2025 (26 classes).

| per class | median | mean | p75 | p90 | min | max |
|---|---:|---:|---:|---:|---:|---:|
| QBs in the top 10 | 2 | **1.88** | 2.75 | 3 | 0 | 5 |
| QBs in the top 32 | 3 | **3.00** | 4 | 4.5 | 1 | 6 |
| QBs drafted | 12.5 | 12.2 | 13.75 | 14.5 | 7 | 17 |
| pick of the 1st QB | **1** | 3.2 | 1.75 | 9.5 | 1 | 20 |
| pick of the 2nd QB | **7.5** | 16.1 | 23.5 | 35.5 | 2 | 74 |
| pick of the 3rd QB | 22 | 30.1 | 46 | 74 | 3 | 86 |

A QB went first overall in 19 of 26 classes and in the top 3 in 23; 16
classes had two or more in the top 10; three had none (2000, 2013, 2022).

**Against the consensus board.** NFL Mock Draft Database consensus big board,
2016–2025, read from Wayback snapshots of
`https://www.nflmockdraftdatabase.com/big-boards/YEAR/` (2020–2025 are true
pre-draft snapshots, Apr 16 2020 … Apr 21 2025; 2016–2019 were archived after
the draft and are lower confidence). Slide = pick − consensus rank. Arif
Hasan's consensus board (Zone Coverage, 2016–2018) ranks QBs lower than MDDB
and is kept apart; no other machine-readable board was found.

| MDDB, QBs | n | median slide | p75 | p90 | more than 5 late | more than 10 late | more than 15 late |
|---|---:|---:|---:|---:|---:|---:|---:|
| consensus rank ≤ 10, 2016–25 | 25 | **0** | 3.0 | 7.6 | 16% | **8%** | 8% |
| consensus rank ≤ 32, 2016–25 | 38 | 0 | 4.5 | 18.4 | 21% | 13% | 13% |
| consensus rank ≤ 10, 2020–25 only | 17 | 0 | 1.0 | 14.4 | 18% | 12% | 12% |

The fall tail is nearly binary: a top QB goes near his rank or drops a
round or more (Sanders 2025 #6 → 144, Levis 2023 #9 → 33, Willis 2022 #14 →
86). Going early is as common (Penix and Nix 2024 −23, Mahomes 2017 −17,
D. Jones 2019 −16).

**What the sim did.** `cpuBoardValue` priced a QB prospect by his rating
today against the club's starter today (`startersAt`), so a 21-year-old was
worth nothing to a club with a better veteran, with no view of the job
opening or of the rookie growing into it. `cpuQbPlan` (#317) already prices
a veteran QB by succession (starter old, 33+, or in his last year). The
media consensus (`qbDemandFactor`, #308) is the league-wide sum of the same
start test, so it was right that 12+ clubs would start the top QB; the
draft AI was the outlier. Main `e45ee0e`, 12 seeds × 12 seasons: QBs with a
consensus rank ≤ 10 went more than 10 picks late 31% of the time (non-QBs
10%; real QBs 8%), the first QB went at a median pick of 4 (real 1), and
1.35 QBs a class went in the top 10 (real 1.88).

**What it does now (playtest 3, m6; refit 2026-12-12).** The board and the
media share one succession read (`lib/core/qbPlan.ts`, `draftQbBar`): when the
starter is 33+ or in his last year, the job reads a quarter of the way toward
replacement (`QB_SUCCESSION_OPEN` 0.25). On the CPU board:

- half a prospect's believed room counts as growth inside his rookie deal
  (`QB_DRAFT_GROWTH` 0.5), toward whether he takes the job (`startsHere`) but
  not toward how badly the club needs a QB;
- the succession read applies only to a prospect who projects past the
  starter, the "better than the incumbent" condition `cpuQbPlan` asks of a
  veteran;
- a club that drafted a QB in rounds 1–3 in this class or the two before
  (`hasQbSuccessor`) reads the job as held and credits no growth. The media
  board applies the same successor test.

The first fit applied succession to every QB prospect and counted growth in
both terms. That drafted 14.4 QBs a class: on 6 seeds × 12 seasons half the
QB picks in rounds 2–7 came from clubs under the succession test (31–37% on
main). Same 12 × 12 panel:

| | main | first fit | now | real |
|---|---:|---:|---:|---:|
| consensus top-10 QBs more than 10 picks late | 31% | 21% | **20%** | 8% (MDDB) |
| QBs in the top 10, per class | 1.35 | 1.94 | **1.77** | 1.88 |
| QBs in the top 32, per class | 2.86 | 3.83 | 3.62 | 3.00 |
| QBs drafted, per class | 11.65 | 14.4 | 12.57 | 11.6 |
| pick of the 1st QB, median / p90 | 4 / 18 | 3 / 12 | 3 / 13 | 1 / 9.5 |
| pick of the 2nd QB, median | 13 | 8 | 9 | 7.5 |

What is left: 14 dial settings and rule variants were measured, and every
one that brought slides to 21% or under left 3.3–3.6 QBs in the top 32 and
12.3–13.2 drafted. The extra QBs go at picks 11–32. Main already takes 1.4 a
class there (real 1.1) from clubs whose starter is about as good as the
prospect. The two dials move QBs up the board, but they cannot move them only
to the clubs at the top of it. With both dials at zero the branch drafts
12.2 a class (main 11.65), which is within the panel's run-to-run noise of
about ±0.4. Tying a club's QB need to its record or draft slot would be a new
mechanism, for Matt to schedule.

### 2.7 Late emergence — confidence MEDIUM, and it contradicts folklore

Source S, 2013–2019 classes, n=1,782, all observed through year 7. A
quality-starter season is ≥8 games at ≥50% snap share; "bust through year 3" is
zero such seasons in years 1–3.

| group | n | bust thru y3 | of those, ≥1 QS season in y4–7 |
|---|---|---|---|
| all picks | 1,782 | 56.5% | **14.5%** |
| round 1 | 223 | 8.5% | **42.1%** |
| round 2 | 222 | 29.3% | 27.7% |
| round 3 | 258 | 40.7% | 16.2% |
| round 4 | 264 | 61.4% | 25.9% |
| round 5 | 259 | 68.3% | 9.6% |
| round 6 | 283 | 83.7% | 10.5% |
| round 7 | 273 | 88.6% | 7.9% |

By position, rounds 1–3: **TE 50.0%** (the strongest late-development signal in
football), edge 29.7%, LB 27.3%, interior DL 26.1%, OT 21.4%, WR 21.1%,
CB 16.7%, RB 14.3%, **QB 10.0%**.

**Quarterbacks are the *worst* position for late emergence, not the best** —
but read the caveat. This measures men who never got on the field. A QB who has
not played by year 3 essentially never comes back (1 of 10 in this sample:
Garoppolo). The folk belief about late-blooming quarterbacks — Allen, Goff,
Tannehill, Darnold, Mayfield — is about men who **played badly and improved**,
and every one of them cleared the snap threshold as a rookie or sophomore, so
none of them are in this sample.

**The game must model these as two separate paths:**

1. *never played → became a starter*: use the table. QB is the worst position.
2. *played badly → became good*: measured below. This is the Darnold case the
   design is built around.

**Path 2 — nflverse query (run 2026-09-15, BEFORE any baseline).**

Datasets:
- [nflverse `draft_picks`](https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv) — PFR draft tables.
- [nflverse weekly `player_stats`](https://github.com/nflverse/nflverse-data/releases/download/player_stats/player_stats.csv.gz) — REG only, seasons through 2024.

Definition:

1. Population: QBs drafted 2010–2019 (`draft_picks.position = QB`, n = 116)
   with ≥ 9 start-weeks in any of seasons 1–3 (start-week = led his club in
   pass attempts that week and threw ≥ 8). Among QBs with ≥ 9 start-weeks
   that season (~29–32 each year), his passer rating **or** EPA/play ranked
   in the bottom third.
2. Event: a later season (career years 4–8) with a top-ten passer-rating
   finish among that year's qualifying starters, at a **different** primary
   club than the bad season(s).

Result: **35** unique QBs in the population, **4** events (Tannehill 2019
TEN; Mayfield 2023–24 TB; Darnold 2024 MIN; Bradford 2016 MIN) →
**4 / 35 = 11.4%**.

The 2026-09-14 design placeholder was ≈12–15% from a memory count of
~40 / 5–6. The query replaced it. Goff is not in the population (2016 was
7 starts). Geno Smith's 2022 top-ten year is career year 10, outside 4–8.
Josh Allen improved at the same club. Observation ends in 2024, so a 2019
draftee's year 8 is unseen.

The 11.4% figure is the real path-2 event rate. `careers.secondSceneStarPct`
is a different label (later Pro Bowl OVR) and is still not in
`baselines.json`. Do not band that row.

**Burn-in sim band, signed 2026-10-08 (Matt).** Packet 4 (second scene)
closes. `careers.path2BurnInTop10PrPct` is in `baselines.json` at
**7–16%**, inclusive. `nfl` on that row is this 11.4%. The band is not
a target/tol lock of the sim onto 11.4, and it is not a band on the
all-classes path-2 rate. The gate reads this one row pooled across the
panel: total burn-in top-10 events over total burn-in QBs (k-of-n),
not the mean of the per-seed rates. Counts are
`careers.path2BurnInEvents` / `careers.path2BurnInPopN`. Reference
readings, not new targets: Packet D panel pooled **4/120 (3.3%)**
(pre-#156, under the floor); #156 QB startsHere panel at `5f64073`
pooled **13/121 (10.7%)**, all-classes **25/229 (10.9%)**. No mechanism.

**Band re-signed 2026-12-05 (Matt): 7–22%.** The ceiling moves from 16 to 22
and the floor stays at 7. The reference is 4 events in 35 QBs, so it allows
roughly 4–26%. The pinned sim (Node 22.23.4) reads about 15–16.5% on every
recent five-seed panel, with about ±3.3 points of panel noise. A 16 ceiling
failed about half of all panels; 22 keeps a real jump (25% or more) red. The
rise from about 4% (`5f64073`) came from #164 and #197 moving more QBs off
their first club. Churn is not too high, though: see §2.7c. The sim's QBs
win 9+ starts after a move more often than the NFL's (42% vs 26%), but that
also rests on the same 35 QBs, so it is a thing to watch, not to tune.

**Gate read on a 40-season horizon (2026-12-11, playtest 3 gate follow-up,
Matt approved).** At 24 seasons a seed holds only the draft classes 8–16
(burn-in 8, year 8 inside the horizon), so the five-seed panel pooled about
110 QBs and the rate's standard error was about 4 points: main `e45ee0e`
read 26.61 (29/109) against the 26.7 ceiling while #317's 30-seed rate was
22.1% (127/575). `careers.ts --path2-horizon 40` (the gate's careers step)
reads every other careers table at 24 seasons as before, then plays the same
league on to 40 and reads only the pooled `careers.path2BurnIn*` row there
(classes 8–32). On main's five gate seeds that pools **68/277 = 24.5%**
(standard error about 2.6), with the old read kept report-only as
`careers.path2BurnIn24*`. The cost is the careers step's extra 16 seasons:
about 5 minutes a seed instead of about 2.5, roughly +12 minutes on a
five-seed full gate (Node 22.23.4, Apple Silicon).

Two QB-movement shares the panel also emits, report-only
(`careers.path2BurnInStartedEarlyPct`, `careers.path2BurnInMovedStarterPct`),
on main's 40-season five-seed read: drafted QBs with 9+ starts in years 1–3
**36–42%** (real 43/117 = 36.8%); the population is **22.4%** of drafted QBs
(real 30.2%), so only about 60% of the sim's early starters have a
bottom-third season against 81% of the NFL's; and **51%** of the population
win 9+ starts at another club in years 4–8 (real 9/35 = 26%). Neither cause
is clear enough to fix here. A young QB starts in the sim when the depth
chart rates him above the veteran, and nothing in the engine makes a
rookie's play worse than his rating, so the sim's early starters are rarely
bottom-third; real clubs start rookies on bad rosters and rookies play below
their talent. And every CPU route values a QB by his rating (`cpuQbPlan`),
with no memory of how he played, so a failed young starter whose rating has
grown is hired as a starter elsewhere; real clubs discount the bad film.
Both are model changes (a rookie experience term in the engine; a
production term in QB valuation) for Matt to schedule, not dials. Not gated.

### 2.7a QBs drafted per class — the §2.7 population base

Added 2026-10-05 (Wave 4.4 Packet C). Source D, the same
[nflverse `draft_picks`](https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv)
filter named in the §2.7 population: classes **2010–2019**,
`draft_picks.position = QB`, **n = 116**. Ten classes.

**11.6 quarterbacks drafted per class** (116 / 10). That is how many
QBs a class adds. §2.4's round-1 figure is 3.27 per draft (10.3% of
round 1, 2011–2025). The 11.4% figure above is the path-2 event rate
inside this same pool of 116. No `baselines.json` row for the 11.6.
The burn-in path-2 band is the §2.7 row, not this one.

### 2.7b Quarterbacks on the 53 — signed cap, not a traced mean

Matt **SIGNED** 2026-10-08: "CPU clubs keep at most 3 QBs on the 53."

This is a cutdown rule, not a measured NFL mean. The census comparison
stays **~2.6** active quarterbacks per club
(`docs/qb-supply-census-2026-10.md`). That figure is not a
`baselines.json` band, and the cap is not a retune toward it.

After the final 53 is formed — `reconcileRoster` at `ROSTER_LIMIT`
with the cutdown stash, which is Start the Season — every CPU club on
that call keeps at most 3 active quarterbacks. `capQuarterbacksOn53`
skips `state.userTeamId` (Matt SIGNED 2026-10-09), so the user's
fourth stays. `POSITION_MIN.QB` stays 2. `POSITION_TARGET.QB` stays
3 and is still only the generation and need target. Practice-squad
quarterbacks are not capped by this sentence.

The panel read is `drift.qbsPerClub53`. Expect **≤ 3.0**. No new
baseline row. Before the rule, the firing-rule panel on `1d24605`
read about **3.90**, and the #156 panel at `5f64073` read **3.908**.

### 2.7c QB club changes, years 1–8 — nflverse rosters (2026-12-05)

Sources: [nflverse weekly rosters](https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_2017.csv)
2002–2025 (status codes per the
[nflreadr roster-status dictionary](https://ftp.fau.de/cran/web/packages/nflreadr/vignettes/dictionary_roster_status.html):
DEV = practice squad) and nflverse `draft_picks`, which also reproduces the
§2.7 path-2 pool exactly (35 QBs, 4 events).

Counting rule: a drafted QB's club in every regular-season and playoff week
of career years 1–8, any status including practice squad. A club change is a
week whose club differs from the last club he was seen with, starting from the
drafting club. Weeks with no club are skipped. A waiver claim, a release then
a signing elsewhere, a trade, an FA signing or a PS signing with another club
each count once. Only 2017+ is usable (practice-squad data starts in 2017;
earlier in-season moves are badly under-recorded), and offseason-only stints
are invisible, so these are floors.

| draft round | club changes per QB, y1–8 | excluding PS |
|---|---|---|
| all | **2.89** | 2.51 |
| round 1 | 2.22 | 2.05 |
| rounds 2–3 | 2.69 | 2.23 |
| round 4+ | 3.43 | 2.94 |

Years 1–4 come from the 2017–22 classes (n=65), years 5–8 from 2013–18
(n=69). In-season changes are about 1.0 per QB and between-season about 1.9.

Path-2 pool (§2.7, 35 QBs): **80%** (28/35) are on another club in years 4–8;
**26%** (9/35) win 9+ starts at a non-bad club; **26%** post a top-10 season at
any club.

Sim at `6ce0422`, seeds 6–10, under the same rule: **2.18** per QB (round 1
1.76, rounds 2–3 2.43, round 4+ 2.34), with 82% moved and 42% winning 9+
starts after a move. An earlier "about 8.8" figure counted every transaction
leg and same-club returns; it is not comparable.

### 2.7d What a club pays its second quarterback — OTC contracts (2026-12-10)

Added for playtest 3 M2 (CPU clubs paying two starters). Source:
[nflverse `historical_contracts`](https://github.com/nflverse/nflverse-data/releases/download/contracts/historical_contracts.parquet),
which is Over The Cap's contract table (`apy_cap_pct` is OTC's APY over the
cap of the signing year; nflverse timestamp 2026-12-10 02:14 EST).

Computation, 2015–2025 (11 league years, 32 clubs = 352 club-seasons). For
each QB, his club in year Y is the `season_history` row for Y with a cap
number above zero. His deal in Y is the latest `year_signed ≤ Y` whose term
covers Y. On each club-season the QBs are ranked by that deal's
`apy_cap_pct`; the second is the club's **QB2**. 350 club-seasons have one.

| | share of the cap (APY) |
|---|---:|
| QB2 median | **1.0%** |
| QB2 75th percentile | 1.8% |
| QB2 90th percentile | 2.8% |
| QB2 95th percentile | **3.9%** |
| QB2 maximum (2022 Rams, Mayfield on his Browns fifth-year option) | 7.4% |

Clubs carrying **two** QBs at or above a share, per league year:

| threshold | club-seasons in 352 | per league year |
|---|---:|---:|
| ≥ 12% | 0 | 0 |
| ≥ 8% | **0** | 0 |
| ≥ 5% | 3 (2017 MIA Tannehill + Cutler, 2020 NO Brees + Hill, 2022 LAR Stafford + Mayfield) | 0–1 |

The highest QB APY share each year runs 17.9–24.5% at signing (Burrow
2023, 24.5%); against the current cap §4's top-five mean is 20.1%.

**Path-2 population base (added 2026-12-11, for the §2.7 burn-in row).**
Same §2.7 datasets and start-week rule (led his club in REG pass attempts
that week, ≥ 8 attempts). Of the 117 QBs drafted 2010–2019, **43 (36.8%)**
had a season in career years 1–3 with ≥ 9 start-weeks; §2.7's population is
35 of 116 (30.2%), so 35 of those 43 (81%) had a bottom-third season. The
§2.7 event rate 4/35 = 11.4% has a 95% Clopper–Pearson interval of
**3.2–26.7%**. The burn-in band's ceiling of 22 is not from this data: it was
set from sim panels (about 15–16.5% ± 3.3) on 2026-12-05.

What the sim reads (`lib/core/qbPlan.ts`, Matt to sign): a CPU club pays a
QB who will not start at most **3.9%** of the cap (QB2 95th percentile), and a
QB paid above that is on a starter's deal. The harness check is "clubs with
two QBs at ≥ 8% of the cap": real **0** a year.

### 2.8 Undrafted free agents — confidence MEDIUM

- **369 UDFAs signed league-wide in 2025**, 6–20 per club, mean 11.5
  ([PFF tracker](https://www.pff.com/news/draft-2025-udfa-tracker-undrafted-free-agent-signings-all-32-nfl-teams)). nflverse rosters show 340–576 undrafted rookies touching a
  roster per year 2019–2023, which brackets it.
- **29.7%** of undrafted rookies who touched a roster played a regular-season
  game as a rookie (594 of 1,999, 2019–2023, source S). **8.7%** played a game
  at ≥50% snap share.
- **UDFAs are 11–12% of all NFL starters** — 429 starter-seasons across
  2019–2023, more than round 4 produced (363) and close to round 3 (521)
  ([Yahoo Sports](https://sports.yahoo.com/the-nfl-drafts-secret-round-170012115.html)). From a pool ~15x larger.
- Only **11 undrafted rookies started a week 1 game across all of 2019–2023** —
  about 2 a year out of ~370 signings.
- The widely repeated "~20% of UDFAs make an opening-day roster" traces to no
  methodology I could find. Treat as LOW confidence.
- Lifetime "% of UDFAs who ever start" is **not published and not computable**
  from public data — no dataset enumerates historical UDFA signings.

### 2.9 Poisoned sources — do not cite

At least two top Google results for "NFL draft pick survival rate by round"
contain **Gemini-generated statistics carrying the author's own "verify these
against primary sources" disclaimer**. They rank highly and read
authoritatively. This is the likely origin of the flat **42.6%** year-3 survival
figure that was in `scripts/careers.ts` for rounds 4–7 and that the roster
churn model was tuned against; the real values are 70.7% / 65.2% / 53.6% /
38.1%.

---

## 3. Corrections this file forces

| where | was | is | effect |
|---|---|---|---|
| `careers.ts TARGET_ROSTERED_Y3` | 85/68.8/68.8/42.6/42.6/42.6/42.6 | 94.4/89.5/79.6/70.7/65.2/53.6/38.1 | churn was tuned ~2x too harsh in rounds 4–6 |
| `careers.ts TARGET_CAREER_LEN` | 8/4/3/5/4/3/3 | 8/7/7/5/5/4/2 | R2 and R3 were 3–4 seasons too short, and the series was non-monotonic |
| `baselines.json drift.tradesPerSeason` | target 1.44, `nfl: 3` | ~90 | off by 30x; the sim by 60x |
| `careers.ts TARGET_MULTIYEAR` | 70.6/49.0/28.8/20.1/14.9/8.7/5.9 | 69.3/47.4/32.5/19.5/16.2/8.1/5.4 | **was already right** — keep |
| round 1 QB share | tuned toward 17% | 10.3% (3.27/draft, sd 1.44) | too QB-heavy |

## 4. What remains uncalibrated, on purpose

- **Named-scout leans and lenses.** Added 2026-10-05. Not in T/D/S/P.
  The user's department is five people (three area, one national, one
  college director). A lean is a signed miss and a lens is where that
  miss gets smaller. Neither is a scout grade. The point size of a
  lean and the raw on-lens / off-lens scales are design noise. The
  class mean of the lean is removed and the lens scales are
  normalised to unit mean square, so at an even scouting budget the
  class-average error of a work sample matches the sample the
  department already took. Quality stays the scouting share of the
  staff budget. Ungated. Do not lock a band on it.
- **Future-class pipeline rates.** Added 2026-10-03. Not in T/D/S/P.
  Later classes exist before they are scouted; injuries and early
  declarations change who is in them. There is no traced weekly hazard
  for college prospects in this file, so the rates are proposed
  defaults, ungated, and not a lock: about 4.5% of a future class
  takes a public injury across an 18-week season (about 12% of those
  are out of the draft), about 8% of underclassmen two years out
  declare early, and about 5% of underclassmen one year out stay in
  school. None of those draws touch the parent RNG. Do not tune the
  draft or the play engine to them.
- **Risk-grade teeth (medical / character).** Added 2026-09-16
  (Wave 4.0 Packet 5). This file has **no** injury-rate-by-medical-grade
  or holdout-by-character series in T/D/S/P. Combine orthopedic
  grades predict *career length*, not a weekly hazard: Brophy et al.,
  AJSM 2008
  (https://pubmed.ncbi.nlm.nih.gov/18614959/) — high 41.5 / low 34.2
  / fail 19.0 mean NFL games. That is cited as context only; it is
  not a weekly-availability target and is not a lock. Proposed
  defaults (Matt signs; ungated): `MEDICAL_HAZARD` clean/minor/
  moderate/major = 1 / 1.08 / 1.20 / 1.40 on the post-clamp weekly
  chance; `CHARACTER_HOLDOUT` = 1 / 1.10 / 1.35 / 1.70;
  `CHARACTER_DEMAND` = 1 / 1.05 / 1.20 / 1.35. Emits
  `careers.medicalMajorGamesMissedRatio` and
  `psychology.holdoutsByCharacter` are lead-additive, no band.
  The weekly injury draw moved off the parent onto a child stream
  keyed (seed, season, week, "medical", playerId) — panel after
  merge; do not claim byte-identical parent.
- The *played badly → improved* development path (§2.7). Real rate
  **11.4%** (4 of 35 QBs, nflverse 2010–2019 classes, query in §2.7).
  `careers.secondSceneStarPct` stays ungated. The burn-in path-2 rate
  `careers.path2BurnInTop10PrPct` is banded **7–16%** and read pooled
  across the panel (Matt SIGNED 2026-10-08). See §2.7. No further band
  on this path unless a playtest finding needs one.
- Salary dumps as a share of trades (§1.6).
- Contract status of traded players (§1.6).
- Lifetime UDFA start rate (§2.8).
- **Specialist in-game injury frequency.** Added 2026-08-02 with the K/P path
  (`kickExposure`, `sim/game.ts`). Nothing here measures how often a kicker or
  punter is hurt on a kick; the snap-count and injury-report sources of §6 both
  drop specialists (§6.3's ST row is 17 players at 1.53 mean weeks, which is the
  report artefact, not the absence). The exposure weights are sized to be rare —
  about three league-wide in-game events a season, over half costing no time —
  rather than tuned toward a figure. The MECHANISM was the gap worth closing;
  the rate is a guess and is labelled one.
- **Jersey numbering (position-legal ranges).** Added 2026-09-15
  (Wave 3.9 Packet 4). Not in T/D/S/P. Published NFL Rule 5,
  Section 1, Article 2 after the 2021 expansion and the 2023
  addition of 0
  (https://www.nfl.com/news/nfl-passes-rule-expanding-eligible-jersey-numbers;
  https://operations.nfl.com/the-rules/rules-changes/nfl-jersey-numbers/):
  QB 0–19; RB / WR / TE 0–49 and 80–89; OT / OG / C 50–79;
  EDGE / DT 50–79 and 90–99; LB 0–59 and 90–99; CB / S 0–49;
  K / P 0–49 and 90–99. Unique per club; retired numbers stay out
  of circulation. Display state only — assignment draws from a
  child stream keyed (seed, "jersey", playerId) and must not move
  the parent RNG. Ungated published rule.
- **Quarterbacks on the 53, cap of 3.** Added 2026-10-08. Matt SIGNED:
  "CPU clubs keep at most 3 QBs on the 53." The user seat is not capped
  (Matt SIGNED 2026-10-09). Cutdown rule, not a traced
  mean. The census comparison remains ~2.6. `drift.qbsPerClub53` is the
  panel read and is expected **≤ 3.0**. No `baselines.json` row.
  See §2.7b.
- **Training-camp roster cap (90).** Added 2026-09-02. Not in T/D/S/P. The
  published NFL training-camp holding limit is 90 before the single cut to 53
  (`docs/front-office-design-2026-07-28.md`). No dataset here enumerates camp
  headcount. Ungated; the number is the published rule, not a computed target.
  A club is short at a position when it has fewer than `POSITION_TARGET`
  active bodies at or above replacement (`REPLACEMENT_OVR` = 58); camp
  extras below that line do not fill the need. The filter applies in camp
  (draft / cutdown) or whenever the club holds more than 53; the locked
  53-man in-season headcount is unchanged.
- **Practice squad (16) and IR (8 return designations, min 4 games, 3
  elevations).** Added 2026-09-02. Not in T/D/S/P. Same calendar source as the
  90-man camp note (`docs/front-office-design-2026-07-28.md` Part 5). Skip the
  +1 international PS slot. Elevations are 3 per player everywhere, including
  playoffs. The veteran cap (6 with 3+ accrued seasons) is applied from
  2026-12-12 through an accrued-season proxy; see "Practice-squad pay".
  Ungated published rules. CPU clubs fill the opened 53 slot after
  Designate IR (elevate from that club's PS, else street FA) on a child
  RNG stream; the user club still signs its own replacement. Not a new
  measured rate. CPU clubs fill the opened 53 slot after
  Designate IR (elevate from that club's PS, else street FA) on a child
  RNG stream; the user club still signs its own replacement. Not a new
  measured rate.
- **Practice-squad pay (playtest 3).** Added 2026-12-11. 2020 NFL-NFLPA
  CBA Article 33, as hosted by Over The Cap
  (https://overthecap.com/collective-bargaining-agreement/article/33; the
  NFLPA PDF would not download, and ESPN's 2025 explainer,
  https://www.espn.ph/nfl/story/_/id/46078884/what-nfl-practice-squads-eligibility-salary-rules-know,
  matches it). Weekly minimums by league year, standard tier:
  2020 $8,400, 2021 $9,200, 2022 $11,500, 2023 $12,000, **2024 $12,500**,
  2025 $13,000, 2026 $13,750 … 2030 $16,750. The veteran tier (in practice
  3+ accrued seasons) is negotiated between $16,800 and $21,300 a week in
  2024. There is no separate 2-accrued-season rate. A season is 18 paid
  weeks (17 games and the bye; ESPN — the CBA text does not state a count).
  Article 33 bars bonuses, guarantees and incentives; Article 13 §5(c) puts
  practice-squad salaries in Team Salary. Article 26 ¶5 minimum active
  salary for 0 credited seasons: 2024 $795,000, 2025 $840,000, 2026
  $885,000.

  | year | standard season pay | share of cap | ÷ rookie minimum |
  |---|---:|---:|---:|
  | 2024 | $225,000 | 0.088% | 0.283 |
  | 2025 | $234,000 | 0.084% | 0.279 |
  | 2026 | $247,500 | 0.082% | 0.280 |

  The sim's money is on the 2024 scale (`LEAGUE_MINIMUM` $795,000 is the 2024
  rookie minimum and does not grow), so `PRACTICE_SQUAD_SALARY` is
  **$225,000**: a one-year deal, no bonus, no guarantee. Every man parked on a
  squad signs one: a CPU club's unclaimed cut, the user's Place on PS, and a
  CPU in-season slot freed to the squad. His old deal is released, and what
  the club still owes on it (the bonus at the waive, the guarantee when he
  clears) is dead money, as for any release. Off the squad (elevation, the
  cutdown fold, a claim) he is on a league-minimum active deal. Before this a
  stash kept the full contract (playtest 3: $795K–$840K each, and up to
  $26M on a CPU squad). The veteran tier is not modelled: it needs accrued
  seasons directly. **Eligibility (playtest 3, round 2)** follows Article 33
  as the league runs it now: a man with 2 or fewer accrued seasons, or one of
  a club's 6 veterans with 3+ (ESPN 2025; the CBA text had 2, then 4). An
  accrued season is six or more regular-season games on full-pay status
  (2020 CBA Article 8); the sim counts seasons with 6+ games played, a lower
  bound, and a generated veteran's years before he was on file
  (`accruedSeasons`). A veteran on a squad is paid the 2024 veteran floor,
  $16,800 × 18 = **$302,400** (`PRACTICE_SQUAD_VETERAN_SALARY`). A squad deal
  runs one season. A CPU club keeps a drafted man inside his rookie window
  from its squad on the league's reserve/future deal: one year at the
  minimum, signed when the season ends. Before squad deals existed, a stashed
  rookie kept his rookie contract. Re-signing every squad man filled CPU
  rosters before free agency and cut CPU signings by two thirds. The first
  round used a 3×-minimum market-value line here to quiet `verify`'s bargain
  check; that check now skips squad players, whose rate is set by the CBA
  rather than negotiated. Ungated published rule.
- **Free-agent pool (playtest 3, m10).** Added 2026-12-11. Source:
  [nflverse weekly rosters](https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_2017.csv)
  2017–2025 (file last-modified 2026-12-11). "On a club" is any
  regular-season row whose status is not CUT or RET (practice squad, DEV,
  and reserve lists included); a club missing in its bye week carries its
  previous roster; playoff weeks are left out; 2016 has almost no
  practice-squad rows and is not used. Offseason and camp moves are
  invisible in this data.

  *In-season pool.* Players on a club in some week of Y−1 and on no club at
  week 1 of Y: 852 / 804 / 518 / 868 / 868 / 823 / 781 for Y = 2018–2024
  (2020 was the COVID year). 23–36% of them sign during Y; 68–72% are on no
  club in Y or Y+1. Counting anyone on a club in Y−1 **or** Y−2, the street
  pool is 1,113–1,820 at week 1 (1,200–1,500 since 2021) and about the same
  at week 9; that is an upper bound, retirees included. League-wide street
  arrivals in season run 33–40 a week (27–34 non-rookies, about 80% of them
  to a practice squad).

  *Return after time out.* Cohort: on a club in season Y (2017–2024), on no
  club at week 1 of Y+1 (n = 6,346).

  | age at Sep 1 of Y+1 | signs in Y+1 | absent all of Y+1, back in Y+2 | absent two seasons, ever back | ever back |
  |---|---:|---:|---:|---:|
  | all | 27.9% | 4.9% | 1.1% | 32.0% |
  | ≤ 25 | 31.9% | 7.3% | 2.1% | 38.4% |
  | 26–28 | 29.0% | 5.2% | 0.9% | 33.0% |
  | 29–31 | 25.9% | 2.6% | 0.3% | 25.9% |
  | 32+ | 17.1% | 1.7% | 0.4% | 19.2% |

  So a man who sits out a whole season plays again about 5% of the time
  (about 2% from 29), and after two seasons out about 1%. The sim's recap
  now retires an unsigned man who sat out the league year just played (no
  regular-season or playoff line, not waived during it; a camp cut counts,
  as he would in this data) at 1 − (back next year + rest × ever back):
  **90.7% / 93.9% / 97.1% / 97.9%** by those age bands
  (`satOutNeverReturns`). A man cut during the season keeps the old
  `unsignedAttrition` curve for one more camp, and so does a drafted man
  inside his four-year rookie window (round 2, 2026-12-12). On main, 4 seeds ×
  10 seasons with no sat-out retirement, drafted men in their first three
  years who sat out were signed again 51% of the time and played again 11.6%,
  against 3.9% for everyone else who sat out. Retiring them pushed
  `careers.survivalMae` from 5.6 to 9.9. CPU camps that run out of street
  free agents sign undrafted camp bodies to reach 90, as real clubs fill with
  undrafted rookies (§2.8). The pool reduction is kept; main's camps average
  88.3, not 90. Before this the curve let
  camp bodies sit out year after year and the in-season pool reached about
  1,150 by season six (playtest 3 saw 1,160). Ungated.
- **Waiver wire.** Added 2026-09-02. Not in T/D/S/P — there is no waiver
  table in those datasets. Design doc Part 5
  (`docs/front-office-design-2026-07-28.md`): everyone cut passes through
  waivers before you can stash him. The NFL does not bid cash on waivers;
  priority is the cost. Claim order is inverse standings (worse record
  first), using the existing `leagueStandings` / `compareTeamsCore` sort —
  no Super Bowl exception, no invented 24-hour clock. The game has no
  wall-clock; Play Week is one claim window. Start the Season (cutdown)
  and the preseason→season advance close the current window and keep
  resolving claim-cut windows in that same advance until the chain
  settles. The desk is not the whole camp dump (~32 clubs × extras).
  Cutdown extras still pass waivers before PS or FA. **Changed
  2026-10-23 (Matt signed, `docs/waiver-clearing-design-2026-10-23.md`):**
  the waiving club books the unamortized signing bonus at the cut,
  claimed or not (2020 CBA Article 13 §6(b)(ii), same as a trade); a
  claiming club gets base salary and guarantee only. Unclaimed after one
  window: practice squad if under 16 and the hit fits, otherwise a free
  agent, always (NFL Football Operations, "NFL Waiver System Overview",
  https://operations.nfl.com/updates/the-players/nfl-waiver-system-overview),
  with the remaining guarantee booked on the waiving club. A cut must save
  room or fit its dead money. The old "leftover on the next window" path
  let clubs re-spend the freed hit and never book the dead money (99–389
  players at week 1 on seeds 42 and 11). Not modelled: the vested-veteran
  exemption before the trade deadline. Ungated.
- **Gameday actives (47, or 48 with 8 OL).** Added 2026-09-02. Not in T/D/S/P.
  Same calendar source as the 90-man camp and PS 16 notes
  (`docs/front-office-design-2026-07-28.md` Part 5). Regular-season and
  playoff clubs dress at most 47, or 48 when the 53 includes 8 offensive
  linemen (OT/OG/C). Inactive count is 53 minus that cap. Ungated published
  rule.
- **Franchise tag (exclusive, one per club per year).** Added 2026-09-03;
  consecutive escalator + priced CPU + snapshot 2026-09-12 (Wave 3.4 B).
  Not in T/D/S/P. Same calendar source as camp 90 / PS 16 / IR / waivers
  (`docs/front-office-design-2026-07-28.md` Part 5): ~Feb 17–Mar 3, one
  tag per club per year.   Exclusive only — non-exclusive and transition are omitted so they
  do not widen the cluster. The July 15 extension is a separate
  camp-desk packet (see the July 15 block below). First tender is the
  published CBA shape: greater of the average of
  the top five cap hits at that position (existing `capHit` machinery)
  or 120% of last year's hit. Second consecutive tag on the same player
  is 120% of the first tender. Third is the greater of 144% of the
  second tender or that year's QB tender. No fourth — after three
  consecutive tags that club cannot tag that player again. Top-five
  averages are snapshotted once at window open (hits as they stood
  before this window's tags); a tag cannot raise the average that
  prices the next tag in the same window. The user tag path still has
  no hard cap-percentage ban on the tender (a QB tag may exceed 20%
  of the cap) — that is their cap and their choice. **CPU clubs
  (Wave 4.0 Packet 2, Matt SIGNED 2026-09-16) do not apply a tag
  whose tender exceeds `MAX_CONTRACT_SHARE` (22%) of the cap.** Below
  that ceiling the signed price test stands; above it the club
  extends via `cpuResign` or lets him walk. This revises the 2026-09-11
  "no cap-% ban" sentence for **CPU clubs only**. The published
  escalators (120% / 144%) are unchanged. Largest real exclusive
  tender: Dak Prescott 2021 **$37.7M** on the **$182.5M** cap =
  **20.7%** (Over The Cap / published 2021 cap). Second-highest real
  tenders sit at 17–19%. No club tags above the market ceiling — it
  extends or lets him walk. Must still fit the club's remaining cap;
  Tag is blocked with a reason, same as Sign. CPU tags only when the
  tender is at or under the market ceiling, fits next-season
  committed + tender ≤ ~90% of the cap, `evaluate()` surplus exceeds
  the tender in the same currency trades use, and posture is contend
  or retool — rebuild clubs do not tag. Real league volume is ~10
  tags a year (`nfl: 10`). Wave 3.7 Packet 2 (Matt SIGNED 2026-09-13)
  locked `drift.franchiseTagsPerSeason` at **14 ±4**. Do not retune
  tag rules toward the band. A drop in the tag count after the CPU
  ceiling is a consequence of the sourced rule, not a tune. One
  window, then FA opens — the game has no wall-clock. Published
  rule; the band is the signed lock.
- **Fifth-year option (first-rounders only).** Added 2026-09-03. Not in
  T/D/S/P. Same calendar source as the franchise tag
  (`docs/front-office-design-2026-07-28.md` Part 5): post-draft, May 1
  of the player's fourth season. The game has no wall-clock; the desk
  sits on the existing camp / cutdown Hub (`offseason-final`), not on
  the tag window and not as a sixth phase. Eligibility is
  `draftedRound === 1`, still on the original 4-year rookie deal
  (`years === 4`, `signedSeason === draftClassSeason`), one year
  remaining. `yearsPro` is seasons elapsed, not accrued — no vest is
  invented. Rounds 2–7 and UDFAs have no option. Pick up appends a
  guaranteed 5th year; Decline / skip leaves the 4-year path so he
  hits FA after year 4. One decision per eligible player per window.
  Tender uses existing `capHit` averages, not a hardcoded fantasy APY
  and not the exclusive franchise tag: picks 1–10 average the top ten
  at the position (transition-shaped); picks 11–32 average the 3rd
  through 20th. Pro Bowl escalators are omitted — the repo has
  `draftedPick` but no Pro Bowl flag. Must fit the cap; Pick up is
  blocked with a Sign-shaped reason.   CPU clubs may pick up the
  eligible R1s they can afford via evaluate / cap / posture; rebuild
  clubs do not add, and a club already above ~90% committed next
  season does not add. The user club is not auto-picked. Ungated
  published rule.
- **July 15 extension (tagged player, camp desk).** Added 2026-09-03.
  Not in T/D/S/P. Same calendar source as the franchise tag
  (`docs/front-office-design-2026-07-28.md` Part 5): tag in Feb, FA
  in March, draft late April, tagged-player extension deadline July 15
  (camp / OTAs). The game has no wall-clock; the desk sits on the
  existing camp / cutdown Hub (`offseason-final`), next to the
  fifth-year option, not on the tag window and not as a sixth phase.
  Eligibility is a player in `franchiseTags` for this `season` still
  on that club on the 1-year tender. Not a fifth-year option and not
  an untagged veteran. Extend replaces the tender with a multi-year
  deal via existing `negotiatedApy` / `makeContract` (true OVR; no
  invert). Skip / Continue: he plays the tag year. One attempt per
  tagged player.   CPU clubs may extend via evaluate / cap / posture;
  rebuild clubs do not add, and a club already above ~90% committed
  next season does not add. The user club is not auto-extended. Must
  fit the cap; Extend is blocked with a Sign-shaped reason. Ungated
  published rule.
- **Void years (signing-bonus proration).** Added 2026-09-14
  (Wave 3.8 Packet 4, Matt SIGNED). Not in T/D/S/P. 2020 NFL-NFLPA
  CBA Article 13 (Salary Cap), Sections 6–7: a signing bonus is
  prorated in equal amounts over the term of the Player Contract,
  and that term may include years that automatically void. The
  published CBA does not cap dummy years at four — clubs can write
  more — but OTC / Spotrac reconstructions of executed deals show
  nobody using more than four, so the desk default and the CPU
  ceiling are **N=4** (Matt). When the real years expire the deal
  voids and remaining unamortized bonus accelerates onto the next
  league year as dead money (the same acceleration a mid-term cut
  already applied via `deadMoney`). User adds voids on `/finances`
  ("add void years") without converting base. CPU adds them only
  when posture is contend and current committed is already above
  the same ~90% gate tags use. Generated year-0 deals have zero
  void years so calibrate / statcheck stay byte-identical. Ungated
  published rule. `drift.deadMoneyPct` (league `deadCap` / cap) is
  an additive emit with an `nfl` note of **~5–8%** so a panel can
  see whether CPU void-year use runs away — no band unless already
  required. The 5–8% range is Over The Cap's published league-wide
  dead-money share of the cap in the 2020s
  (https://overthecap.com/salary-cap), not a T/D/S/P computation.
- **Retirement acceleration.** Added 2026-09-27 (Wave 4.2 Packet 3,
  Matt SIGNED). Not in T/D/S/P. 2020 NFL-NFLPA CBA Article 13: when a
  player retires, unamortized signing bonus accelerates into the club's
  cap. This sim charges remaining proration (void-year remainder
  included) plus the guaranteed base of the seasons he has not played
  (`retirementDeadMoney`) at `runProgression`, before the contract is
  cleared. Retirement runs at the recap, after the league year's games,
  so that year's base is already paid and is not charged again; from the
  next league year on this is the same figure a waiver clear uses
  (`deadMoney`). The code charged the bonus alone from 2026-11-14 until
  Matt's 2026-12-09 decision to match this paragraph. `clearDeadCap` at FA open still wipes prior-year dead.
  The same retirement figure is re-posted immediately after that wipe
  so it sits on the new league year (the opening-day book
  `drift.deadMoneyPct` reads), matching where void-year acceleration
  already lands. No June-1 split. Ungated. No band on
  `drift.deadMoneyPct`.
  **Playtest 3 (m9), 2026-12-11.** The code charged one year of bonus too
  much: the contract has not rolled at the recap, so "uncharged" still
  counted the proration of the season just played, which that season's cap
  hit had already charged. `retirementDeadMoney` now leaves it out, so the
  figure is exactly `deadMoney` after the roll, as this paragraph says.
  Real retirement charges, from news and analysis pieces that cite Over The
  Cap or Spotrac (Spotrac blocks scripted access and OTC team pages start at
  2026, so none is primary; dollars over the published league cap):
  Brady 2023 TB **$35.1M, 15.6%** (void years; CBS Sports "Agent's Take",
  2023 dead money), Luck 2019 IND $24.8M split 2019/2020 (9.8% in 2019; the
  Colts did not recoup), Donald 2024 LAR 9.3% (voids), Calvin Johnson 2016
  DET 8.3%, Carr 2025 NO 6.9%, Brees 2021 NO 6.1%; a typical star retirement
  is 1–6%. Largest void-year accelerations 2019–2025: Brady 15.6%, Cousins
  2024 MIN 11.2%, then 3.6–5.9%. Largest club-season dead money, 2015–2025:
  CHI 2022 44.1%, ATL 2022 42.1%, HOU 2022 39.0%, then 33–39% (ESPN,
  Pro Football Rumors citing OTC). One part of this rule has no real
  counterpart: a retiring player forfeits the salary he does not play for
  (Carr gave up $30M), so the guaranteed base of unplayed seasons is Matt's
  2026-12-09 choice, not a league rule.
  The other driver was CPU void years: a contending club over 90% committed
  put four on its biggest deal, usually the quarterback's, leaving 10–24% of
  the cap to land at once on expiry or retirement. CPU clubs now add only as
  many as keep that remainder within **6%** of the cap
  (`CPU_VOID_TAIL_SHARE`, the top of the real 3.6–5.9% range outside the two
  QB outliers); the user's desk is not limited.
- **Per-year cap charge and APY (playtest 3, m8).** Added 2026-12-11.
  Source: [nflverse `historical_contracts`](https://github.com/nflverse/nflverse-data/releases/download/contracts/historical_contracts.parquet)
  (Over The Cap's contract table; file last-modified 2026-12-11 07:01 GMT).
  Each row's `season_history` gives the cap number per season as the deal
  stands now: restructures are in it, future years are OTC projections, a
  void year is a row with cap number 0, and the as-signed schedule is not
  kept. Computation: deals signed 2015–2024 with `apy_cap_pct` ≥ 0.10,
  franchise tags and deals of one year or less dropped (**n = 117**; 35 QBs at
  ≥ 0.15). A deal's window runs from `year_signed` to the year before his next
  contract, while he is with the signing club; real years are cap number > 0;
  ratio = cap number / APY; cap share uses the published caps (2015 $143.28M
  … 2024 $255.4M, 2025 $279.2M, 2026 $301.2M).

  | all 117 deals | median | p75 | p90 | p95 | max |
  |---|---:|---:|---:|---:|---:|
  | year-1 cap / APY | 0.38 | 0.67 | 0.89 | 1.02 | 1.35 |
  | peak cap / APY, seasons played (≤ 2025) | 0.88 | 1.06 | 1.13 | **1.19** | **1.41** |
  | peak cap / APY, projected years included | 1.00 | 1.12 | 1.35 | 1.42 | 1.91 |
  | final real year / APY | 0.80 | 1.04 | 1.15 | 1.27 | 1.91 |
  | peak cap hit, % of that year's cap | 10.3 | 13.5 | 15.5 | 17.3 | **20.9** |

  Deals that ran to their last year with no new deal (n = 12): final year /
  APY median 0.94, max 1.30. In seasons actually played, 4.3% of deals had a
  year above 1.25× APY and 0.9% above 1.4×; none above 1.5×. The league's
  largest single-season cap hit ran **14.7–20.9%** of the cap each year
  2015–2025 (Garoppolo 2018, 20.9%), with 0–5 players a year at 15% or more.

  What the game does. `makeContract` writes a gentle escalation
  (0.94 + 0.04 i) with the bonus prorated over min(years, 5); measured on
  deals of ≥ 10% of the cap across a 12-seed × 12-season panel, the peak
  season charges at most about 1.1× the APY and the largest single-season
  hit is about 22% of the cap. The shape is flatter than the real one
  (real deals open at about 0.4× and balloon later), on purpose: the cap
  economy is tuned to it, and every year sits inside the real p95 of 1.19.
  It is not changed. **APY is the average per year as signed** — new money
  over the real years, the figure OTC prints, fixed for the life of the deal
  (`Contract.apy`, written by `makeContract`; save migration 4 → 5 fills
  older deals). The #310 reading, value left over real years left, charged
  the whole void-year remainder to the final real season: a 22% QB deal
  with four void years read 28.3% of the cap in its last year (Fitzgibbon,
  playtest 3), above the real 24.5% top. A restructure, void years, a trade
  or a cut leave the stored APY alone, as #310 required of the old reading.
  Ungated.
- **Trade cap accounting.** Added 2026-10-20 (#185, Matt asked for the
  real-NFL rule). Not in T/D/S/P. 2020 NFL-NFLPA CBA Article 13,
  Section 6(b)(ii): a contract assigned to another club by trade or
  waivers on or before June 1 has its unamortized signing bonus counted
  in the assigning club's Team Salary for that League Year — the same
  acceleration a release gets (text as hosted at
  https://overthecap.com/collective-bargaining-agreement/article/13/section/6;
  the hosted page was not reachable from the session that wrote this, so
  the subsection was confirmed from search excerpts of that page). The
  acquiring club assumes the contract's remaining obligations — base
  salary, later bonuses, and the guarantees on them; the signing bonus
  does not move. That half is from secondary cap explainers, not CBA
  text: PFF's salary-cap terms guide
  (https://www.pff.com/news/nfl-salary-cap-terms-tricks-to-know-ahead-of-nfl-free-agency-2021)
  and CBS "Agent's Take" trade cap analyses. `moveAsset` posts the
  uncharged bonus (void-year remainder included) on the sender and
  keeps `guaranteedYears` on the receiver's copy; `checkTrade` prices
  exactly that. Before this, the receiver's copy had `guaranteedYears`
  0, so the guaranteed base was charged to nobody, while the check
  charged it to the sender. Not modelled: the post-June 1 split (none
  anywhere in this sim), the pro-rata in-season base after a deadline
  deal, and salary retention by the trading club. Ungated published
  rule — no band.
- **Top-51 rule (offseason cap count).** Section 7, current economy.
  [CBA Article 13 §6(a)(i) and §6(b)](https://overthecap.com/collective-bargaining-agreement/article/13)
  exempts only limited base salary outside the highest 51 contracts. Count
  bonus proration and base above one minimum for undrafted rookies or two
  for other players. [Article 26 §1(a)](https://overthecap.com/collective-bargaining-agreement/article/26)
  gives active minima in thousands. Use the 2024 column in the game's
  fixed minimum units, 795/915/985/1055/1125/1210 × $1,000 for 0/1/2/3/4–6/7+
  years. Elapsed years approximate credited seasons. Rank by total hit,
  then by larger exempt base for equal hits (simulation convention).
  Legacy economies still omit the entire hit below the cutoff. The sim
  applies it from free agency through the cutdown (`offseason-fa`,
  `offseason-draft`, `offseason-final`) in `teamCap`, to every club
  including the user's (header, signing rules and the camp Start the
  Season gate). The tag window keeps its own coming-year meter. Two reads
  stay on the full count: carryover capture at the cutdown
  (`unusedCapSpace`), and a full-count check after the calendar rolls in
  `finalizeOffseason`, so no club starts the regular season over the cap.
  CPU free agency also holds back the club's own projected rookie bill at
  its cap checks (`rookieBillsByTeam`), as #293 already did for the user.
  Ungated published rule — no band.
- **Cap carryover (unused Room).** Added 2026-09-14 (Wave 3.8
  Packet 4, Matt SIGNED). Not in T/D/S/P. 2020 NFL-NFLPA CBA
  Article 13: unused Salary Cap Room from a League Year is added
  to that Club's Salary Cap in the succeeding League Year **in
  full** — there is no haircut and no expiration. `teamCap` adds
  `capCarryover` to room; `finalizeOffseason` snapshots leftover
  space before the calendar rolls and writes it after, so the new
  year's larger cap is not counted as leftover. Missing field = 0
  so year-0 generation is unchanged. Ungated published rule.
- **Rookie slot scale (per-pick APY).** Added 2026-09-05. Not in T/D/S/P.
  The 2011 CBA replaced negotiated rookie deals with a slotted wage scale.
  Over The Cap publishes the yearly chart
  (https://overthecap.com/rookie-wage-scale). 2024 shares of that year's
  $255.4M cap, used as the *shape*: pick 1 ≈ 3.864%, pick 32 ≈ 1.294%,
  pick 33 ≈ 0.854%, tail ≈ 0.312% (league minimum / cap). Each 32-pick
  band is then mean-preserving against the inherited round flats
  (`5.2 / 2.4 / 1.5 / 1.15 / 1.0 / 0.95 / 0.9 × LEAGUE_MINIMUM`) so
  league rookie spend stays in the old economy, and deviations from
  that mean are compressed (`ROOKIE_SLOT_AMPLITUDE` 0.32) so year-0
  cutdown leftover stays inside the inherited waiver-settlement band
  (`rostercap` / `waivers` wire < 120). Full OTC dollars on pick 1
  (~1.8× the old R1 flat) left the clubs that hold picks 1–16 —
  already the tightest — with more veterans cap-stuck on the wire.
  Four-year term unchanged. Pick 1 is no longer pick 32. Ungated
  published rule — not a careers composition target.
  In economy v2, new live draft contracts and priority undrafted offers
  scale with the current cap divided by the opening cap. The schedule
  uses opening dollars to choose guarantee years, scales base amounts
  and assigns rounding differences to the signing bonus. Priority
  undrafted offers remain bonus-free. This preserves the game’s opening
  price shares as a simulation assumption. It does not reproduce future
  NFL slot tables or reprice existing deals. Compare matched stress runs
  with `python3 lab/economy.py BEFORE AFTER` to trace the bank, rookie
  charges and subsequent free agency activity.
- **Compensatory draft picks (UFA net / tiers).** Added 2026-09-05. Not
  in T/D/S/P. The NFL awards extra Day-3 slots to clubs that lose more
  qualifying unrestricted free agents than they sign. Over The Cap's
  published reconstruction
  (https://overthecap.com/nfl-compensatory-picks) is the formula: APY
  tiers as a share of the cap (3rd ≥4.5%, 4th ≥3.0%, 5th ≥2.0%,
  6th ≥1.15%, 7th ≥0.66%); a signing cancels a loss of equal or worse
  tier; max four per club; order by lost-player APY. Playing-time drop
  uses last season's games (the real formula waits a year for new-club
  snaps; FA and the draft share one offseason here). Cuts, re-signs,
  and this class's rookies do not count. Assignment is deterministic —
  zero draws. Regular inventory stays 32×7 so future classes remain
  tradeable before their FA; comps are awarded onto `pickOwners` when
  the draft is built. Ungated published rule. Do not chase
  `careers.r1QbSharePct` or survival MAE against the extra Day-3 names.
- **This-week play-calling (call sheet / Play-the-Game).** Added 2026-09-02.
  Not in T/D/S/P. The GM override uses the same units as coach `passBias`
  (−1 run … +1 pass) and `aggression` (0–100) already in `simulateGame`.
  It is a player control, not a measured league rate. No new mix target
  and no formation tree — the play loop has down / toGo / yardLine /
  passBias / aggression and a victory kneel, nothing else. Public
  personnel, package, coverage, blitz, and alignment rates are
  collected in §4.1. The tree is still unbuilt. Ungated.
- **Holdouts sit from year 0.** Added 2026-09-14 (Wave 3.8 Packet 3,
  Matt SIGNED). The year-0 `history.length === 0` carve-out in
  `isHoldoutInactive` is removed. Holdouts are gameday inactive in the
  opening season the same as later seasons. Frequency remains untraced
  — this file has no holdout / trade-request block in T/D/S/P — so this
  is a mechanism note, not a rate. Single-seed `statcheck` rows that
  moved out of band are listed in HANDOFF as findings for the next
  panel — the lead re-locks from that panel (Aug 6 rule: single-seed
  reads carry no information beyond the lock). Do not edit
  `baselines.json` here.
- **Contract ceilings (QB / EDGE / WR APY as a share of the cap).**
  Added 2026-09-14 (Wave 3.8 Packet 6, Matt SIGNED #2 + #3). Not in
  T/D/S/P. Written here **before** the two constants moved. Over The
  Cap publishes the yearly cap and the positional APY / cap-hit
  tables that this packet is fitted to:

  - Cap history: https://overthecap.com/salary-cap
    (2024 **$255.4M**, 2025 **$279.2M** — the 2025 figure matches the
    NFL / NFLPA number Pelissero reported).
  - QB APY: https://overthecap.com/position/quarterback and
    https://overthecap.com/contracts
  - QB 2025 cap hits: https://overthecap.com/position/quarterback/2025
  - EDGE / WR APY: https://overthecap.com/position/edge-rusher and
    https://overthecap.com/position/wide-receiver
    (player pages: Garrett `/player/myles-garrett/5585`, Bosa
    `/player/nick-bosa/7793`, Jefferson `/player/justin-jefferson/8762`,
    Lamb `/player/ceedee-lamb/8757`).

  **Top-five QB APY ≈ 20% of the cap.** 2025-market APYs against the
  2025 cap, taking the five highest deals that are not the Mahomes
  $64.0M renegotiation (22.9% — the current outlier, not the typical
  ceiling):

  | player | APY | / $279.2M |
  |---|---:|---:|
  | Dak Prescott | $60.0M | 21.49% |
  | Joe Burrow | $55.0M | 19.70% |
  | Josh Allen | $55.0M | 19.70% |
  | Jordan Love | $55.0M | 19.70% |
  | Trevor Lawrence | $55.0M | 19.70% |
  | **mean** | **$56.0M** | **20.06%** |

  That is the number `marketApy` saturates toward for a quarterback
  (0.26 → **0.21**). A 99 OVR peak-age QB was already through the
  knee; the old 26% asymptote was above every real book.

  **Record single-season hit ≈ 25%.** OTC's 2025 QB cap-hit table
  opens Dak $50,518,430 / $279.2M = **18.09%**, Stafford
  $47,466,666 = 17.00%, Burrow $45,999,784 = 16.48%. The modern
  peak is Dak 2024 on the $255.4M cap (high-20s of millions →
  ~23%). Earlier megadeals on smaller caps reach **≈25%**. That is
  why `MAX_CONTRACT_SHARE` moves 0.25 → **0.22**: the hard
  negotiation backstop sits under the record hit, so a back-loaded
  year of a max deal does not open the book at the record. User-path
  tag tenders are **not** subject to this share (a QB tag may exceed
  20%; see the franchise-tag block above). **CPU clubs (Wave 4.0
  Packet 2, Matt SIGNED) do not tag above this share** — same
  ceiling that already governs every other CPU contract. The largest
  real exclusive tender is Prescott 2021 at 20.7% of the cap
  (`$37.7M` / `$182.5M`); no club tags above the market ceiling.

  **EDGE / WR real ≈ 12–13%.** Same 2025 cap. Garrett $40.0M =
  14.32% (the current EDGE outlier); Bosa $34.0M = 12.18%.
  Jefferson $35.0M = 12.54%; Lamb $34.0M = 12.18%. Typical
  positional ceiling is 12–13%, not the old sim ~16% / ~14%.
  Positional scaling below the QB ceiling is unchanged
  (`0.21 × (posMult / 3.4)^0.7`): EDGE lands **12.9%**, WR
  **11.3%**. WR sits a point under the real cluster because
  `POSITION_VALUE` is not this packet.

  **Claude Finding 2.** Cap busts (`topCap%` > 28) were the tag
  escalator (120% / 144%) firing on APYs that had already
  saturated at 26%. A max QB's first tag should now land
  ≈21–22% (top-five average) and the second ≈26%; a third-tag
  28%+ bust is the backstop, not the expected path. Wave 4.0
  Packet 2 (Matt SIGNED) stops the CPU from applying those
  above-ceiling tenders; the escalators themselves stay
  published and the user path is unchanged.

  **`drift.topCapPctMean`.** Mean of each season's highest cap
  hit (one player, league-wide — the same `topCap%` column the
  harness already prints). OTC's seasonal maxima in the 2020s
  sit at **≈18–20%** of that year's cap (2025 Dak 18.09% is the
  current reading). Additive emit; `nfl` note 18–20. First band
  proposed from the Wave 4.0 post-#97/#98 panel @ `6e3b7bf`
  (2026-09-16 Studio, 5-seed mean **20.28**): target **20.3**,
  tol **3** (17.3–23.3). **Matt SIGNED 2026-09-19** — locked in
  `baselines.json` (Lead docs packet). `capBustSeasons` stays
  28% / `max: 0` as the backstop.

- **Hall of Fame class size and wait.** Added 2026-09-15 (Wave 3.9
  Packet 3). The player cap, the league bar, and the specialist ballot
  were signed 2026-11-10 (`docs/playtest-1029-hall-of-fame.md`). Not in
  T/D/S/P. Ungated. No `baselines.json` row.

  The published Pro Football Hall of Fame rule is a **five-season wait
  after retirement**
  ([Pro Football Hall of Fame selection process](https://www.profootballhof.com/hall-of-famers/selection-process/),
  same wait restated on
  [Wikipedia: List of Pro Football Hall of Fame inductees](https://en.wikipedia.org/wiki/List_of_Pro_Football_Hall_of_Fame_inductees)).
  The sim keeps that wait. Star and elite labels stay the `outcomes.ts`
  overall-rating ranks. Those ranks were not moved.

  The 2026-09-15 bullet folded two series into one band. They are not
  the same number.

  **Modern-era players.** Modern-era classes sat at the **maximum of 5**
  for 17 consecutive years. Over the forty years before that run, the
  modern-era average was **4.1**. The Class of 2025 elected **4**
  modern-era players (Eric Allen, Jared Allen, Antonio Gates, Sterling
  Sharpe). Source:
  [The Athletic, 2025-02-06](https://www.nytimes.com/athletic/6111416/2025/02/06/nfl-hall-of-fame-rules-class-of-2025/).

  **Full ceremony.** Total enshrinement, counting seniors, coaches, and
  contributors, has averaged **about 7.8 per year since 2015**, excluding
  the 20-member 2020 Centennial class (same Athletic article). The sim
  has no seniors, no coaches, and no contributors. That 7.8 is not a
  players-only class size.

  The sim inducts players only, one class per year. `HOF_CLASS_MAX` is
  **5**. A class may be smaller, including empty. The cap is not a quota
  to fill. `careers.hofInducteesPerClass` stays report-only. It averages
  only seasons that inducted someone, so a mean inside the old 5–8 band
  was not evidence the class was healthy.

  **League bar, players other than kickers and punters.** Signed
  2026-11-10. Either `eliteSeasons >= 3` (`HOF_ELITE_BAR`) or
  `starSeasons >= 8` and `eliteSeasons >= 1` (`HOF_STAR_BAR`, and the
  inline 1 named `HOF_STAR_PATH_ELITE` in code because the note did not
  name it). A championship as a starter stays in the score and the
  tie-break. It is not a way in by itself.

  **Kickers and punters.** Not on the ordinary ballot. The
  Pro-Football-Reference player table fetched for the 2026-11-10 note
  (323 player rows, Class of 2024 at the top of that scrape):

  | Player | Tag on that table | Class |
  |---|---|---|
  | Jan Stenerud | K | 1991 |
  | Ray Guy | P | 2014 |
  | Morten Andersen | K | 2017 |
  | George Blanda | QB | 1981 |
  | Lou Groza | T | 1974 |

  Three of 323 are tagged K or P. Blanda and Groza kicked and played
  another position, and the table tags the other position. Sporting
  News and Yahoo, August 2026, report Adam Vinatieri as a Class of 2026
  placekicker and still name Guy as the only punter. Exclusive
  specialists are three placekickers and one punter across the Canton
  era, on the order of **one every 15 to 20 classes**.

  The sim rule, Hall only: a kicker or punter needs `eliteSeasons >= 8`
  (`HOF_SPECIALIST_ELITE_BAR`; the note writes 8 and does not name it)
  and eight seasons with one club (`LONGEVITY_SEASONS`). At most one
  specialist in a class (`HOF_SPECIALIST_CLASS_MAX`), and that seat is
  inside the five. They are on the same score sort as the ordinary
  ballot. A specialist who ranks outside the five waits. A second
  specialist in the same class is skipped, and the next player who
  already cleared a ballot can take the open seat. The ordinary star,
  elite, and ring counts do not qualify a kicker or a punter. The
  franchise ring is a different list and was not tightened.

- **Kicker and punter APY.** Added 2026-10-12. Not in T/D/S/P.
  Written here before any specialist constant moves. `marketApy` still
  prices K and P on the shared curve. The shares at the bottom of this
  note are the trace for a cap that is unsigned. Over The Cap's
  position books, read 2026-10-12, and the 2026 salary cap:

  - Cap: the NFL announced **$301.2M** for 2026 on 2026-02-27, up from
    2025 **$279.2M** and 2024 **$255.4M**
    (https://www.nfl.com/news/nfl-announces-2026-salary-cap-set-at-301-2-million-per-team).
    Over The Cap restates the same figure
    (https://overthecap.com/nfl-salary-cap-set-at-301-2-million).
  - Kickers: https://overthecap.com/position/kicker
  - Punters: https://overthecap.com/position/punter and the history
    page https://overthecap.com/contract-history/punter

  The books are the 2026 league year. Deals on the pages run out to
  2027–2031 free agency. Every share below divides by **$301.2M**.

  **Top.** Highest average-per-year on each page.

  | player | pos | APY | / $301.2M |
  |---|---|---:|---:|
  | Chris Boswell | K | $7,000,000 | 2.324% |
  | Brandon Aubrey | K | $7,000,000 | 2.324% |
  | Ka'imi Fairbairn | K | $6,640,000 | 2.204% |
  | Harrison Butker | K | $6,400,000 | 2.125% |
  | Jake Elliott | K | $5,666,667 | 1.881% |
  | Jordan Stout | P | $4,100,000 | 1.361% |
  | Michael Dickson | P | $4,050,000 | 1.345% |
  | Logan Cooke | P | $4,000,000 | 1.328% |
  | A.J. Cole | P | $3,950,000 | 1.311% |
  | Braden Mann | P | $3,500,000 | 1.162% |

  Kicker top is **$7.0M (2.324%)**. Punter top is **$4.1M (1.361%)**.
  The history page dates Dickson $4.05M, Cooke $4.00M, and Cole $3.95M
  to 2025, and Stout $4.1M to 2026. The punter top moved about $50k
  between those two books. A "$3–4M top for K/P" describes the punter
  book and the lower veteran kickers. The kicker book tops at $7.0M.

  **Median.** Average of the 16th and 17th APY among the 32 highest
  figures on each OTC page. This is a snapshot of that page. It is a
  ranked list of contracts, and a club can have two of the position
  on it, so the 32nd name is not a confirmed starter census. The
  bottom half of each page is rookie-scale and prove-it money near
  $1.0–1.2M, plus a few practice-squad rows under $0.5M that the top
  32 already exclude.

  Spotrac's 2026 kicker ranking
  (https://www.spotrac.com/nfl/rankings/player/_/year/2026/position/k/sort/contract_average)
  agrees on Aubrey and Boswell at $7.0M and on the order through
  Cairo Santos. Below that tier the two sites list different players
  at different APYs. The median is the OTC snapshot only.

  | | 16th | 17th | median | / $301.2M |
  |---|---|---|---:|---:|
  | K | Chad Ryland $1,850,000 | Matt Gay $1,600,000 | **$1,725,000** | 0.573% |
  | P | Corey Bojorquez $2,000,000 | Blake Gillikin $1,905,000 | **$1,952,500** | 0.648% |

  Ordered APY, highest first, the 32 that enter the median and the
  mean. Kickers: 7000000, 7000000, 6640000, 6400000, 5666667,
  5501000, 5500000, 5366667, 5275000, 4500000, 4250000, 4100000,
  3900000, 3375000, 2000000, 1850000, 1600000, 1487500, 1402500,
  1300000, 1255000, 1146633, 1114121, 1111193, 1075000, 1047655,
  1041667, 1039597, 1034167, 1005000, 1005000, 993333. Sum
  $96,982,700. Mean **$3,030,709** (1.006%). Punters: 4100000,
  4050000, 4000000, 3950000, 3500000, 3500000, 3500000, 3491250,
  3200000, 3100000, 3037500, 3000000, 3000000, 2500000, 2350000,
  2000000, 1905000, 1875000, 1487500, 1300000, 1300000, 1215000,
  1191975, 1155712, 1128043, 1093570, 1075000, 1062500, 1038333,
  1017500, 1004614, 987000. Sum $72,115,497. Mean **$2,253,609**
  (0.748%). The mean sits above the median because the top of each
  book is a veteran extension and the bottom half is near the rookie
  scale.

  **Typical** means the veteran-extension cluster: the deals above the
  cliff where the page drops from multi-year starter money into the
  rookie and prove-it band. The cliff is a judgment about that gap.
  The names on either side of it are listed so the cut can be redone.

  Kickers: 14 deals at or above Tyler Bass **$3,375,000**. The next
  name is Joey Slye at $2,000,000. Median of those 14 is the average
  of Evan McPherson $5,500,000 and Wil Lutz $5,366,667:
  **$5,433,333.50** (1.804%). Mean of the 14 is **$5,319,595**.

  Punters: 14 deals at or above Tommy Townsend **$2,500,000**. The
  next names are J.K. Scott at $2,350,000 and Corey Bojorquez at
  $2,000,000. Median of those 14 is the average of Ryan Wright
  $3,500,000 and Jack Fox $3,491,250: **$3,495,625** (1.161%). Mean
  of the 14 is **$3,423,482**. Widening the cut to every punter at or
  above $2,000,000 (16 deals) moves the median to **$3,345,625**.
  That wider cut is a sensitivity. The ceiling below uses the
  14-deal median as "typical" and the single top deal as the cap.

  One starter of each, same definitions, against $301.2M:

  | pair | APY | share |
  |---|---:|---:|
  | median K + median P | $3,677,500 | 1.221% |
  | typical K + typical P | $8,928,958.50 | 2.964% |
  | top K + top P | $11,100,000 | 3.685% |

  **Signed ceiling.** Same method as the QB block above: the top of
  the book as a share of that year's cap, applied to whatever cap the
  save is on. **Matt SIGNED 2026-10-12**, built inside `marketApy`
  for K and P only. Under the line the raw curve is unchanged.
  `POSITION_VALUE` is unchanged.

  - K: `7_000_000 / 301_200_000` = **0.02324037** (2.324%)
  - P: `4_100_000 / 301_200_000` = **0.01361222** (1.361%)

  The specialist asymptote `marketApy` used before this sign was the
  quarterback formula `0.21 * (POSITION_VALUE / 3.4)^0.7`: **4.276%**
  for a kicker and **3.839%** for a punter. On the 2026 cap that is
  about $12.88M and $11.56M. Both sit above every deal on these
  pages. HANDOFF, 2026-10-12, records the path that printed a $6.91M
  punter ask. No baseline in this note.

- **Onside kick spot and legal recovery.** Added 2026-11-27. The
  citation kicking-game Stage 2 was blocked on
  (`docs/decisions-kicking-game-2026-11-19.md`, lines B2 and B3).
  Not a rate. The attempt rates stay in §5.14. Ungated. No baseline.

  **2021–23, the signed era.** A free kick, onside included, is one
  kick. The 2023 book does not name an onside kick and does not
  require a declaration. Read from the 2023 Official Playing Rules
  of the National Football League (copyright © 2023, National
  Football League; Roger Goodell, Commissioner),
  <https://nyc3.digitaloceanspaces.com/sportsarchive-documents/prod/653cbada531b8/2023-rulebook_final.pdf>.
  An NFL-hosted copy of that edition was not found in this session.
  The PDF's own title page is what was read.

  - Rule 6, Section 1, Article 1. The kick is made from any point on
    the kicking team's restraining line, between the inbounds lines.
  - Article 2. That line is the kicking team's 35-yard line on a
    kickoff, and its 20-yard line on a safety kick, unless a distance
    penalty moves it. The receiving team's restraining line is the
    yard line 10 yards in advance of the kicking team's line.
  - "In advance" is nearer the goal the receiving team is defending
    (the same book's definition of forward, beyond, or in advance).
    The 2025 book, cited below, numbers that definition Rule 3,
    Section 12, Article 2, and names a yard line by the yards from
    that team's goal (Rule 3, Section 11, Article 9: 19 yards from
    Team A's goal is A's 19). Read with those two sentences, 10 yards
    in advance of the kicking team's 35 is the kicking team's 45.
    The 2023 book contains the same two sentences, including the
    A's-19 / B's-49 example. The 45 is that reading. It is not a
    separate number printed in Rule 6.
  - Article 4(c). The kicking team may legally touch, catch, or
    recover the ball only if it first touches a receiving-team
    player, or if it reaches or crosses the receiving team's
    restraining line.
  - Article 4(d)(1). A catch or recovery by the kicking team is dead.
    A legal one belongs to the kicking team at the dead-ball spot.
    The kicking team does not advance it.
  - Article 4(a). If the receiving team catches or recovers the ball,
    it may advance.
  - Article 4(e). If the ball comes to rest and no player tries to
    possess it, it is dead and belongs to the receiving team there.
  - Section 2, Article 4, Item 1. Touching, catching, or recovering
    before the ball reaches the receiving team's restraining line,
    unless a receiving-team player has already touched it, is illegal
    touching. The penalty is a loss of five yards, or the receiving
    team takes possession at the spot of the illegal touch.
  - Article 5. A free kick downed in the end zone, out of bounds
    behind the receiving team's goal line, striking the goal, or
    touching the ground in the end zone before the receiving team
    touches it, is a touchback. The dead-ball spot is the 25.

  **2024 dynamic kickoff.** A 2024 Official Playing Rules PDF was not
  retrieved. What was read is NFL.com, "2024 NFL Season: Explaining
  rules for new dynamic kickoff",
  <https://www.nfl.com/news/2024-nfl-season-explaining-rules-for-new-dynamic-kickoff>,
  and "NFL owners pass new hybrid kickoff rule at Annual League
  Meeting",
  <https://www.nfl.com/news/nfl-owners-pass-new-kickoff-rule-at-annual-league-meeting>.
  The operations.nfl.com URL named in §5.14
  (<https://operations.nfl.com/updates/football-ops/new-nfl-kickoff-rule/>)
  returned 404 and was not read.

  - The ball is still kicked from the 35. The other 10 kicking-team
    players line up with one foot on the receiving team's 40. The
    receiving team's setup zone is the five yards between its 35 and
    its 30. The landing zone runs from the receiving team's goal line
    to its 20. The owners-meeting report says this rule was for 2024
    only, subject to renewal in 2025.
  - Onside kicks: only in the fourth quarter, only when trailing, and
    only after declaring the kick to the officials. The explainer's
    next sentence is "There are no changes to the rules concerning
    onside kicks." That sentence is what leaves the 2023 10-yard
    recovery in place. The page does not restate the 10-yard line,
    the 45, or a rule/section/article.
  - Touchbacks on that page, which are not the onside kick: a kick
    that hits the landing zone and is then downed in the end zone is
    spotted at the 20; a kick into the end zone that is downed there,
    or that goes out the back, is spotted at the 30; a kick short of
    the landing zone, or out of bounds, is spotted at the 40.
  - A limit of two onside kicks a game is not on either page. It is
    not used below. Not sourced.

  **2025, the form made permanent.** 2025 Official Playing Rules,
  <https://static.www.nfl.com/image/upload/fl_attachment/league/tautmcaqh6x5stgtl2yl.pdf>.
  The front matter says Rule 6 makes permanent the kickoff form used
  in 2024, and that 6-1-6 changes the kicking team's alignment on an
  onside kick and lets a trailing team declare one at any time.

  - Rule 3, Section 17, Article 5, Item 3. An onside kick is a free
    kick the kicking team tries to recover legally, from its
    restraining line out to the far edge of the onside setup zone.
  - Rule 6, Section 1, Article 1(c). It is the trailing team that
    puts the ball in play, and it must declare that form to the
    officials.
  - Article 6. At any time during the game, a trailing team may
    declare an onside kick by telling the Referee before the play
    clock starts. That clock is the 25-second clock that starts after
    the Back Judge hands the kicker the ball. The Referee tells the
    receiving team before starting it.
  - Article 6(b). The kicking team's restraining line is its 35, or
    its 20 after a safety, unless a distance penalty moves it.
  - Article 6(g). The receiving team's restraining line is 10 yards
    in advance of that line. From an unmoved 35, that is the kicking
    team's 45, by the yard-line definition above.
  - Article 6(e). Legal touching, catching, or recovery by the
    kicking team requires that the ball first touch a receiving-team
    player, or that it reach or cross the receiving team's
    restraining line.
  - Article 6(f). A kicking-team catch or recovery is dead. A legal
    one belongs to the kicking team at the dead-ball spot.
  - Article 6(i). A receiving-team catch or recovery may be advanced.
  - Article 6(h). Until the kick, every receiving-team player is
    inbounds and behind his restraining line, and at least eight but
    no more than nine stand between that line and a spot 15 yards
    behind it. That strip is the onside kick setup zone.
  - Article 6(j). A ball that comes to rest, with nobody trying to
    possess it, is dead and belongs to the receiving team there.
  - Article 6(k), and the penalty under it. An onside kick that goes
    untouched past the setup zone is dead, belongs to the receiving
    team, and costs 15 yards from the kicking team's restraining line.
  - Section 2, Article 5, Item 1. The same illegal-touch rule as
    2023: five yards, or the receiving team takes the ball at the
    spot of the touch.
  - Article 2 is the ordinary kickoff, not the onside kick. The
    kicker's line is the 35 (the 20 after a safety). The other ten
    players line up on the receiving team's 40. The receiving team's
    restraining line is its own 35. Its setup zone is the five yards
    back to its 30. The landing zone is from its 20 to its goal line.
  - Article 5 of the 2025 book does not use the 2024 page's 30. A
    kick that has touched the ground or a player in the landing zone,
    and is then downed in the end zone by the receiving team or goes
    out of bounds behind the goal line, is dead at the 20. A kick that
    has not first touched the landing zone, and goes out of bounds
    behind the goal line, strikes the goal, or lands at or beyond the
    goal line and is downed in the end zone by the receiving team, is
    dead at the 35. A kick short of the landing zone
    is a different penalty (Section 2, Article 4): the receiving team
    may take the ball 25 yards from the spot of the kick, at the
    out-of-bounds spot, or at the short spot if that is less than 25
    yards. The book does not print "the 40" for that penalty.

  **2026 change table. The articles were not read.**
  <https://operations.nfl.com/rules-officiating/2026-nfl-rulebook>
  is a contents page plus a change table. It describes 6-1-6 as
  "Permits the kicking team to declare an onside kick at any time
  during the game." That sentence does not mention trailing. It
  describes 6-1-3 as modifying the receiving team's alignment in the
  setup zone, and 6-1-5 as modifying the dead-ball spot after a
  touchback when the kickoff is from the 50. The 2026 text of those
  articles is not on the page. The 35, the 10-yard line, the setup
  zone, and the 2025 touchback spots are not re-confirmed for 2026.
  Not sourced past those three sentences.

- **Blocked punt: the charge, the yards, the recovery, the safety.**
  Added 2026-11-27. The citation line B4 was blocked on. Not a rate.
  The 42 / 8,587 count stays in §5.14. Ungated. No baseline.

  **Whether it counts as a punt, and the punter's yards.** NFL Guide
  for Statisticians, copyright © 2025, National Football League, last
  modified 2025,
  <https://www.nflgsis.com/gsis/documentation/stadiumguides/guide_for_statisticians.pdf>.
  The Punts section, the Blocked Kicks section, and the punting
  qualification line.

  - A blocked punt is scored only when the punted ball does not go
    beyond the line of scrimmage. A deflected punt that travels beyond
    the line, in the air or on the ground, is not a blocked punt.
  - It is charged as a punt to the team, and not to the individual
    punter. The qualification line repeats it: blocked punts are not
    charged to the individual punter.
  - A player is not charged with a punt unless he actually punts the
    ball. If the snap is good and he is tackled before he punts, or
    while he is running, the play is a rush. A fake is a rush, a pass,
    or a sack.
  - The original blocked punt is still recorded after whatever
    follows, except a second kick by the kicking team. If they
    recover and kick again, only the final kick is counted.
  - On the team report, punts equal punt returns plus fair catches
    plus punts out of bounds plus punt touchbacks plus punts downed
    plus punts blocked. The block is its own term in that sum.
  - The guide's fumble definitions, which were read, do not mention a
    blocked punt. The guide does not use the word turnover for this
    play. The sourced claim is the one above: it is a team punt.
  - **The punter's yards are not stated, because he is not charged.**
    Punts in general are measured from the line of scrimmage to where
    the impetus ends, or the ball goes out of bounds, or it is downed.
    No example applies that sentence to a blocked punt. The guide
    prints no length for one: not zero, not the distance back to the
    recovery, not a negative. Do not invent one.
  - If the kicking team recovers behind the line and runs, that
    advance is miscellaneous yardage. A first down or a touchdown on
    the run is credited as a first down rushing, and the yards stay
    miscellaneous. A forward pass after the recovery is a pass. Being
    tackled behind the line after the recovery is not "yards lost
    attempting to pass."
  - A defensive player's advance of a blocked punt is not a punt
    return. It is miscellaneous yards.

  **Recovery behind the line, and beyond it.** 2025 Official Playing
  Rules, the same PDF as the onside row, Rule 9. The 2023 book, the
  same PDF as the onside row, was checked on two of these sentences
  and they match: a scrimmage kick that touches the kickers' goal
  post is a safety (Rule 9, Section 4, Article 3), and the receivers
  may advance any kick they catch or recover (Rule 9, Section 3,
  Article 3). The rest of this geometry is from the 2025 articles,
  which were read through.

  - Section 1, Article 1. A punt is from on or behind the line of
    scrimmage. The kick is beyond the line only when the kicker's
    entire body and the ball are beyond the line at the kick.
  - Section 2, Article 1. Touching behind the line by a kicking-team
    player is legal, including after the ball has crossed the line
    and come back.
  - Section 2, Article 2, Note 2. A receiving-team player who is
    touched by the kick in the immediate vicinity of the line, while
    trying to block it, is deemed not to have touched it.
  - Section 3, Article 1. The kicking team may advance a catch or
    recovery behind the line, including one that crossed and came
    back. If the ball came back untouched by the receiving team
    beyond the line, the same series continues, unless the advance
    reaches the line to gain. If the receiving team had touched it
    beyond the line, the kicking team's recovery is a new series.
  - Section 3, Article 3. The receiving team may advance any kick it
    catches or recovers. That includes a recovery behind the line.
  - Section 3, Article 2. A kicking-team catch or recovery beyond the
    line is dead at the spot. It is a new series for the kickers only
    if the receiving team has touched the ball beyond the line.
    Otherwise the receivers get the ball there, first and 10.
    Touching by the receiving team behind the line does not make a
    recovery beyond the line legal.
  - Section 3, Article 4, and Section 4, Article 4. A ball recovered
    by both teams at once, or lying in the field with nobody trying
    to recover it, or going out of bounds between the goal lines,
    belongs to the receiving team at the dead-ball spot.

  **When it is a safety.** The same 2025 rulebook, plus the Safeties
  section of the Guide for Statisticians.

  - Rule 3, Section 16. The impetus of a kick belongs to the team that
    kicked it, unless an opponent muffs a ball that is at rest or
    nearly at rest, bats a kicked or fumbled ball, bats a grounded
    backward pass, or illegally kicks the ball. Blocking the kick is
    not on that list.
  - Rule 3, Section 28, and Rule 11, Section 5, Article 1(b). It is a
    safety when a team's impetus sends the ball behind its own goal
    line, and the ball is dead in the end zone in that team's
    possession, or out of bounds behind the goal line.
  - Rule 9, Section 4, Article 3. A scrimmage kick that touches the
    kickers' goal post, upright, or crossbar is dead, and it is a
    safety.
  - Rule 9, Section 5, Article 1, Exception 1. A foul by the offense
    in its own end zone is a safety if the defense chooses to enforce
    the penalty there.
  - Rule 11, Section 2, Article 1(d). A player who is legally inbounds
    and secures a loose ball on, above, or behind the opponent's goal
    line scores a touchdown. A receiving-team recovery in the kicking
    team's end zone is that case. It is not a safety. The safety
    requires the ball dead in the kicking team's possession, or out
    of bounds from the kicking team's impetus.
  - The guide credits a safety to the player who downs an opponent
    behind that opponent's goal line, who causes him to step out of
    bounds there, or who blocks a kick and the ball goes out of the
    end zone. Its Example I is a punt blocked at the offense's 4, the
    punter recovering in the end zone, and a cornerback downing him
    there. The safety is credited to the cornerback. The example is
    the guide's own illustration. It is not a measured rate.
  - **Not sourced.** A length for the team punt on a block. A length
    for the punter. A sentence that calls the play a turnover. The
    2009 GSIS event manual
    (<https://www.nflgsis.com/gsis/Documentation/StadiumGuides/Events_And_Attributes.pdf>,
    last modified 4/22/2009) was not used. It is sixteen years older
    than the guide above.

### 4.1 Personnel, package, coverage, blitz, alignment — quoted 2026-11-28, not a lock

Added 2026-11-28. Not in T/D/S/P. Not recomputed in this session.
Every rate below is quoted from the named page, with that page's
season and whatever sample it prints. A figure the pages do not give
is marked **not sourced**. Nothing here is a `baselines.json` row.
Nothing is signed. The formation / personnel / coverage / blitz tree
is still unbuilt.

Charting houses do not share a denominator. Two rates are the same
claim only when the pages say so. Where they do not, both numbers
stand and the gap is left open.

#### Offensive personnel

PFF, Nic Bodiford, 2026-05-27, "NFL Personnel Trends"
(<https://www.pff.com/news/fantasy-football-nfl-personnel-trends-how-heavier-groupings-are-shrinking-the-fantasy-flex-pool>).
League-wide averages, 2023–2025. He prints rates for every grouping
except 13, which he prints as totals. The play count is not printed.
The unit of the 13 column is not named past "totals".

| grouping | 2023 | 2024 | 2025 |
|---|---:|---:|---:|
| 11 (1 RB, 1 TE, 3 WR) | 63.36% | 62.30% | 58.11% |
| 12 (1 RB, 2 TE, 2 WR) | 20.43% | 23.01% | 24.26% |
| 21 (2 RB, 1 TE, 2 WR) | 7.55% | 6.41% | 6.85% |
| 22 (2 RB, 2 TE, 1 WR) | 2.00% | 2.31% | 3.00% |
| 13 (totals, not a rate) | 46.13 | 44.63 | 65.06 |

The four rate rows sum to 93.34 / 94.03 / 92.22. The page does not
name the remainder.

**Not sourced.** 10 personnel (1 RB, 0 TE, 4 WR) as its own share.
Personnel share by down and distance. 21 and 22 inside the red zone.
A 13-personnel *rate* on the PFF page (the cells above are totals).

Red zone, 2025 only, from Fantasy Points Data Suite as printed by
Corbin Young, 2026-07-26
(<https://corbinyoung.substack.com/p/11-12-and-13-personnel-usage-in-the>).
"Last season" in that July 2026 note is 2025. Play count not printed.

| grouping | red zone | outside the red zone |
|---|---:|---:|
| 11 | 51.7% | not printed |
| 12 | 21.3% | 22.5% |
| 13 | 6.7% | 5.1% |

PFF's 2025 all-play 12-personnel rate is 24.26%. Fantasy Points prints
22.5% outside the red zone and 21.3% inside it. Those are different
houses and different play sets. Left as a conflict.

Width of the formation, which is not the same code as 11 or 12.
Sharp Football, Rich Hribar, 2026-07-13, "NFL Offensive Trends"
(<https://www.sharpfootballanalysis.com/fantasy/nfl-offensive-trends-fantasy-football/>).
The page prints the table back to 2016. The 2021–2025 rows:

| year | under center | 3+ WR | 2+ TE | 6+ OL |
|---|---:|---:|---:|---:|
| 2021 | 34.6% | 62.3% | 28.8% | 3.9% |
| 2022 | 33.0% | 62.9% | 27.8% | 3.1% |
| 2023 | 28.7% | 64.8% | 27.0% | 2.6% |
| 2024 | 30.3% | 62.6% | 30.2% | 2.9% |
| 2025 | 34.8% | 57.9% | 33.4% | 5.3% |

Play count not printed. 3+ WR includes 11 and 10 and any other
three-wide set. 2+ TE includes 12, 13, 22, and any other two-tight set.

The same site's personnel page, Sharp Football Staff, 2026-11-24
(<https://www.sharpfootballanalysis.com/stats-nfl/nfl-offensive-personnel/>),
prints a rounded 2+ TE series: 2021 28%, 2022 27%, 2023 26%, 2024 30%,
2025 33%. Hribar's 2022 and 2023 cells are 27.8% and 27.0%. About a
point apart, same site, filter not stated on the rounded page. The
2026 figure on that page is 35% "through three games". That is a
partial season, not a full-season rate.

2025 is the year the two 11-vs-3+WR series cross. PFF 11 personnel is
58.11%. Hribar 3+ WR is 57.9%. If both counted the same plays, 11
would sit inside 3+ WR. In 2023 and 2024 it does (63.36 vs 64.8,
62.30 vs 62.6). In 2025 it does not. Left as a conflict.

#### Defensive package

Both public series are by defensive-back count. PFF says base is four
defensive backs, nickel five, dime six. Neither page splits base into
a 4-3 front and a 3-4 front.

**Not sourced.** The 4-3 / 3-4 front share. The package mix on
3rd-and-long.

PFF, Nic Bodiford, 2026-06-08
(<https://www.pff.com/news/fantasy-football-tracking-base-nickel-and-dime-trends-to-exploit-2026-fantasy-matchups>).
League averages, 2023–2025. Play count not printed.

| package | 2023 | 2024 | 2025 |
|---|---:|---:|---:|
| base (4 DB) | 21.22% | 23.29% | 29.64% |
| nickel (5 DB) | 67.16% | 65.21% | 59.04% |
| dime (6 DB) | 9.87% | 9.88% | 9.36% |

The three rows sum to 98.25 / 98.38 / 98.04. The page does not name
the remainder.

Sharp, same Hribar article, nickel and dime only, which match the PFF
nickel and dime cells within 0.2 points for 2023–2025. He also prints
2021 and 2022, which the PFF article does not.

| year | nickel | dime |
|---|---:|---:|
| 2021 | 60.8% | 13.4% |
| 2022 | 63.3% | 10.4% |
| 2023 | 67.2% | 9.8% |
| 2024 | 65.1% | 9.8% |
| 2025 | 59.1% | 9.3% |

The closest sourced situational split is not 3rd-and-long. It is how
often the defense has five or more defensive backs against a heavy
offensive look. Same Hribar article, "Rates of Snaps With 5+ DBs on
the Field vs. Multiple TE Looks":

| year | vs 2+ TE | vs 3 TE |
|---|---:|---:|
| 2021 | 40.5% | 43.6% |
| 2022 | 37.9% | 41.2% |
| 2023 | 44.3% | 48.7% |
| 2024 | 40.0% | 44.0% |
| 2025 | 32.2% | 36.0% |

#### Coverage shell

2024 league shares, Fantasy Points Data Suite, as printed by Doug Orth,
FF Today, 2025-07-15
(<https://www.fftoday.com/articles/orth/25_zone.html>).
"All information courtesy of Fantasy Points Data Suite." He gives the
league shares and a 32-team table. The league play count is not
printed. His team examples are shares of dropbacks. The league
headings are the same shells and do not restate the denominator.

| shell | 2024 |
|---|---:|
| Cover 0 | 3.7% |
| Cover 1 | 22.2% |
| Cover 2 zone | 15.2% |
| Cover 2 man | 1.9% |
| Cover 3 | 29.9% |
| Cover 4 | 14.2% |
| Cover 6 | 8.0% |

Those seven cells sum to 95.1. The page does not name the other 4.9
points. His "zone defense accounts for roughly 75 percent nowadays"
is not a season and is not entered as a rate.

PFF snap counts, not rates. Bradley Locker, 2025-05-28
(<https://www.pff.com/news/nfl-schematic-lessons-learned-2024-nfl-season>).
2024: 10,905 Cover 3 snaps, the fewest since 2020, frequency down in
each of the prior two years. 7,740 Cover 1 snaps, the most since 2021.
24 teams ran Cover 3 on at least 25% of snaps, and 25 teams used it
more than any other shell. Nine teams ran Cover 1 on at least 25% of
snaps. The page does not print a league share, and these two counts
are not divided into one here.

Sharp, same Hribar article, 2025 prose only. Quarters (Cover 4) 14.4%,
"the highest recorded in our sample seasons." Cover 1 17.4%, "the
lowest in the sample seasons." He does not print the earlier years of
either series, and he does not print Cover 0, Cover 2, Cover 3, or
Cover 6. Fantasy Points' 2024 Cover 1 is 22.2% and its Cover 4 is
14.2%. Different season. Not averaged.

TruMedia, as printed by Jared Dubin, CBS Sports, 2024-09-19
(<https://www.cbssports.com/nfl/news/whats-really-behind-the-nfls-offensive-struggles-through-two-weeks-and-how-they-can-be-fixed/>).
The article's frame is the first two weeks of 2024, so the 2024 row
is that partial season. The 2019–2023 rows are printed as seasons.
Play count not printed. The Two-High column equals Cover 2 + Cover 4
+ Cover 6 on every printed row. It is those three shells, not every
split-safety look.

| season | Cover 0 | Cover 1 | Cover 2 | Cover 3 | Cover 4 | Cover 6 | two-high |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2021 | 4.1% | 22.5% | 11.4% | 34.2% | 11.5% | 8.2% | 31.1% |
| 2022 | 3.5% | 19.8% | 11.4% | 36.5% | 12.8% | 8.3% | 32.5% |
| 2023 | 4.1% | 19.0% | 10.5% | 35.6% | 14.2% | 9.5% | 34.2% |
| 2024 through week 2 | 3.9% | 20.9% | 10.7% | 33.7% | 15.4% | 8.5% | 34.6% |

RotoWire, Jerry Donabedian, page updated 2025-01-10
(<https://www.rotowire.com/football/article/nfl-state-of-the-union-2024-season-preview-84647>).
The coverage table prints 2018–2023 and has no 2024 or 2025 row. The
charting vendor is not named. 2021–2023:

| year | single-high | two-deep | man | zone | Cover 1 | Cover 2 | Cover 3 | Cover 4 | Cover 6 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2021 | 56.5% | 38.9% | 30.6% | 69.4% | 24.0% | 13.6% | 32.5% | 14.4% | 8.5% |
| 2022 | 55.0% | 40.9% | 29.1% | 70.9% | 23.2% | 13.9% | 31.8% | 15.9% | 8.7% |
| 2023 | 53.4% | 42.1% | 28.4% | 71.6% | 22.2% | 12.7% | 31.1% | 17.5% | 9.8% |

Man and zone sum to 100 on each printed row. Single-high and two-deep
do not (2023: 53.4 + 42.1 = 95.5). The five named shells sum to 93.3
in 2023. Cover 0 is absent. A second table on the same page counts
dropbacks by the pre-snap to post-snap safety change. Its 2023 cells
are 6,408 (single-high stayed), 7,223 (two-high stayed), 1,413
(single-high to two-high), and 4,549 (two-high to single-high). Those
four cells sum to 19,593 dropbacks. That is the sample of the disguise
table, not a stated denominator for the shell-share table.

Same season, three houses, three Cover 3 numbers. TruMedia 2023 Cover
3 is 35.6%. RotoWire 2023 Cover 3 is 31.1%. TruMedia 2023 Cover 1 is
19.0%. RotoWire 2023 Cover 1 is 22.2%. TruMedia's two-high (Cover 2 +
4 + 6) is 34.2% in 2023. RotoWire's two-deep is 42.1%. Sharp's MOFO,
defined on the page as middle-of-field open *pre-snap*, is 43.8% in
2023 (table below). Pre-snap open middle, post-snap two-deep, and the
sum of three shells are different claims. Left in conflict.

Man share, Sharp, same Hribar table. Zone is not printed.

| year | man | MOFO (pre-snap) |
|---|---:|---:|
| 2021 | 27.9% | 40.8% |
| 2022 | 24.4% | 42.2% |
| 2023 | 24.0% | 43.8% |
| 2024 | 26.0% | 43.4% |
| 2025 | 22.6% | 45.7% |

RotoWire's 2023 man rate is 28.4%. Sharp's is 24.0%. Bill Barnwell,
TSN, 2026-09-17, citing ESPN's coverage tracking
(<https://www.tsn.ca/nfl/article/why-nfl-offences-are-going-under-center-more-often-in-2026-n1-49956804/>):
man 55% in 2016, zone overtook man in 2017, and the zone figure "had
jumped above 58%" in 2025. That is a bound, not a point. Sharp's 2025
man rate is 22.6%. The two 2025 descriptions do not meet. Left in
conflict. ESPN's year-by-year table is not printed.

**Not sourced from these pages.** A completed-season Cover 0 / 1 / 2 /
3 / 4 / 6 mix from NFL Next Gen Stats. The public trends page
(<https://www.nfl.com/stats/ngs/trends>) is a live dashboard with a
season selector back to 2018. A static fetch on 2026-11-28 did not
isolate a finished season, so no NGS rate is entered. Sumer Sports:
the public week notes that were opened do not print a league shell
mix. One such note is
<https://sumersports.com/the-zone/the-monday-morning-mashup-nfl-week-5-the-nfc-north-is-the-best-division-in-football/>.

#### Blitz (5+ rushers)

FTN, Bryan Knowles, 2025-05-27
(<https://ftnfantasy.com/nfl/2024-blitz-rates-the-blitz-is-back>).
2024 charting: at least five pass rushers on 26.8% of dropbacks, and
at least six on 6.6%. He calls both the highest in FTN's charting.
Play count not printed. The team table is a change list, not the
league sample.

**Not sourced.** The same 5+ rate for 2021, 2022, 2023, or 2025 on
that page. Blitz rate by down, from FTN or from anyone else read here.

Sharp, same Hribar table, a column headed Blitz%. The article does
not define it as five rushers, and it does not print the denominator.

| year | Sharp Blitz% |
|---|---:|
| 2021 | 25.3% |
| 2022 | 25.8% |
| 2023 | 26.0% |
| 2024 | 25.3% |
| 2025 | 25.9% |

2024 is the overlap. FTN's five-rusher dropback rate is 26.8%. Sharp's
Blitz% is 25.3%. Definition and denominator are not shown to be the
same. Left in conflict.

PFF blitz by package, not an overall rate and not a down rate. Nic
Bodiford, 2026-06-08
(<https://www.pff.com/news/fantasy-football-emerging-blitz-trends-and-scheme-rates>).

| package | 2023 | 2024 | 2025 |
|---|---:|---:|---:|
| base | 34.32% | 25.76% | 30.24% |
| nickel | 28.41% | 27.37% | 29.63% |
| dime | 27.34% | 24.11% | 22.56% |

These are not weighted into a league blitz rate here. The weights
would be the package shares above, and the page does not publish the
product.

One alignment split, 2025 only, same Hribar article, column
"Blitz/DB%" on dropbacks: shotgun 23.2%, under center 40.0%. That is
not a down split.

#### Shotgun, under center, pistol, play-action

Under center, all offensive plays, is the first column of Hribar's
table in the personnel block: 2021 34.6%, 2022 33.0%, 2023 28.7%,
2024 30.3%, 2025 34.8%. He does not print a shotgun share or a pistol
share. The complement of under center is not labeled.

Barnwell, same TSN article. He folds pistol in with shotgun.

| season | under center | shotgun or pistol |
|---|---:|---:|
| 2023 | 29% | 71% |
| 2024 | 30.5% | not printed |
| 2025 | 35% | not printed |

Play count not printed. Week 1 of 2026 is 42.5% under center. That is
one week, and it is not entered as a season rate.

Robbie Marriage, 2025-07-28
(<https://gridirondeepdive.substack.com/p/under-center-vs-shotgun-in-modern>).
He defines shotgun as any snap on which the quarterback has to catch
the ball, and he names pistol inside that definition. 2024, including
the playoffs: 36,725 offensive plays, 25,959 catch-the-snap, 10,766
under center. He states the catch-the-snap share as 70.7% (25,959 /
36,725) and the 2023 high as 72.1%. The 2023 play count is not
printed. Under center in that 2024 sample is 10,766 / 36,725 = 29.3%.

Three under-center readings for 2024: Hribar 30.3%, Barnwell 30.5%,
Marriage 29.3% on 10,766 / 36,725 plays including the playoffs, with
pistol inside the other bucket. The first two do not say they include
the playoffs. Left in conflict. 2023 is closer (Hribar 28.7%,
Barnwell 29%). 2025 is closer (Hribar 34.8%, Barnwell 35%).

**Not sourced.** Pistol as its own share. Every season rate found
either folds pistol into shotgun or does not mention it.

Formation by down, one cell only. Ryan Dahnke, October 2025, nflfastR
play-by-play, 2024
(<https://ryandahnke.com/shotgun/>).
3rd and long, defined on the page as 8 or more yards: 15 under-center
plays (10 of them first downs) and 795 shotgun plays. He does not
mention pistol. His league-wide "more than 70%" and goal-line "almost
40%" are chart prose, not printed rates, and they are not entered.

Play-action, PFF, Nic Bodiford, 2026-06-01
(<https://www.pff.com/news/fantasy-football-2026-how-play-action-pre-snap-motion-and-rpo-rates-define-2026-fantasy-value>).
The table is league rates. The prose calls them attempts and compares
yards per attempt. The denominator (attempts versus dropbacks) is not
printed. Play count not printed.

| year | PFF play-action |
|---|---:|
| 2023 | 23.36% |
| 2024 | 24.94% |
| 2025 | 25.65% |

FTN, as described by Muffed, page updated 2026-09-16
(<https://muffed.ai/glossary/play-action-rate>).
2025: 23.1% of dropbacks. "FTN charts every dropback for whether the
offense showed a run fake." Rams 34.6%, Chiefs 15.2%. PFF's own 2025
Rams cell on the Bodiford page is 34.40%. The team tail is close. The
league rate is not: 25.65% against 23.1% of dropbacks. Left in
conflict. The 2026 team board on the Muffed page is a partial season
and is not entered.

Sharp, 2025 dropbacks only, same Hribar article. Play-action on 12.5%
of shotgun dropbacks and on 85.7% of under-center dropbacks. That is
not an overall rate, and it is not multiplied by the under-center
play share here.

**Not sourced.** A league play-action rate for 2021 or 2022.

These stay ungated. A guard on a number nobody knows is worse than no guard.

---

## 5. Individual season volume — the shape of the top of each leaderboard

Added 2026-08-02 for `task/304-stat-tails`. The league MEANS were already
calibrated (`calibrate.passYds` +4%); what was ungated was the *distribution*
of individual seasons, and it was fat at the top and thin in the middle.

**Dataset.** nflverse `player_stats_YYYY.csv.gz`, 2018-2024, from
<https://github.com/nflverse/nflverse-data/releases/download/player_stats/>.
Weekly rows filtered to `season_type == "REG"`, summed per `player_id` per
season, then ranked. n = 7 seasons, 224 team-seasons.

**Validation.** The pipeline was checked against independently computed figures
for 2019 / 2021 / 2023 before use and reproduced every one exactly: passing #1
5109 / 5316 / 4624, #10 4031 / 4115 / 4016, #20 3271 / 3245 / 2877; rushing #1
1540 / 1811 / 1459; 1700+ rushers 0 / 1 / 0; receiving #1 1725 / 1947 / 1799.

**Caveat.** 2018-2020 are 16-game seasons, 2021-2024 are 17. The sim plays 17.
The 17-game subset was computed separately and agrees within 2-3% at every rank
(e.g. passing #1 5027 vs 5024 pooled, #10 3924 vs 4028), so the pooled figure is
used and the era mix is not load-bearing.

### 5.1 Rank table, per season (mean +/- sd across the 7 seasons)

| rank | passing yds | rushing yds | receiving yds | pass attempts | carries |
|---|---|---|---|---|---|
| #1 | 5024 +/- 247 | 1704 +/- 248 | 1743 +/- 128 | 663 +/- 48 | 327 +/- 34 |
| #5 | 4497 +/- 176 | 1191 +/- 125 | 1365 +/- 96 | — | — |
| #10 | 4028 +/- 198 | — | 1208 +/- 65 | 547 +/- 10 | 230 +/- 18 |
| #20 | 3046 +/- 190 | — | — | — | — |

### 5.2 Threshold counts, per season

| threshold | mean per season | range |
|---|---|---|
| rushers >= 1500 yds | 1.43 | 0-3 |
| rushers >= 1700 yds | 0.57 | 0-2 |
| passers >= 4500 yds | 4.29 | 3-6 |
| passers >= 4800 yds | 1.86 | 0-5 |
| passers >= 5000 yds | 0.86 | 0-2 |

### 5.3 Workload concentration — why the tail is fat

The rank table alone does not say WHERE excess individual volume comes from.
These are the same 224 team-seasons, aggregated by `recent_team`:

| measure | mean | p10 | median | p90 | max |
|---|---|---|---|---|---|
| leading passer's share of team pass attempts | **82.3%** | 52.0% | 89.4% | 99.6% | 100% |
| team pass attempts | 564 | 494 | 570 | 635 | 751 |
| leading rusher's share of team carries | **47.4%** | 30.9% | 46.7% | 63.1% | 79.4% |
| team carries | 442 | 380 | 439 | 521 | 621 |

Two figures carry the whole explanation, and both are about AVAILABILITY rather
than in-game usage:

- Only **45%** of leading passers appear in 16 or more games.
- **53%** of team-seasons have their leading passer taking under 90% of the
  team's attempts.

**§5.3's rushing row is a share of TEAM carries, and team carries are not RB
carries.** Read the denominator before comparing anything to the 47.4%: see
§5.5, added 2026-08-03, which measures the same quantity on the denominator the
engine's backfield dials actually control and gets 58.3%.

A real NFL starting quarterback misses time — injury, benching, a lost job —
often enough that the average one throws 82% of his club's passes, not ~100%.
That is the mechanism behind the real #10 and #20 passing figures being far
below what a full-season starter accumulates, and it is what a simulation whose
starters never miss a snap cannot reproduce. See `docs/HANDOFF.md` for the
measured sim comparison.

### 5.4 Where a passing season's attempts come from — task/307, 2026-08-02

Added for `task/307-qb-volume`, to aim the residual on
`statcheck.qb20PassYds` (3,413 against 3,046 ±244) at a mechanism rather than
at a multiplier. §5.1 and §5.3 say WHAT the leaderboard looks like; this block
says which of the three factors behind an individual season — team volume, the
starter's share of it, and yards per attempt — is the one that is wrong.

**Dataset.** As §5.3: nflverse `player_stats_YYYY.csv.gz` 2018-2024, REG only.
Joined for the margin table to nflverse/nfldata
[`games.csv`](https://github.com/nflverse/nfldata) for final scores (32 of
3,709 team-games unmatched on relocation aliases and dropped).

**Validation.** The pipeline reproduces §5.3 exactly on the pooled years —
team attempts mean 564, p10 494, median 570, p90 635, max 751; QB1 season
attempt share mean 82.3%, median 89.4%, p10 52.0% — before any of the figures
below were taken from it.

**The era split matters here, and it did not in §5.1.** §5.1 records that the
17-game subset agrees with the pooled rank table within 2-3%, so the era mix
was declared not load-bearing. That holds for RANKS. It does not hold for
anything per-season or per-share: a 17-game season is 6% more attempts and one
more week in which the starter can be unavailable. **The sim plays 17 games, so
the 17-game column is the one to fit.** Recording both, and the direction of
the error if the wrong one is used:

| measure | 16-game 2018-20 | **17-game 2021-24** | pooled |
|---|---|---|---|
| team pass attempts, mean | 558 | **570** | 564 |
| team pass attempts, sd | 59 | **60** | 60 |
| p10 / median / p90 / max | 479 / 563 / 630 / 689 | **495 / 571 / 647 / 751** | 494 / 570 / 635 / 751 |
| team carries, mean / sd | — | **457 / 51** | 442 / 54 |
| corr(team attempts, team carries) | — | **−0.64** | −0.53 |
| scrimmage plays per team-game | 63.59 | **62.89** | 63.19 |
| dropback share of scrimmage plays | 58.6% | **57.2%** | 57.8% |
| QB1 season attempt share, mean | 84.8% | **80.4%** | 82.3% |
| QB1 season attempt share, median | 92.6% | **85.8%** | 89.4% |
| QB1 season attempt share, sd | — | **18.5pp** | — |
| QB1 games with an attempt | — | **14.23 of 17 (83.7%)** | 14.2 of 16.6 |
| #20 passing season | 3,145 | **2,971** | 3,046 |
| #20 by ATTEMPTS | 447 | **418** | 431 |

The pooled QB1 share median of 89.4% is 3.6 points ABOVE the 17-game figure,
and the pooled mean is 1.9 above. **A share checked against the pooled column
is being graded generously**: measured against the 17-game era the sim's 86.3%
mean share is 5.9 points high, and its QB1 plays 15.0 of 17 games against a
real 14.23. This is §6.6's error in the other direction — it flatters the sim
rather than over-injuring it, which is the harder version to notice. Any
availability work must be graded against the 17-game column.

Scrimmage plays are attempts + carries + sacks, all three from the same rows;
`carries` in this dataset includes scrambles and kneels, matching what the sim
counts as a rush attempt.

**Yards per attempt by rank** — the efficiency axis, pooled (ranks are stable
across the era split):

| rank | 1 | 5 | 10 | 15 | 20 | 25 | ranks 11-20 |
|---|---|---|---|---|---|---|---|
| yards | 5024 | 4497 | 4028 | 3687 | 3046 | 2559 | 3591 |
| attempts | 632 | 578 | 520 | 516 | 439 | 380 | 499 |
| **YPA** | 7.99 | 7.86 | 7.79 | 7.19 | 7.04 | 6.79 | **7.23** |

A mid-table passing season is a volume season, not an efficient one: ranks
11-20 average 7.23 yards an attempt against 7.69 for the top ten. **Any
simulation whose ranks 11-20 read near 7.2 is not producing those yards through
efficiency**, and the lever is attempts.

### 5.4b Within-game relief — when a real starter stops throwing

The share in §5.3 is a SEASON share, and it folds together two different
things: the games the starter missed entirely, and the attempts he did not take
in the games he played. Split, over the same rows:

| | pooled | 17-game era |
|---|---|---|
| team-games with more than one passer | 20.8% | 21.4% |
| the game leader's share of that game's attempts | **97.2%** | **97.0%** |
| the season primary passer's share in games he appeared | 96.0% | 95.6% |

So a real season share of 80.4% is roughly 83.7% availability × 95.6%
within-game, not availability alone. Neither factor is small.

**And the within-game half runs the opposite way to the obvious model.** By
final margin, the leading passer's share of his club's attempts that day:

| final margin | n | leader's share | games under 95% | team attempts |
|---|---|---|---|---|
| win by 25+ | 184 | 95.6% | 31.0% | 29.3 |
| win by 17-24 | 283 | 98.5% | 8.1% | 30.1 |
| win by 9-16 | 399 | 98.4% | 7.3% | 30.5 |
| win by 1-8 | 970 | 98.9% | 3.9% | 33.2 |
| lose by 1-8 | 989 | 97.3% | 8.4% | 36.4 |
| lose by 9-16 | 396 | 96.1% | 12.1% | 37.7 |
| lose by 17-24 | 276 | **93.9%** | 22.5% | 36.3 |
| lose by 25+ | 180 | **91.1%** | 37.8% | 33.9 |
| all | 3,677 | 97.2% | 11.1% | — |

**A real club goes to its backup more readily when it is being beaten than when
it is winning** — 91.1% in a 25-point loss against 95.6% in a 25-point win.
Weighted by how often each bucket occurs, the trailing side carries **72%** of
all the attempts the league's starters do not take, and **86%** of everything
above the one-score-win floor of 1.1%. "Garbage time" as a rule that rests the
side which is AHEAD therefore describes the smaller half of the effect. The
one-score buckets (98.9% winning, 97.3% losing) are the floor this mechanism
cannot go below: injuries, a wildcat snap, a trick play, one series to a
backup — and a sim with in-game injuries and nothing else should land there.

Team attempts by margin also confirm the game-script direction that is already
in the engine: a club losing by 9-16 throws 37.7 times, one winning by 25+
throws 29.3.

### 5.5 The backfield split, on the denominator the engine actually sets

Added 2026-08-03 for `task/306-carry-share`, which was opened to cut the sim's
lead-back share from 58.1% to §5.3's 47.4%. **It should not be cut.** §5.3's
47.4% is the leading rusher's share of TEAM carries; `CARRY_SHARE` and
`script.leadBackShare` divide RB carries among the backs, and RBs take only
about four fifths of a real club's carries.

**Dataset.** As §5.3/§5.4: nflverse `player_stats_YYYY.csv.gz`, REG only,
grouped by `recent_team`. `position in (RB, FB, HB)` is the RB group.

**Validation.** The pipeline reproduces §5.3's rushing row exactly on the pooled
years — leading rusher 47.4% mean, 46.7% median, 30.9% p10, 63.1% p90 — before
the RB-only figures below were taken from it.

| denominator | mean | median | p10 | p90 |
|---|---|---|---|---|
| leading rusher / TEAM carries, pooled (**this is §5.3's row**) | 47.4% | 46.7% | 30.9% | 63.1% |
| leading rusher / TEAM carries, 17-game era | 47.3% | 46.8% | 34.7% | 61.0% |
| **leading RB / RB-ONLY carries, pooled** | **57.9%** | 57.2% | 40.3% | 77.4% |
| **leading RB / RB-ONLY carries, 17-game era** | **58.3%** | 58.5% | 43.1% | 75.6% |
| **lead RB / RB carries, WITHIN ONE GAME, 17-game era** | **70.4%** | 69.6% | 50.0% | 92.3% |

The last row is the one the dials set, because they are per-play weights: over
2,163 team-games with at least 8 RB carries, the lead back takes **70.4%** of
them, and one back takes every RB carry in only 4.0% of games.

**Who takes the other carries** — 17-game era, per team-game (n = 2,174):

| group | carries | share | ypc | yards |
|---|---|---|---|---|
| RB | 21.74 | **80.7%** | 4.29 | 93.2 |
| QB | 4.24 | **15.7%** | 4.42 | 18.7 |
| WR | 0.83 | 3.1% | 5.86 | 4.8 |
| TE | 0.11 | 0.4% | 4.15 | 0.4 |

So the season share on the two denominators composes exactly:
0.583 × 0.807 = **47.2%**, which is §5.3's 47.3%. Any comparison that puts a
sim RB-only share next to §5.3's 47.4% is off by the RB share of team carries,
about eleven points.

Note also that a real quarterback rushes for **18.7 yards a game** here, against
the `nfl: 13` recorded on `calibrate.qbRushYds`. That baseline's informational
figure looks low against this dataset; it is lead-owned and untouched.

### 5.6 The play economy — how many plays, and the clock that produces them

Added 2026-08-03 for `task/309-play-economy`, to aim the two defects §5.4 and
§5.5 left open: the league ran 2.2% too many scrimmage plays, and its carry mix
was wrong because the engine had no receiver carries and no kneel-downs.

**Dataset.** nflverse **play-by-play** 2021-2024, REG only, from
<https://github.com/nflverse/nflverse-data/releases/download/pbp/>. A scrimmage
play is `rush_attempt | pass_attempt | sack | qb_kneel | qb_spike`, excluding
two-point plays — the same set the sim counts in `stats.plays`.

**Validation, and it is a strong one.** This is a completely different file from
the weekly `player_stats` used in §5.3-§5.5, and the two reconcile exactly:

| | pbp | weekly (§5.5) |
|---|---|---|
| scrimmage plays / team-game | **62.90** | 62.89 |
| rushes + kneels | 26.17 + 0.761 = **26.93** | 26.93 |
| passes + spikes | 33.41 + 0.126 = **33.54** | 33.54 |
| sacks | 2.42 | 2.42 |

n = 1,087 games, 2,174 team-games, 136,738 scrimmage plays.

**The structural figures.**

| measure | real |
|---|---|
| scrimmage plays / team-game | **62.90** |
| drives / team-game | **10.87** |
| plays / drive | **5.79** |
| QB kneels / team-game | **0.761**, mean **−1.09** yards |
| QB spikes / team-game | 0.126 |
| QB carries excluding kneels | 3.48 (of 4.24 total, §5.5) |
| non-kneel rush YPC | 4.51 |

**Clock runoff by play type** — seconds from one snap to the next, measured on
consecutive plays inside the same drive and quarter, which is exactly what the
engine's `timeUsed` models:

| play type | n | mean | median | p10 | p90 | engine before | engine after |
|---|---|---|---|---|---|---|---|
| run | 51,440 | **35.7** | 38 | 23 | 44 | 23-38 (30.5) | 25-40 (32.5) |
| pass, complete | 43,574 | **31.7** | 36 | 7 | 44 | 25-39 (32.0) | unchanged |
| pass, incomplete | 22,094 | **5.0** | 5 | 3 | 7 | 5-9 (7.0) | **3-7 (5.0)** |
| sack | 4,164 | **38.1** | 41 | 25 | 46 | 29-39 (34.0) | **31-45 (38.0)** |
| kneel | 1,185 | **31.9** | 35 | 17 | 42 | — | **26-38 (32.0)** |
| spike | 220 | 1.0 | 1 | 1 | 1 | — | not modelled |

Two transition gaps the engine does not separate out at all:

| gap | n | mean | median |
|---|---|---|---|
| last snap of a drive → the punt snap | 8,473 | 21.4 | 9 |
| last snap of a drive → the FG snap | 4,232 | 19.2 | 7 |
| punt/FG snap → next drive's first snap | 12,687 | 9.2 | 8 |

**Why the completed-pass and run rows are not simply transplanted.** The engine
charges one bundled number per play and nothing for the gap before a punt or
field goal, and it models no clock stoppage for going out of bounds, for the
two-minute warning, or for a timeout. Applying the measured in-drive runoffs to
every play — including the drive-ending ones, whose real successor gap is the
21.4-second row above rather than another 35.7-second snap — overshoots badly:
it lands the sim at 60.0 plays a game against the 62.90 target. The
incompletion and sack rows ARE transplanted exactly, because both are
unambiguous and neither is a common drive-ender. **The run row is the free
parameter, fitted to the aggregate:** 25-40 (mean 32.5) lands scrimmage plays on
62.9, and it sits 3.2 seconds below the measured in-drive 35.7 because the
engine is not charging the pre-punt play clock. That residual is a known
structural difference, written here so the next reader does not "fix" the run
row to 35.7 and lose three plays a game.

---

### 5.7 The top of the leaderboard is an EFFICIENCY problem, not a volume one

Added 2026-08-03 for `task/310-top-spread`. Once real play volume landed
(§5.6), the individual leaderboards came in flat at the top: `qb5PassYds`
4,057 against a floor of 4,137, `qb10PassYds` 3,678 against 3,706,
`wr10RecYds` 1,081 against 1,111. This block decomposes that shortfall.

**Dataset.** nflverse weekly `player_stats` 2018-2024, REG only, ranked per
season. Receiving targets and yards-per-target are new here; the passing rank
table is §5.4's.

**Real receiving by season yards rank** (mean over 7 seasons):

| rank | yards | targets | yds/target | rec | yds/rec |
|---|---|---|---|---|---|
| 1 | 1,743 | 177 | **9.82** | 130 | 13.52 |
| 3 | 1,447 | 152 | **9.62** | 102 | 14.39 |
| 5 | 1,365 | 145 | **9.47** | 101 | 13.96 |
| 10 | 1,208 | 137 | **8.93** | 90 | 13.71 |
| pooled 1-5 | — | — | **9.72** | — | — |
| pooled 6-10 | — | — | **9.20** | — | — |

**The decomposition, sim against real** (3 seeds x 3 seasons, REG only):

| | sim | real | verdict |
|---|---|---|---|
| passing #10 attempts | 520 | 520 | **exact** |
| passing #10 YPA | 7.29 | 7.79 | −6.4% |
| passing #20 attempts / YPA | 440 / 7.02 | 439 / 7.04 | **exact** |
| passing #5 attempts | 562 | 578 | −2.8% |
| passing #5 YPA | 7.26 | 7.86 | −7.6% |
| receiving #1 targets | 179 | 177 | **exact** |
| receiving #1 yds/target | 8.43 | 9.82 | −14.2% |
| receiving #5 / #10 targets | 144 / 136 | 145 / 137 | **exact** |
| receiving #5 / #10 yds/target | 8.38 / 8.16 | 9.47 / 8.93 | −11.5% / −8.6% |

**Volume is exonerated at every rank the guards care about, for both
positions.** Attempts and targets are exact at ranks 5, 10 and 20; the middle
of each board is exact in yards as well. The entire shortfall is per-play
production, and it grows with rank — receiving is −8.6% at #10 and −14.2% at
#1 — which is the signature of a gradient that is too flat rather than a level
that is too low.

| gradient | sim | real |
|---|---|---|
| passing YPA, pooled 1-5 → 11-20 | 7.49 → 7.20 (4.0% span) | 7.90 → 7.23 (**9.3% span**) |
| passing #5 / #20 yards | 1.326 | **1.476** |
| receiving #1 / #10 yards | 1.357 | **1.443** |

**One mechanism found and fixed, and it is not the whole of it.** Air yards
depended on the passer's arm and on nothing whatever about the man catching the
ball, so a receiver who beat his corner all day was thrown the same route as
one who could not get open. `sepEdge` in `passPlay` now scales air yards by the
receiver's separation against the coverage he faces, centred on a neutral
matchup so no league mean moves (`calibrate.passYds` 234.05 → 234.59 across 24
and 6 seeds respectively). Measured at 60 seeds it is worth **+22 on
`wr10RecYds`** and moves the receiving gradient 1.357 → 1.413 against a real
1.443 — real, and far short of closing the gap.

**What is left, measured, for the packet that finishes this.** Two components,
and neither is the receiver:

1. **The passer's own gradient.** `armQuality` spans 0.865 + q/520, which is
   about **5% across the entire QB population** — a 90-rated arm throws for 5%
   more air than a 60-rated one. That is why `sepEdge` moved receiving and left
   `qb5PassYds` and `qb10PassYds` where they were (4,057 → 4,037 and 3,678 →
   3,683 at 60 seeds). Steepening it must be re-centred on the population mean,
   the same way `sepEdge` was, or league passing yards move with it.
2. **Team pass volume at the very top.** The sim's top-5 passers throw 538-562
   times against a real 578-596, because team pass attempts have sd 34-39
   against a real 60 (§5.4). This is the spread task/309 tested and correctly
   reverted: widening `coach.passBias` widens run concentration through the
   same mix lever and inflated `rushers1700` 0.8 → 1.4. A mechanism that widens
   PASS volume without widening the run share has not been found, and it is
   required for `qb5PassYds` specifically — efficiency alone cannot reach a
   −10% gap at that rank.

### 5.8 Do run-heavy clubs spread their carries? No — and that closes a door

Added 2026-08-03 for `task/310b-top-finish`. task/309 showed that widening
`coach.passBias` to give the league a realistic spread of team PASS volume also
widens the spread of team RUSH volume through the same mix lever, and inflated
`rushers1700` 0.8 -> 1.4 against a real 0.57. The proposed escape was that real
run-heavy clubs might SPREAD the extra carries across their backfield, so the
marginal carries on a run-heavy team would not all land on its lead back.

**They do not.** nflverse weekly `player_stats`, 17-game era 2021-2024, REG
only, n = 128 team-seasons, quintiles by team carries:

| quintile | team carries | lead RB's share of RB carries | RB carries | team pass att |
|---|---|---|---|---|
| Q1 (fewest runs) | 391 | 57.8% | 330 | 620 |
| Q2 | 425 | 59.4% | 348 | 597 |
| Q3 | 450 | 58.1% | 371 | 567 |
| Q4 | 481 | 60.2% | 386 | 548 |
| Q5 (most runs) | 531 | **56.3%** | 406 | 522 |

**corr(team carries, lead-back share) = −0.015**, slope **−0.36 points per +100
team carries.** The curve is flat: a club that runs 140 more times a year gives
its lead back the same ~58% of the carries, he simply gets more of them.

**Consequence, and it is a closing door.** There is no measured coupling to
implement, so the run-share inflation that follows a pass-volume widening
cannot be decoupled by redistributing the marginal carries — reality does not
redistribute them either. Widening team pass spread toward its real sd of 60
through the pass/run mix therefore costs a rushing tail the sim cannot afford,
and the honest position is to leave team pass-volume spread short (sd 34-39
against a real 60) and accept that the very top of the passing leaderboard
under-produces on VOLUME. `statcheck.qb5PassYds` is the metric that pays for
it: its passers throw 538-562 against a real 578-596.

A mechanism that widens pass volume WITHOUT touching the mix — schedule-driven
pace, or a pass-rate identity that is not the same dial as the run-rate
identity — would reopen this. None is implemented and none is measured.

### 5.9 The passer gradient, steepened — the fix that cleared the floors

Added 2026-08-03 for `task/310b-top-finish`, completing §5.7's component 1.

`armQuality` was `0.865 + q/520` with `q = (tha + thp)/2` — a span of about
**5% across the entire quarterback population**, so a 90-rated arm threw for 5%
more air yards than a 60-rated one. Real yards per attempt spans **9.3%** from
the top five passers to ranks 11-20 (§5.7); the sim spanned 4.0%.

It now carries an extra slope centred on the middle of the starting population:

    armQuality = 0.865 + q/520 + (q - 70) * 0.0040

Centring is what makes it a redistribution — an elite arm gains what a
replacement arm sheds — and it is the same discipline `sepEdge` uses. Measured
at 60 seeds, with `sepEdge` already in place:

| metric | before §5.7's fix | + `sepEdge` | + gradient | band |
|---|---|---|---|---|
| `qb5PassYds` | 4,057 | 4,037 | **4,156** | floor 4,137 ✓ |
| `qb10PassYds` | 3,678 | 3,683 | **3,754** | floor 3,706 ✓ |
| `wr10RecYds` | 1,081 | 1,103 | **1,115** | floor 1,111 ✓ |
| `qb20PassYds` | 3,040 | 3,089 | **3,076** | real 3,046 ✓ |
| `leadPassYds` | 4,604 | 4,609 | **4,742** | real 5,024 |
| `rushers1700` | 0.2 | 0.45 | **0.28** | real 0.57 ✓ |

**One honest deviation.** The brief asked for a steepening under which
`calibrate.passYds` does not move; it moved **234.59 -> 237.98** (+1.4%). The
cause is attempt-weighting: a gradient centred on the unweighted mean arm is
still net-positive across the league, because better quarterbacks take more of
the attempts. Holding the league mean exactly would require centring on the
ATTEMPT-weighted mean, about 72.5, and that costs roughly 1.4% off every rank —
which puts `qb5PassYds` back under its floor. The value sits comfortably inside
its lock (240.29 ±12) and is in fact CLOSER to the locked target than the 234.59
it replaced, though further from the `nfl: 230` note. Recorded rather than
hidden, because the next person tuning this will meet the same trade-off.

### 5.10 Do the biggest workloads go to the most efficient backs? Yes, weakly

Added 2026-08-10 to unblock `statcheck.rb5RushYds`; the sim change landed
2026-08-31. `docs/statcheck-noise-2026-08-06.md` §7 (on
`task/312-statcheck-panel-guards` @ b8a8982, not on main) diagnosed the sim's
rushing tail as a positive carries↔ypc coupling and proposed introducing a
NEGATIVE coupling. **That assertion is not supported by the data.** The real
coupling is positive. This block is the primary-source computation invariant 7
requires before that call could be made, and it reverses the proposed fix.

**Dataset.** nflverse `player_stats_YYYY.csv.gz`, 2021-2024 (17-game era), from
<https://github.com/nflverse/nflverse-data/releases/download/player_stats/>.
Weekly rows filtered to `season_type == "REG"`, summed per `player_id` per
season. The RB group is `position in (RB, FB, HB)`, as §5.5. **Qualified = 100+
carries in the season**, which yields 46.8 backs a year — the same population
the sim measurement uses.

A player's season line is summed across every club he appeared for. That is
correct here and is **not** the trade trap of `statcheck-noise-2026-08-06.md`
§6: that trap is about attributing a season line to a TEAM, and no team key is
read anywhere in this block.

**Validation.** The same loader reproduces §5.5's carry-composition table
exactly — RB 80.7% at 4.29 ypc, QB 15.7% at 4.42, WR 3.1% at 5.86, TE 0.4% at
4.15 — and reproduces §5's cited rushing leaders: 2021 Jonathan Taylor 1,811 on
332, 2023 Christian McCaffrey 1,459 on 272, 2024 Saquon Barkley 2,005 on 345.

**The two numbers.**

| quantity | 17-game era 2021-2024 | pooled 2018-2024 |
|---|---|---|
| n player-seasons | 187 | 326 |
| **corr(carries, ypc)** | **+0.129** | **+0.126** |
| 95% CI (Fisher z) | −0.014 .. +0.268 | +0.018 .. +0.232 |
| Spearman | +0.136 | — |
| **ypc sd** | **0.642** | 0.636 |
| ypc mean, unweighted | 4.334 | 4.360 |
| ypc mean, carry-weighted | 4.360 | 4.386 |
| ypc p10 / p50 / p90 / p99 / max | 3.64 / 4.27 / 5.13 / 5.96 / 7.77 | — |
| carries mean / sd | 189.7 / 59.4 | 184.1 / 59.3 |

The coupling is **positive and weak**, and it is not an artifact: Spearman
agrees with Pearson, so it is not driven by the 7.77 outlier, and the 16-game
era reads **+0.137** on the same definition. Per season it runs −0.030 / +0.184
/ −0.043 / +0.393 for 2021-2024, so a single season cannot resolve it.

It is sensitive to the qualifying cut — **+0.187 at 50 carries, +0.129 at 100,
+0.263 at 150, +0.215 at 200** — so always state the cut when quoting it.

**ypc dispersion is not flat across workload.** Real mid-volume backs are
tightly clustered; the spread lives at the two ends, and the 100-149 band's
0.841 is small-sample noise on ~7 games' worth of carries rather than talent.

| carries | n | ypc mean | sd | p90 | max |
|---|---|---|---|---|---|
| 100-149 | 58 | 4.302 | 0.841 | 5.34 | 7.77 |
| 150-199 | 43 | 4.215 | **0.504** | 4.88 | 5.22 |
| 200-249 | 55 | 4.376 | **0.477** | 4.95 | 5.52 |
| 250+ | 31 | 4.486 | 0.633 | 5.45 | 5.91 |

**The rushing leaderboard, decomposed** — ranked by rushing yards within each
season, all positions, which is what `statcheck`'s `rb5RushYds` reads:

| rank | yards | carries | ypc |
|---|---|---|---|
| #1 | 1732 +/- 232 | 322 +/- 34 | 5.37 |
| #3 | 1332 +/- 186 | 282 +/- 36 | 4.75 |
| #5 | **1222 +/- 155** | **247 +/- 13** | **4.95** |
| #10 | 1046 +/- 94 | 208 +/- 5 | 5.03 |
| #20 | 879 +/- 51 | 197 +/- 44 | 4.67 |

§5.1's pooled #5 of 1191 +/- 125 and this 17-game 1222 agree inside the era
caveat §5 already carries.

**A denominator correction, and it changes the diagnosis.** §7 compared the
sim's qualified-RB ypc of 4.498 against §5.6's non-kneel **4.51** and concluded
the means were correct. **§5.6's 4.51 is ALL POSITIONS**, lifted by receiver
carries at 5.86 ypc and by non-kneel quarterback scrambles at about 5.6. It is
not the comparator for a population of 100+-carry running backs. The four
figures, so this cannot happen again:

| population | real ypc |
|---|---|
| all rushers, including kneels | 4.355 |
| all rushers, non-kneel (**this is §5.6's 4.51**) | 4.51 |
| RB group, all volumes (§5.5) | 4.29 |
| **RB group, 100+ carries, carry-weighted** | **4.36** |

**What this leaves for the sim.** Measured on the matched population at
`43b9303` (engine byte-identical to `190cbd0`), 8 seeds, n = 387: the sim's
`corr(carries, ypc)` is **+0.159** against this block's **+0.129** — a
difference of z = 0.34, p = 0.73, statistically indistinguishable. **There is
no coupling defect and nothing to decouple.** Two quantities are genuinely
wrong, and both are about efficiency spread and level rather than its
correlation with volume:

| quantity | sim | real | |
|---|---|---|---|
| ypc sd, qualified RBs | **0.747** | **0.642** | +16%, F = 1.35, p ≈ 0.007 |
| ypc mean, carry-weighted | **4.532** | **4.360** | +3.9% |
| ypc sd, 150-249 carries | 0.72-0.81 | 0.48-0.50 | where the excess lives |
| carries, rank 5 | 255 | 247 | correct |
| ypc, rank 5 | 5.29 | 4.95 | +6.9% — the whole gap |

The sim's rank-5 rushing season divided by that 6.9% is 1,230 against a real
1,222, so top-end ypc accounts for the entire `rb5RushYds` overage on its own.

**Design call, 2026-08-31.** `runPlay` levered yards and breakout chance around
a hardcoded 60. That is replacement-level, not the middle of the starting
population. The hypothesized centre of ~70 is the QB-arm middle (§5.9); this
blend (`elu 0.4 + acc 0.25 + spd 0.2 + agi 0.15`) on the 32 depth-chart lead
backs measures **~78** on a fresh league (76.9 / 77.9 / 78.2 / 78.9 across four
seeds). A hardcoded 70 would have been an 8-point level shift dressed as
compression. A generation-time freeze of the year-0 mean would become a level
shift as ratings age, new classes enter, and veterans decline — and it would
need a stored field plus a drift-guard.

So the centre is **recomputed each game from the current depth-chart RB1s**.
That stays a redistribution as the franchise ages: a back at today's population
mean produces the same expected yards the old formula gave him, and an elite
back sheds what a replacement back gains. Slope 0.049 → **0.024** on RB
carries only (jet sweeps and keepers keep the old lever — the sim's jet YPC is
already short of the real 5.86). `CARRY_SHARE` is not touched. `calibrate.ypc`
4.41 (band 4.46 ±0.35) and `calibrate.rushYds` 117.6 (band 119.8 ±10) held.

Panel `statcheck.rb5RushYds` **1357 → 1254** (1460/1342/1365/1273/1344 →
1269/1205/1328/1267/1203) against 1191 ±95. Stream moved; the 5-seed panel is
the verdict.

### 5.11 Guard measurements — locked conditions, RB panel and milestone references

2026-10-16, user-authorized after the unchanged-code diagnosis. No simulation
rates or `docs/baselines.json` values change.

**Conditions.** The home-win self-check reads the same target/tolerance as the
gate: 54.439 +/-3, or 51.439–57.439%. A second hardcoded 52–58% range incorrectly
failed a default 51.702786% sample that the locked band accepts. All weather and
rest measurements retain their existing sampling and guards.

**Post-bye update** (designed 2026-10-19 on `b037ad1`; ported to main 2026-12-03, Matt approved).
`conditions.byeWinPct` now owns standard panel IDs 1–5 in both gate tiers,
including `--seeds 1`. Each panel uses the conditions harness's six fresh
leagues: `panelSeed(5150, panel) + index * 977`, index 0–5. A regular-season
game counts only when exactly one team has 13+ rest days; a tie stays in the
denominator as a non-win. Each panel's wins/games percentage is computed, then
the arithmetic mean of the five percentages is taken, matching the gate's
panel aggregation. Pooled wins/games is report-only. Complete REG boxes,
recorded rest, every panel exactly once and six league records per panel are
required. `scripts/byePanel.ts` runs once under the gate's `ownsPanel` fence;
its canonical metric is listed in `requiredMetrics`, so it is graded in fast
mode too, where the conditions harness does not run. The conditions harness
keeps its single reading as `conditions.byeWinPctSample` /
`conditions.byeGamesSample`, both diagnostic. Other weather and home-field
metrics keep their sampling and guards.

Measured on Node v22.23.4. Main `32ddfc0`: panels
**46.875 / 54.2169 / 54.375 / 48.75 / 48.125%**, mean **50.4684%**, 806
eligible games. With the boundary-week bye fix: **56.5934 / 48.9130 /
52.2472 / 53.7234 / 51.0753%**, mean **52.5105%**, 918 eligible games (482
wins, 4 ties). Both are inside the unchanged **53.37 +/-9** band. Moving
boundary byes inward makes more games eligible (806 → 918, the same counts the
2026-10-19 investigation found). These are measurements, not new NFL targets.
Original investigation:
`/Users/mearls/Documents/Gridiron GM/bye-rate-investigation-2026-10-19`,
`bye-panel-validation-2026-10-19`. No simulation, rest multiplier or
baseline-value change.

**RB #5.** Expanded 2026-10-18, user-authorized after a fixed 100-pair
before/after study. The canonical `statcheck.rb5RushYds` is the arithmetic
mean of **100** complete REG rank-five observations on panel IDs **1–100**,
using the existing `panelSeed(8675309, id)` mixing formula. IDs 1–5 are
retained; none are dropped, trimmed or reweighted. A dedicated harness owns
that fixed panel and runs once in either tier, including `--seeds 1`; the
regular statcheck's individual reading remains report-only. Outer gate seeds
do not repeat or nest the owned panel. All other statcheck sampling stays
unchanged, and the lock remains **1191 +/-95**.

The prior five-seed guard read 1271.4 before and 1318.4 after the end-of-half
kick decision. The independent 95 new matched seeds read 1264.13 → 1259.88,
paired difference -4.24 (95% interval -22.29 to +13.80; bootstrap -22.00 to
+13.73). Across all 100, means were 1264.49 → 1262.81. This supports expanding
the fixed sample without changing the measured rank statistic or NFL lock.
The study ran 200 fresh REG seasons / 54,400 games using exact Git copies of
`d4b4cd2` and `a393ac9`; all initial worlds and rushing ledgers reconcile.
Reproducible evidence:
`/Users/mearls/Documents/Gridiron GM/rb-matched-panel-2026-10-18/`.
This changes simulation sampling only, not reference data or simulation rates.

**Receiving #10 update** (designed 2026-10-19 on `49b3ac6`; ported to main 2026-12-03, Matt approved).
The canonical `statcheck.wr10RecYds` now owns standard panel IDs 1–5 in FAST
and FULL, including `--seeds 1`. Each panel observes one fresh league on
`panelSeed(8675309, panel)`, the existing statcheck seed mix. Current REG
box-score receiving yards are summed by player and the tenth-highest positive
total across **all players** is taken, the prior leaderboard definition (no
WR-only filter). Complete REG boxes before any played playoff, finite rows, no
duplicate player within a box and at least ten receiving observations are
required. The five rank-ten values are averaged; missing, duplicate, invalid
or incomplete samples fail. `scripts/wrPanel.ts` runs once rather than nesting
inside the gate's outer panel. The single statcheck reading remains diagnostic
as `statcheck.wr10RecYdsSample`; other statcheck metrics keep their sampling.

Measured on Node v22.23.4. Main `32ddfc0`: **1076/1038/1136/1078/1057**,
mean **1077.0** (identical to main's per-seed `statcheck` readings for
`GG_SEED=1..5`). With the boundary-week bye fix: **1079/1082/1136/1117/1094**,
mean **1101.6**. Both are inside the unchanged **1105.8 +/-97** band; the NFL
reference remains **1208**. The branch's default single reading is 1119.
This is a measurement change, not receiving-model tuning. Original evidence:
`/Users/mearls/Documents/Gridiron GM/wr10-panel-validation-2026-10-19`.

**Milestone reference.** `docs/milestone-reference.json` preserves integer
counts for all 27 game and 19 season thresholds, separately for 2021–2024 REG.
Sources: nflverse `stats_player_week_YEAR.csv.gz` from
<https://github.com/nflverse/nflverse-data/releases/tag/stats_player>.
Download URLs and SHA-256s are in the data file. Filter `season_type == REG`;
weekly rows are unique by `(player_id, game_id)`; aggregate season rows by
`(season, player_id)` across all clubs. Completed-game exposures are
272 / 271 / 272 / 272 (1087 total); season exposure is four. Report game rates
per 272 games, season rates per season. The four rank-five rushing seasons
1159 / 1269 / 1049 / 1412 reproduce §5.10's mean 1222.25. Defensive data reproduce
Zaire Franklin's 2024 173 combined tackles (93 primary +80 assists), checked
against <https://www.nfl.com/players/zaire-franklin/stats/>.

Examples of the corrected inputs: 200-yard rushing games count 1/2/1/2,
60-yard FG games 4/5/5/4, 3-sack games 16/16/23/17, 4,500-yard passing seasons
6/4/3/3, 1,800-yard rushing seasons 1/0/0/2, and 1,700-yard receiving seasons
1/2/2/1. The previous approximate rates (e.g. 5 rushing games or 1.5 FG games
a year) are retired as reference inputs, not adjusted toward the simulator.

**Comparison.** Keep the same two-sided 5% significance level, but include the
finite NFL reference's sampling uncertainty: condition two Poisson counts on
their sum, giving Binomial(total count, sim exposure / combined exposure).
Sum outcomes with PMF no greater than the observed PMF for an exact two-sided
p-value. This handles zero NFL observations without asserting an event is
impossible. Compute from a mode-centred PMF recurrence to avoid underflow.
No multiple-testing correction or new tolerance is applied. A rejected cell
reports low/high according to observed rates; every row prints counts,
exposures and p-value. Nested categories remain correlated and are not
independent simulation bugs.

**Definitions and scope.** The four tackle categories are primary tackles
(solo + with_assist), recomputed in `docs/milestone-reference.json` on
2026-11-11, and they are compared. The engine still has no assist statistic.
Sacks stay a whole-player credit in the engine against the official fractional
credit. That is a real difference in the stat, not proof of an excessive sack
rate. The harness still samples fresh generated leagues every season;
results do not establish the distribution of aged franchises. Real passing,
rushing and receiving tail misses remain visible individually.

**Matched rerun.** Standard panel seeds 1–5 retain the same 6 conditions seasons
and 16 fresh-league tail seasons each. Conditions raw values are identical and
all five runs pass; home-win means 54.981550 / 53.732264 / 53.993808 / 53.879310 /
54.595928%. The unchanged default 51.702786% passes the locked band too.
RB observations remain 1365 / 1216 / 1291 / 1280 / 1205, mean **1271.4**; the
default 1288 is report-only. No outlier is removed or clipped.

Corrected milestone offs are **8 / 8 / 9 / 8 / 10** (mean **8.6**) versus the
previous 23 / 20 / 22 / 22 / 25. Default **23→10**. Every one of the 46 raw
counts in each of six runs, all progress lines, all extreme metrics and all
unaffected conditions/statcheck metrics match exactly. A separate log-factorial
binomial calculation reproduces every p-value/verdict; expected verdicts were
also reconstructed from the previous frozen ledgers without new simulation
data. Persistent panel misses include 3-/4-sack and 3-INT games too common,
plus too few 4,500-yard passing, 1,800-yard rushing and 1,700-yard receiving
seasons. Passing the legacy cap does not claim those individual issues fixed.

`tails.milestonesOff` counts rejected *comparable* categories and retains max
16 byte-for-byte. That max was locked on the former measurement; passing it
after the correction is not a new NFL calibration or a claim that every tail
is correct. No reference or panel is selected after seeing the repaired run.

### 5.12 End-of-half kick decision — 2026-10-16

The unchanged 2021–24 REG reference in §5.11 is retained. A read-only replay
of the same five panels (80 fresh leagues, 21,760 games) found that five-FG
games were short because of attempts (11.625 games/year with five attempts
versus 17.5 in the source), while make percentage was already close
(85.46% versus 85.01%). A separate 20-season clock observation found 314
non-scoring first-half-ending scrimmage plays on downs 1–3 from 45-yard FG
range or closer with ten seconds or less available beforehand. The engine
only offered a field goal on fourth down.

The user authorized a decision repair, not calibration. Before normal
fourth-down decisions or offensive snap prompts, a clock-aware branch now
uses the existing kicker/weather range check on any down at the end of the
first half. It also banks a tying/winning field goal at game end (margin
-3 through 0), retaining victory formation and required-TD offense. The
window is the existing longest scrimmage runoff, 45 seconds, shared with the
unchanged sack-duration draw. With no timeout/hurry-up system, this deliberately
conservative policy avoids a full snap expiring the clock; it is an
implementation time budget, **not** a sourced NFL target or new rate.

No kick-accuracy, range, duration, ordinary scrimmage duration distribution,
reference comparison or baseline is changed. The same five 16-season tails
panels produce five-made-FG game counts **151 / 172 / 161 / 164 / 154**
(before: 89 / 107 / 94 / 105 / 103), or **10.025/year** versus the unchanged
reference **9.008/272 games**. All five individual comparisons pass. The
measured comfortable-range clock-expiration failure is zero across all 80
seasons, verified against complete game logs by an external passive observer.
Overall milestone misses are 7 / 12 / 10 / 10 / 11; the unchanged max 16 is
still a legacy regression cap, not evidence every other distribution fits.
No tolerance is widened here. Full validation is recorded in HANDOFF and the
validation artifacts.

### 5.13 Target share, tackles, and sacks — traced, not locked

Added 2026-10-31. The playtest-records finding (draft PR #217) located absurd
receiving and tackle marks in target and tackle concentration in
`lib/core/sim/game.ts`. This block is the weekly-file trace that finding asked
for, written before any cap is chosen. It sets no cap, retunes no dial, and
does not edit `docs/baselines.json` or the engine.

**Dataset.** nflverse `stats_player_week_YYYY.csv.gz`, seasons 2018–2024, from
<https://github.com/nflverse/nflverse-data/releases/download/stats_player/>.
Weekly rows with `season_type == "REG"`. Same filter and the same player-season
summing as §5.7. This is the weekly player feed §5.11 already pinned for
2021–2024; those four SHA-256s match `docs/milestone-reference.json`. The
2018–2020 digests are at the bottom of this section. The smaller
`player_stats_YYYY.csv.gz` release cited in §5.3–§5.7 reproduces the offensive
anchors below and has no `def_tackles_*` columns, so tackles and sacks are read
from `stats_player_week`.

n = 1,855 games (256 / 256 / 256 / 272 / 271 / 272 / 272), 3,710 team-games,
224 team-seasons. 2022 has 271 games because the Bills–Bengals week was
cancelled. 2018–2020 are 16-game seasons and 2021–2024 are 17. The sim plays
17, so a season share is shown pooled and for 2021–2024. A single-game tail
uses the whole window, and the extreme row is named with its season.

**Percentiles.** NumPy `quantile(..., method="nearest")`, the observed value
closest to index `(n − 1) · p`. On these rows it returns §5.3's team
pass-attempt p10 / median / p90 of **494 / 570 / 635** (mean 564, max 751).
Type-7 linear interpolation agrees to the reported tenth on every share below.

**Validation, before any of the new figures.** The pipeline reproduces the
§5.3 anchors: passing yards #1 in 2019 / 2021 / 2023 are 5,109 / 5,316 / 4,624,
#10 are 4,031 / 4,115 / 4,016, #20 are 3,271 / 3,245 / 2,877; rushing #1
1,540 / 1,811 / 1,459; receiving #1 1,725 / 1,947 / 1,799. The §5.7 yards-rank
receiving means reproduce as well: rank 1 is 1,743 yards on 177 targets, rank
10 is 1,208 yards on 137. Defensive columns reproduce §5.11's Zaire Franklin
2024 line — `def_tackles_solo` 75 + `def_tackles_with_assist` 18 = **93
primary**, `def_tackle_assists` **80**, combined **173**. The seven combined
leaders below match
[PFR's year-by-year combined-tackle leaders](https://www.pro-football-reference.com/leaders/tackles_combined_year_by_year.htm)
for 2018–2024. Foye Oluokun 2021 is file solo 88 + with_assist 14 = 102
primary, 90 assists, 192 combined, which is NFL.com's TKL 102 / SOLO 88 /
AST 90 / COMB 192.

**What the columns are.**

- A primary tackle is `def_tackles_solo` + `def_tackles_with_assist`. That sum
  is the official TKL: the NFL gamebook's TKL column and NFL.com's season TKL.
  Oluokun 2021 is 102. Singleton, DEN vs LAC, 2022 week 6, is gamebook TKL 19.
  The file's `def_tackles_solo` alone is the narrower NFL.com season SOLO
  (Oluokun 88; Singleton's week is 14, and 14 + 5 with_assist = the TKL of 19).
  ESPN's box for that Singleton game labels 19 as SOLO, i.e. the TKL.
- An assist is `def_tackle_assists` (gamebook AST, NFL.com AST).
- A combined tackle is primary + assist. That is the NFL.com combined total,
  and it is the total `statcheck.leadTackles` is currently set beside
  (`nfl: 180` in `docs/baselines.json`). Franklin's combined is 75 + 18 + 80
  = 173. Solo + assists with `with_assist` left out is 155 on that same season.
- A sack credit is `def_sacks`. Every non-zero weekly value in this window is
  a multiple of 0.5 (6,461 integers, 1,776 half-steps, nothing else). A shared
  sack stays 0.5. The column does not hand the whole sack to one of the two
  players. The engine's `sacks++` is a different unit. This section reports
  the official credit and does not turn a half into a whole.

#### Single-game target share

Share = the player's `targets` / the sum of `targets` for his `team` in that
`game_id`. The row is kept when the player has at least one target and the
team has at least 20 pass `attempts`. n = 29,194 player-games inside 3,613
team-games. 97 of 3,710 team-games have fewer than 20 attempts and are out.
The file's own `target_share` matches this ratio on all 29,194 rows.

| window | p95 | p99 | p99.9 | max |
|---|---|---|---|---|
| 2018–2024 | **30.0%** | **38.7%** | **48.6%** | **66.7%** |
| 2021–2024 | **30.6%** | **39.1%** | **50.0%** | **66.7%** |

The maximum is Malik Nabers, NYG vs WAS, 2024 week 2: 18 of 27 targets, with
28 team attempts.

These percentiles cover every targeted player, so most of the distribution is
role players. On the same 3,613 team-games, the leading target-getter's share
has median 28.1%, p95 41.0%, p99 48.0%, and the same 66.7% maximum
(2018–2024). The 30% p95 above is a statement about all targeted players. It
sits on an ordinary week for the player who led his club's targets that day.

**Single-game target count, no attempt filter.** The maximum is **23**,
Garrett Wilson, NYJ vs MIN, 2024 week 5, with 13 receptions. The ESPN box score
for that game lists 23 targets. The Jets.com recap of the same game said 22.

#### Season target share of each club's #1

For each team-season, the player with the most targets on that club, divided
by the club's targets. A traded player's weeks count on the club he played
them for.

| window | n | mean | p90 | max |
|---|---|---|---|---|
| 2018–2024 | 224 | **23.2%** | **28.8%** | **33.1%** |
| 2021–2024 | 128 | **23.5%** | **29.3%** | **33.0%** |

The pooled maximum is Michael Thomas, NO, 2019: 185 of 559 targets. The
17-game maximum is Davante Adams, LV, 2023: 175 of 531.

#### Single-game receptions

On REG player-weeks with at least one target (n = 29,836; 17,396 in
2021–2024), p99.9 is **13** and the maximum is **18**. Both windows give
p99.9 = 13. The maximum is Keenan Allen, LAC vs MIN, 2023 week 3: 18
receptions on 20 targets. On every REG row in the file, zeros included
(n = 122,210), the maximum is still 18 and p99.9 is **12** (11 in 2021–2024).
The targeted population is the reception tail recorded here. The all-rows
figure moves with how many non-receivers the file contains.

#### Primary tackles, and the combined total beside `nfl: 180`

Season primary leader, his primary tackles, and his share of his club's season
primary tackles. The combined leader is the player whose primary + assists is
highest. Each of these seven played that season for one club. PFR's combined
leader matches the last column in every year.

| year | primary leader | primary | team primary | share | combined leader | combined |
|---|---|---|---|---|---|---|
| 2018 | Shaquille Leonard, IND | 111 | 750 | 14.8% | Shaquille Leonard, IND | 163 |
| 2019 | Budda Baker, ARI | 104 | 776 | 13.4% | Bobby Wagner, SEA | 159 |
| 2020 | Zach Cunningham, HOU | 106 | 736 | 14.4% | Zach Cunningham, HOU | 164 |
| 2021 | Jordyn Brooks, SEA | 109 | 831 | 13.1% | Foye Oluokun, ATL | 192 |
| 2022 | Foye Oluokun, JAX | 128 | 748 | 17.1% | Foye Oluokun, JAX | 184 |
| 2023 | Foye Oluokun, JAX | 111 | 705 | 15.7% | Bobby Wagner, SEA | 183 |
| 2024 | Jamien Sherwood, NYJ | 98 | 706 | 13.9% | Zaire Franklin, IND | 173 |

Primary leaders run **98–128**. Combined leaders run **159–192**. The `nfl:
180` on `statcheck.leadTackles` sat inside the combined range. It is a
combined total. The sim's `tackles` field is one whole credit per stop and has
no assist (§5.11). 180 is the number on the combined column.

**Signed 2026-11-10 — the tackle is a primary tackle.** The sim keeps crediting
the stop the player makes himself. An assist is not added, and a combined
total is not added. `statcheck.leadTackles` no longer uses 180. Its reference
is the mean of the seven primary leaders above, 767 / 7 = **109.6**, recorded
as **110**, with tolerance **18**. The acceptance band is 92–128. That
tolerance is the distance from 110 to the traced maximum, Oluokun's 128, so
98 and 128 both sit inside the band and the band does not extend above 128. The old 165.2 ± 40 was the sim's own panel,
set beside the combined figure. The weighted draw now bends once a defender's
share of his club's tackles climbs past these tails. The game knee is the
team-game leader's p90, **21.2%**, and one e-fold lands on Zack Baun's maximum,
11 of 31. The season knee is the club-#1 maximum, **17.1%** (128 of 748), and
one e-fold is the 3.2-point gap from the club-#1 p90 (13.9%) to that maximum.
The shape is the same exponential used for target share, and it is not a cap.
A sack, a forced fumble, and a contested catch still name the player who
made the play. Only the weighted tackle draw bends.

#### Which plays record an own tackle

Signed 2026-11-11. A scoring play credits no tackle. On any other play the
engine credits one at the rate below, and the hit is unchanged.

**Dataset.** nflverse `play_by_play_YYYY.csv.gz`, seasons 2021–2024, REG
rows, from
<https://github.com/nflverse/nflverse-data/releases/download/pbp/>.
`play_deleted` was not set on any row that entered the counts below.

| file | bytes | SHA-256 |
|---|---|---|
| play_by_play_2021.csv.gz | 19,022,201 | `e8743a568f99667a8bdcd29ba12224ee1782ad2b7916bee78ee335c099383739` |
| play_by_play_2022.csv.gz | 19,093,961 | `0c69a71eb39498956c7b1d5c1ca52ce7fe679934a95d1af249facb5ea9829ea4` |
| play_by_play_2023.csv.gz | 19,169,807 | `4649804ee0f0a40b41e51ec75a1ce921949d7fab5459213488656b92f78560e8` |
| play_by_play_2024.csv.gz | 19,362,351 | `23370d5d10f8104d80d46a1fc5e61f4f6f5a3263fe96fe2dd629913cfcb08c06` |

An own tackle is a non-empty `solo_tackle_1_player_id`,
`solo_tackle_2_player_id`, `tackle_with_assist_1_player_id`, or
`tackle_with_assist_2_player_id`. That is the play-level form of solo +
`def_tackles_with_assist`. An `assist_tackle_*` id with none of those set is
not an own tackle. A play is a rush when `rush_attempt` is 1 and it is not a
kneel and not a sack. A completion is `complete_pass` 1 and not a sack. A
sack is `sack` 1. Scoring is `touchdown` 1 or `safety` 1.

Non-scoring plays, own-tackle rate:

| family | own tackle | plays | rate |
|---|---|---|---|
| rush | 41,275 | 55,037 | **0.749950** |
| completion | 38,002 | 43,993 | **0.863819** |
| sack | 4,594 | 5,213 | **0.881258** |

Scoring plays in the same families: rushes 37/2,023 (0.018), completions
16/3,170 (0.005), sacks 47/52 (0.904). The engine credits none of those.
The sack row is a safety. It usually does carry an own tackle. There are 52
such plays in four seasons.

Of the 13,762 live rushes with no own tackle, 13,289 are assist-only: the
description credits two defenders with a semicolon, and neither id is a solo
or a tackle-with-assist. Out of bounds is not that set. Live rushes are out
of bounds on 4,271 plays, and 4,038 of those still have an own tackle.
Completions are the same shape: 5,991 with no own tackle, 4,726 of them
assist-only, 1,536 both out of bounds and without an own tackle.

Team primary tackles, same 2021–2024 weekly files as
`docs/milestone-reference.json`, one total per club-season (n = 128): min
622, p10 659, median 712, mean **712.3**, p90 763, max 831. By year the means
are 721.4, 724.9, 722.1, 680.7. The 705–831 span in the leader table above is
the seven clubs that produced the primary leader, 2018–2024, not the range
of every club. `docs/milestone-reference.json` now counts primary tackles.
In this window a player-game reaches 15 primary tackles 3 times and 20 never.
A player-season reaches 150 or 180 never. The primary single-game maximum
remains 19 and the primary season maximum in the longer §5.13 window remains
128.

Across all 224 clubs, the #1 primary tackler's share of his club's primary
tackles has mean **11.2%**, median 11.1%, p90 13.9%, max **17.1%** (Oluokun,
2022, the primary-leader row above). The 2021–2024 mean is 11.2% as well. No
club-season reaches 20%.

**Single-game primary maximum: 19.** Alex Singleton, DEN vs LAC, 2022 week 6:
14 solo + 5 with_assist, plus 2 assists (combined 21). The NFL gamebook lists
TKL 19, AST 2, COMB 21. The combined single-game maximum in this window is
**21**, Singleton in that game and Roquan Smith, BAL, 2023 week 10 (14 primary
+ 7 assists).

#### Assists per tackle play, at team level

A tackle play here is one primary credit, so the rate is team assists / team
primary tackles. Play-weighted within each season, each primary tackle counting
once:

| year | assists per primary tackle |
|---|---|
| 2018 | 0.394 |
| 2019 | 0.455 |
| 2020 | 0.488 |
| 2021 | 0.562 |
| 2022 | 0.557 |
| 2023 | 0.548 |
| 2024 | 0.651 |

Pooled 2018–2024 the rate is **0.522**. The mean of the 224 team-season ratios
is 0.524. Pooled 2021–2024 it is **0.578** (mean of those 128 team-season
ratios, 0.580). The rate rose from 0.394 to 0.651, so 0.522 averages a moving
series. The 17-game sim sits next to the later years.
`def_tackles_with_assist` is 11.4% of primary tackles over the whole window,
and it is not the partner of the assist column: assists per `with_assist`
credit run from 3.5 to 6.8 by year. The assist in the rate above is
`def_tackle_assists`.

#### Sack maxima, official credits

`def_sacks`, in half-sack steps. These are the maxima of that credit.

| | maximum | who |
|---|---|---|
| single game | **6.0** | Khalil Mack, LAC vs LV, 2023 week 4 |
| season | **22.5** | T.J. Watt, 2021 |

Season leaders by year, same credit: 2018 Aaron Donald 20.5, 2019 Shaquil
Barrett 19.5, 2020 T.J. Watt 15.0, 2021 T.J. Watt 22.5, 2022 Nick Bosa 18.5,
2023 T.J. Watt 19.0, 2024 Trey Hendrickson 17.5. Mack's 6.0 is an integer
weekly total. The season maximum includes one half-sack. Both stay official
credits. AP's account of the Chargers–Raiders game on 2023-10-01 is the same
6 sacks.

#### The "fifth of his team's stops" comment

`lib/core/sim/game.ts` lines 1300–1302, on the run-play tackle draw:

> Tackles were spread too evenly across nineteen defenders, so nobody ever
> led the league. Real front sevens funnel run tackles to the linebackers,
> and one player takes close to a fifth of his team's stops.

A fifth is 20%. On all primary tackles in this file — the weekly feed does
not separate run stops from pass stops — the leading tackler in a team-game
takes a mean **16.4%** of that game's primary tackles (median 15.9%, p90
21.2%, max 35.5% on Zack Baun, PHI vs GB, 2024 week 1, 11 of 31). The
2021–2024 mean is 16.5%. In 16.8% of the 3,710 team-games the leader's share
is at least 20%. Over a season the club's #1 takes a mean **11.2%**, and the
highest club-season in the window is 17.1%. The measured centers are 16% for
a game and 11% for a season. Twenty percent is near the single-game p90 and
above every season share in the window. The comment's run-only wording is
unmeasured here; this file has no run/pass split on a tackle.

**SHA-256** of the three seasons not already listed in
`docs/milestone-reference.json`:

- 2018 `37f857a8ef540f35dd299fd2ebb3052ccf95a5639d2bbfa5b703fe9120e3af8a` (1,155,967 bytes)
- 2019 `bd5d2e99c0b9f34a9d6fea7ebccd1c207112374b801412be03b776e158c34826` (1,155,384 bytes)
- 2020 `c1206df91ca88c0c7ef37809bcef132267b75823c83f3620639d6510a4435411` (1,176,924 bytes)

### 5.14 Kicking-game events and special-teams tackles — traced, not locked

Traced 2026-11-13 for `docs/proposal-kicking-game-events-2026-11-11.md` and
`docs/proposal-special-teams-tackles-2026-11-11.md`. Nothing here is built,
gated or in `docs/baselines.json`. Every axis stays **ungated** until Matt
signs a build.

**Dataset.** The same four nflverse `play_by_play_YYYY.csv.gz` files as
§5.13's own-tackle table (2021–2024, REG rows; SHA-256 and byte counts
identical to that table). `play_deleted` was not set on any counted row.
Games: 272 / 271 / 272 / 272. Kickoff rows are `kickoff_attempt` 1 (free kicks
after a safety included). An onside kick is a kickoff whose `desc` contains
"onside". A kickoff is *returned* when `kickoff_returner_player_id` is set
and it is not a touchback, a fair catch or an onside kick. A punt is
*returned* when `punt_returner_player_id` is set and it is not a fair catch,
touchback or block. Return yards are `return_yards` on returned rows.

#### Kickoff rule eras

The window holds three kickoff rule sets. The rule statements below come from
NFL announcements as reported in search excerpts; operations.nfl.com and
nfl.com were not reachable from the session that wrote this, so the pages
themselves were not read. Cite the rulebook before building on the geometry.

- **2021–2022:** no kickoff rule change in the window; touchback at the 25
  (the 2024 sources below describe the 30 as a change from the 25).
- **2023:** a one-year trial approved 2023-05-23 (reported by CBS Sports,
  https://www.cbssports.com/nfl/news/nfl-rule-changes-kickoffs-instant-replay-fourth-down-reviews-among-adjustments-for-2023,
  and NBC Sports PFT,
  https://nbcsports.com/nfl/profootballtalk/rumor-mill/news/nfl-approves-putting-ball-on-25-yard-line-following-fair-catches-on-kickoffs):
  a kickoff fair caught behind the receiving team's 25 is spotted at the 25.
- **2024:** the "Dynamic Kickoff" (NFL.com,
  https://www.nfl.com/news/2024-nfl-season-explaining-rules-for-new-dynamic-kickoff;
  NFL Football Operations,
  https://operations.nfl.com/updates/football-ops/new-nfl-kickoff-rule/):
  touchback at the 30; a kick landing short of the landing zone is treated
  as out of bounds (ball at the 40); onside kicks only by a trailing team in
  the fourth quarter, declared to the officials. A later operations update
  says the Dynamic Kickoff was made permanent and lets a trailing team declare
  an onside kick at any time; that is outside this window.

The engine's touchback at the 25 (`TOUCHBACK_YARDLINE`, `game.ts`) matches
the 2021–2022 era. Kickoff rates must name an era; they are not pooled.

#### Kickoffs (non-onside)

| era | kickoffs | per team-game | touchback | fair catch | returned | return TD / returned | return yards mean (sd, median) |
|---|---:|---:|---:|---:|---:|---:|---|
| 2021–22 | 5,369 | 5.05 | **0.5981** | 0.0002 | 0.3926 | 14 / 2,108 = **0.0066** | **22.51** (11.21, 21) |
| 2023 | 2,657 | 4.96 | 0.7414 | 0.0342 | 0.2205 | 5 / 586 = 0.0085 | 23.06 (10.77, 22) |
| 2024 | 2,753 | 5.15 | 0.6549 | 0.0004 | 0.3327 | 6 / 916 = 0.0066 | 27.57 (10.38, 26) |

Per team-game counts all kickoffs, onside included. By season, touchbacks
were 1,598 / 1,613 / 1,970 / 1,803 of 2,779 / 2,703 / 2,698 / 2,803 kickoffs.

#### Onside kicks

| era | attempts | recovered | rate | of which Q4 last 5:00, kicking side trailing |
|---|---:|---:|---:|---|
| 2021–23 | 154 | 14 | **0.0909** | 126 attempts, 10 recovered (0.0794) |
| 2024 | 50 | 3 | 0.0600 | 44 attempts, 2 recovered |

Across 2021–24, 197 of 204 onside attempts were by a trailing team and 170
came in the last 5:00 of the fourth quarter. No recovery was returned for a
touchdown (`own_kickoff_recovery_td` 0). By season: 57 / 56 / 41 / 50
attempts, 9 / 3 / 2 / 3 recovered. The kicking side is `defteam` on a
kickoff row; its margin is `-score_differential`.

#### Onside attempt rate by situation — traced 2026-11-19, not locked

Matt signed this table as the Stage 2 onside attempt rate on 2026-11-19. Nothing is built or gated on it yet.

Added for kicking-game Stage 2 (`docs/decisions-kicking-game-2026-11-19.md`,
line B3). The table above counts attempts. This one gives the denominator:
every kickoff by a trailing club in the fourth quarter, and how many of them
were onside. Same definitions as above (`kickoff_attempt` 1, onside by `desc`,
the kicking side is `defteam`, its margin is `-score_differential`, clock is
`game_seconds_remaining`). 2021–23, REG.

Onside kicks over kickoffs, by clock left and the kicking club's deficit:

| clock left | down 1–8 | down 9–16 | down 17+ |
|---|---:|---:|---:|
| 15:00–5:01 | 0 / 219 | 6 / 89 | 10 / 40 |
| 5:00–3:01 | 1 / 58 | 18 / 26 | 6 / 11 |
| 3:00–2:01 | 8 / 26 | 7 / 7 | 3 / 11 |
| 2:00–1:01 | 28 / 29 | 13 / 13 | 2 / 6 |
| 1:00–0:00 | 30 / 31 | 8 / 12 | 1 / 5 |

Pooled windows, down 1–16:

| window | onside / kickoffs | rate | recovered |
|---|---:|---:|---:|
| last 5:00 | 113 / 202 | **0.559** | 9 |
| last 3:00 | 94 / 118 | **0.797** | 8 |
| last 2:00 | 79 / 85 | **0.929** | 8 |

What the rows say:

- **One coin over the last 5:00 has the wrong shape.** A club down one score
  kicks deep until about 3:00 (1 of 58 between 5:00 and 3:01) and kicks onside
  almost every time under 2:00 (58 of 60). A club down two scores kicks onside
  from 5:00 in (46 of 58).
- A club down 17 or more rarely tries (12 of 33 in the last 5:00).
- 141 of the 153 onside kicks in 2021–23 are in this table. The other 12 were
  not by a trailing club in the fourth quarter.
- Volume: a trailing club kicked off in the last 5:00 **235** times in 1,630
  team-games, **0.144** a team-game; **202** of those were down 1–16, **0.124**.
  The engine measured 0.090 a team-game for that row on 2026-11-11, before
  #257. The engine has fewer late trailing kickoffs than the league. A finding,
  not tuned.
- 2024, for reference only (a different rule: the kick must be declared): 40 of
  79 in the last 5:00 down 1–16, 31 of 38 in the last 2:00.

**Files.** The four nflverse files were downloaded again on 2026-11-19 and
have been republished since the block above was written. Their bytes and
SHA-256 differ from the §5.13 table:

| file | bytes | SHA-256 |
|---|---:|---|
| play_by_play_2021.csv.gz | 19,537,756 | `c4d090bad9c7a73c43be227aad27f1f0c2ce08a73f213447ba4cce9d61fc92e6` |
| play_by_play_2022.csv.gz | 19,589,505 | `b5ed86bb48777dbbad57609dcd3203237d913c5fd6cd8de9d1712e5a3538dcd7` |
| play_by_play_2023.csv.gz | 19,668,734 | `a5d1e76aa3f3857b356edd9de33cefb73bfd23f1cfbf3d5354f7a69e70fe80e9` |
| play_by_play_2024.csv.gz | 19,570,836 | `04a20f23586401dc33f938d5f6c38447f4bf939c61a2308290862a0c4d0ce977` |

Against the block above, the new files give 2,777 / 2,698 / 2,698 / 2,803
kickoffs (was 2,779 / 2,703 / 2,698 / 2,803), 56 / 56 / 41 / 50 onside kicks
(was 57 / 56 / 41 / 50) and 9 / 3 / 2 / 3 recovered (unchanged). 2021–23 is
**153** attempts, **14** recovered, where the block above has 154 and 14. The
rows above were not recomputed. The one-kick difference is the republished
2021 file, not a change of definition.

#### Punts (2021–24 pooled)

No punt rule changed in the window that the rows show; by-season rates are
stable (below), so punts pool.

| quantity | value |
|---|---|
| punts / per team-game | 8,587 / **3.95** |
| blocked | 42 / 8,587 = **0.0049** (12 / 12 / 6 / 12 by season); 0 returned for a TD, 3 safeties |
| touchback | 614 = **0.0715** |
| returned, of punts not a touchback and not blocked | 3,677 / 7,931 = **0.4636** |
| fair catch / downed / out of bounds | 2,352 / 1,049 / 854; fair-catch share of the three = **0.5528** |
| return TD / returned | 21 / 3,677 = **0.0057** |
| return yards on returned punts | mean **9.28**, sd 9.57, median 8 |

#### Field goals and extra points (2021–24 pooled)

| kick | attempts | blocked | blocked / attempts | blocked / not made | blocked, returned for TD |
|---|---:|---:|---:|---:|---:|
| FG | 4,264 | 78 (15 / 28 / 17 / 18) | **0.0183** | 78 / 639 = **0.1221** | 0 |
| XP | 4,854 | 31 (5 / 7 / 7 / 12) | **0.0064** | 31 / 247 = **0.1255** | — |

Defensive two-point returns (`defensive_two_point_conv`): **3** in four
seasons. `defensive_extra_point_conv`: 0.

#### Special-teams tackles — the 712.3 already contains them

Counting own tackles (§5.13's definition: a non-empty `solo_tackle_1/2` or
`tackle_with_assist_1/2` id) per club-season by the tackler's
`*_team` column over every REG play reproduces §5.13's weekly team total:
**712.2** (n = 128; by year 721.3 / 724.9 / 722.1 / 680.7, against the
weekly 721.4 / 724.9 / 722.1 / 680.7). Of that:

| split | own tackles per club-season |
|---|---:|
| kickoff and punt plays (`kickoff_attempt` or `punt_attempt`) | **44.59** (48.75 / 48.12 / 38.75 / 42.72) |
| every other play | **667.7** (672.6 / 676.8 / 683.3 / 638.0) |

So the weekly 712.3 includes special-teams tackles, and a scrimmage-only
engine should be read against **667.7**, not 712.3.

Own-tackle rate on a live, non-TD return: kickoff **2,740 / 3,585 = 0.7643**
(2021–23 0.7712, 2024 0.7440); punt **2,935 / 3,656 = 0.8028**.

#### The engine's untraced constants against these rows (finding, not tuned)

| `game.ts` | engine | traced |
|---|---|---|
| kickoff touchback | 0.62 | 0.5981 (2021–22) |
| kickoff return TD | 0.0055 | 0.0066 |
| kickoff return yards | normal(23, 8), 5–45 | mean 22.51, sd 11.21 (2021–22) |
| punt returned, of landings not a touchback | 0.55 | 0.4636 |
| punt return TD | 0.004 | 0.0057 |
| punt return yards | normal(8, 7), 0–40 | mean 9.28, sd 9.57 |

None of these constants is changed by this block.

### 5.15 Receiving roles and punt field position (2021–24 REG, diagnostic)

Use [nflverse season player stats](https://github.com/nflverse/nflverse-data/releases/tag/stats_player),
one row per player and year, regular season only. Sum targets (69,860)
and attempts (72,907) separately. The 4.18% residual includes passes
without an identifiable target. It does not measure intentional throwaways.
For each listed minimum, take separate medians of receptions/targets,
receiving yards/receptions (positive catches), and receiving yards/targets.
The final three columns use all players at the position, without the cutoff.
Depth is (yards − yards after catch)/receptions using pooled sums.

| Position | Min targets | N | Catch % | Y/C | Y/T | Target share % | Depth | YAC/catch |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| WR | 60 | 290 | 64.05 | 12.69 | 8.10 | 59.60 | 8.18 | 4.36 |
| TE | 40 | 145 | 70.12 | 10.36 | 7.44 | 21.47 | 5.43 | 4.90 |
| RB | 30 | 176 | 78.45 | 7.35 | 5.58 | 18.25 | -0.43 | 7.82 |

For the same player sample and minimum targets, sort each column
independently. Select zero-based round-to-even((N−1) × percentile).
For the leaders, take each season's maximum independently for targets,
receptions and yards and average the four maxima. These are descriptive
checks on the spread, especially the limited upper TE tail, not hard caps.

| Position | Targets p10/50/90 | Yards p10/50/90 | Y/T p10/50/90 | Mean annual leaders T/Rec/Yds |
|---|---|---|---|---|
| WR | 64/97/147 | 479/787/1229 | 6.30/8.10/9.83 | 182.8/133.8/1815.8 |
| TE | 43/69/112 | 302/496/884 | 5.88/7.44/9.02 | 150.2/110.8/1228.2 |
| RB | 33/49/75 | 170/287/466 | 4.33/5.61/7.54 | 101.2/83.8/642.8 |

Use [nflverse play by play](https://github.com/nflverse/nflverse-data/releases/tag/pbp)
for the same seasons. Filter season_type REG, punt_attempt 1, remove
no_play and blocks. Group on 100 − yardline_100. Average touchback,
kick_distance and punt_inside_twenty. Among non-touchbacks classify
the residual after fair catches, downed and out-of-bounds kicks as returns.
The refreshed files differ from §5.14 by one classified return.

| Line | N | TB % | Gross | Inside 20 % | Return % |
|---|---:|---:|---:|---:|---:|
| 1–29 | 3293 | 1.06 | 50.11 | 6.04 | 62.37 |
| 30–39 | 2273 | 5.63 | 49.52 | 38.72 | 52.12 |
| 40–49 | 1655 | 13.11 | 44.95 | 68.16 | 28.86 |
| 50–59 | 1143 | 16.54 | 37.99 | 79.00 | 10.69 |
| 60+ | 181 | 24.86 | 32.46 | 70.72 | 8.09 |
| All | 8545 | 7.19 | 46.96 | 37.89 | 46.38 |

[2026 NFL Rule 11, Section 6, Article 3](https://static.www.nfl.com/image/upload/fl_attachment/league/tqivdkzt9mu6wdgsh1ku.pdf#page=51)
places a punt touchback at the receiving 20. Free kicks have separate rules.

### 5.16 Play selection and starter cohorts (simulation diagnostic)

These are internal model references, not new NFL targets. Use §5.15 for
the historical receiving and kicking comparisons. On 6e61cc6, create
economy v2 leagues with team 12, preset 2 and firing off. Use seeds
777, 2095580268, 737157368, 1244109482, 1751061596 and 110530063.
Run simulatePriorSeason and advance 12 full seasons. After each regular
week take the first STARTERS[pos] players on each depth chart, pool their
raw attributes, then round each position/attribute mean to an integer.
The opening means in OPENING_SKILLS are the first-season reference.
TE elusiveness really averaged 43.93, separate from TE speed of 79.08.
Do not substitute the players with 25+ snaps for the depth-chart sample.

Over those seasons points per team fell from 21.97 to 20.12 on roughly
62–63 plays per game. QB accuracy fell from 74.99 to 71.99 by year five.
Center pass blocking fell from 78.46 to 70.99 and kicker accuracy from
75.09 to 61.71 by year twelve. CB awareness rose from 72.01 to 75.32 by
year eight. Fixed skill comparisons consequently shifted passing, line
play and special teams together. The franchise simulation takes a single
league reference after camp for returning leagues. It uses a bounded common
difference for selected attributes before scheme and fatigue. Neither
ratings nor scores are rewritten. Specialist limits allow for the larger
measured turnover in those cohorts. New leagues start on their raw scale.
An existing midseason save without a reference waits until next kickoff.

Follow-up on 80b5441, seed 777, same franchise settings. Sort all active
and unsigned non-prospects at each position by raw overall at kickoff.
Even the best 32 kickers averaged 62.5 in year 12 versus 75.3 at launch.
Punters fell from 77.2 to 66.1, centers from 79.3 to 74.8 and backs from
81.8 to 74.3. The shortage persists even with perfect lineup selection.
The new grade curve targets incoming board players in those groups, with
no lift from 84 up. A guard comparison uses the same opening depth sample
(74 strength, pass block and run block). Seasonal adjustments taper at
half the remaining distance to 0 or 99 to preserve player ordering.

The six §5.16 seeds at 8cba7ff had first-season weekly QB1 means of
75.02 speed, 75.93 agility and 75.33 acceleration. On seeds 777,
110530063, 737157368 and 1244109482 the average chance of escaping a
sack opportunity fell from 29.82% to 26.00% over 12 seasons even as
pressure fell from 33.80% to 33.12%. Include these three skills in the
same annual comparison. As context, the §5.15 season files sum to 5,265
sacks suffered and 255,049 rushing yards across 2,174 team-games
(2022 had one canceled game), or 2.42 and 117.32 respectively.

For play selection, start the schedule without reconstructing history.
Simulate both perspectives of every Week 1 game at four RNG seeds per
matchup (league seed + 53 × game id + 0..3). Compare automatic calls with
a run at two or fewer yards to go and a pass otherwise. In 16 independent
leagues (2,048 perspectives), the old strategy gained 3.22 points of margin
over automatic calls. The defensive response uses prior first and second
downs, excluding short yardage, end-of-half hurry-up, overtime and late
multi-score margins. Parameters are modeling choices, not measured NFL
coverage rates. Both teams can draw the read, regardless of who calls plays.
No signed threshold changes.

### 5.17 Situational play calls and opening depth

Use the §5.15 [nflverse play-by-play files](https://github.com/nflverse/nflverse-data/releases/tag/pbp)
from 2021–24. Pool REG quarters 1–4 with play_type pass or run, known
yards_gained, down 1–4 and positive ydstogo. Exclude qb_kneel and qb_spike.
Count qb_dropback = 1 including sacks and scrambles. Cells show dropback %
and total plays. These are unconditional observations. Clock, score, weather,
coach preferences and defensive reads still affect individual decisions.

| Down | 1 yard | 2 | 3–4 | 5–7 | 8+ |
|---|---:|---:|---:|---:|---:|
| 1 | 23.85 / 566 | 32.80 / 314 | 33.48 / 681 | 38.17 / 1391 | 51.35 / 55684 |
| 2 | 30.85 / 2515 | 37.55 / 2184 | 45.42 / 5535 | 58.69 / 11564 | 72.79 / 22742 |
| 3 | 25.48 / 3375 | 63.29 / 2356 | 83.82 / 4548 | 92.34 / 6603 | 92.43 / 10748 |
| 4 | 27.88 / 1216 | 78.44 / 473 | 94.29 / 508 | 93.63 / 377 | 96.32 / 489 |

On third down the share gaining at least ydstogo was 69.78%, 57.34%,
49.30%, 40.09% and 22.80% respectively. This excludes penalty-only first
downs. The engine uses rounded starting probabilities, with sparse long
fourth downs pooled. No change to the decision to punt or kick.

On third-and-one, runs gained the line 73.00% of the time and dropbacks
60.35%. On third-and-two the corresponding rates were 61.27% and 55.06%.
After updating calls alone on the six §5.16 seeds (first two regular
seasons), runs still gained the line 82.67% and 75.22% of the time.
Model a crowded front with a 0.85-yard reduction in the mean of the base
run distribution outside the 12 on third or fourth with 1–2 to go. Inside
the 12 keep the existing compression. Remove the automatic completion
bonus on those short conversion downs. These choices apply to both sides.

On c3a22bf with the six §5.16 seeds take the first depth-chart QB on all
32 clubs at the start of the first regular season before playing Week 1.
Across 192 starters, accuracy averaged 77.37, power 77.16, decisions 78.11,
awareness 78.53, speed 77.25, agility 78.15 and acceleration 77.46.
Compare returning kickoff QBs with these rounded kickoff values. The
weekly sample includes replacements and remains a separate diagnostic.

The incoming K and OG lifts are model choices based on the §5.16 supply
diagnostic. Include camp kickers, with the same taper as board kickers.
For §5.15 receiving, apply a smooth reduction above 12% of team targets
for an individual back. Ten excess targets set the decay scale and the
multiplier approaches 0.65. These are design parameters, not NFL rules.

### 5.18 Long-yardage decisions, substitutions and position supply

Use the same 2021–24 [nflverse play-by-play](https://github.com/nflverse/nflverse-data/releases/tag/pbp)
sample and gain definition as §5.17. On third down with 5–7 yards to go,
92.34% were dropbacks and 40.09% gained the line. At 8+ those rates were
92.43% and 22.80%. At 5ff16e0, using the six §5.16 seeds for the first
two regular seasons, those pairs were 85.38% / 43.70% and 86.56% / 25.88%.
The old upper bound of 93% was close to the *average* before accounting
for weather and conservative game plans. Retain a chance to run, attenuate
playbook and weather shifts and let defenses anticipate throws from five
yards out. Shorten underneath routes on long conversion downs. These
choices apply symmetrically to automatic calls and both defenses.

To isolate sacks, repeat §5.16 on 5ff16e0 with 777, 110530063, 737157368
and 1244109482. Average the per-league regular-season mean of the pressure
and conditional escape probabilities at the sack check. In Years 1 and
12 respectively, pressure averaged 33.87% and 33.10%, escape 29.80%
and 31.97%. Effective passing accuracy rose from 75.30 to 77.55.
The kickoff comparison now includes QB2. On the six §5.16 seeds the
192 opening second-string quarterbacks averaged 65.10 accuracy, 66.21
power, 65.89 awareness, 65.83 decisions, 65.43 speed, 66.09 agility
and 65.88 acceleration. Blend QB1 and QB2 shifts 80/20 before bounding
the league adjustment. This is a modeling weight, not a playing-time quota.

In those four diagnostic leagues, 22 of the top 128 kickers by OVR were
unsigned at Year 2 kickoff versus seven at launch. After cutdown allow
one-for-one preseason claims for a healthy accuracy upgrade with a clear
scouting advantage. Keep the existing financial and waiver priority rules.
For backs use the §5.15 receiving sample. Among backs with 30+ targets
the 90th percentile was 75 targets and 466 yards, and the mean annual
leader had 643 yards. At 5ff16e0 across 24 five-year leagues those figures
were 75, 461 and 596. Better receiving skills now soften the high-volume
penalty without eliminating it. All coefficients are design choices.

### 5.19 Specialist aging and coverage at kickoff

Join [nflverse regular-season player stats](https://github.com/nflverse/nflverse-data/releases/tag/stats_player)
to [annual rosters](https://github.com/nflverse/nflverse-data/releases/tag/rosters)
by season and player_id = gsis_id for 2019–24. Take kickers with 15+ FG
attempts in consecutive seasons. Group by age on September 1 of the first
year, then average each kicker's change in makes / attempts in percentage
points. Counts show repeat qualifiers out of all eligible first years.

| Age | Pairs / eligible | Mean change (pp) |
| --- | ---: | ---: |
| 18–24 | 20 / 29 | +0.49 |
| 25–29 | 65 / 73 | +0.20 |
| 30–34 | 31 / 36 | −1.09 |
| 35+ | 15 / 22 | −3.87 |

Survivors are selected and distances vary. This supports a later decline in
technique, without translating percentage points into grades. At d02f0ea
the eight long-panel leagues returned 192 of 256 starting kickers in Year 2.
They lost 1.62 accuracy grades on average (3.51 among 55 aged 30–34).
The 64 replacements averaged 67.94 vs 68.36 for departing starters.
For v2 kickers, retain the existing peak for growth and physical fade,
then start the graded decline curve at age 31 or two years after peak,
whichever comes later. This is a model assumption. Keep the existing
variance, potential limits and retirement rules.

For the pass defense comparison, repeat the six §5.16 seeds at Week 1
after prior-season simulation (v2, team 12, preset 2, firing disabled).
Average coverage, speed and awareness over the first two LBs, three CBs
and two safeties on each depth chart. LB (384) averaged 74.84/75.27/74.51,
CB (576) 73.39/72.96/72.81 and S (384) 74.72/74.16/74.48. Round each
mean to the nearest grade for the existing frozen league adjustments.
Include deep help in that comparison. Individual differences still matter
and the comparison leaves saved player attributes intact.

Repeat that opening sample for the two starters at each front position
(384 per group). OT pass and run blocking averaged 75.15 and 74.85.
LB tackling and pursuit were 75.30 and 74.79. EDGE pass rush,
acceleration, pursuit and strength were 75.29/75.40/75.07/75.08,
DT 75.03/74.34/75.23/74.70. In 16 additional leagues (seeds
14001901–14001916) on 47982a5 the unadjusted DT pass-rush grade fell
3.59 from Years 1–3 to 18–20. Sacks fell 0.093 per team-game and
rushing TDs rose 0.030. Use the same kickoff comparison for the front
as for the secondary. The 16 leagues are now development data.

In those leagues, raw kicker accuracy rose 3.20 grades over the same
windows even as field-goal percentage stayed similar. Extend the §5.17
kicker taper from 20 to 25 grades below 84 so fewer middle prospects
receive the maximum lift. The 25-grade span is a modeling choice.
The full lift for low grades and the top of the board are unchanged.

For kicks, use the same sampling unit as the play calculation. On
3baaf93 take all regular-season field goal attempts (80,219 in Year 1
and 80,696 in Year 2), first averaging within each league and then
across 72 leagues. These are the 24 short and eight long audit seeds
plus 14001901–14001916 and 27005401–27005424. Opening accuracy at
the kick averaged 76.22, power 76.84. Returning accuracy averaged
75.19 even though the weekly raw starter mean fell just 0.19. Round
the opening kick inputs to 76 and 77 for the existing comparison.
Leave the distance, weather, coaching and success formulas alone.

## 6. Starter availability — how much time a real starter misses

Added 2026-08-02 for `task/305-availability`. **PARTIAL: skill positions only.**
The OL and defensive cross-check from the nflverse injuries dataset is not yet
computed; those rows must be filled before any per-position rate outside
QB/RB/WR/TE is changed.

**Dataset.** nflverse `player_stats_YYYY.csv.gz`, 2018-2024, REG only
(<https://github.com/nflverse/nflverse-data/releases/download/player_stats/>).
The primary starter for a team-season is the leader in attempts (QB), carries
(RB) or targets (WR, TE); games appeared is the count of weeks with a stat row
for that player. n = 224 team-seasons per group.

**Validation.** Leading passers appearing in 16+ games reproduces at **45%**,
matching the independently computed anchor, as does the QB1 attempt-share
median of 89.4% in §5.3.

### 6.1 Games appeared, primary starter

| group | mean games | played 17 | 16+ | 14+ | under 14 |
|---|---|---|---|---|---|
| QB | 14.1 | 18% | 45% | 66% | 34% |
| RB | 14.7 | 19% | 43% | 75% | 25% |
| WR | 15.4 | 28% | 62% | 87% | 13% |
| TE | 14.2 | 13% | 35% | 69% | 31% |

**Caveat.** 2018-2020 are 16-game seasons, so the "played 17" column is
structurally impossible for three of the seven years and understates the true
17-game rate. The 16+ and 14+ columns and the mean are the load-bearing
figures; the 17 column is indicative only.

The headline is that a real primary starter misses roughly **three games a
season** — and a third of quarterbacks and tight ends miss four or more. This is
the mechanism behind §5's fat middle: a simulation whose starters play every
snap of every week hands ranks #5 through #20 a full season's volume that their
real counterparts never accumulate.

### 6.2 What the sim does instead

`rollWeeklyInjuries` (`lib/core/season/injuries.ts`) prices a week of exposure
as `0.0205 x workload x POSITION_RISK[pos] x durability x age x staff`, clamped
to [0.0008, 0.09], then multiplied by `medicalHazard` (Wave 4.0 Packet 5;
clean = 1; proposed, unsigned — §4). Draws are on a child stream keyed
(seed, season, week, "medical", playerId). For a healthy 25-year-old starting quarterback at typical
snap load that is about **0.018 per week**, so over a 17-week season the
expected number of injuries is ~0.31 and roughly **73% of starting quarterbacks
finish the season having missed nothing** — against a real 18%.

`POSITION_RISK` is the legitimate per-position lever and already exists:

    QB 0.75  RB 1.35  WR 1.20  TE 1.05  OT/OG 1.00  C 0.90
    EDGE 1.15  DT 1.10  LB 1.10  CB 1.20  S 1.00  K/P 0.15

Quarterback is the LOWEST-risk non-specialist entry in that table, which is
correct for in-play contact exposure and wrong for availability: the real QB
availability distribution (mean 14.1, the worst of the four groups measured) is
driven by the severity and knock-on cost of the injuries quarterbacks do get,
not by how often they are touched. Whether the repair belongs in incidence, in
duration (`WEEKLY_TABLE` ranges), or in both is the open design question, and it
must be settled against §6.1 rather than by moving one multiplier until a stat
line looks right.

### 6.3 OL and defence — attempted, and why the rows are still empty

The nflverse **injuries** dataset (weekly injury reports,
<https://github.com/nflverse/nflverse-data/releases/download/injuries/>) was
fetched for 2023 and 2024 (2021 and 2022 returned empty from the release
endpoint) and aggregated by counting weeks where `report_status == "Out"`,
grouped by position:

| group | players ever Out | mean weeks Out | median | 4+ weeks |
|---|---|---|---|---|
| QB | 27 | 1.81 | 1 | 7% |
| RB | 92 | 1.65 | 1 | 3% |
| WR | 147 | 1.73 | 1 | 7% |
| TE | 76 | 1.87 | 2 | 9% |
| OL | 195 | 1.86 | 2 | 7% |
| DL | 151 | 1.75 | 1 | 8% |
| LB | 159 | 1.78 | 1 | 8% |
| DB | 291 | 1.85 | 1 | 11% |
| ST | 17 | 1.53 | 1 | 0% |

**These figures must not be used as availability targets.** Every group lands
between 1.53 and 1.87 mean weeks out, which is not a plausible description of
real football: §6.1 measures genuine spread across positions (QB 14.1 games
against WR 15.4, 34% of QBs under 14 games against 13% of WRs). A source that
reports all nine groups within a third of a week of each other is measuring the
REPORT, not the ABSENCE.

The cause is structural. A weekly injury report lists players ruled out for
*that week's game*. A player placed on injured reserve generally stops appearing
on it, so exactly the long absences that drive the §6.1 distribution are the
ones this dataset drops. The league-wide total it yields — about 1,036
player-weeks a season — is therefore a FLOOR, not the real figure, and must not
be compared against `drift.playerWeeksLost` (~2,200) as though the sim were
twice as harsh as reality.

So the OL and defensive rows of §6.1 remain **unmeasured**, and the rule stated
when §6 was opened still stands: no per-position availability rate outside
QB/RB/WR/TE moves until it is measured. A correct source needs either snap
counts (nflverse `snap_counts`, games with zero snaps for an established
starter) or a transactions/IR feed. That is the next piece of work, and it is
cheap — it is one dataset and one aggregation, not a design question.

### 6.4 The tail floor — do not overcorrect

Recorded here so it outlives the task that found it. Availability has more
leverage on the record tail than its size suggests: in `task/304`, garbage-time
quarterback rotation moved only ~1.5% of pass attempts yet moved
`drift.passRecordSeasons` from 12.6 to 9.4 of 20 seasons. A full availability
pass targets roughly ten times that share of attempts, so it can plausibly
overshoot and make the tail too THIN.

The middle of the league is what should come down. The top must not deflate:

- `drift.passRecordSeasons` lands in **1-3 of 20 seasons, never 0.** Zero means
  the 5,477-yard record has become unreachable, which is as wrong as it falling
  every other year.
- `tails.bestSeasonPassYds` stays inside its existing band (5392 ±500).
- `statcheck.qb5PassYds` stays inside 4497 ±360 (§5.1).

If a fit lands `passRecordSeasons` at 0 across the panel, it has overcorrected.
Report that and reduce the availability change — do not compensate by inflating
production elsewhere, which would trade a measured error for an unmeasured one.

### 6.5 Established-starter availability — the fit targets

Computed from nflverse **snap_counts** 2018-2024, REG only
(<https://github.com/nflverse/nflverse-data/releases/download/snap_counts/>).
An established starter is a player taking >= 50% of his club's offensive or
defensive snaps in at least 8 appearances in that season; games missed is the
club's REG games minus his appearances. Note that `offense_pct` / `defense_pct`
in that file are FRACTIONS on 0-1, not percentages — reading them as percents
silently selects nobody.

This is the source §6.3 said was needed, and it closes the gap §6.1 left open.

**Method validation.** Run against the skill groups it reproduces §6.1's
quarterback row exactly (14.1 mean games, 45% at 16+, 34% under 14) and the
running-back row within 0.2 games.

**Why WR and TE read higher here than in §6.1, and which table to fit.** §6.1
measures the single statistical LEADER at each position — the one man who
accumulated the most targets, and therefore the one who was available to
accumulate them, which is a survivorship-selected population. §6.5 measures
every established starter. The injury model applies to all of them, so **§6.5 is
the fit target and §6.1's leader rows are the validation anchors.** Fitting to
§6.1 would over-injure, because it would treat a survivor's availability as the
average starter's.

| group | n | mean games | 17 (17-game era) | 16+ | 14+ | under 14 |
|---|---|---|---|---|---|---|
| QB | 227 | 14.1 | 34% | 45% | 66% | 34% |
| RB | 190 | 14.9 | 36% | 50% | 79% | 21% |
| WR | 629 | 14.8 | 40% | 54% | 76% | 24% |
| TE | 264 | 15.1 | 43% | 57% | 81% | 19% |
| OL | 1146 | 14.8 | 42% | 54% | 77% | 23% |
| DL | 711 | 15.3 | 49% | 63% | 86% | 14% |
| LB | 657 | 15.1 | 45% | 61% | 82% | 18% |
| DB | 1141 | 14.7 | 35% | 48% | 76% | 24% |

Quarterback is the worst group in the league on both moments — lowest mean
games and the largest share missing four or more — while taking the fewest hits.
That is the shape the joint fit has to reproduce: **hurt rarely, out long.**
Raising QB incidence alone would hit the mean through the wrong mechanism and
would show up as too many one-week absences and too few multi-week ones, so the
duration mix in `WEEKLY_TABLE` is the lever that has to carry the quarterback
row.

**League totals.** 709 established starters a season, 22.2 per club — a starting
lineup. Those starters lose **1,184 player-weeks a season**.

**Do not compare 1,184 against `drift.playerWeeksLost` (~2,200).** That metric
counts the entire rotation; 1,184 counts established starters only. The
comparable sim measurement is weeks missed by week-1 starters alone, and it has
to be measured that way before the two numbers mean anything next to each other.
This is the same class of mistake §6.3 caught with the injury-report floor, and
it points the same direction: it would read as the sim being roughly twice as
harsh as reality when it is in fact far too lenient (§6.2 — about 73% of
starting quarterbacks finish a season having missed nothing, against a real 34%
missing four games or more).

### 6.6 The 17-game equivalent — §6.5's table cannot be compared to the sim as printed

Added 2026-08-02. Nothing new was fetched for this; it is arithmetic on §6.5's
own figures, and it needed doing because the first fit against §6.5 aimed at the
wrong number and over-injured every starter by about a fifth of a game.

§6.5 spans 2018-2024. **2018, 2019 and 2020 were 16-game seasons.** Its "mean
games" column is therefore an average over clubs that played 16 games and clubs
that played 17, and the sim plays 17. Comparing the two directly asks the sim to
reproduce an attendance figure that a 17-game league structurally cannot.

The mix does not have to be assumed — §6.5 pins it twice over, from two figures
already in the table:

    n-weighted mean games, eight groups   = 14.88
    league total 1,184 weeks / 709 starters = 1.67 games missed per starter
    => mean club REG games = 14.88 + 1.67  = 16.55

which is what a 3-to-4 split of 16- and 17-game seasons gives ((3x16+4x17)/7 =
16.57). The two agree to within a rounding step, so the era mix is confirmed,
not inferred.

The era-invariant quantity is the **missed-game RATE**, not the game count:

    rate_g   = (16.55 - meanGames_g) / 16.55
    games17_g = 17 x (1 - rate_g)

| group | §6.5 mean | missed rate | **17-game target** |
|---|---|---|---|
| QB | 14.1 | 14.80% | **14.48** |
| RB | 14.9 |  9.97% | **15.31** |
| WR | 14.8 | 10.57% | **15.20** |
| TE | 15.1 |  8.76% | **15.51** |
| OL | 14.8 | 10.57% | **15.20** |
| DL | 15.3 |  7.55% | **15.72** |
| LB | 15.1 |  8.76% | **15.51** |
| DB | 14.7 | 11.18% | **15.10** |

n-weighted, that is 15.28 games and 1.72 missed per starter against the printed
14.88 and 1.67 — the sim has to be **0.4 games a season more available** than
§6.5's column reads, per starter, or it is over-injuring.

The same conversion carries the league total:

    1,184 x 17 / 16.55 = **1,216 established-starter weeks lost a season**

That figure is the fit target for the sim's week-1 starter population, scaled by
that population's size (the sim fields ~21 offensive and defensive starters a
club against §6.5's 22.2, so ~1,170 at the sim's own headcount).

**The 16+ column is NOT convertible and must not be era-corrected.** "16 or more
of 16" is perfect attendance; "16 or more of 17" allows one absence. A 17-game
sim reproducing the real missed-game rate will read HIGH on that column by
construction, and it does — roughly +8 points. It stays in the table as a shape
check on the often-and-brief against rare-and-long split, not as a target.

**What this does not fix.** `drift.playerWeeksLost` is a different population
and a different question; see §6.7.

### 6.7 Injury/IR absence and the historical rotation composite

**2026-10-18 — playoffs out of the regular-season count; injury/IR method not re-locked.**
Playoff games no longer count toward regular-season stats or `playerWeeksLost`.
Since `4e82214`, `drift.playerWeeksLost` counts injured-active + injured-IR +
healthy-IR player-games (`a393ac9` panel mean **1638.95**), no longer the
rotation-nonappearance composite (**2929.42** at `c7298d9`, **2806.49** on
#183 at `99f1cae`). It still passes the legacy **2158.23 ±700** lock, and a
re-lock or new injury target needs a separate sign-off.

**2026-10-16 — current method, user-authorized injury/IR guard.**
`drift.playerWeeksLost` now counts a player-game when a living, non-prospect
player belongs to a club playing a REG game and, at kickoff, either has
`injuryWeeks > 0` or is on IR. IR includes healthy players still subject to
activation/minimum-stay restrictions; the two conditions never double count.
Practice-squad players and free agents are outside this rostered population.
Byes and postseason games contribute zero. This measures full-game
unavailability at kickoff: an in-game injury counts only at later kickoffs
where the player remains unavailable. Players with no snaps and those
still on IR at REG completion are included; a survivor-only >100-snap filter
would censor precisely the long absences this guard needs to measure.

The season engine supplies an optional observer after waivers, depth-chart
refresh and gameday inactive declarations, before games, healing, new injuries
and IR activation. The harness copies primitive kickoff fields into its own
ledger, outside the save. It validates complete REG kickoff/box evidence and
reconciles appearances with kickoff eligibility. The resulting season totals
are frozen before playoff simulation. No injury probability, duration, roster
rule or RNG draw changes.

The previous REG-end active-53, >100 REG-snap population remains solely as a
**report-only diagnostic**. Its nonappearance total reconciles exactly into
injury/IR, healthy bench (scratch or no box row), roster churn (PS/off-roster),
holdouts and the club-calendar adjustment. Injury/IR takes precedence over
healthy bench, and off-roster/PS time stays churn even if also injured. These
components explain that historical cohort; they do not purport to cover all
bench time or all roster churn league-wide. The main injury/IR count uses the
actual club at each kickoff rather than charging a future signing for weeks
before he joined it.

The locked **2158.23 +/-700** (1458.23–2858.23) and internal **1500–4000**
limits are unchanged. Both were established on the old composite and have
**not** been calibrated to the new injury/IR population. A pass or failure
against them is a legacy regression-band result, not an empirical NFL injury
fit. The `nfl` note in the unchanged baseline is not a target for this new
population. No injury-rate tuning or baseline re-lock accompanies this repair.
The test command and both gate tiers already register the focused regression
harness, now also covering zero-snap injury, year-end and healthy IR, byes,
healing after capture, separate bench/churn, missing observations and identical
seeded engine state with versus without the observer.

**Validation: 20 seasons each, seeds 12345 / 54321 / 98765.** All three
new readings are inside the unchanged legacy band. Component means per league
season:

| Seed | Injured active | Injured IR | Healthy IR restrictions | Injury/IR total |
| --- | ---: | ---: | ---: | ---: |
| 12345 | 517.50 | 1049.60 | 112.60 | **1679.70** |
| 54321 | 508.70 | 1052.75 | 113.40 | **1674.85** |
| 98765 | 543.00 | 1029.60 | 95.10 | **1667.70** |

The report-only historical rotation cohort reconciles as follows. Its injury/IR
column covers that cohort only and is not the league-wide total above.

| Seed | Rotation nonappearance | Rotation injury/IR | Healthy bench | Roster churn | Holdout | Calendar |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 12345 | 2917.50 | 1047.85 | 1673.05 | 153.75 | 39.90 | 2.95 |
| 54321 | 2910.20 | 1047.20 | 1679.95 | 143.45 | 37.35 | 2.25 |
| 98765 | 2969.40 | 1085.15 | 1726.50 | 112.20 | 41.15 | 4.40 |

Every diagnostic mean matches the independent kickoff-ledger investigation on
unchanged `a13b012`. All 32 other pre-existing drift metrics, all non-availability
season-table columns and all progress outcomes match that commit on each seed;
P0 failures remain zero. This is a measurement repair with no injury tuning.
Source hashes, independent checks, full logs and gate results are recorded in
`docs/HANDOFF.md`. Passing the old band does not establish a new NFL calibration.

The earlier measurements below are historical and superseded by this method;
they explain why the previous composite was retired as the availability guard.


**2026-10-16 — earlier regular-season timing correction (historical).**
The guard now freezes the rotation and missed-week total immediately after the
last regular-season week, before any playoff game. It counts appearances and
snaps directly from completed, current-season REG boxes; a playoff appearance
cannot erase a REG absence or push someone above the >100-snap cutoff. The
denominator is the current club's scheduled REG games (17 on this schedule),
so the bye is not a missed game. Season-stat rows and postseason workload do
not enter this calculation. Both roster membership and the result are frozen
before postseason injury healing, IR moves, replacements or releases.

The existing active-53 filter and strict >100 REG-snap threshold remain. A
player still on IR/PS, retired, a prospect or a free agent at that cutoff is
outside the population; a returned active player carries his REG absences.
This remains a rotation non-appearance/churn composite, not an injury-only
counter or the established-starter NFL target in §6.5. The baseline stays
**2158.23 +/-700**, unchanged, including both bounds **1458.23–2858.23**.
No engine or injury tuning is authorized by a remaining calibration miss.

Twenty-season runs on seeds **12345 / 54321 / 98765** read **2917.50 /
2910.20 / 2969.40**, against previous post-playoff roster readings **2999.60 /
2981.25 / 3041.15**. All three corrected values still exceed 2858.23; the
measurement repair does not close the calibration miss. All 32 other emitted
drift metrics and all other season-table columns match the prior `0f8a292`
runs exactly. Full results and artifact locations are in `docs/HANDOFF.md`.

`scripts/driftAvailability.ts` requires complete REG boxes and a nonempty
rotation, rejects a late postseason sample, and returns frozen primitives.
`scripts/driftAvailability.test.ts` covers actual REG absences, full-season
attendance, byes, the strict snap threshold, roster exclusions, contaminated
combined season rows, postseason-only workload, later roster mutations,
missing evidence and duplicate appearances. It is registered in the test
command and both gate tiers. The historical measurements below describe the
previous timing and remain for comparison.

Added 2026-08-02, measured while fitting §6.5. Recorded because the metric reads
as an injury guard and is not one, and anyone tuning availability against it
will be misled the way this task was.

The metric is, verbatim: for every player with more than 100 snaps in the
season, `17 - games`, summed. But a player earns a box-score row only when he is
credited a snap at his depth-chart slot, and `SNAP_SHARE` credits roughly the
top four at each position. So a fifth receiver who covers five weeks of injuries
finishes with ~190 snaps, five games, and **twelve "weeks lost" without ever
having been hurt.** A late signing and a mid-season cut read the same way.

Measured over 20 league-seasons (5 seeds x 4 seasons), splitting the total into
`min(weeks lost, weeks actually carrying an injury)` and the remainder:

| | injury-explained | roster churn | total |
|---|---|---|---|
| before the availability pass | 1,205 | 1,355 | 2,560 |
| after | 1,466 | 1,402 | 2,868 |

Churn is **~49% of the metric**, and it scales with starter absence at roughly
1.2 churn-weeks per extra starter-week, because every starter who goes down
promotes a fringe player into the >100-snap population carrying his own bench
weeks with him. The metric therefore amplifies a real availability change by
about 2.2x.

Two consequences:

- The baseline (2,158 ±700) is self-consistent as a **regression guard** — it
  was measured with the same overcount — and it is not a statement about real
  football. The real-league comparison in its `nfl` field (~2,200) is not
  measuring the same thing and should not be treated as a target.
- A correct §6.5 fit sits near the top of that band, not in the middle. There is
  no setting of the injury model that puts starter availability at §6.5 and this
  metric at 2,158; the arithmetic floor with backups made perfectly injury-proof
  is about 2,890.

The honest repair, when someone takes it on, is to credit a box-score row to
every dressed player rather than only to those who take a scrimmage snap — which
is a change to what `games` MEANS across `statcheck`, `careers` and the player
pages, so it is a design pass, not a tuning step. Until then the metric is a
churn-plus-absence composite and should be read as one.

The *who* of the rotation set changed in 2026-09-12 (§6.9). The metric is
still `17 - games` over players with >100 snaps; it no longer includes
practice-squad and IR bodies that #33 left on `teamId`. IR minimum weeks
are still inside the total — see §6.9.

### 6.8 The record guard, reconditioned — and the era-matched QB refit

Added 2026-08-03 for `task/308-qb-close`. Two numbers, both computed here
before either was acted on.

**A. `drift.passRecordSeasons` was counting the wrong yards.** The harness read
each season's stat line after advancing to `offseason-recap`, and `playoffs.ts`
calls `applyGameStats` into that same row — so it compared REG + POST passing
yards against Manning's 5,477, which is a REGULAR-SEASON record. Measured on
twelve matched sim seasons, the best passing season reads **5,316 with the
playoffs in it and 4,735 without**: the guard was inflated by roughly 580 yards
at rank 1. The harness now snapshots the three single-season marks at the end of
the regular season and takes everything else, `playerWeeksLost` included, where
it always took it.

**The reading, and it is the finding.** 5 seeds x 20 seasons, reconditioned:
**0 of 20 on every seed**, before and after the QB refit below.

| | inflated (REG+POST) | reconditioned (REG only) |
|---|---|---|
| `drift.passRecordSeasons`, 5-seed panel | 5.0 of 20 | **0.0 of 20** |

§6.4 requires 1-3 of 20 and says explicitly that **zero is as wrong as the
record falling every other year** — it means the 5,477-yard season has become
unreachable. It has. The sim's best REGULAR-SEASON passing year runs about
4,600-4,700, roughly four standard deviations short of the record, and that is
the same defect that has `statcheck.qb5PassYds` and `qb10PassYds` under their
floors: elite per-play production is too flat, top-to-mid ratio 1.23x against a
real 1.48x. It is assigned to its own packet and is NOT an availability
problem.

**The guard's max is therefore set from §6.4's discipline, not from today's
reading**: `max: 3` of 20, down from the 10 that was locked against the
inflated measurement. The floor (`min: 1`) is deliberately NOT added yet,
because it would red-gate a defect that already has an owner; it should be
added the moment elite production is fixed, and until then this guard passes
for the wrong reason. That is written down here so the next reader does not
mistake a green line for a healthy tail.

**B. The QB availability refit, era-matched.** §6.6 established that §6.5's
blended column understates a 17-game target. Computed directly on the 17-game
era (nflverse weekly, 2021-2024, QB1 = his club's leader in attempts, n = 128
team-seasons):

| | real 17-game era | sim before | sim after |
|---|---|---|---|
| mean games of 17 | **14.23** | 15.11 | **14.27** |
| games missed | **2.77** | 1.89 | **2.73** |
| played all 17 | **32%** | 50% | **36%** |
| 16+ games | 46% | 59% | 41% |
| under 14 games | 35% | 27% | 42% |

Fitted jointly on the two moments §6.5 prescribes, QB group only:
`POSITION_RISK.QB` 0.98 -> **1.62** (incidence, which is what moves the
played-all-17 share) and `POSITION_DURATION.QB` 2.0 -> **1.78** (duration,
trimmed so the mean lands with the extra incidence). The mean and the all-17
share both land; the 16+ share comes in 5 points light and under-14 7 points
heavy, because `WEEKLY_TABLE` is shared across positions and only scales, so a
QB-specific bimodality — hurt rarely, out long — cannot be expressed without a
per-position table. That residual is recorded, not tuned around.

**C. `statcheck.qb20PassYds` cannot be resolved by a 5-seed panel.** Its
per-seed spread is large: 60-seed sd **154**, paired sd across a code change
**194**, so the panel's standard error is about +/-70 and two panels of the same
code can differ by 150 yards. Read it at 60 seeds — `statcheck` simulates one
season and a 60-seed sweep costs about fifteen seconds — and treat any panel
movement smaller than ~170 as noise.

### 6.9 `drift.active()` is the 53-man, not every body on `teamId`


**2026-10-16 — authorized age-guard correction.** Age and OVR cohort
measurements now freeze primitive values at `offseason-recap`, before any
progression, retirement, or roster changes. The age27/age34 ordering is a
diagnostic, not an aging assertion: older rostered players are a selected
population that was stronger to begin with. Under the former guard, in all six
failed default-seed cohorts the same people had already lost 11.88–15.30 OVR
from age27; a higher
mean than a different young cohort did not demonstrate missing aging.

The progression audit selects **all living non-prospects before progression**,
not just the men who remain on a roster afterward. It matches player IDs
immediately after the recap step, including newly retired players. Each must
age exactly once. When the incoming age is strictly beyond that player's
frozen personal `peakAge`, record the same-player OVR change. Within each seed,
every position must have observations and a negative mean annual change.
This is an internal progression invariant, not an estimate of an NFL age curve.
The existing individual career-peak decline guard (`meanFade < -5`) remains.

`scripts/driftAging.test.ts` guards immutable before/after observations, late
peaks, retirement/IR/PS/release inclusion, missing or skipped age updates, empty
samples, and stalled or reversed aging in one position. Its steps are registered
in both gate tiers and the test command. No engine coefficient or
`docs/baselines.json` target changes. The historical population-filter analysis
below still applies to the active-roster OVR and demographic tables; the paired
progression audit intentionally covers everyone eligible to progress.

Added 2026-09-12 for Wave 3.4 Packet C. Changing WHAT the franchise-arc
guards measure, not the engine. `docs/baselines.json` is not moved in this
packet.

**Before.** `scripts/drift.ts` `active()` was every non-retired, non-prospect
player with `teamId !== null`. That was the 53-man when the only rostered
bodies were the 53. After #33 (IR + 16-man practice squad, landed
after `c2d4a58`), IR and PS stay on `state.players` with `teamId` set
(invariant 4) and **do not count against 53**. `rosterCount` /
`isActiveRoster` already excluded them. The harness did not.

**What that mixed in.** Practice-squad bodies are replacement-level by
construction. IR bodies are the ones a club just took off the 53. Both
pull `ovrMean` down, flatten the age/OVR table, and inflate the >100-snap
rotation set that `playerWeeksLost` sums. Wave 3.3's five-anchor table
read this as a franchise-arc break at `a62d235`: `ovrMean` opened ~67 and
**dropped to 64.5 in 2027**, `ovrDrift` **−4.12**, age-ordering P0 FAIL,
`playerWeeksLost` **2955** (above 2158 ±700).

**After.** `active()` is the 53-man: `isActiveRoster` (`status` is not
`"ps"` and not `"ir"`; missing status is active). Same population
`rosterCount` already used.

**Packet A.1, confirmed on `a62d235` with only this filter patched**
(`npx tsx scripts/drift.ts 12`, seed 12345):

| | before (all `teamId`) | after (53-man) |
|---|---|---|
| `ovrDrift` | **−4.12** | **−1.68** |
| `ovrMean` arc | 67.1 → **64.5** → ~63 | **68.0 → 66.3**, cliff gone |
| age ordering (34 < 27) | P0 FAIL 5/12 | ok 10/12 |
| `playerWeeksLost` | **2955** (red) | **2586** (inside 2158 ±700) |
| cap bust / peak `topCap%` | **30.5%** | **30.5% unchanged** |
| `saveMbAtEnd` (12-season) | 8.25 | 8.25 unchanged |

Parent 1 (population) is this row. Parent 2 (cap bust / `topCap%` 30.5%)
is unchanged by the filter — that is Packet B. Residual `ovrDrift`
**−1.68** sits inside the locked baseline (−0.52 ±1.5) and still fails
the harness's own `|x| < 1.5` P0. That leftover is recorded, not tuned.
Matt SIGNED Wave 3.5 #2 (2026-09-12): that harness P0 is now
`|x − (−0.52)| ≤ 1.5`, the same band as `docs/baselines.json`; the
locked baseline number itself was not moved.

**`playerWeeksLost` after #33.** The formula is unchanged: for every
player in `active()` with >100 snaps, `17 - games`, summed. After #33 a
designation cannot return before `IR_MIN_GAMES` (4), so those four weeks
sit in `17 - games` for anyone who served IR and is still in the
rotation set at recap. The metric is still the §6.7 churn-plus-absence
composite; the IR floor is inside the total, not a new claim and not a
reason to move the band.

**What this is not.** Save-size growth (`saveMbAtEnd` / `saveGrowthMbPerSeason`)
is the new schema — PS/IR/waivers/camp-90 bodies in the encoded save —
not this filter. Engine and sim behavior are untouched.

**Wave 3.7 Packet 2 (Matt SIGNED 2026-09-13).** Save-size re-lock from
the Mac Studio `gate:full:serial` 5-seed panel at `2752729` (#77):
`saveMbAtEnd` max **13.1** (panel 12.10 + 1.0 MB),
`saveGrowthMbPerSeason` max **0.52** (panel 0.47 + 0.05). Reason:
PS/IR/waiver/camp-90 bodies plus Wave 1/2 fields on the encoded save.
The **20 MB quota** guard is unchanged. `ovrDrift` baseline moved to
**−1.70 ±1.5** (panel mean): the 53-man population no longer counts
injured starters at full OVR; it counts the street body who replaced
them. That is the NFL. `capBustSeasons` / `minPayrollSeasonsUnder55`
are findings, not retuned.

**Wave 3.8 Packet 5 (Matt SIGNED 2026-09-14). Ability on the 53,
money on the cap sheet.** After #70, `drift.active()` is the 53-man
— the right population for ability (`ovrMean`, `ovrAtAge`, `fade`,
`n85`, `n90`). `payrolls[]` was still summed from that same set, so
IR (and PS) cap hits vanished from `minPayrollPct` /
`medianPayrollPct` while real clubs sit at 84–100% of cap.
`minPayrollSeasonsUnder55` **4.40** on the Wave 3.7 panel is that
measurement artifact: the money guard was reading the 53, not
`payroll()`.

`payrolls[]` now calls `payroll(state, t.id)` — every rostered body
(IR + PS) plus dead money, the same function the engine's spend
floor already uses. Ability metrics stay on `active()`. Report-only
`##M drift.irCapPctMean` is league IR cap hits / (32 × the salary
cap) at recap; it is not gated and `docs/baselines.json` is not
moved. `capBust` is not retuned. Expect
`minPayrollSeasonsUnder55` → ~0 on the next panel.

**Wave 3.9 Packet 2 (Matt SIGNED 2026-09-15).** Save-size re-lock
from the Mac Studio `gate:full:serial` 5-seed panel at `748036a`
(#88): `saveMbAtEnd` max **15.89** (panel 14.89 + 1.0 MB),
`saveGrowthMbPerSeason` max **0.61** (panel 0.56 + 0.05). Same
S6.9 reason family as Wave 3.7: PS/IR/waiver/camp-90 bodies plus
Wave 1/2 fields on the encoded save. The **20 MB quota** guard is
unchanged. `capBustSeasons` 0.40 and `franchiseTagsPerSeason`
16.62 remain findings, not retuned.

---

### 6.10 QB1 absence spells and their causes, 17-game era — traced, not locked

Traced 2026-11-13 for `docs/proposal-injury-duration-by-position-2026-11-11.md`
("Numbers this proposal needs": QB absence-spell lengths, injury versus
benching). Nothing here is built, gated or in `docs/baselines.json`.

**Dataset.** nflverse, REG rows, 2021–2024, from
<https://github.com/nflverse/nflverse-data/releases/download/>:

| file | bytes | SHA-256 |
|---|---|---|
| player_stats/player_stats_2021.csv.gz | 350,019 | `a2fb266576a1bde5d7978005a5f6ccf83e3c023234da500d38cf6a14f40a01c8` |
| player_stats/player_stats_2022.csv.gz | 343,167 | `2b7dca6814993b9fd6ad3d4fdc56131663311bbe83281126e1ac441620d824ba` |
| player_stats/player_stats_2023.csv.gz | 345,781 | `b7590543f3c81dceb17d7577a1dce7b8ff1a9aacf0f562e3d7bbc7e60f37bc9b` |
| player_stats/player_stats_2024.csv.gz | 339,361 | `629b77e0c88d361f8b5c4a850e7866013aa670b7a5a94b7f1d0c591adf18f971` |
| injuries/injuries_2021.csv | 737,083 | `1049fb9ff0fe7cfcf3ba8bfe1f5a35d3aba985c461c8fb7bf5201735b6d34254` |
| injuries/injuries_2022.csv | 752,433 | `5f0d60324e597edd1a2ced8540b04e40b51dd440591dd1df11b8d96343387c9e` |
| injuries/injuries_2023.csv.gz | 140,729 | `fc8468eeeaff24151ee94d5d718116cee2baceee07b3ee151c4d42a6aec763e2` |
| injuries/injuries_2024.csv.gz | 157,383 | `7fe70c7b1ec165e2fcdf57f29034f8ec104875071600e30eafdb1849591e2a45` |
| weekly_rosters/roster_weekly_2021.csv | 15,242,660 | `88adfe0fba5cbedd260d7928ad373476d4fb168d0213cb52ef1163ed5d3056b7` |
| weekly_rosters/roster_weekly_2022.csv | 14,790,824 | `bd6a50de334473c10f8058afa948fd0c6adc8a8b081da41c500cc0aa069c5312` |
| weekly_rosters/roster_weekly_2023.csv | 14,612,235 | `1433f1f239784dde7fcb35349d211a9b83abfc0156337b72ec4f923abf715bd3` |
| weekly_rosters/roster_weekly_2024.csv.gz | 699,786 | `330b9e00241091958d1667e6df02f57d4a7049530865aacbb7859b4db114cd72` |

(The 2021–2022 injury and 2021–2023 weekly-roster files are published as
plain `.csv`, not `.csv.gz`.)

**Method.** §6.8B's: QB1 is his club's leader in REG attempts for that
team-season (n = 128). A club game is a week in which any player has a REG
row for that club. He *missed* a club game when he has no weekly row for that
club that week. This reproduces §6.8B: mean **14.27** games (§6.8B 14.23),
played all 17 **32.0%** (32%), 16+ **46.1%** (46%), under 14 **34.4%**
(35%). The small gap is two 16-game team-seasons (the 2022 BUF–CIN game).

**Cause of each missed game** (347 in all), from his weekly roster `status`
on that club and his injury-report `report_status` that week, in this order:

| cause | games | share |
|---|---:|---:|
| reserve list (`status` RES: IR, PUP, NFI and the like) | 96 | 0.277 |
| report Out or Doubtful | 83 | 0.239 |
| report Questionable, did not play | 47 | 0.135 |
| **injury, the three above** | **226** | **0.651** |
| on the roster (ACT or INA), not on the report, weeks 1–17 (benched or a healthy scratch) | 83 | 0.239 |
| on the roster, not on the report, week 18 (rest) | 15 | 0.043 |
| no roster row for that club that week (traded, cut, or not listed) | 23 | 0.066 |

So about two thirds of real QB1 missed games are injuries, and a third are
not. The non-injury rows are a classification, not a reading of intent: a QB
on the roster and off the report who did not play may also have been nursing
something unreported.

**Injury-only availability, per QB1 team-season (n = 128).** This is the
population an engine that only removes a quarterback for injury can be held
to:

| | value |
|---|---|
| games missed to injury, mean | **1.77** (all causes 2.71; non-injury 0.95) |
| missed no game to injury | **48.4%** (62) |
| missed at most one (16+ of 17) | **60.2%** |
| missed four or more (under 14) | **22.7%** |
| missed eight or more | 2.3% |
| distribution 0/1/2/3/4/5/6/7/8/9 | 62 / 15 / 13 / 9 / 10 / 8 / 4 / 4 / 1 / 2 |

**Spell lengths.** A spell is a run of consecutive club games missed.

| spells | n | 1 game | 2–3 | 4+ | 8+ | mean | median |
|---|---:|---:|---:|---:|---:|---:|---:|
| all causes | 136 (347 games) | **0.426** | 0.353 | 0.221 | 0.029 | 2.55 | 2 |
| injury-classed games only | 87 (226 games) | **0.402** | 0.333 | 0.264 | 0.023 | 2.60 | 2 |

Injury spells per QB1 team-season: **0.68**. Spells are cut off by the end
of the regular season, so long injuries late in a year are undercounted and
the 8+ share is a floor, not an estimate.

**What this does and does not settle.** It gives the proposal's missing QB
spell-length series and the injury/non-injury split. It does not give a
weekly injury *incidence* for every quarterback (only absence-causing
injuries to QB1s), a duration for injuries that did not cost a game, the
in-game tier mix, or 17-game-era second moments for other positions.

### 6.11 Recovery clock and position calibration

Repeat the §6.10 club passing-attempt leader analysis on 777 and
401001–401023, three regular seasons per league after prior-season
simulation, Denver, economy v2, preset 2 and firing disabled. Count one
miss per club game with no box row for that club. Classify injury or IR
at kickoff separately from other absences. A bye neither breaks a streak
nor adds a game. Season end censors ongoing absences.

At aefa64c, 1,230 of 1,243 one-week contact injuries across those 24
opening seasons cleared at the same advance. All 302 four-week draws
fell to three before the roster decision. Healing only existing injuries
preserved all 4,074 positive-duration draws on replay. With this clock
alone, QB1 missed 2.47 injury/IR games in 0.78 spells per club-season.
One-game / two-to-three / four-plus shares were 15.0 / 44.0 / 41.0%.
Compare with §6.10's 1.77 games in 0.68 spells and 40.2 / 33.3 / 26.4%.
The former weekly 1.78 multiplier rounded even a one-week draw to two.
Use the position-table approach in the November 11 proposal, with a
shorter tail and fewer weekly events. Contact injuries keep their own
distribution. The weights are model choices, not diagnosis frequencies.

For each opening season, group box rows by team and player, requiring
at least half of the relevant unit's plays in eight games (§6.5). Count
all appearances for those qualifiers. With the clock fix alone, mean
games vs §6.6 were QB 14.00/14.48, RB 15.53/15.31, WR 15.49/15.20,
TE 16.03/15.51, OL 15.33/15.20, DL 15.81/15.72, LB 15.34/15.51 and
DB 15.43/15.10. Adjust weekly exposure by position while retaining the
medical, durability, workload and staff factors. Do not charge healthy
scratches to injuries or use the all-cause QB mean as an injury target.

In the first re-fit, QB1 injury misses fell to 1.70 but nonmedical
absences averaged only 0.23. Rank 20 passing yards averaged 3,346 in
60 unversioned opening seasons (§6.8C, statcheck default plus panel
IDs 1–59). The revised model moves some weekly one-game weight to
longer sprains and fractures. It also separates late-season rest from
injury. With at least 150 attempts and healthy cover, a CPU club can
rest its starter for a secured first-round bye in the finale. In the
last two weeks a mathematically eliminated club protects a starter
aged 32+, or 28+ with missed time. Ties leave the race open. These
are decision rules, not estimates of individual NFL coaches' behavior.

CPU clubs credit games served before making new IR placements. Of
4,171 opening-year contact injuries that cost time, all 1,552 newly
designated players started at zero games served. All 288 CPU four-week
cases were designated. The other 12 belonged to the user.

In 24 fresh leagues (9070101–9070124, same settings), QB1 injury/IR
misses average 1.78, with 38.0 / 34.4 / 27.6% of spells lasting one /
two-to-three / four-plus games. Healthy on-roster absences in the finale
are 0.14 per club vs 15/128 historically. Earlier healthy absences remain
low at 0.27 vs 83/128. All-cause misses average 2.26 vs 2.71. Each of
the eight opening-year groups is within 0.11 games of §6.6 on fresh
seeds and 0.20 on development seeds. Rank 20 averages 3,285 on the same
60 unversioned seeds, near the upper guard.

### 6.12 Rushing leaders and healthy availability

At 052bd22 the mean of five 16-league rushing maxima was 1,669.
Each league starts fresh with the same seed scheme as scripts/tails.ts.
The 80 regular-season leaders played 16.76 games, lost 0.19 to injury
or IR and averaged 289 carries at 5.06 yards per carry. Compare §5.10's
322 at 5.37. Rank five was already near the reference (1,219 vs 1,222).
The weak maximum was concentrated at the top of the distribution.

Measure the same 80 leagues separately in the gate's default rules and
economy v2. On each carry, only a runner who beats the front can gain
extra separation. The existing game plan leans more on a standout lead
back when there is a clear skill gap to the next back. The six-point
threshold above the live league center, five-point advantage over the
next back, maximum of 70% of the gap to the carry ceiling and breakaway factors are
model choices. The draw count for the decision and the ceiling of 93%
are unchanged. The bonus ends when the featured runner leaves injured.
No rating, snap credit or depth order changes.

| 80-league measure | Default before | Default after | v2 before | v2 after |
|---|---:|---:|---:|---:|
| Mean of five maxima | 1,669 | 2,104 | 1,687 | 1,991 |
| Mean leading yards | 1,463 | 1,655 | 1,411 | 1,568 |
| Mean leading carries | 289 | 306 | 281 | 299 |
| Leader weighted YPC | 5.06 | 5.40 | 5.03 | 5.24 |
| Fifth-place yards | 1,219 | 1,262 | 1,185 | 1,217 |
| Weighted YPC, RB with 100+ carries | 4.52 | 4.55 | 4.38 | 4.40 |
| 1,800-yard seasons | 0 | 29 | 0 | 9 |

The maximum and the typical winner measure different things. Leaders
still run less often than the four-year reference. The 100-carry
population exceeds 4.36, especially on unversioned saves.

Repeat §6.11's 24-league development panel and test fresh seeds
9090101–9090124. CPU clubs consider healthy cover, injury duration,
roster pressure and likely returns. In the last two return slots they
can defer a reserve for a better player nearing clearance. In the
development trace 25 of 278 four-week CPU draws went on IR. The other
253 retained eligibility on the active roster. A separate healthy QB
decision requires three consecutive starts for that club, an available
alternative, repeated losses and weak performance. Its thresholds
are judgment calls. No change to medical risk or user selection.

On fresh seeds, 1,660 injured and 78 healthy QB1 games on reserve
accounted for 44.6% of injury/IR absences, vs 60.4% in the previous
validation and 42.5% in §6.10 (which includes other reserve lists).
The 0.55 pre-finale healthy misses compare to 0.65 historically,
0.18 in the finale to 0.12, 0.08 off roster to 0.18. All-cause
absences average 2.49 vs 2.71. Injury/IR misses average 1.69 vs
1.77. Healthy IR weeks per league fell from 75.22 to 40.63. Five of
2,925 healthy IR player-games followed exhaustion of the return limit. Watch
for overly conservative use of designations over longer careers.

### 6.13 CPU quarterback trials, rushing efficiency and reserve use

For the historical definitions see §6.10 and §5.10. Decisions below
are model choices. They do not change player ratings or medical risk.

A CPU club remembers the quarterbacks and week of a performance
benching. A healthy replacement can keep the job after 15 attempts,
at least as many TDs as interceptions and 5.5 yards per attempt in
a win or 7 otherwise. An intervening game, different passer, missing
box or emergency activation ends that evidence. Rest after elimination
now requires age 34 or age 32 with prior absences. The absence test
uses games played, so it does not establish an injury diagnosis.

Repeat §6.12's 24 development leagues and use fresh seeds 9140101–9140124,
three regular seasons each. On fresh seeds, QB1 healthy misses before
the finale averaged 0.608 against 0.648 historically. Finale misses
averaged 0.100 against 0.117. All-cause spells lasting one game fell
from 51.78% in the previous validation to 44.05% vs 42.6% historically.
The new sample has different seeds. The repeat panel measured 45.36%.
Fresh injury or IR misses were 1.774 and all-cause misses 2.548.
Off-roster misses remain low at 0.066. All 1,001 CPU trial games
started the intended replacement. Eighteen incumbents were reactivated
during play and 17 recorded snaps.

Across the same 80 fresh seeds per ruleset as §6.12, ordinary RB gains
were high across the rating groups in fixed personnel. Reduce the
initial run mean by 0.24 yards there and by 0.06 in live personnel,
tapering by up to half for elite separation. Exclude exhibitions,
the last 20 yards and two or fewer yards to go. Carry-weighted YPC
for backs with 100+ carries moved from 4.551 to 4.368 in default and
4.402 to 4.367 in v2 vs 4.360 historically. Mean block maxima were
2,091 and 1,877. Typical leaders still trailed the four-year reference
at 1,619 and 1,560 yards.

Covered reserves with four-week injuries can free a slot under pressure
when four games fit before clearance and more than one return is free.
For eight matched v2 leagues (9120101–9120108), 12 seasons each, healthy
IR games per league season moved from 53.41 to 51.65. Of 4,958, the
minimum accounted for 4,948 and exhausted returns for five vs three
previously. In years 9–12 the mean reached 60.16 vs 61.25 previously.
The later increase in missed time warrants monitoring. These paired
runs combine all three changes and cannot isolate the effect of IR policy.

With Matt's approval the QB20 guard uses §6.8C's 60 seasons in both
tiers. Use panelSeed(8675309, i) for i = 0 through 59, each exactly
once, including the default season. Rank by regular-season passing yards
within each league, then average the twentieth values. Reuse the 59
overlapping seasons from the RB panel without changing its membership.
The default 3,309 and five-seed mean 3,339.2 exceeded the upper bound.
The 60-season mean was 3,241.33. Keep the 3,046 ±244 band and report
the individual-season value separately. The remaining difference from
the historical mean is real in this sample.

### 6.14 Prior-year reserve clearance and passing depth

Repeat §6.13's eight 12-season leagues and record each IR stint at
the first regular-season kickoff where it is observed. Count healthy
player-games on IR separately from injured misses. On 879b4de, 4,909
of 4,958 healthy IR games belonged to stints first observed with zero
weeks of injury remaining. Offseason recovery ran for both sides,
but only the user club tried to activate recovered players. The next
regular season then applied the four-game minimum to the old stint.

CPU clubs now call the normal activation writer when the roster
expands. A returning player still injured for up to three weeks
reserves a place in the 90 before optional invitations. Camp healing
triggers another check. Injury duration, active limits and in-season
designation rules stay unchanged.

| Healthy IR games per league season | Years 1–3 | 4–8 | 9–12 | Overall |
|---|---:|---:|---:|---:|
| 879b4de | 36.88 | 53.70 | 60.16 | 51.65 |
| Passing change alone | 39.71 | 56.35 | 62.25 | 54.16 |
| Both changes | 0.21 | 0.42 | 0.56 | 0.42 |

In the final run all 40 healthy games followed a stint first observed
while injured. 39 were inside the four-game minimum. On 24 fresh v2
leagues (9170101–9170124, three seasons each), there were 25 healthy
IR games, all inside the minimum. No historical target exists for this
aggregate. These simulations measure the carryover defect.

For passing, repeat §6.13's fixed 60 fresh leagues for each ruleset.
Rank players by regular-season yards inside each league, then average
their season lines and individual efficiencies. Compare §5.4's pooled
rank-specific figures, separate from the 17-game attempt distribution.

| Measure | Default before → after | v2 before → after | Historical |
|---|---:|---:|---:|
| Rank 20 passing yards | 3,241 → 3,188 | 3,172 → 3,136 | 3,046 |
| Rank 20 attempts | 445 → 446 | 447 → 445 | 439 |
| Rank 20 yards per attempt | 7.36 → 7.20 | 7.15 → 7.09 | 7.04 |
| Ranks 11–20 yards per attempt | 7.47 → 7.33 | 7.17 → 7.13 | 7.23 |
| Ranks 11–20 yards | 3,516 → 3,468 | 3,470 → 3,423 | 3,591 |

The model trims intermediate and deep air yards against tight coverage
on non-outlets outside the last 15 yards. A blended arm score of 88,
slope of 0.014 and maximum deduction of 0.18 are modeling choices.
Rank 20 improves in both rulesets. The broader v2 group already ran
below the reference and loses another 0.04 yards per attempt. Team
attempts in v2 averaged 566 against the 17-game mean of 570. Avoid
treating one rank as a stand-in for the full distribution.

## 7. People

### 7.1 Head-coach firings

Added 2026-10-05 (Wave 4.4 Packet C). Not in T/D/S/P.
[Sports Illustrated, "NFL head coach firings by year"](https://www.si.com/nfl/nfl-head-coach-firings-by-year)
(Madison Williams, published 2026-01-06): head coaches fired, in-season
and after the season, 2017–2025.

| season | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 |
|---|---|---|---|---|---|---|---|---|---|
| firings | 7 | 8 | 5 | 7 | 8 | 5 | 9 | 7 | 8 |

**Mean 7.1** firings per season (7+8+5+7+8+5+9+7+8 = 64; 64/9 = 7.1).
SI labels the 2025 cell Ongoing; it reads 8 on that page. The series
above is that table.

This is the traced league-wide firing rate. The counter it names is
`drift.hcFiresPerSeason`. Contract expiries stay on
`drift.hcExpiriesPerSeason`. No dial moves, and `docs/baselines.json`
is not edited.

### 7.2 Clubs with 5 or fewer wins — 2021–2024

Added 2026-10-06. Not in T/D/S/P. Counted in this session from the
NFL.com regular-season league standings, 32 clubs each year. A club
counts when its regular-season **wins are 5 or fewer**. A tie is not a
win. Pro-Football-Reference year pages
(`https://www.pro-football-reference.com/years/YYYY/`) are the usual
standings tables; this session got a bot check from that host, so the
counted source is the league's own table:

- 2021: https://www.nfl.com/standings/league/2021/REG
- 2022: https://www.nfl.com/standings/league/2022/REG
- 2023: https://www.nfl.com/standings/league/2023/REG
- 2024: https://www.nfl.com/standings/league/2024/REG

| season | clubs | records (W-L-T) |
|---|---:|---|
| 2021 | **6** | DET 3-13-1, JAX 3-14, HOU 4-13, NYG 4-13, NYJ 4-13, CAR 5-12 |
| 2022 | **6** | CHI 3-14, HOU 3-13-1, ARI 4-13, IND 4-12-1, DEN 5-12, LAR 5-12 |
| 2023 | **5** | CAR 2-15, ARI 4-13, NE 4-13, WAS 4-13, LAC 5-12 |
| 2024 | **10** | CLE 3-14, NYG 3-14, TEN 3-14, JAX 4-13, LV 4-13, NE 4-13, CAR 5-12, CHI 5-12, NO 5-12, NYJ 5-12 |

**6, 6, 5, 10.** Mean **6.75** clubs a season (6+6+5+10 = 27; 27/4 = 6.75).
The next club each year has 6 wins (2021 CHI 6-11; 2022 LV 6-11; 2023
NYG 6-11 and TEN 6-11; 2024 SF 6-11). A recalled series of 6, 6, 5, 10
matches this count.

Games check, so the tables are complete. A full slate is 272 games
(32×17/2). 2021 is 271 wins plus one tie game (DET and PIT each 1 tie).
2022 is 269 wins plus two tie games, and BUF (13-3) and CIN (12-4) each
played 16 — the cancelled game. 2023 and 2024 are 272 wins and 0 ties.

The sim currently averages **~4.1** clubs a year at ≤5 wins, from the
two-season firing probe. That figure is a note against this count. No
band. No dial moves, and `docs/baselines.json` is not edited.


## Opening leagues (Section 1, 2022–25)

**Roster sample.** [nflverse weekly rosters](https://github.com/nflverse/nflverse-data/releases/tag/weekly_rosters),
`roster_weekly_{year}.csv.gz`, years 2022 through 2025 inclusive. Keep
week 1 and status ACT or INA. ACT alone usually counts 48 dressed players.
The combined sample includes elevations and occasional extra records, so use
shares for the game's fixed 53. There are 1,741 / 1,729 / 1,754 / 1,740 rows
(6,964 total, 128 team-weeks). Long snapper is not a separate game position.

- Group by (season, team) and count position. QB 2/3 occurred 69/59
  times. WR 5/6/7/8 occurred 34/66/26/2 times. RB 2/3/4/5/6 occurred
  2/34/56/33/3 times. TE 2/3/4/5 occurred 5/62/54/7 times. 127 teams had
  one P, one team had two. Game flex weights simplify those tails around
  the observed means and respect every minimum. Defensive and line flex
  slots are design choices because the source pools DB, LB, OL and DL.
- Mean years_exp 3.726. Age = season minus birth year, mean 26.468
  among 6,948 known dates. There were 1,096 zero-service rows, 5,288 with
  draft_number and 1,058 with draft_number in 1–32. Per 53 that gives 8.34
  zero-service players, 40.25 drafted and 8.05 top-32 picks. Top 32 is a
  proxy for first round. The game uses 32 slots per round for these cohorts.
- Group by years_exp, count rows, rows with draft_number and rows with
  draft_number in 1–32, divide each by four. Ages 0–15 in service order,
  before rounding, give the following counts per season.

```
service   0      1       2       3       4      5      6       7       8     9      10     11    12  13    14   15
total   274    246.25  227.25  203.75  176.5  159.5  130.75  103.75  77.5  47.75  30.75  23    15  9.25  5.5  3.5
draft   213.25 194.25  172.25  154.25  131.5  116     97.75   79.75  59.25 35.75  22.5   16.75 11  6.25  4    2.5
top 32   30.25  31.25   28.75   28      25.75  25.25  23      20     16.75  9.75   7.5    6     4  2.75  2.25 0.75
```

  The 28 rows with 16+ years are sparsely distributed. The small tail in
  openingRoster.ts, starter/club age weights, draft ordering noise and
  cap on surviving draft slots are modeling choices. Mean entry ages by
  service cohort are 23.04, 22.92, 22.82 and 22.69 for service 0–3 and
  approximately 22.5–22.6 through service 12, using nonmissing dates.
- Remove trailing Jr., Jr, II, III or IV from last_name and count rows.
  The 16 most frequent names and counts are the weights in playerNames.ts,
  led by Jones 130, Johnson 103 and Williams 101. Draw the remaining mass
  from the existing Census tail. The game retains unique full names for
  player identification. No real player identities are imported.

**Contracts.** [NFL Football Operations, rookie contracts](https://edge-operations.nfl.com/calendar-events/nfl-free-agency/contract-language)
specifies four years for draftees, three for undrafted rookies and the
first-round option after year three. Generating intact initial terms is a
simplification. Prior cuts and re-signings are not individually reconstructed.
Draft class is stored against the preceding league season. The cash year is
the first actual playing year. Veteran service limits elapsed years after the
initial term. [Over The Cap](https://overthecap.com/salary-cap-space) separates
dead money from active salary. Its current table is not a historical Week 1
series. Opening scenarios reserve 1–12% for inherited charges with a
squared uniform draw. Each player with less than three years of service
above a count of 22 adds 0.4 percentage points, capped at four extra points.
This is a proxy for roster turnover. Clubs retain any unused room. No payroll target changes a player’s price.

Opening slot ratings of 79+ require experience, and 88+ require four
years of service. Rookies receive development headroom subject to age and
rating limits. In reconstructed history, reserve pass rushers receive
45% weight after snap eligibility. A 0.85 exponent on pass rush and
0.55 interior weight temper concentration on the leading edge defender.
In the 2022–25 nflverse regular-season player files, 5, 5, 1 and 3 players
reached 15 sacks. The opening model produced 78 over 20 leagues for LB,
DT and EDGE, compared with 116 before the concentration adjustment. Schedules penalize immediate rematches
even across byes. CPU teams can extend up to three returning prime starters
within a budget of 87% of next year's base cap after minimum replacements.
When available room and banked carryover each exceed 8% of cap, they
can meet a returning starter’s asking price on flat new years. This
allocates more pay early within the same forward budget. They offer
longer deals for proven contributors with surplus carryover,
and bid up to 35% extra for vacancies as room rises above 15% of cap.
Annual veteran repricing uses three times the median unused cap share
above 3%, keeps 95% of the prior premium as a floor and retains the existing
25% upper bound. This affects new veteran asks league-wide, including the
human club. It leaves existing contracts and carryover intact. These parameters are simulation choices informed by six ten-year saves. Baselines and difficulty are unchanged.

**Opening review follow-up.** From the same weekly roster rows, discard
unknown births and group by position. The highest season minus birth year
was 45 QB, 41 K, 40 P and TE, 39 DL, 38 OL and WR, 36 DB and LB, 35 RB.
Outside QB, K, P and long snapper, 11 players over four opening weeks were
37 or older. These sample maxima bound opening generation only. Service
weights, veteran term limits and the four-point QB backup upgrade rule are game
design choices. For veteran deals after the initial term, use the 2024
row of [base salary minima](https://overthecap.com/minimum-salaries)
to match the game's $795k entry scale. Service 3, 4–6 and 7+ correspond
to $1.055M, $1.125M and $1.210M. Service at takeover approximates credited
seasons and supplies a fixed floor for the inherited deal.

**Reconstructed stats.** [nflverse player stats](https://github.com/nflverse/nflverse-data/releases/tag/stats_player),
stats_player_reg_YEAR.csv, 2022–25 in order. Sum rushing_fumbles and
receiving_fumbles for RBs divided by carries plus receptions, giving
0.77%, 0.75%, 0.86%, 0.69% (individual maxima 6, 5, 7, 6). Sum
def_pass_defended across players for 2,293, 2,406, 2,286, 2,357
(maxima 20, 23, 19, 19). Count DT with def_sacks >= 10 for 1, 2, 0, 1
and WR with receiving_yards >= 1450 for 4, 5, 2, 2. The pre-takeover
simulation models a lower RB fumble rate, shared coverage, fewer awarded
breakups and less interior sack credit. These parameters apply only to the
isolated history. Temporary rookie replacements without persistent
profiles make sums from saved lines slightly incomplete.

**Competitive balance.** [nflverse games](https://github.com/nflverse/nfldata/blob/master/data/games.csv),
same four seasons, REG rows with nonblank result. Sum one per win, one half
per tie for each team-season. Population SD over 128 totals is 3.212 wins
(year by year 3.01, 2.70, 3.65, 3.41). Exclude the cancelled 2022 game.
This is a diagnostic comparison with opening leagues, not a tuning target.

**Opening veteran prices.** As a check on concentration, use the December
economics audit's Historical tables, "maximum individual cap number",
computed from [nflverse historical contracts](https://github.com/nflverse/nflverse-data/releases/tag/contracts).
Deduplicate repeated contract histories by OTC player, take each club's
largest listed player cap charge divided by the league cap, then take the
median and 90th percentile across the 32 clubs each year. For 2022 through
2025 the median was 8.91 / 9.15 / 10.18 / 9.50 percent and the 90th
percentile was 14.84 / 12.95 / 14.31 / 15.57 percent. These are reference
ranges, not exact Week 1 snapshots. Opening contracts use the
position curve in §4 at signing age. Each player's seed fixes term,
elapsed service and a 96–104% multiplier before the club looks at its
budget. For non-specialists, the established depth premium rises from
zero at 53 to $1.5M plus 14% of market at 60–72, then fades to zero at
82. The existing service minimum, position and contract ceilings apply.
The upper bound is also 125% of market plus $1.5M, or $1.25M below 55.
Below 58 overall, veteran deals last one year, and below 65 at most two.
The premium and variation are modeling assumptions. The historical data
do not link player ratings to dollar amounts. The annual pay of an
incumbent need not match an extension asking price for future seasons.
In-season prices, difficulty, and deals in existing saves are unchanged.

**Recent draft classes.** Reuse the 2022–25 Week 1 ACT and INA files above.
For zero years of service with birth dates, season minus birth year averaged
22.10 for picks 1–32 (121 players), 22.75 for 33–96 (235), 23.09 for later
picks (497) and 23.73 for undrafted players (228). Use these means for the
first four service cohorts with one year of standard deviation and a 21–23 range for first-rounders. Earliest
K/P selections in the sample were 99 for rookies and 70 for all players.
These are scenario bounds for reconstructed origins, not draft rules.
Opening draft rank blends ability and remaining upside with noise that
increases with service. For the latest four classes we discount a second
pick for a club in the same round by seven ranking points in round one
and four thereafter, and skip a third.
Older veterans can have changed clubs. These limits and the 79-point
opening slot cutoff are modeling choices.
Existing saves retain their players, contracts and simulated history.


**Opening veteran allocation.** After resolving the QB pool and draft
origins, use fixed first-year charges for all 53 players plus inherited
charges. Reserve a seeded 1.2–6% of cap for in-season moves where feasible.
A club short of room seeks a cheaper veteran in the same position, weighing
cap relief against the loss in starter quality. A receiving club must have
space and improve its last starter by at least two points. Unsigned players
can fill vacancies. Players on their original contracts, quarterbacks and
specialists are excluded from these exchanges. No placement creates a
transaction or release charge.

Clubs with 12% room or more can then pursue clear three-point upgrades
from unsigned veterans and blocked reserves, up to six passes. Clubs
with less space can do so to replace starters below 65. These are
heuristics for new leagues, separate from live CPU transaction rules.

To reduce extreme age/skill pairings outside QB, K and P, opening targets
of 85+ receive exponentially less weight after seven seasons of service.
Draft ranking noise starts at three points so some late picks can enter
ready to play. Both are modeling assumptions, with no changes to player
progression, scouting, difficulty or future draft classes.

**Section 1 opening team plans.** Before fitting veteran contracts, freeze
the existing front office's outlook. Contenders, retooling clubs and
rebuilders reserve 1.2%, 4.5% and 11% of cap respectively, plus up to
four points for a conservative cap manager. Opening buyers weigh position
preferences and window, with diminishing priority for the largest rating
gaps. Rebuilders limit older acquisitions and extra passes unless holding
30% or more in room during initial placement, or 22% during the later
search for available starters. Above 20% unused cap, each additional ten
points increases a buyer’s priority by 0.9 times its base weight. These choices represent competing priorities in a
fictional opening market. The win distribution above is an independent
diagnostic. No difficulty preset, contract quote or game result is changed
by the allocation rules directly.

Opening WR3 and nickel CB receive four points of relief from the second
5.1-point depth penalty because both are in the starting formation. The
shuffled franchise strength also influences service mix. Stronger clubs
more often start recent picks and carry veteran reserves, while weaker
clubs rely more on veteran starters. The log weights change by −0.12 per
strength unit for starters and +0.042 for depth, leaving the position and
age bounds intact. These are new-league modeling choices, not measured
NFL coefficients. Draft slots still set rookie contracts.

**Inherited draft classes.** The same 128 Week 1 team samples have a
5th–95th percentile range of 5–12 players with zero experience and 1–6
top-32 selections with fewer than four seasons. Opening rookie weights use
the running difference from 8.34 rookies per 53 roster spots with a log
weight of 0.08 per missing rookie. This and the second-pick discount are
soft preferences. No specific team or seed receives a prescribed class.

[NFL signing tracker](https://www.nfl.com/news/2024-nfl-draft-first-round-pick-signing-tracker)
and [NBC Sports on the extension of guarantees into round two](https://www.nbcsports.com/nfl/profootballtalk/rumor-mill/news/fully-guaranteed-rookie-deals-now-go-at-least-16-picks-into-second-round)
support full guarantees for recent opening first-round deals. Age the
guarantee along with the four-year salary schedule. This model stops at
pick 32. It preserves the slot amounts, later draft engine and option rules.

**Returning rosters and draft order.** Join the 2022–25 Week 1 ACT and
INA rows above to same-season regular-season wins by team and season.
Group by the earliest draft number among players with zero experience.
For picks 1–10, 11–32, and no first-rounder, the samples are 35, 70 and
23 teams with 7.20, 9.25 and 8.15 wins on average. This describes players
present, not original ownership of a pick or a simulated trade.

Use the pre-placement roster excluding rookies as a proxy for prior
quality. In the latest reconstructed class only, adjust selection priority
by 1.5 points per point below the league mean, bounded at ±6. Keep that
weight through pick 12 and fade it to zero by pick 32. This is a model
choice, not a measured coefficient. Ratings, quotes, future picks and
win targets are unaffected by this priority directly. The preview ranks
the 22 offensive and defensive starters by their mean displayed rating.
The position comparison uses the mean of starters at the same position.

**Section 1 extension review.** The 2020–25 sample of 396 extensions had
a 45.7% median guarantee share. In the current economy use 45% of new
value for ordinary deals and 60% for the top guarantee tier on either offer,
including existing unprotected seasons. Already guaranteed money stays
protected. Whole-year coverage can fall below that budget. An explicit
security counter may reach 75%. These are modeling choices, not CBA
limits. No existing agreement is rewritten by loading a save.

**Renewal market.** Compare the first added season to the same role and
position at that age. Apply the opening depth premium in that year's cap
units, avoid a second blanket premium for star ratings, and preserve room
for the standard 8% asking spread below existing limits. The incumbent
club still applies its normal contract factor. Compare whole added years
at average salary so an escalator cannot unlock a larger guarantee than
the flat offer. Existing contracts, live free-agent bids and specialist
ceiling shares are unchanged.

**Opening team direction.** On the current economy's first preseason only,
rate the best 22 offensive and defensive starters by position. Weight each
point above 75 by 0.40, subtract 0.12 per starter below 65 and add up to
±0.325 for front-office urgency. Scores over 0.65 signal contention and
below −0.85 rebuilding. These are model choices anchored to an observed
opening mean of 75.15. Keep forced rebuilds, owner rules, difficulty and
the record-based outlook once a team has played intact. Opening buyers
also use this assessment before committing their veteran budgets.

**Market-era parity.** Scale the shuffled strength input by 1.10 before
placing veterans on current-economy opening rosters. Give the third WR
and nickel CB four points of relief. This restores some of the variation
lost when clubs share a market. Check first-season win spread and both
tails against the 2022–25 sample. Do not change outcomes, difficulty
settings or legacy roster generation.

**Renewal terms and veteran survival.** Use the age at the first added
season for modern extensions. Favor short depth bridges and limit RB
terms near age 30. Allow up to four years for established specialists
and starting quarterbacks through their early thirties. The 2020–25
sample of signed extensions averaged 2.74 years for 27 RBs, 3.73 for
15 kickers, 3.58 for 12 punters and 3.71 for 28 QBs. These are selected
signings. All possible proposals cover a wider population.

Outside QB, K and P, 187 of 6,248 age-known NFL Week 1 players were
at least 33. Reduce the service-year 10–13 sampling weight to 0.30
for targets below 67 and 0.85 otherwise, keeping separate 14+ weights.
Reduce the entry-age mean by 0.18 years for previous drafted cohorts
rebuilt from recent draft history. These are sampling choices for new
rosters and leave existing players' recorded ages alone.

### Section 1 · Extension guarantee accounting
The December 16 economics sample has 396 extensions from 2020–25,
median reported guarantee share 45.7%, mean term 3.16 and median annual
pay 6.089% of signing-year cap. Compare signed CPU deals after commitment
using incremental guaranteed salary over new money. This proxy excludes
old guarantees and is narrower than reported guarantees. Store the residual
after whole years as a protected amount on the next salary. Keep the
existing 45% and 60% budgets for the first comparison.

**Second comparison.** 1,520 signed CPU extensions across three saves
had 60% median new guarantees and 3.74 mean years. Replace the inflation-
sensitive $12M jump with a linear increase from 45% at 5.2% of cap to
60% at 8%. Limit ordinary prime-age starter terms to three years and
other non-specialist terms to four for this model. Exclude K and P from
the renewal markup over the signed specialist ceiling. Use the existing
veteran minimum bands for current-economy restructures and voids.

**Inherited rookie scale update.** Supersede the pick-32 cutoff for
openings. Use the existing OTC-shaped rookieSlotShare for rounds one
and two, priced in the original cohort's cap units. In the December
2026 nflverse extract, 2025 picks 1, 10, 32 and 64 averaged 4.373%,
2.385%, 1.314% and 0.641% of cap respectively. [NBC Sports](https://www.nbcsports.com/nfl/profootballtalk/rumor-mill/news/fully-guaranteed-rookie-deals-now-go-at-least-16-picks-into-second-round)
reports full protection through 48 in 2026 and through 40 in 2025.
Model declining protection after that boundary including the bonus.
The gradients are estimates. These terms apply only to pre-takeover
contracts in the new league, leaving the playable draft unchanged.

**Opening pick distribution.** Keep the first ten slots driven by
scouting and returning talent. For later firsts, add up to four points
of selection priority for thin rosters still without a pick. In rounds
two and three, give unrepresented teams eight points. Reduce the
duplicate first-round penalty to 5.25 for this class. These are soft
weights and do not change player ratings. Report actual rostered rookie
picks in the preview. Do not invent trade records. In 100 leagues,
teams without a first averaged 7.52 wins, previously 6.60, vs 8.15 for
the small 23-team historical group.

**Opening parity check.** Keep the existing 1.10 multiplier and add
0.18 times the signed excess beyond 0.95 in the shuffled strength
input. This acts only during current-economy roster generation. The
first-season spread over 100 matched leagues was 3.2435 and a separate
100 had 3.219 vs 3.212 in the NFL sample. In that second panel 180
teams won at most three and 216 won at least fourteen out of 3,200.
Check the weak tail independently of the overall spread. The slope is
a model choice. No game outcomes or regression thresholds are prescribed.

### Opening needs and renewal decisions
In the current economy the CPU ranks preseason renewals by current
ability, the next returning starter at the position, the club's age
horizon and position preferences. Each acceptance fills one future job
before the next comparison. The existing QB plan retains its own veto.
These are model choices. Compare signed terms and roster holes against
the same seeds and historical tables used in the previous audit.

**Renewal leverage.** For modern extensions the agent's opening premium
runs from 3% to 12% and the counter lands 28% to 76% of the way from
club offer to ask. The inputs are starting status, time remaining,
position-specific age at renewal and displayed rating. The ranges are
game assumptions, not reported NFL counteroffers. Refusals, acceptance
rolls, salary ceilings and difficulty presets are unchanged. A counter
preview uses the same transaction planner as the confirmation step.

**Draft continuity.** Modern boards weigh every starting job at the
position. A good starter nearing free agency or age 30 gets a succession
premium only without a credible replacement. A young, covered room
discounts need. The adjustment scales with the front office's existing
need preference. QB and specialist plans are separate. Reconstructed
first-round histories discount blocked jobs and early RB/TE prices.
These preferences are design assumptions, with no change to rookie grades.

**Counter selection.** A rejected club offer carries no selection
checkmark. The counter preview includes the new-money total and
remaining guarantees. Confirmation still requires explicit selection.

The draft snapshots the board rules at initialization. Already-open
legacy drafts keep the old board through store updates and reloads.

**Free agency.** For modern CPU clubs the ordinary wave shortlist now
admits up to twelve bids that fit after pending commitments, rookie
reserve, team budget and the existing non-star limit. The contract
builder consumes no random draws. Weak starting units get priority
when a scout sees a viable starter. A paid non-QB starter is checked
against the live lineup again before the deal closes.

When a counter is pending, the dialog title, charge schedule and
disabled confirmation now identify the counter. The original offer
remains visible for comparison with its declined status.

**Opening roster allocation.** A veteran upgrade must justify displacing
another costly player. Before shopping for luxury upgrades, clubs with
thin starting units make established reserves available to teams with
real openings. The buyer still pays the original contract and both teams
stay under the cap. Rebuilders with at least three exposed units can
use up to 4.5% of the cap from the discretionary cushion to fill them,
keeping at least 6.5% in reserve. No franchise or seed gets special treatment.

### Opening market review
The original 32-seed control swap found 7,490 different base-offer
responses in 18,183 final-year negotiations at neutral settings. Modern
CPU clubs now face neutral agent responses and budget for the actual
counter. Explicit refusals and role demands take precedence. For generic
negotiations the outside-option multiplier ramps from zero at displayed
59 to full strength at 68. This is a game assumption, independent of
the selected user preset. No historical refusal rate is implied.

**Veteran extension eligibility.** In the same 2020–25 nflverse sample,
grouping by signing year minus birth year gives 70 of 396 deals at
30–32 and 22 at 33+. One-year shares are 20.0% and 27.3% respectively.
The original age-29 cutoff effectively excluded both groups. The new
CPU shortlist considers established starters through 33, down to a
displayed grade of 60. Ordinary non-specialist depth below 68 gets a
one-year bridge. Specialist term and ranking use the grade on the card.
These cutoffs are design assumptions. Eligibility still requires prior
starts, a current job, health, and a contract that can be extended.

**Retention and succession.** With the broad shortlist, 649 of 1,929
signed extensions went to players aged 30+, and 95% of deals for ages
33+ lasted one year. Ordinary veterans aged 30+ now need a clear job
and a stronger grade for a rebuilding team. A young signed replacement
within four points can take over. For players outside the separate RB
and specialist plans, high grades can justify three added seasons at
30–32 and two at 33–35. These are modeled preferences. The 2020–25
comparison has only 22 known players aged 33+.

**Recent draft pedigree by position.** Using the 2022–25 nflverse
weekly roster source and Week 1 ACT/INA filters above, split players by
years_exp = 0 versus 1–3. Group draft_number 1–10 and 11–32 by position.
QBs were 8/39 and 28/119 of top-ten players respectively. At picks
11–32, 2/82 rookies were RB and 3/82 TE. These are roster observations
and may include the same veteran across years. In 100 initial leagues
27/924 top-ten rookies were QBs. The modeled first four draft classes
now add 11 or 6 ranking points to QBs by first-round band and subtract
5 then 2 from RB/TE through round two. Ratings and live scouting stay
unchanged. Test the resulting roster and price distribution together.

### Section 1 laboratory • opening cohorts and signed extensions

The offline snapshot in `lab/reference.json` contains season/club summaries
and hashes of source files. Rebuild with `lab/reference.py`. Inputs are
[nflverse weekly rosters](https://github.com/nflverse/nflverse-data/releases/tag/weekly_rosters)
(`roster_weekly_YYYY.csv.gz`) and [games](https://github.com/nflverse/nflverse-data/releases/tag/schedules)
(`games.csv`). The cache names are YYYY.gz and games.csv. Use 2011–25
Week 1 ACT and INA. Normalize relocations and legacy franchise codes.
Years of experience equal to zero identify rookies. Unknown experience
does not qualify. Age is season minus birth year for known birth dates.
Count rookie rows with draft_number 33–96 per club, including zeros.
These are survivors with that pedigree. They do not measure draft-day
pick ownership or identify who originally selected a player.

Use 2018–25 for the roster comparison. In 2011–15 there are only
1,401–1,445 qualifying rows per year. In 2016 there are 2,471 with 205
missing service values. In 2017 only 30 teams are present. Keep these
years in the archive and exclude them from the comparison. The next
eight seasons contain 61, 59, 58, 59, 56, 60, 60 and 59 middle picks on
256 team rosters. Mean per club = 472 / 256 = 1.84375. Weekly elevations
can add players. Normalize overall rookie counts to 53 per club.

Use completed regular-season games. A tie is half a win, scale each
record to 17 games. For each season subtract the mean middle-pick count
of the bottom eight from the top eight. At either boundary divide the
remaining places evenly among tied teams. The eight-season mean is
−0.018 per team (individual seasons −0.875 to +0.500). A second split
uses the mean displayed grade of returning players in the game only.
Neither split establishes causality. Annual extremes are descriptive
flags, never new locked tolerances. Incoming player targets remove the
club strength component after the age draw, within the existing 47–78
rookie target range. This is a modeling decision, not an NFL grade.

The economics snapshot imports the December 16 financial audit
`historical.json` and `inputs.json`. The latter identifies the exact
[nflverse contract](https://github.com/nflverse/nflverse-data/releases/tag/contracts),
[draft](https://github.com/nflverse/nflverse-data/releases/tag/draft_picks),
[trade](https://github.com/nflverse/nflverse-data/releases/tag/trades)
and roster releases. Use 2011–25 annual totals and the 2020–25 extension
cohort described above. Expand one nested history per OTC ID. Within
player, signing year and transaction type, prefer the longest positive
term and APY, then higher APY and guarantees. Divide annual salary by
[base cap in the year signed](https://operations.nfl.com/calendar-events/nfl-free-agency/nfl-salary-cap).
Compare the median across deals separately from the mean of league medians.
Age and position are separate slices, not matches for performance or role.
An appended tag extension excludes the original one-year tender. A CPU
preseason extension excludes the previous signed term. Use the actual
signing season's cap in each case. The game includes specialists and
short bridges. Do not infer a price correction from the pooled median.

### Section 1 · Extension prices by prior workload

Use the [nflverse OTC histories](https://github.com/nflverse/nflverse-data/releases/download/contracts/historical_contracts.parquet),
[nflverse regular-season player totals](https://github.com/nflverse/nflverse-data/releases/tag/stats_player)
and [weekly rosters](https://github.com/nflverse/nflverse-data/releases/tag/weekly_rosters).
Run `python lab/role_reference.py STATS_DIR CACHE/historical_contracts.parquet > lab/roles.json`
with offline DuckDB 2.0.1. Save stats_player_reg_YEAR.csv as YEAR.csv and use the
league lab's YEAR.gz roster files next to the parquet, 2019–24. The archived
parquet hash differs from the older financial aggregate. The counts and medians
reconcile for both positions. File hashes are in roles.json. No game dependency.

The 2020–25 positive-value, positive-term Extension rows are deduplicated by
OTC ID and signing year, taking longest then highest APY as in the financial
audit. Divide new-money APY in millions by the signing year's cap in millions
(198.2, 182.5, 208.2, 224.8, 255.4, 279.2, from the financial audit).
Use GSIS ID to join the preceding regular season and birth year. All 72 match.
QB median is 19.56% across 28, **20.79%** for 21 with at least 400 passes and
3,000 yards. WR median is 9.85% across 44, **10.91%** for 30 with at least 100
targets and 1,000 yards. These are workload proxies chosen for this audit.
The other seven QBs had fewer than 200 attempts. There is no corresponding
historical benchmark for part-time starters between 200 and 399 attempts.
Age at signing is signing year minus birth year. No high-usage WR was over 30.
These observations describe selected extensions, not free agency or a pay floor.
All interpolation, age constraints, negotiation discounts and blend weights are
model choices. Run `python3 lab/roles.py BEFORE AFTER` on paired lab runs.

For closer comparisons, restrict the high-production rows to common support.
Match each historical deal within two years of age and, for quarterbacks,
100 attempts, 800 passing yards and one yard per attempt. For receivers
use 30 targets and 300 receiving yards. Require a match in both panels.
Take a median per historical deal in each panel before taking the median
across historical deals. This controls the historical mix without giving
the most common simulated players extra weight. Matches may overlap.
These tolerances are analysis choices. The same historical sample informed
the curve, so this is calibration rather than a held-out historical test.

The game blends up to 80% of the gap to a club opening offer of 95% of
the comparable. QB weight ramps over 300–450 attempts, 2,300–3,300 yards
and 6–7.5 yards per attempt. WR weight ramps over 70–110 targets and
650–1,050 yards. Use the weakest dimension. Retain the overall contract cap and never reduce a higher existing valuation. No bonus for missing
prior stats. These settings apply only to v2 extension negotiations.

For the eight high-volume quarterbacks aged 31+ the median is 18.01%
(16.81% and 19.21% rounded central values), with a range of 13.43–23.54%.
A generic ceiling of 12.24% at signing age 33 excluded every one. Let
the production component support a higher quote for QBs, blending from
the full-group median at 29 to the older median at 34. Reduce that
component beyond 34 as a model precaution. The ordinary age ceiling
still bounds the rating component. Keep the overall 22% cap. The eight
cases support relaxing the cliff, not a precise age-by-age pay curve.

### Preseason retention and short contracts

In the same 2020–25 histories as the role comparison, five of the 21
high-volume QB extensions were signed at 34 or older. Seven QBs had fewer
than 200 prior attempts, with a median of 2.73% of the signing cap. Limited
attempts can also reflect injury or succession. They do not establish that
all seven signed to remain reserves. Keep the existing 3.9% QB2 ceiling
(§2.7d). For the CPU shortlist allow a current starting QB over 33 to
qualify with 400 passes, 3,000 yards and grade 70. A current QB2 through 33
can qualify with grade 65, one to 199 passes and a better returning starter
when there is no signed alternative within two grades or better. These
eligibility choices are game assumptions. All other offer checks still apply.

For the same 396 deduplicated extensions, group APY below 1% of the signing
cap by position and term. Nine of 25 were long snappers, all multi-year.
No K or P qualified. The other 16 included 14 one-year deals. The game
does not roster a separate LS. Compare non-specialists separately and avoid
using that pooled rate to prescribe kicker and punter terms. The 12 punter
and 15 kicker extensions above the threshold had 9 four-year deals each.
The existing specialist ceilings remain unchanged.

### Matching opening veteran quarterbacks to open starting jobs

Use §2.7d above on dual QB salaries (2015–25, 352 club-years) and the
QB2 ceiling. Compare annual pay as signed against the opening base cap,
using the second-highest salary among the club's quarterbacks regardless
of depth order. Historical deals use the cap at signing. Opening veteran
quotes use a common opening-year cap even on elapsed deals. This is a
comparison of commitment size, not a reconstruction of the past cap curve.
In reconstructed rosters, initial placement checked free
agents, but could leave two large veteran deals on a single club. Place
the most costly surplus passers first. Prefer an upgrade where no QB
earns over 3.9%, then allow a veteran at 5% or higher to displace a bridge
below 5%. Keep the original scale, role competition, roster counts, recent
draft origins and signed terms. A move must return a veteran with at least
four seasons and preserve viable cover. If no match exists, retain the
original deal. The historical maximum is descriptive, not a hard limit.

### Section 2 · Player ratings and observed production

The [nflverse player statistics files](https://github.com/nflverse/nflverse-data/releases/tag/stats_player)
for 2021 through 2024 supply regular-season player totals. See the
[loader documentation](https://nflreadr.nflverse.com/reference/load_player_stats.html).
Use season totals with season_type REG, split by listed position. Divide each
player's yards by his opportunities or field goals made by attempts. Give each
qualifying player-season one vote and take the median across all four years.

| Position | Minimum workload | Player-seasons | Median |
| --- | --- | ---: | ---: |
| QB | 300 pass attempts | 117 | 7.16 yards per attempt |
| RB | 100 carries | 187 | 4.27 yards per carry |
| WR | 60 targets | 290 | 8.10 yards per target |
| TE | 40 targets | 145 | 7.44 yards per target |
| K | 20 field goal attempts | 122 | 86.13% made |

The workload cutoffs are analysis choices to limit small samples. Compare
the same workloads in the simulation. These descriptive checks cannot
establish a target for any overall grade or isolate a player's contribution
from his scheme, teammates or opponents.

### Section 2 follow-up to §5.13 · 2026-12-24

Using the [nflverse weekly releases](https://github.com/nflverse/nflverse-data/releases/tag/stats_player)
and years in §5.13, keep REG rows with targets > 0. Across 29,836 player-games,
sort each column separately and take zero-based index round((n−1) × quantile).

| Measure | p99 | p99.9 | Maximum |
| --- | ---: | ---: | ---: |
| Targets | 14 | 18 | 23 |
| Receptions | 10 | 13 | 18 |
| Receiving yards | 140 | 194 | 269 |

Count once per row strictly above each threshold. There were 29 games above
13 catches, 37 above 17 targets, 3 above 20 targets, 20 above 200 yards and
4 above 250 yards. These are observed frequencies. A sample maximum does
not establish a physical limit. The 120-season f634c73 sample had
1,489 / 517,972 above 13 catches (28.75 per 10,000 vs 9.72 in the NFL).
Use the p99 to p99.9 spans as soft coverage scales, taking the strongest
signal so that the same catches and targets do not compound.

For punts, remove the targets filter. Sum pt_att, pt_inside_20 and
pt_touchback over the same regular seasons. The totals were 14,779,
5,614 (38.0%) and 1,009 (6.8%). These contextual rates include field
position and coverage. They cannot isolate a punter's accuracy effect.

The [NFL Guide for Statisticians, Punts](https://www.nflgsis.com/gsis/documentation/stadiumguides/guide_for_statisticians.pdf#page=19)
credits inside-20 punts at the end of a return or the dead-ball spot on
unreturned punts. A finish at the 20 does not qualify. Measure a touchback
at the goal line.

### Section 5 · Weekly personnel depth (diagnostic, ungated)

Source S, [nflverse PFR snap counts](https://github.com/nflverse/nflverse-data/releases/tag/snap_counts),
`snap_counts_{2022,2023,2024,2025}.csv`, REG only. Group by game_id and
team (2,174 team-games). Sort offense_snaps within OL (C/G/T/OL), RB
(RB/HB), WR and TE and defense_snaps within DB (CB/S/FS/SS/DB) descending.
Missing ranks contribute zero. The rank is realized workload, not listed
depth. Exclude special teams. Round rates and means to one decimal.

| Rank | Any % | At least 10 % | Mean | Quartiles |
|---|---:|---:|---:|---|
| OL6 | 74.3 | 38.7 | 9.5 | 0 / 5 / 16.25 |
| OL7 | 34.5 | 7.6 | 2.2 | 0 / 0 / 2 |
| WR4 | 98.8 | 72.9 | 15.6 | 9 / 15 / 22 |
| DB6 | 96.1 | 71.5 | 17.5 | 8 / 17 / 26 |
| RB2 | 99.7 | 88.1 | 19.3 | 14 / 19 / 25 |
| RB3 | 65.3 | 19.3 | 4.6 | 0 / 3 / 8 |

The game lacks a sixth-lineman formation, so short extra-blocker appearances
and true substitutions are not directly interchangeable. The per-game
package choices are modeling assumptions. Do not use these as pass bands.

### Section 6 QA · Age of regular contributors (diagnostic only)

Join nflverse [regular-season snaps](https://github.com/nflverse/nflverse-data/releases/tag/snap_counts)
to [birth dates](https://github.com/nflverse/nflverse-data/releases/tag/players)
by PFR ID. Sum offense and defense across clubs by player and season for
2022–24. Count each season with at least 300 such snaps once. Age is on
September 1. Compare with integer season ages in simulated years 1–3 and
5–7. The older share is age 30+ except for QB (32+).

| Position | Player-seasons | Older share |
|---|---:|---:|
| QB | 125 | 20.0% |
| RB | 145 | 6.2% |
| WR | 369 | 10.8% |
| TE | 207 | 12.6% |
| OL | 597 | 21.3% |
| Defensive front and LB | 902 | 15.6% |
| CB and S | 643 | 10.4% |

These small samples describe who plays. Incoming ages, injuries, retention,
and coaching decisions also affect the results. They cannot identify an
individual's peak or establish an exact annual rate of skill loss.

### Draft cohorts (Section 12, 2018–2025)

Source [nflverse draft picks](https://github.com/nflverse/nflverse-data/releases/download/draft_picks/draft_picks.csv)
from [Pro Football Reference](https://nflreadr.nflverse.com/reference/load_draft_picks.html).
Filter season 2018 through 2025 inclusive, all 2,059 picks. Count position K
or P by season, 35 total (4.375 per draft), earliest pick 99. Age 24+ accounts
for 273 of 2,056 known ages. Average each season's mean age by overall pick,
then average seasons equally, giving 21.76 at 1–32 and 22.78 after 160.
Mean distinct college strings per draft 96.25, first 32 picks 21.75.
Mean of the largest college count per year 12.25. These are descriptive,
ungated comparisons. Grade interpolation, fictional school weights, remaining
eligibility and specialist opportunity cost are game assumptions.

[NFL eligibility rules](https://operations.nfl.com/calendar-events/nfl-draft/nfl-draft-rules)
require at least three years out of high school. The game represents an
eligible sophomore as a redshirt sophomore and projects standing at draft time.
It does not simulate individual high school graduation dates or waivers.

### Section 13 scouting workload (ungated design assumptions)

Each class allows 45 interviews across eligible windows, 40 medical reviews
(combine exams and offsite records combined) and 50 pro day evaluations.
These model limited staff time. They are game design choices. Published
drills remain free. Private workouts use the existing 30 visits and stop
when a report reaches 100%. Film still shares its per-player cap between
manual assignments and staff. Completing film never removes a pin or
changes personal rankings without user action.

### Section 14 · Playable draft experience

Use the 2025 cap shares recorded under “Inherited rookie scale update” for
2026-era playable classes in economy 2. Interpolate APY geometrically between
picks 1, 10, 32 and 64 in opening-cap units and apply league inflation once.
The [2025 first pick](https://sports.yahoo.com/nfl/breaking-news/article/no-1-pick-cam-ward-signs-rookie-contract-with-titans-valued-at-487m-fully-guaranteed-213833784.html)
received $32.1M up front on $48.7M total (65.9%). Start at 66% and taper
to an estimated 45% at 32 and 20% at 64. Year one starts at the minimum.
The remaining salary steps up evenly. Guarantee through 48, then decrease
total protection by two percentage points per slot, including the bonus,
following the inherited 2026 model. Existing signed contracts stay intact.

The 2021–25 weekend counts in §1.2 average 34.4. Separate generic swaps
before the clock from live purchases of a specific prospect. A 40% opening
for talks followed by pursuit rates of 37.5%, 30% and 47.5% implies 15%,
12% and 19% of CPU slots considered on days one, two and three before team,
valuation and eligibility checks. These rates, the 180 opening attempts
and 14% candidate interest on user turns are modeling choices. Measure
completed deals and late-round availability separately. No cumulative
trade cutoff applies. A buyer selects the player behind its premium.

For CPU clubs in economy 2, reserve the cost of the remaining draft
inventory before the first selection. Attempt restructuring first.
If there is insufficient convertible salary, apply the existing cap-cut
ordering against the remaining reserve. No automatic release for the
user. Measure projected room, actual room and the immediate cost to
release a fully protected rookie separately.
At the position minimum, only consider a non-QB backup with enough
higher-rated players to start and positive savings after replacement.
