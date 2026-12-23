# League laboratory

Run from v2 with the pinned Node version, existing npm dependencies and Python 3.10+.
No network access, real saves or model credentials are required. The game never loads this folder.

```sh
npm run lab -- lab/results/before
# Change one mechanism, keep the seed panel and runtime identical.
npm run lab -- lab/results/after --compare lab/results/before
npm run lab:check -- lab/results/after
```

Open report.md for paired changes, cohort comparisons and example clubs.
checks.json separates simulation status from acceptance. flags.json contains
club and player IDs. To reproduce a specific failure, run
`node_modules/.bin/tsx lab/league.ts 5 2095580268` (seasons, then seed).
Use a separate output folder per variant. Rerunning the same command resumes
completed leagues if engine, observer, reference, Node and panel still match.
Do not run two writers into one folder. A simulation failure writes the seed's
stderr alongside the data. Missing records fail reporting. Preserve raw data
for both arms. Keep the older observer if reanalyzing an old dataset.

|Tier|Leagues|Seasons each|Use|
|---|---:|---:|---|
|quick|25|1|One proposed change|
|development|250|5|Milestone comparison|
|release|1,000|10|Candidate before sign-off|
|stress|100|30|Long-term behavior|

Use `--tier development --offset 2000` for fresh seeds. Default tiers start
at the same offset for reproducible comparisons. Reserve a separate offset
for confirmation and use it for both variants. `--workers 4` is the default.
Override `--count` and `--years` for pilots. A partial run never substitutes
for a completed tier. Run serially with other heavy workloads. Runtime
depends strongly on competing tests and saved history size.

## Decisions

1. Confirm a reproducible defect or predeclare one hypothesis and its likely side effects.
2. Run unchanged and changed builds against identical seeds and a frozen reference.
   Check the effect, other distributions, and individual clubs. Never optimize a reviewer score.
3. Repeat on disjoint seeds. Report changes at the league level. A 95% interval
   here is descriptive, especially for small samples and many comparisons.
4. Require zero accounting errors, illegal opening rosters, missing evidence
   and neutral negotiation discrepancies. Run the repo gate separately.
   Do not convert observed NFL minima and maxima into automatic thresholds.
5. At milestones, require the Section 1 browser journeys, independent review,
   a disposition for material issues and evidence that long-run changes are
   understood. Human approval is separate. The lab cannot unlock Section 2.

The starting team is an unattended user seat. All 32 teams contribute to
opening comparisons. Subsequent CPU roster tables exclude that seat.
Automatic advancement uses neutral contract settings with firing disabled to
keep the test seat fixed. These are isolated simulations, not UI sessions.
Rosters are snapshots before each season. The final offseason contributes
extensions but its following opening is outside the panel. Checks are not a
proof of legality of every intermediate transaction. An untested event stays
unknown. Compare the financial ledger tests, browser flows and this panel.

## Rebuilding history

The committed reference is sufficient to run the lab. To reproduce the
aggregation, put the archived files listed in reference.json under a separate
cache directory. See docs/nfl-reference.md, “Section 1 laboratory”. Run
`python3 lab/reference.py CACHE > /tmp/league-reference.json` and compare
with the stored file before adopting any refreshed source. Original financial
aggregates and their vendor input hashes are the two audit JSON files.
Never mix refreshed data with an older control panel.

After the second comparison, check both pairs together with
`python3 lab/confirm.py BEFORE AFTER FRESH_BEFORE FRESH_AFTER`.
It rejects overlapping seeds, differing runtimes, mismatched code and failed
simulation checks. It reports the same metrics for both samples and splits
history into 2018–21 and 2022–25 because the latter informed opening roster
generation. Never combine the same seeds from repeated runtime checks.

## Tracing retention and cap charges

For panels recorded with the renewal observer, run
`python3 lab/retention.py DIR` for CPU shortlist outcomes, following-season
locations, opening offers to expiring reserves, cheap extension terms and
journal totals. The last season has no subsequent roster transition for
its renewal decisions. An agent declining to negotiate is distinct from
a club declining the price. The full roster outcome combines trade,
waiver and contract decisions. The opening bids are only the first wave.

Use `python3 lab/roles.py BEFORE AFTER` for age and production comparisons.
Use `python3 lab/economy.py BEFORE AFTER` for paired carryover and cash
checks. An archived panel without a required field cannot establish that
the event was absent. Rerun it with the observer. Keep reports and the
reference files together with the per-league evidence.

Paired reports preserve each comparison in `report-vs-<engine prefix>.md`.
The latest report and checks identify both builds by full hash. The user
club's unattended openings after year one are reported separately. For
renewal decisions, missing and zero targets or attempts share a separate
row because the observer stores both as zero. Count only known positive
volume for the QB2 role. The signed-deal sample records missing usage
explicitly and also includes tag extensions.
