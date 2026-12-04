# Formation, personnel, package, and coverage tree

**Proposal only. Unsigned. No engine change in this file.**

Read first, in this order: `AGENTS.md`, `docs/HANDOFF.md`, `docs/nfl-reference.md`, then [PR #269](https://github.com/mearls0501/gridiron-gm/pull/269) (`cursor/nfl-playcall-rates-7bdd` at `f1f93940`). #269 is open and unmerged. It adds `nfl-reference.md` §4.1 (personnel, package, coverage shell, blitz, under-center, play-action, 2021–2025, with the conflicts left standing). On this branch's `main` (`696dea1`) §4.1 is absent, and §4's play-calling bullet still says the loop has down, distance, yard line, `passBias`, `aggression`, and a victory kneel.

`docs/ROADMAP.md` still says the formation tree is out because no formation or personnel rates are traced. That sentence is true on `main`. It stays true about the tree after #269 merges. The rates will be traced. They will not be signed, and they will not be a `baselines.json` row.

Nothing here is a lock. Houses that disagree are both quoted. A figure §4.1 marks **not sourced** stays ungated and unbuilt. No packet averages two houses into a third number.

Line numbers are `main` at `696dea1`.

---

## What the sim does on a snap

The engine fields one shape on every scrimmage snap and then rotates snap *credit* inside that shape. It does not call a personnel grouping, a defensive package, a coverage shell, a blitz, an alignment, or a play-action fake.

### Offensive personnel — one implicit 11

`STARTERS` (`lib/core/types.ts`, `STARTERS`) is the eleven the comments treat as on the field:

| side | men |
|---|---|
| offense | QB 1, RB 1, WR 3, TE 1, OT 2, OG 2, C 1 |
| defense | EDGE 2, DT 2, LB 2, CB 3, S 2 |

That offense is 11 personnel (1 RB, 1 TE, 3 WR) on every snap. 12, 21, 22, 13, 10, empty, and a sixth offensive lineman are not states. `ROTATION` loads a wider list so the ball can be shared: QB 2, RB 3, WR 4, TE 2, and on defense EDGE 4, DT 4, LB 4, CB 4, S 3. `buildStarters` (`sim/game.ts`) fills those lists from `team.depthChart`, skipping injured, IR, practice-squad, and gameday-inactive players (`healthyRosterFor`, `isSat`). A short chart falls through to a sort on overall. That fallback is the only overall sort on the way onto the field. A package picker must not add another one.

`SNAP_SHARE` (`sim/game.ts`) credits every scrimmage snap to both units as fractional shares. Each row sums to `STARTERS` for that position, and both sides sum to eleven. The comment in `SNAP_SHARE` says so, and it says a change to `STARTERS` has to retune the row or the snap counts drift. The shares are a fixed table, not a draw (`creditSnaps` takes no randomness).

Those fractions are not packages. The second tight end is credited 0.28 of a snap on every play while the third and fourth receivers are credited 0.62 and 0.58. A real 12-personnel snap is a different eleven (the second tight end is on, a receiver is off). The share table has both of them partially on, on the same play, and the play result does not use the shares at all.

The play result uses the rotation lists. `passPlay` builds

```text
receivers = every WR in the rotation + every TE in the rotation + RB[0]
```

which is up to seven skill players in the target draw on every pass. The role bonus is the index in that concatenated list (16 / 11 / 5 / 1), so WR1–WR3 keep the targets and the second tight end is a legal target on every throw. `runPlay` builds the offensive line from the whole OT, OG, and C lists (those lists happen to match the five starters) and the run front from every EDGE, every DT, and every LB in the rotation. `unitAtt` then averages the whole list. A third defensive tackle is in the run-fit and the pass-rush average on every snap, while his snap credit is 0.38.

There is no shotgun, under center, or pistol flag. The word "formation" appears as the victory kneel: `KNEEL_CLOCK_SECONDS` (112), fourth quarter, a lead, and a quarterback rush of −2 to 0. That is a clock rule. It is not a personnel grouping.

Play-action is not a state. A pass and a run are different functions. A quarterback keeper exists inside `runPlay` (short-yardage sneak, or a mobility draw). A receiver carry exists at `RECEIVER_CARRY_RATE` (0.039), drawn on `econRng`, and is a jet sweep or end-around, not a personnel change.

### Defensive package — nickel, hardcoded

The defensive `STARTERS` row is nickel and only nickel: five defensive backs (CB 3, S 2) and two linebackers. The comment on `STARTERS` says three linebackers would field twelve men and ran defensive snap counts hot. Base (four defensive backs, three linebackers) and dime (six defensive backs, one linebacker) are not states. The fourth corner's 0.38 snap share and the third linebacker's 0.28 snap share sit inside that permanent nickel. They are not a dime snap and a base snap.

The front is four down linemen in the starter count (EDGE 2, DT 2) and up to eight in the rotation lists the play actually averages. There is no 4–3 versus 3–4 choice. §4.1 marks that split **not sourced**.

`lib/core/staff.ts` `SCHEMES` uses the words a package system would want, and they are practice emphases:

| id | what it changes |
|---|---|
| `vertical`, `westcoast`, `power`, `spread` | which offensive attributes `schemeAttrMultiplier` sharpens |
| `fourman` | EDGE and DT pass rush, CB and S coverage |
| `blitz` | LB speed and pursuit, S tackling and speed, CB coverage and agility, EDGE pass rush |
| `twogap` | DL strength and pursuit, LB tackling and awareness |
| `zone` | CB and S awareness and coverage, LB coverage and awareness |

`schemeAttrMultiplier` is zero-sum across the attributes a position is graded on. At an even 25/25/25/25 staff split the multiplier is 1 (`AGENTS.md` invariant 6). `schemeFor` reads `team.offScheme` / `team.defScheme`. None of these ids selects a front, a rusher count, or a shell. `Coordinator` yards (`coordinatorPlayYards` in `coaches.ts`) are a flat yard bump on the play, with no formation input.

A scheme that started picking 11 versus 12 would move league personnel rates as clubs spend scheme points. That breaks the even-budget wall. These packets leave `staff.ts` alone. An identity may tilt a rate only under a later signature that shows the even split still returns the unconditional §4.1 rate and that the tilt is zero-sum across the league.

### Coverage shell — one man each, plus a safety scalar

`assignCoverage` runs once a game, and again when an injury or a preseason string swap removes a man (`repointCoverage`, `putOnString`). It draws on the parent `rng`: `rng.chance(coach.shadowTendency)`, then either the corner list in order or `rng.shuffle` of that list.

- Each receiver is paired with a corner by index. Shadow keeps CB1 on WR1. Sides shuffle, which is why a number one sometimes draws a backup. The coach field is `shadowTendency` (`types.ts`, `Coach`), a 0–1 trait. It is not Cover 1.
- Tight ends draw a safety, then a linebacker.
- Backs draw a linebacker.

The map lives on `Ctx.coverage` for the whole game. `passPlay` reads it for the target weight, the completion check, air yards (`sepEdge`), the interception, the contested catch, and yards after the catch. `safetyHelp` is a unit average of both safeties' awareness and coverage, applied to every throw that is not already a sack. Both safeties always help a little. That is neither single-high nor two-high.

There is no Cover 0, Cover 1, Cover 2, Cover 2-man, Cover 3, Cover 4, or Cover 6. Man and zone are not a state: every throw has a man, and the safeties add a scalar. `lib/view/playArt.ts` says so in its header and draws a field strip from the spot, the sticks, and the result. `formatPlay` (`lib/view/playByPlay.ts`) prints the result and the names. It has no personnel, package, or shell words.

`creditCoverageTackle` is a different word. It credits a tackle on a live kick or punt return to a linebacker, safety, or corner past the starter slice. It is special-teams pursuit. It is not a coverage shell.

### Blitz — no fifth rusher

`passPlay` sets `rushers` to every EDGE and every DT on the rotation list. Pressure is the offensive line's pass block against that group's pass-rush average, raised when `down >= 3` and `toGo >= 7` (`obviousPass`), which covers third and fourth down. The sack is weighted inside that same list, with an EDGE bump. A linebacker or safety is never in `rushers`, so the sack line cannot name one.

The NFL blitz in §4.1 is five or more pass rushers on a dropback. This engine's rusher count does not change with down, package, or alignment. The scheme id `blitz` does not add a man. League blitz rate, in that sense, is structurally zero. Run-game tackles for loss can still name a linebacker. That is pursuit at the point of attack, not a blitz.

### Substitutions — injury, preseason strings, garbage time

These are the only ways the men change after `buildStarters`:

| function | when | what moves |
|---|---|---|
| `removeFromUnits` / `nextAvailable` | in-game injury | splice him out; the next depth-chart body at that position is pushed at the end of the list, so later indexes shift |
| `repointCoverage` | the man who left was a covering defender | the replacement inherits the assignment |
| `putOnString` / `preseasonRotate` | `opts.exhibition` only | string 0, then 1, then 2, by the club's sit / series / quarter plan; coverage is cleared and assigned again |
| `onField` | `passPlay`'s quarterback, when `decided` | one slot down the QB list |
| `garbageTime` | a lead, inside `runPlay`'s carry shares | RB1's share drops to 0.15 |

`decided` is the §5.4b relief rule (the trailing club goes to the backup sooner than the leading club). The kneel, the quarterback keeper, and `choosePass`'s arm read still use `starters.QB[0]`. Gameday inactives and the 47-man dress list remove a man before the game. They are not a package.

No snap sends in a jumbo line, a goal-line back, a dime corner, or a base linebacker because of down, distance, or the offense's personnel. The defense cannot react to offensive personnel, because the offense never declares any.

### Where the snap is chosen

`choosePass` (`sim/game.ts`) is the whole tree. It starts from 0.568 plus `coach.passBias` and the game script's `passLean`, then bumps for third-and-5-plus, second-and-8-plus, short yardage, the goal line, red-zone accuracy, and the score and the clock. The user call sheet (`callSheet.ts`, `SnapCall` = `"run" | "pass" | "auto"`) can force the next user snap. `"auto"` falls through to `choosePass`. CPU clubs never write a sheet. `effectiveCoach` overlays `passLean` and `aggression` on the coach dials. Kneel, the last-kick field goal, fourth-down go-or-kick (`goForIt`, which reads `aggression`), and pre-snap penalties all `continue` before the desk is asked.

`SimResult.plays` holds the log for every game in memory. `box.plays` is stored only when the user club is in the game (`playByPlay.test.ts` asserts the CPU log is absent). A league rate cannot be recovered from the save. A harness has to read the in-memory log or a read-only observer.

### Streams that already exist

| stream | parent draws | salt |
|---|---|---|
| `rng` | the play loop | the week |
| `econRng` | one `rng.int` per game | child, receiver carries and kneels |
| `coverageRng`, `kickEventRng`, `onsideRng` | zero | `seed ^ game.id ^ salt` |
| `assignCoverage` | `shadowTendency` and the corner shuffle, on `rng` | — |

A new per-snap draw on `rng` moves every later play in the game and every later game that week, and the saved RNG state still carries that shift into the offseason. That is how `trimIdentity` and `userOffers` move. The onside packet measured the current literals after a parent-stream change (HANDOFF, 2026-11-28): `trimIdentity` seed 42, opening 2030, **1358** cuts, rng **2445514809**; `userOffers` tag **1753242794**, FA **281680557**. Those four are the canary. A formation coin that needs randomness uses a fifth salted child and takes **zero** parent draws. It does not use the `econRng` pattern. That pattern spends one parent draw per game on purpose, and one draw per game is already enough to move the canary.

A child stream does not protect the canary if the new code changes yards, clock, or how many snaps are played. `choosePass` and both play functions draw on `rng` once per snap. Fewer or more snaps change how much parent randomness the game consumes. Label stages have to leave the score, the play count, and the final parent state identical. That is the proof.

---

## Gaps against the vocabulary and against §4.1

§4.1 numbers below are the unmerged text. They are quotes, with that page's season. They become legal targets in code when the section is on `main`. They are still unsigned then.

### Offensive personnel

PFF, Bodiford, 2026-05-27, league averages. Play count not printed.

| grouping | 2023 | 2024 | 2025 |
|---|---:|---:|---:|
| 11 (1 RB, 1 TE, 3 WR) | 63.36% | 62.30% | 58.11% |
| 12 (1 RB, 2 TE, 2 WR) | 20.43% | 23.01% | 24.26% |
| 21 (2 RB, 1 TE, 2 WR) | 7.55% | 6.41% | 6.85% |
| 22 (2 RB, 2 TE, 1 WR) | 2.00% | 2.31% | 3.00% |

The 2025 rate rows sum to 92.22. The page does not name the other 7.78 points. 13 personnel is printed as totals (46.13 / 44.63 / 65.06), and the unit of that column is not named. **Not sourced:** 10 personnel as its own share, personnel by down and distance, 21 and 22 inside the red zone, a 13-personnel *rate*.

The sim plays 11 on every snap. A season at these rates would be about 58% 11, not 100%, and 12 would be the second grouping, rising from 20% to 24% across the three seasons. Counting the second tight end's 0.28 snap share as "12 personnel" would invent a rate the play never fielded.

Red zone, Fantasy Points via Corbin Young, 2026-07-26, 2025 only, play count not printed: 11 personnel 51.7% inside; 12 personnel 21.3% inside and 22.5% outside; 13 personnel 6.7% inside and 5.1% outside. PFF's 2025 all-play 12-personnel rate is 24.26%. Left as a house conflict. The inside-versus-outside gap on 12 (1.2 points) is smaller than that conflict, so a red-zone tilt is not a target.

Width, which is not the personnel code, Sharp / Hribar, 2026-07-13: 2025 is 34.8% under center, 57.9% 3+ WR, 33.4% 2+ TE, 5.3% 6+ OL. 3+ WR includes 11 and 10. 2+ TE includes 12, 13, and 22. In 2025, PFF's 11 (58.11%) sits above Hribar's 3+ WR (57.9%). In 2023 and 2024, 11 sits inside 3+ WR. Left as a conflict. 6+ OL is a line count, not a code in the first packets.

### Defensive package

Both public series are by defensive-back count. PFF: base is four, nickel five, dime six. **Not sourced:** the 4–3 / 3–4 front, and the package mix on 3rd-and-long.

PFF, Bodiford, 2026-06-08:

| package | 2023 | 2024 | 2025 |
|---|---:|---:|---:|
| base (4 DB) | 21.22% | 23.29% | 29.64% |
| nickel (5 DB) | 67.16% | 65.21% | 59.04% |
| dime (6 DB) | 9.87% | 9.88% | 9.36% |

The 2025 rows sum to 98.04. The page does not name the rest. Hribar's nickel and dime match those cells within 0.2 points for 2023–2025, and he also prints 2021–2022 (nickel 60.8 / 63.3, dime 13.4 / 10.4).

The sim is 100% nickel by the starter count, and the play functions average extra linemen and extra linebackers who are not in that eleven. Base near 30% in 2025, and rising, has nowhere to live.

The sourced reaction is not "heavy offense, base defense" as a slogan. Hribar, same article, share of snaps with **five or more defensive backs** against a multiple-tight-end look:

| year | vs 2+ TE | vs 3 TE |
|---|---:|---:|
| 2021 | 40.5% | 43.6% |
| 2022 | 37.9% | 41.2% |
| 2023 | 44.3% | 48.7% |
| 2024 | 40.0% | 44.0% |
| 2025 | 32.2% | 36.0% |

In 2025 the defense is in five-plus defensive backs on 32.2% of snaps against 2+ TE. The rest of those snaps are a lighter backfield. The page does not say the lighter snaps are all base, and it does not split the 32.2% into nickel versus dime. 3 TE is 13 personnel, whose rate is **not sourced**, so the 36.0% cell has no offensive weight to hang on.

### Coverage shell

No single mix is usable as a band.

Fantasy Points via Doug Orth, 2024, seven cells that sum to 95.1: Cover 0 3.7, Cover 1 22.2, Cover 2 zone 15.2, Cover 2 man 1.9, Cover 3 29.9, Cover 4 14.2, Cover 6 8.0. The other 4.9 points are unnamed. His "zone is about 75%" is not a season.

TruMedia via Jared Dubin, completed seasons 2021–2023 (the 2024 row is through week 2 only):

| season | Cover 0 | Cover 1 | Cover 2 | Cover 3 | Cover 4 | Cover 6 | two-high (2+4+6) |
|---|---:|---:|---:|---:|---:|---:|---:|
| 2021 | 4.1 | 22.5 | 11.4 | 34.2 | 11.5 | 8.2 | 31.1 |
| 2022 | 3.5 | 19.8 | 11.4 | 36.5 | 12.8 | 8.3 | 32.5 |
| 2023 | 4.1 | 19.0 | 10.5 | 35.6 | 14.2 | 9.5 | 34.2 |

RotoWire, 2021–2023, vendor unnamed. 2023: Cover 1 22.2, Cover 2 12.7, Cover 3 31.1, Cover 4 17.5, Cover 6 9.8, man 28.4, zone 71.6. Man and zone sum to 100. The five named shells do not. Cover 0 is absent.

Same season, Cover 3 is 35.6 (TruMedia) and 31.1 (RotoWire). Cover 1 is 19.0 and 22.2. TruMedia two-high in 2023 is 34.2. RotoWire two-deep is 42.1. Sharp's MOFO is pre-snap middle-of-field open (43.8 in 2023, 45.7 in 2025) and is a third claim. Sharp man is 24.0 in 2023 and 22.6 in 2025. RotoWire man in 2023 is 28.4. Barnwell, citing ESPN, gives a 2025 zone bound ("above 58%"), which does not meet Sharp's 22.6% man. **Not sourced:** a finished-season Next Gen Stats shell mix. The public trends page did not yield one on the day §4.1 was written.

The sim has none of these shells. A permanent man plus a two-safety scalar cannot be reported as Cover 3 or as zone.

### Blitz

FTN, Knowles, 2024: five or more pass rushers on 26.8% of dropbacks, six or more on 6.6%. **Not sourced** from that page: the same five-rusher rate for 2021, 2022, 2023, or 2025, and blitz by down from anyone read in §4.1.

Sharp's Blitz% column, definition and denominator not stated: 2021 25.3, 2022 25.8, 2023 26.0, 2024 25.3, 2025 25.9. The 2024 overlap with FTN (26.8 versus 25.3) is left in conflict.

PFF blitz *by package*, not an overall rate: 2025 base 30.24, nickel 29.63, dime 22.56 (2023 and 2024 are on the same page). §4.1 does not weight those by the package shares.

One alignment split, Hribar, 2025 dropbacks, column Blitz/DB%: shotgun 23.2%, under center 40.0%. That is not a down split.

The sim sends the defensive line only, on every pass. It cannot hit a package-conditional rate or the under-center split.

### Alignment and play-action

Under center, all offensive plays, Hribar: 2021 34.6, 2022 33.0, 2023 28.7, 2024 30.3, 2025 34.8. He does not print shotgun or pistol. The complement is not a shotgun rate.

Barnwell folds pistol into shotgun: 2023 under center 29% (shotgun or pistol 71%), 2024 30.5%, 2025 35%. Marriage, 2024 including the playoffs, 10,766 / 36,725 under center = 29.3%, with pistol inside the catch-the-snap bucket (70.7%). Three 2024 readings (30.3, 30.5, 29.3) stay in conflict. **Not sourced:** pistol as its own share.

One down cell, Dahnke, nflfastR, 2024, 3rd and 8 or more: 15 under-center plays and 795 shotgun plays. He does not mention pistol. His "more than 70%" and "almost 40% at the goal line" are chart prose and are not entered.

Play-action, PFF, Bodiford: 2023 23.36, 2024 24.94, 2025 25.65. The denominator (attempts versus dropbacks) is not printed. FTN via Muffed, 2025: 23.1% of dropbacks. The team tails are close (Rams about 34.5 on both). The league rates are not. Sharp, 2025 dropbacks only: play-action on 12.5% of shotgun dropbacks and 85.7% of under-center dropbacks. That is the structural split. §4.1 does not multiply it by the under-center play share, and this proposal does not either. **Not sourced:** a league play-action rate for 2021 or 2022.

The sim has no alignment bit and no play-action bit. Motion and RPO appear in a PFF headline §4.1 cites and are not given rates in the section. They stay out.

---

## Data model

New module `lib/core/sim/personnel.ts`. Pure tables and a picker. No `Math.random`, no clock, no player sort. The engine imports it only in the packet that stamps a snap.

### Codes

```text
PersonnelCode = "11" | "12" | "21" | "22" | "other"
PackageCode   = "base" | "nickel" | "dime" | "other"
ShellCode     = "cover0" | "cover1" | "cover2" | "cover2man"
              | "cover3" | "cover4" | "cover6" | "other"
AlignmentCode = "underCenter" | "shotgunOrPistol"
```

`other` on personnel is the unnamed 7.78 points in the 2025 PFF rate rows. It is the complement, computed as `1 − (0.5811 + 0.2426 + 0.0685 + 0.0300)`, not a cell the page printed. It is not labeled 10 or 13. `other` on package is the same kind of complement on the 2025 PFF package rows (`1 − 0.9804`).

`shotgunOrPistol` is one bucket because every sourced season either folds pistol into shotgun or never mentions it. The field is not called `shotgun`.

`BlitzCode` is a boolean, `fivePlus`, meaning five or more rushers. Six or more (FTN's 6.6% in 2024) is a separate boolean that stays unused until a packet has a sixth rusher to name. Adding the sixth man in the same packet as the fifth doubles an untraced effect.

`playAction` is a boolean on pass snaps only.

### One snap's label

```text
ScrimmageLabel = {
  personnel: PersonnelCode
  package: PackageCode
  alignment: AlignmentCode
  playAction: boolean
  fivePlus: boolean
  shell: ShellCode | null
}
```

`shell` is null until Matt picks a house. The enum exists so the field does not get invented later as a stringly-typed extra. A null shell is "not called," which is the honest state while Cover 3 is 31.1 and 35.6 in the same season.

### Quoted tables, and the column the picker is allowed to use

The file stores every quoted series under its citation. The picker takes a table argument. It does not close over a hidden `TARGET`. The recommended column, still unsigned, is the one named here. Conflicts are stored beside it and are what a report prints. They are not blended.

| axis | picker column (unsigned) | held out of the picker |
|---|---|---|
| personnel | PFF 2025: 11 0.5811, 12 0.2426, 21 0.0685, 22 0.0300, `other` = complement 0.0778 | 2023 and 2024 rows; Fantasy Points red zone; Hribar 3+ WR and 2+ TE |
| package, unconditional | PFF 2025: base 0.2964, nickel 0.5904, dime 0.0936, `other` = complement 0.0196 | Hribar 2021–2022; any 3rd-and-long split |
| package given 2+ TE | Hribar 2025: `fivePlusDb` 0.322 | the nickel/dime split of that 32.2%; the 3 TE column |
| alignment | Hribar 2025 all offensive plays: under center 0.348, `shotgunOrPistol` = complement 0.652 | Barnwell; Marriage; the complement is not a shotgun rate |
| play-action | Sharp 2025, of dropbacks: 0.857 under center, 0.125 shotgun-or-pistol | PFF 25.65 and FTN 23.1, which stay report-only |
| blitz | PFF 2025 by package: base 0.3024, nickel 0.2963, dime 0.2256. `other` uses the nickel cell, and the report says so | FTN 26.8 and Sharp's Blitz% column, report-only; the 23.2 / 40.0 alignment split, report-only |
| shell | no column | every house |

Two rules the picker does not get to break:

1. Do not multiply a PFF personnel weight by a Sharp reaction rate and call the product a league package mix. The conditional (five-plus defensive backs given 2+ TE) is its own measurement. The unconditional package mix is its own measurement. One joint distribution that hits both is not on the pages. The reaction packet hits the conditional. The unconditional mix is reported. It is not tuned until a page gives the joint.
2. Do not multiply Sharp's play-action conditionals by Hribar's under-center *play* share. One is dropbacks, the other is all offensive plays. §4.1 already refused that product.

### Who is on the field, once a later packet is signed

The eleven is a slice of the lists `buildStarters` already built, by depth-chart index. No sort.

| code | skill group, indexes | line |
|---|---|---|
| 11 | RB0, TE0, WR0, WR1, WR2 | the five OL already loaded |
| 12 | RB0, TE0, TE1, WR0, WR1 | the five |
| 21 | RB0, RB1, TE0, WR0, WR1 | the five |
| 22 | RB0, RB1, TE0, TE1, WR0 | the five |
| other | the 11 slice, and the label stays `other` | the five |

A missing body (no second tight end on the chart) drops that snap to the 11 slice and the label becomes `11`. The rate then misses toward 11, which is the chart the club set. Inventing a 12 with a third receiver still split out would count a grouping the roster cannot field.

| package | defensive eleven | note |
|---|---|---|
| nickel | EDGE0–1, DT0–1, LB0–1, CB0–2, S0–1 | today's `STARTERS` slice |
| base | EDGE0–1, DT0–1, LB0–2, CB0–1, S0–1 | four defensive backs, three linebackers, four down linemen |
| dime | EDGE0–1, DT0–1, LB0, CB0–3, S0–1 | the sixth defensive back is CB3 |
| other | the nickel slice, label stays `other` | the complement is not a quarter package |

The dime choice (CB3 rather than S2) is a design choice. §4.1's dime is "six defensive backs," and it does not say the sixth is a corner. The rotation already carries a fourth corner and only a third safety at 0.17, so CB3 is the body the snap table already knows. The report states that choice next to the dime rate.

The front stays four down linemen in every package. A 3–4 would be a third edge or a stand-up end, and that share is **not sourced**.

`shadowTendency` stays one parent draw per game, where `assignCoverage` draws it now. A per-snap reshuffle would move `coherence.eliteCbShadowDrop` for a reason that has nothing to do with the trait, and it would spend parent randomness. Shell and package change *which* of the men on the field are in the coverage map. They do not redraw the shadow coin.

---

## Where it hooks into play selection

The hook is the main loop in `simulateGame`, after the kneel, the last-kick field goal, the fourth-down kick or punt, and the pre-snap penalty, and before `let call`. At that point the club has committed to a scrimmage snap. Those earlier branches stay unlabeled: a kneel is not 22 personnel, and a penalty is not a package.

Order on that snap:

1. Draw `personnel` and `alignment` on `personnelRng` (salted from `state.seed` and `game.id`, zero parent draws, same shape as `coverageRng`). Down and distance do not enter, except the one sourced cell in packet 5.
2. Draw `package` from the personnel code. Packet 2 draws the unconditional mix, so the marginal can be checked with the personnel draw independent of it. Packet 4 is the one that switches the heavy looks onto the 0.322 coin.
3. The user sheet or `choosePass` picks run or pass. Inputs stay `passBias`, the script, down, distance, yard line, score, and clock. §4.1 has no pass rate by personnel. The tree does not add one.
4. If the snap is a pass, draw `playAction` from the Sharp conditional for the alignment just drawn, and draw `fivePlus` from the PFF rate for the package just drawn. A run leaves both false.
5. `shell` stays null.
6. Emit the label. Packets 2 through 5 then call the existing `passPlay` / `runPlay` unchanged.

`choosePass` is still the desk. The tree is the grouping around the desk, which is what the real call is: personnel and alignment first, then run or pass, then the fake and the pressure tell.

Exhibitions skip the draw. `putOnString` is already the preseason substitution, and a league 11/12 mix laid on top of a sit plan would describe men who are not in the game. A skipped game spends nothing on `personnelRng`. Regular-season games each have their own stream, so the skip does not move them.

The call sheet does not grow a formation, a package, or a shell. CPU and user clubs use the same tree. A button that lets the GM pick 12 personnel would be a new control, and §4 already classifies the sheet as a player control rather than a measured rate. That waits on a separate ask.

---

## How the defense reacts

The defense sees the offensive personnel code and nothing else about the offense's call. It does not see the upcoming run or pass. It does not see the quarterback's rating.

Reaction that is sourced, 2025, Hribar: against a 2+ TE look, five or more defensive backs on 32.2% of snaps. In this model 2+ TE is `12` or `22`. `other` is not treated as heavy, because the page did not name those snaps. `11` and `21` are one tight end.

Against `12` and `22`:

- With probability 0.322 the package is nickel. Nickel is the five-defensive-back package. Dime is six. The page's "5+" includes both, and the split is **not sourced**, so this coin does not claim dime. The report says the 32.2% is filed entirely as nickel, which overstates nickel and understates dime on heavy looks by an unknown amount.
- With probability 0.678 the package is base. "Not five-plus" is not printed as "four." Base is the design stand-in, named as one, because the only other sourced packages are nickel and dime and both are five-plus.

Against `11`, `21`, and `other`: the unconditional PFF 2025 mix, including dime. That is what keeps dime in the league at all, once heavy looks have been refused a dime claim.

This will not, by construction, reproduce the unconditional PFF package row. Heavy looks are a large share of snaps (PFF 12+22 = 27.26% in 2025; Hribar's 2+ TE is 33.4%, a different house and a wider set). Pushing those snaps toward base moves the league base rate up and the league nickel rate down relative to the unconditional row. Both numbers are reported. Neither is tuned to force the other. A later signature can pick the conditional, the unconditional, or a joint the day a page prints one.

3rd-and-long does not change the package. That mix is **not sourced**.

When packet 6 finally puts the eleven on the field, base means LB2 is in and CB2 is out, and the coverage map is rebuilt from those men on the child stream: corners take receivers in order, the extra linebacker takes a tight end or a back, safeties stay. The shadow coin is the one already drawn for the game. A club with `shadowTendency` 1 still puts CB0 on WR0 inside whatever package is on the field. In base that is one of two corners, not one of three.

---

## Target rates the packets are allowed to chase

Chase means "the report names this cell." It does not mean a `baselines.json` band. Every row is unsigned, and every row waits until §4.1 is on `main`.

| measurement | cell | season | house |
|---|---|---|---|
| share of scrimmage snaps labeled 11, 12, 21, 22 | 58.11, 24.26, 6.85, 3.00 | 2025 | PFF |
| `other` personnel | the 7.78 complement, reported, not chased as a real grouping | 2025 | derived |
| unconditional base, nickel, dime | 29.64, 59.04, 9.36 | 2025 | PFF, report only once the reaction is on |
| five or more DB given personnel 12 or 22 | 32.2 | 2025 | Hribar |
| under center, all offensive plays | 34.8, with 30.3 / 30.5 / 29.3 printed beside any 2024 read | 2025, and the 2024 conflict | Hribar; Barnwell; Marriage |
| play-action given under-center dropback | 85.7 | 2025 | Sharp |
| play-action given shotgun-or-pistol dropback | 12.5 | 2025 | Sharp |
| league play-action | print the sim next to 25.65 and next to 23.1 | 2025 | PFF and FTN, no chase |
| five-plus rushers given package | 30.24 / 29.63 / 22.56 | 2025 | PFF |
| league five-plus rushers | print the sim next to 26.8 and next to 25.3 | 2024 and the Sharp series | FTN and Sharp, no chase |
| five-plus given alignment | print the sim next to 23.2 shotgun and 40.0 under center | 2025 | Hribar, no chase |
| shells, man, zone | print each house, chase none | 2021–2025 as each page has it | no house chosen |

Explicitly unchased, because §4.1 marks them **not sourced** or leaves them in a conflict this design will not resolve: 10 personnel, 13 as a rate, personnel by down and distance, 21 and 22 in the red zone, the 4–3 / 3–4 front, package on 3rd-and-long, blitz by down, pistol alone, a finished-season Next Gen Stats shell mix, a 2021 or 2022 league play-action rate, and any yards, completion, or EPA effect of a shell, a blitz, or a play-action fake. §4.1 is a rate sheet. It is not an outcome model. A shell that changes `calibrate.passYds` is an effect nobody cited.

The one down-and-distance cell that is sourced is alignment, not personnel: Dahnke's 15 under-center and 795 shotgun on 3rd and 8+, 2024. Packet 5 may use `15 / (15 + 795)` as the under-center probability on that down and distance, with the division shown, and only there. It does not generalize to 3rd and 7, and it does not touch the goal line.

---

## Gate metrics to add

These are lead-owned. A worker packet does not add them. Registering a `##M` line means `scripts/` and, for a band, `docs/baselines.json`. Both are forbidden to every packet in this plan. The shape, when a lead wants it, is an ungated emit: the number is printed, a missing emit fails the "missing metric is a failure" rule only after the lead has listed it, and there is no `min` / `max` until Matt signs a house.

Count scrimmage snaps from an in-memory observer or from `SimResult.plays`. The save does not hold CPU snap logs (`box.plays` is user games only), so a metric that reads the box will see one club.

| emit | compares to | band |
|---|---|---|
| `personnel.11Pct` `12Pct` `21Pct` `22Pct` `otherPct` | PFF 2025 | none |
| `package.basePct` `nickelPct` `dimePct` `otherPct` | PFF 2025 | none |
| `package.fiveDbGivenTwoTePct` | Hribar 2025, 32.2 | none until the reaction is the signed claim |
| `align.underCenterPct` | Hribar 2025, 34.8, and the 2024 trio in the log line | none |
| `align.playActionGivenUnderCenterPct` | Sharp 85.7 | none |
| `align.playActionGivenShotgunPct` | Sharp 12.5 | none |
| `align.playActionDropbackPct` | print versus 25.65 and versus 23.1 | none |
| `blitz.fivePlusPct` | print versus FTN 26.8 and Sharp 25.3 | none |
| `blitz.basePct` `nickelPct` `dimePct` | PFF 2025 package row | none |
| `blitz.underCenterPct` `shotgunPct` | 40.0 and 23.2 | none |
| `coverage.cover0Pct` through `cover6Pct`, `coverage.manPct` | one line per house | none, and omit the whole family while `shell` is null |

Existing metrics a later, outcome-changing packet has to re-read and must not retune:

- `calibrate` — points, pass yards, rush yards, sacks, completion, `scoreMismatches` (stays 0)
- `statcheck` — QB, RB, and WR volume, because snap credit and the target pool move when the eleven becomes real
- `tails`, `coherence.eliteCbShadowDrop`, `coherence.eliteCbSidesDrop`
- `leverage` — LB awareness into rush yards, coverage, pass rush
- `staff.schemeScoringDelta` — must stay flat while `staff.ts` is untouched
- `drift.saveMbAtEnd`, `drift.saveGrowthMbPerSeason`
- `determinism`
- the four canary literals in `trimIdentity` and `userOffers`
- `verify`'s check count, which has a floor

`SNAP_SHARE` summing to eleven is the snap-count invariant. Packet 6 replaces per-snap fractions with 1 for each man in that snap's eleven. Season snaps then equal the mixture of packages. That moves fatigue (`att` reads snaps) and the playing-time input to progression. Those are outcomes even if yards were somehow held fixed. Packet 6 is where they move, and not before.

---

## Canary and performance

### Canary

Packets 1 through 5 are legal only while all of the following stay true:

- `personnelRng` is constructed like `coverageRng`: `(state.seed ^ imul(game.id + 1, 0x9e3779b9) ^ <new salt>) >>> 0`. A new salt, not a reused one. Reusing `0x5c07e4a6` would pair the formation draw with the coverage-tackle draw.
- The constructor and the draws sit entirely off `rng`, `econRng`, `tackleCreditRng`, `coverageRng`, `kickEventRng`, and `onsideRng`.
- `assignCoverage` keeps its current parent draws. Moving the shadow coin is an outcome change.
- Score, play count, and box-score lines on a paired seed match the build without the label. The observer being present or absent does not change the game (`onCoverageTackle` is the pattern: it reads, it draws nothing, it writes nothing).
- `trimIdentity` and `userOffers` still pass on the locked literals. A packet that fails them stops. It does not edit the literals. Editing them is a lead re-lock, the same rule as the onside measurement.

Packets 6 through 8 change who is on the field or how pressure is computed. They will change how many parent draws a game takes, even with a perfect child stream, because the drive script changes. They are not dispatchable until Matt signs that the parent stream and the four literals may move. The packet then measures the four literals and the calibrate sample and stops before any re-lock. The re-lock is a separate lead change. This plan does not include it.

### Performance and save size

`att` is called tens of thousands of times a game. `schemeAttrMultiplier` is already cached in `lean` for that reason. The picker is a handful of `chance` calls on the child stream and an index slice of lists that already exist. It does not call `buildStarters`, it does not sort, and it does not recompute a scheme lean.

The expensive temptation is rebuilding `assignCoverage` from a shuffled list on every snap. Packets 1 through 5 do not rebuild it. Packet 6 rebuilds the map from the eleven by index, on the child stream, with the shadow decision already made.

Save size: `encodeSave` spreads the box, and `box.plays` is persisted for user games. Optional fields that are present on every scrimmage event will add bytes on every user box across the season. The signed `drift.saveGrowthMbPerSeason` max is 0.61 over a panel at 0.56, so the headroom is 0.05 MB. Packet 2 measures one encoded season (seeds already used in HANDOFF: 1, 11, 42, 99, 12345, one regular season) before and after the stamp.

- If the delta is inside the headroom, the fields may stay on the archived user log. They are optional, so an old save still loads, and `decodeBoxScore` needs no migration. `lib/store/` stays out of the packet.
- If the delta is over the headroom, the fields come off `box.plays`. The in-memory `SimResult.plays` and the observer still carry them, which is enough for the live view and for a future harness. The max is not raised.

CPU `box.plays` stays absent. `playByPlay.test.ts` already requires that. `docs/ROADMAP.md` describes an earlier one-week CPU snap log; the current engine does not persist one. A formation tree is not a reason to reopen that save-size decision.

---

## Packet plan

One cluster per packet. Packets that list `sim/game.ts` are sequential. Packet 3 touches none of packet 4's files, so it can run beside packet 4 after packet 2 has landed. No packet is parallel with another packet that edits `sim/game.ts`.

Standing exclusions, every packet: `lib/core/offseason/contracts.ts`, `scripts/`, `docs/baselines.json`, `docs/nfl-reference.md`, `lib/core/staff.ts`, `package.json`. Tests run with `npx tsx` on the new file. Wiring a test into `package.json` and `scripts/gate.ts` is the #47 exception, and it is a `scripts/` edit, so it waits for a lead. `AGENTS.md` allows that registration. This plan does not.

No packet starts until §4.1 is on `main`. Building the tables against the unmerged pull request would put a rate in code that invariant 7 cannot see on the branch being merged.

Each later packet prepends its own HANDOFF section (diagnosis, change, leftover, untouched, gate output) and does not edit another packet's section.

### Packet 1 — tables and picker

**Dispatchable** after #269 merges. Zero engine behavior.

**Owns:** `lib/core/sim/personnel.ts`, `lib/core/sim/personnel.test.ts`.

**Does not touch:** `sim/game.ts`, `types.ts`, `callSheet.ts`, `lib/view/*`, `lib/store/*`, plus the standing exclusions.

**RNG:** none in production. The test builds an `Rng`.

**Done when:** the picker, given the recommended column and a fixed seed, reproduces that column's weights over a long sample within a sampling tolerance the test states; the conflict tables are present and unused by the picker; `other` is the complement and the test shows the arithmetic; a 2+ TE code is the only input that selects the 0.322 coin, and the test shows dime is absent on that coin; shell has no default weights.

### Packet 2 — stamp the label on the snap

**Dispatchable** after packet 1, after §4.1 is on `main`. Outcomes unchanged.

**Owns:** `lib/core/types.ts` (optional fields on `PlayEvent` only), `lib/core/callSheet.ts` (`SimOpts` observer only), `lib/core/sim/game.ts` (construct `personnelRng`, draw, emit, notify), `lib/core/sim/personnelLabel.test.ts`.

**PlayEvent fields,** all optional, all omitted when unset: `personnel`, `package`, `alignment`, `playAction`, `fivePlus`. No `shell` field until a house is signed. Kicks, punts, field goals, extra points, penalties, kneels, and downs rows do not carry them.

**Does not touch:** `staff.ts`, `lib/view/*`, `lib/store/*`, `assignCoverage`'s draws, `choosePass`'s inputs, plus the standing exclusions.

**RNG:** child stream, zero parent draws. Exhibitions draw nothing.

**Done when:** a user game's `run`, `pass`, and `sack` rows carry a label, and a kneel, kick, punt, field goal, and penalty do not; a CPU game's `box.plays` is still absent; two sims of the same seed, one with the observer and one without, return the same score and the same play log aside from the new fields; `trimIdentity` and `userOffers` pass on the locked literals; the encoded-season delta is written in the HANDOFF section and the fields are stripped from the archived log if the delta exceeds the 0.05 MB headroom; `npm run gate` is green (the two inherited fast-tier reds excepted, per `ORCHESTRATION.md`).

### Packet 3 — say it on the play strip

**Dispatchable** after packet 2. Can run beside packet 4.

**Owns:** `lib/view/playByPlay.ts`, `lib/view/playByPlay.test.ts`.

**Does not touch:** `sim/game.ts`, `playArt.ts`, plus the standing exclusions.

`formatPlay` appends the codes when the fields are present, in personnel order: `11 personnel, nickel, under center`. A pass with `playAction` adds `play-action`. A pass with `fivePlus` adds `blitz`. Absent fields leave the current sentence, so old saves and special-teams rows stay as they are. `playArt.ts` keeps the field strip. Drawing eleven dots would show a shape the snap has not yet fielded.

**RNG:** none.

**Done when:** the existing format strings still match, and one new assertion covers a labeled pass and an unlabeled kneel. Browser check: `/play` and a finished `/game/[id]` row show the suffix on a scrimmage snap and the old sentence on the opening kickoff.

### Packet 4 — the defense's label follows the personnel

**Dispatchable** after packet 2. Still no change to the eleven.

**Owns:** `lib/core/sim/game.ts`, `lib/core/sim/personnelLabel.test.ts` (the reaction assertions only).

**Does not touch:** `SNAP_SHARE`, `passPlay`, `runPlay`, `assignCoverage`, plus the standing exclusions.

Switch only the package draw: `12` and `22` use the 0.322 nickel-versus-base coin; everything else keeps the unconditional mix. Personnel, alignment, play-action, and blitz draws stay as packet 2 left them.

**RNG:** the same child stream. Reordering its draws relative to packet 2 is an allowed change *inside the child*. It must still take zero parent draws.

**Done when:** over a few thousand scrimmage snaps, five-plus defensive backs given `12` or `22` lands on 0.322 within the test's sampling tolerance; dime's share on those snaps is zero; a paired game still matches packet 2's score and play count (the label text may differ); canaries still pass.

### Packet 5 — the one alignment cell

**Dispatchable** after packet 4.

**Owns:** `lib/core/sim/game.ts`, the same test file.

On 3rd down and 8 or more, under-center probability is `15 / 810`, computed from Dahnke's printed counts, 2024, on the child stream. Every other scrimmage snap keeps 0.348. No other down/distance branch.

**Done when:** the test isolates that cell; other downs stay on 0.348; paired scores match; canaries pass.

### Packet 6 — field the eleven

**Blocked.** Needs Matt's signature that the parent stream may move, and a lead ready to measure the canary. Not a worker go-ahead.

**Owns:** `lib/core/sim/game.ts` only. `personnel.ts` already knows the slices.

`passPlay`, `runPlay`, `creditSnaps`, the contact lists, and the coverage map for that snap read the slice, not the whole rotation. `creditSnaps` gives 1 to each of the eleven and 0 to everyone else on that snap. `SNAP_SHARE` remains the exhibition path and the fallback if a label is missing (an old in-memory caller). `assignCoverage`'s shadow draw stays on `rng` once a game. The per-snap map is index assignment on `personnelRng`.

A missing second tight end or second back drops the label to `11` and the 11 slice, as the model says.

**Done when:** the HANDOFF section records the four canary literals, a 300-game calibrate sample (points, pass yards, rush yards, sacks, completion, score mismatches), and the personnel and package shares. No literal is rewritten. No baseline is edited. If `calibrate` or the canaries go red, the packet stops and reports. It does not retune a yardage constant to climb back into the band.

### Packet 7 — shell as a label, then a mean-preserving matchup

**Blocked** on two signatures: a coverage house, and the same parent-stream permission as packet 6. Packet 7 does not start with a default house picked in this file.

**Owns:** `lib/core/sim/personnel.ts` (the chosen column, once signed) and `lib/core/sim/game.ts`.

First landing is the label only, still on the child stream, with no change to `safetyHelp` or the man. That landing is outcome-neutral and can be pulled forward of packet 6 if the house is signed early. The second landing may redistribute the existing man and the existing `safetyHelp` scalar. League completion, interceptions, and pass yards on a paired sample have to stay inside the current calibrate bands with no constant changed. If they do not, the redistribution comes back out and the shell remains a label. Individual matchups are allowed to move. That is the same mean-preserving rule `sepEdge` already uses.

### Packet 8 — a fifth rusher, mean pressure held

**Blocked** on the same parent-stream permission.

**Owns:** `lib/core/sim/game.ts`.

On a pass with `fivePlus`, the extra rusher is LB0 in nickel and base, and the only linebacker in dime. He joins the rusher list for pressure and for the sack credit. He stays in the coverage map until a signed shell says a blitz vacates a zone. Vacating and rushing in one packet is two effects.

Pressure today assumes the current rusher list on every pass. Adding a fifth man without a scale will raise sacks. The packet scales the pressure multiplier so the mixture of four-man and five-man snaps has the same mean pressure as the all-four-man build, measured on a paired sample before any canary edit. If that scale cannot be shown, `fivePlus` stays a label and the fifth man stays off the field. Who is credited with the sack may still change once the fifth man is real. That is a leaderboard move (`statcheck`, `tails`) and it is part of the measurement, not a dial.

The under-center blitz gap (40.0 versus 23.2) is reported. It is not a second generator on top of the package rates. Two generators will fight.

### Packet 9 — the emits

**Lead only.** Not dispatched to a worker under this plan.

A lead adds the ungated `##M` lines in the table above, with no band, after the packet that produces each number has landed. `docs/baselines.json` gains a row only when Matt signs the house and the tolerance. This proposal is not that signature.

---

## What stays unbuilt

- 10 personnel, 13 personnel as a rate, empty, jumbo, and 6+ OL (Hribar's 5.3% in 2025 is a line count, not a code here).
- Personnel by down and distance, and any red-zone personnel tilt. The Fantasy Points gap is smaller than the house gap.
- The 4–3 / 3–4 front. Every package keeps four down linemen.
- Package mix on 3rd-and-long, and blitz by down.
- Pistol as its own share.
- A coverage shell with a yards or completion effect, until a house is signed and the paired sample holds the calibrate bands.
- A sixth rusher (FTN's 6.6%).
- Motion, RPO, and no-huddle. No rate in §4.1.
- A call-sheet control for personnel, package, or shell.
- A scheme-identity tilt on any of these rates.
- Any edit to `contracts.ts`, `scripts/`, or `docs/baselines.json`.
- A canary re-lock, a baseline move, or a `STARTERS` rewrite that would make every snap base or every snap dime. The nickel row stays the nickel *package*. It stops being the only package when packet 6 is signed, and the snap credit follows the package instead of a second, contradictory fraction table.
