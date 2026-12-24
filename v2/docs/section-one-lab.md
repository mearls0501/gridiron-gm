# Section 1 decision record

## Question

Were strong teams receiving more rookie talent from picks 33–96 because of
draft ordering, because of the rosters they already had, or because the game
was using the same strength bonus twice?

## How the systems interact

1. `generate.ts` draws the team strength, applies it to each slot's target,
   then samples experience. Stronger clubs also have younger starters through
   the service distribution. At this point every rookie already has a club.
2. `openingLeague.ts` places quarterbacks, reconstructs draft origins, prices
   rookie contracts by slot, adds inherited charges and fits veteran spending.
   The first-round preference for thin returning rosters fades by pick 32.
   After that, current ability heavily influences the ordering. Teams with
   higher incoming grades therefore got more day-two pedigrees. Reassigning
   a draft number alone would have changed a contract without moving talent.
3. `newGame.ts` reconciles rosters and refreshes actual depth charts. The
   prior-season simulation substitutes for rookies and writes veteran history.
   The lab snapshots this opening before measuring the ensuing regular season.
4. The live CPU already shares `teamOutlook`, front-office tendencies and
   valuation helpers. It uses different time horizons. Free agency reserves
   room for pending offers and checks upgrades again. The draft evaluates
   scouted options. Preseason retention checks the following year's payroll,
   previous starts, current job and successor. These are different decisions.
   None made the opening grade error. A wholesale GM rewrite is unsupported.
5. `extensionResponse` gives generic offers zero pressure below grade 60 by
   construction. Explicit role and market refusals are separate. A perfect
   acceptance rate here cannot establish that the player had no alternatives.
   Compare the next available job and price before changing refusal rates.

## Controlled comparison

Use `lab/README.md` to reproduce the panel design. The control was 92f3cef.
The 25-seed development sample tested two isolated alternatives. Removing
the team-specific service adjustment reduced the gap by wins from 1.009 to
0.629, moved median extension pricing lower and changed veteran ages. Reject
that change. Removing the inherited club modifier from incoming rookie targets
reduced the gap to 0.035 with opening spending changing by −0.006 percentage
points. Leave veteran ages, live draft logic and existing saves alone.

For confirmation use 12 different seeds at offset 2000, five seasons per arm.
The first-season gap was 1.307 before and approximately zero after. The
paired change was −1.306 with a 95% interval of −1.517 to −1.095. Rank by
returning grades to remove the direct influence of rookie grades on team rank
and the difference falls from 1.344 to 0.125. This is a reduction in the
observed bias. It does not establish the true NFL distribution of rookie starts.

All 1,860 CPU opening snapshots in the candidate panel had 53 players and
nonnegative room. Opening spending changed by 0.005 percentage points.
Win dispersion fell from 3.216 to 3.011. That directional change is uncertain
across these 12 seeds. The distribution of teams with no middle picks and four
or more also needs monitoring. No difficulty change is justified.

## Next falsifiable questions

- **Dead money.** Both arms opened around 5.5% of base cap and fell near
  1.2% the next year. Reconcile inherited rows, releases, retirements and
  voids separately by season. Test whether liabilities age out faster than
  replacements accrue before tuning any amount.
- **Pricing.** Compare all 3,726 observed additions against like players.
  The 26–29 cohort is low while 30–32 is close. Of 90 extensions below 1%
  of cap, seven lasted one year. The historical sample had 14 of 25.
  Match prior starts, age, position and price together and distinguish a tag
  from a normal extension. A blanket premium risks overshooting other groups.
- **Decision quality.** For one club with an expensive incumbent and a cheap
  understudy, trace the shortlist, candidate alternatives, projected room,
  offer response and eventual replacement. Compare the cost of waiting.
  Record previous commitments so incompatible plans are reproducible.

Reviewer opinions are advisory. A reproduced legal or accounting defect blocks
acceptance. A distributional question requires a comparable benchmark and an
independent repeat. Unresolved major findings, missing validation and manual
sign-off stay explicit on the dashboard. No historical range was re-locked.


## Verification notes

Run the lab on Node 22.23.4. A Node 24 repeat matched every opening team and
win record across the two 25-league arms but changed later extension choices
in one seed per arm. Do not mix these runs. Seed 1693127767 on the control
also exposed a lab assumption. A player can arrive and extend inside the same
offseason step. Count the one remaining year required at signing, verify the
new salary average against contract APY, and reject duplicate records.
A separate three-season replay matched 188 previously instrumented simulated
extensions. They are unrelated to the 396 NFL signings.

Two additional 30-season pilot saves used the earlier observer on pinned Node.
Use their roster and cap snapshots only. The final observer changed how term
is read, not the game. Across 62 CPU teams mean carryover was 7.98% in year
10 and 28.17% in year 30. The two individual year-30 means were 31.50% and
24.84%. The largest was Chicago on seed 180180353 at 75.92%. No control
was run to year 30. This is a signal to investigate, not a causal claim.

Modern saves capture unused closing room in season/engine.ts, including prior
carryover. select.ts returns that snapshot in economy version 2. The 8% limit
in the legacy helper does not apply. frontOffice.ts lets teams budget their full
bank, but that is a spending ceiling, not an obligation. Trace actual bids,
declines, replacements and the next closing balance before changing either rule.
