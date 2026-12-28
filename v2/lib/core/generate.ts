import { openingCounts, openingAge } from "./openingRoster";
import { namePool } from "./playerNames";
import { canFocus, SCHEMES, evenBudget } from "./staff";
import { ensureJerseyNumbers, assignJerseyOnJoin } from "./jersey";
import { Rng, clamp } from "./rng";
import { pushLog } from "./news";

/**
 * How much wider a projected ceiling runs than the growth actually paid out.
 * Paired with a mean realisation of 0.5 in `makePlayer`, so the league's
 * equilibrium is unchanged and only the variance moves.
 */
export const POT_SPREAD = 2.0;
import { makeName, makeCoachName, FRANCHISES } from "./names";
import { dedupeOwnerAndCoachNames } from "./peopleNames";
import { computeOvr, MAX_GENERATED_PEAK, MEAN_REALIZATION, relevantAttrs, POSITION_VALUE } from "./ratings";
import { blankRecordBook } from "./season/records";
import { assignFrontOffices, veteranWearYears } from "./frontOffice";
import {
  Attributes, ATTR_KEYS, Coach, Contract, GameSettings, GameState, LEAGUE_MINIMUM, Player,
  POSITION_TARGET, Position, POSITIONS, STARTERS, ROSTER_LIMIT, STATE_VERSION, Team,
  salaryCap, defaultSettings,
  MAX_CONTRACT_SHARE,
} from "./types";
import { teamPool } from "./rosterIndex";

// ---------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------

function blankAttrs(): Attributes {
  const a = {} as Attributes;
  for (const k of ATTR_KEYS) a[k] = 50;
  return a;
}

/**
 * Build an attribute set whose computed OVR lands on `target`.
 *
 * Relevant attributes are drawn around the target; irrelevant ones around a
 * league-average 50 so a punter isn't secretly a great cornerback. A single
 * correction pass shifts the relevant attributes to close any residual gap,
 * which keeps computeOvr(attrs) within ~1 of target for every position.
 */
export function generateAttrs(rng: Rng, pos: Position, target: number, spread = 7): Attributes {
  const attrs = blankAttrs();
  const rel = new Set(relevantAttrs(pos));

  for (const k of ATTR_KEYS) {
    if (rel.has(k)) {
      attrs[k] = clamp(Math.round(rng.normal(target, spread)), 20, 99);
    } else {
      // Athletes are athletes: physical traits still track ability a little.
      const base = k === "spd" || k === "acc" || k === "agi" || k === "str" || k === "sta"
        ? 40 + target * 0.35
        : 45;
      attrs[k] = clamp(Math.round(rng.normal(base, 10)), 15, 90);
    }
  }

  // Correction pass so the derived OVR matches the intended target.
  const relKeys = [...rel];
  for (let iter = 0; iter < 4; iter++) {
    const gap = target - computeOvr(attrs, pos);
    if (Math.abs(gap) <= 0) break;
    for (const k of relKeys) {
      attrs[k] = clamp(Math.round(attrs[k] + gap), 20, 99);
    }
  }

  return attrs;
}

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

/** Peak earning 25–29, steep falloff after 31. Shared by the ceiling and the raw curve. */
function contractAgeMult(age: number): number {
  if (age <= 23) return 0.88;
  if (age <= 29) return 1;
  if (age <= 31) return 0.88;
  if (age <= 33) return 0.7;
  return 0.5;
}

/**
 * Unrounded positional APY ceiling, in dollars.
 *
 * Skill positions: `0.21 × (POSITION_VALUE / 3.4)^0.7 × ageMult × cap`.
 * K and P: the signed specialist shares, 7.0M/301.2M and 4.1M/301.2M,
 * times ageMult times cap (Matt SIGNED 2026-10-12, #174). Pass `cap` of 1
 * for the share `marketApy` saturates toward. One source for that knee and
 * for the free-agency premium cap.
 */
export function positionalCeiling(pos: Position, age: number, cap: number): number {
  const ageMult = contractAgeMult(age);
  if (pos === "K") return cap * (7_000_000 / 301_200_000) * ageMult;
  if (pos === "P") return cap * (4_100_000 / 301_200_000) * ageMult;
  return cap * 0.21 * Math.pow(POSITION_VALUE[pos] / 3.4, 0.7) * ageMult;
}

/**
 * Market value in dollars per year for a player of this ability, position and
 * age. Convex in OVR — stars cost disproportionately more, which is what makes
 * "three good players or one great one" an actual decision.
 */
export function marketApy(
  ovr: number, pos: Position, age: number, season: number, startSeason: number,
  economyVersion?: GameState["economyVersion"],
): number {
  const cap = salaryCap(season, startSeason);
  const posMult = POSITION_VALUE[pos];

  // 0 at ovr 55, rising sharply past 80.
  const quality = Math.max(0, (ovr - 55) / 40);
  const curve = Math.pow(quality, 2.4);

  let ageMult = contractAgeMult(age);
  if (economyVersion === 2 && age > 23) {
    // Approximate the three-year contribution curve without repricing
    // inherited deals. Keep the original positional ceiling and minimum.
    const years = veteranWearYears(pos, age);
    if (pos === "QB") ageMult = Math.max(0.5, 1 - 0.08 * years);
    if (pos === "RB" || pos === "TE") ageMult = Math.max(0.5, Math.min(ageMult, 1 - 0.06 * years));
  }

  // The raw convex curve, as a share of the cap.
  const raw = 0.135 * curve * posMult * ageMult;

  // Specialist hard cap. Matt SIGNED 2026-10-12. OTC 2026 tops — Boswell
  // and Aubrey $7.0M, Stout $4.1M — as a share of the $301.2M cap
  // (`docs/nfl-reference.md` §4). K and P skip the soft knee. Under the
  // line the raw curve is the same one every other position uses.
  // `POSITION_VALUE` is unchanged. The share lives in `positionalCeiling`.
  if (pos === "K" || pos === "P") {
    const frac = Math.min(raw, positionalCeiling(pos, age, 1));
    const apy = cap * frac;
    return Math.max(LEAGUE_MINIMUM, Math.round(apy / 50_000) * 50_000);
  }

  // Soft ceiling.
  //
  // The comment this replaces claimed 0.135 was "tuned so an elite QB lands
  // near 20% of the cap". That is true at 85 OVR and nowhere above it: the
  // curve is unbounded, so a 95 wanted 46% of the cap and a 99 wanted 58%, and
  // the highest single hit observed in a twenty-season run was $207M against a
  // $431M cap. No league has ever paid one man half its payroll.
  //
  // Below the knee the price is untouched — the convexity is the point, it is
  // what makes "three good players or one great one" a real decision. Above
  // it, price saturates toward a positional ceiling: ~21% of the cap for a
  // quarterback, ~13% for an edge rusher, ~11% for a receiver. OTC top-five
  // QB APY is ≈20% of the cap; EDGE / WR cluster at 12–13%
  // (`docs/nfl-reference.md` §4). The 0.26 / ~16 / ~14 asymptote was above
  // every real book and is what fed Claude Finding 2 (tag escalator on an
  // inflated APY).
  const ceiling = positionalCeiling(pos, age, 1);
  const knee = ceiling * 0.62;
  const frac =
    raw <= knee
      ? raw
      : knee + (ceiling - knee) * (1 - Math.exp(-(raw - knee) / (ceiling - knee)));

  const apy = cap * frac;
  return Math.max(LEAGUE_MINIMUM, Math.round(apy / 50_000) * 50_000);
}

// Quote depth on the same basis at signing and renewal. Keep the fixed
// dollar component in the same cap-year units as the rest of the quote.
export function establishedDepthPremium(pos: Position, rating: number, market: number, cap: number) {
  if (pos === "K" || pos === "P") return 0;
  const depth = clamp((rating-53)/7,0,1) * clamp((82-rating)/10,0,1);
  return depth * (1500000 * (cap / salaryCap(0,0)) + market*.14);
}

export function veteranMinimum(serviceYears: number) {
  return serviceYears >= 7 ? 1210000 : serviceYears >= 4 ? 1125000 : 1055000;
}

/** Guarantees scale with the size of the deal, not a flat two years. */
export function defaultGuaranteedYears(apy: number, years: number): number {
  const g = apy > 12_000_000 ? 2 : apy > 4_000_000 ? 1 : 0;
  return Math.min(g, years);
}

/**
 * The signing bonus a deal of this size carries.
 *
 * Split out of `makeContract` so free agency can price a BID without building
 * the contract — a bid has to show its guarantee before anyone has agreed to
 * it, and duplicating this formula there would let the two drift apart.
 * Deterministic: no RNG, same inputs always give the same bonus.
 */
/**
 * Share of a late-round rookie deal paid as signing bonus. The general
 * formula gives every drafted deal about 14%, which is right for round four
 * and several times the real slot from round five down (2024: about $100K in
 * round seven, $150K-$250K in round six, $250K-$400K in round five, on deals
 * of about $4.1M-$4.4M). These are the men cut in their first two camps, so
 * the difference was most of the dead money draft picks left behind.
 */
const LATE_ROUND_BONUS_SHARE: Record<number, number> = { 5: 0.08, 6: 0.05, 7: 0.025 };

export function signingBonusFor(apy: number, years: number, drafted = false, round?: number): number {
  const late = drafted && round !== undefined ? LATE_ROUND_BONUS_SHARE[round] : undefined;
  if (late !== undefined) return Math.round((apy * years * late) / 50_000) * 50_000;
  // Bigger deals carry proportionally more bonus.
  // Capped lower than real NFL megadeals: at 45% a freshly-signed star carried
  // three times his cap hit in dead money, which made him literally un-cuttable
  // and turned one misclick into an unrecoverable franchise.
  const bonusPct = clamp(0.14 + (apy / 30_000_000) * 0.14, 0.12, 0.32);
  // A league-minimum deal is all base. Clubs sign about thirty of them to
  // fill a camp and cut most at the 53; with the 12% floor above, each cut
  // left $100K-$350K behind, about $3.5M of dead money a club every year.
  // The bonus share then comes in over the next minimum's worth of pay, so
  // a deal a dollar over the floor is not suddenly 12% bonus: nothing at
  // the minimum, a quarter of the share at 1.25x, all of it from 2x up.
  // A drafted rookie keeps his whole slot bonus (`rookieContract`).
  const ramp = drafted ? 1 : clamp((apy - LEAGUE_MINIMUM) / LEAGUE_MINIMUM, 0, 1);
  return Math.round((apy * years * bonusPct * ramp) / 50_000) * 50_000;
}

/** Profile-less historical simulations keep their original price and rounding rules. */
export function leagueContract(
  state: GameState, rng: Rng, apy: number, years: number, season: number, guaranteedYears = 0,
  drafted = false, round?: number, minimum = LEAGUE_MINIMUM,
): Contract {
  const deal = makeContract(rng, apy, years, season, guaranteedYears, drafted, round, !!state.economyVersion, minimum);
  if (state.economyVersion === 2) deal.cashYear = state.season + Number(
    state.phase === "playoffs" || (state.phase.startsWith("offseason-") && state.phase !== "offseason-recap"));
  return deal;
}

export function makeContract(
  rng: Rng, apy: number, years: number, season: number, guaranteedYears = 0,
  drafted = false, round?: number, exact = true, minimum = LEAGUE_MINIMUM,
): Contract {
  const quoted = signingBonusFor(apy, years, drafted, round);
  if (exact) apy = Math.max(apy, minimum + (drafted ? Math.ceil(quoted / years) : 0));
  const total = apy * years;
  const signingBonus = exact ? Math.min(quoted, total - years * minimum) : quoted;
  const prorationYears = Math.min(years, 5);
  const annualProration = signingBonus / prorationYears;

  const baseTotal = total - signingBonus;
  const baseSalary: number[] = [];
  // Escalating base salaries, normalized to hit baseTotal exactly.
  const weights: number[] = [];
  // Escalation, but gently. At 0.75 + 0.22i the last base of a five-year deal
  // was 27% of the base total, and stacked on the prorated bonus that made the
  // peak season charge 1.28x the average — so a contract at the 25%-of-cap
  // ceiling billed 32% in its final year and tripped the cap guard. Real deals
  // do escalate (it is what makes the back end cuttable), so the shape stays;
  // only the slope changes. Peak is now ~1.06x the average.
  for (let i = 0; i < years; i++) weights.push(0.94 + i * 0.04);
  const wSum = weights.reduce((a, b) => a + b, 0);
  let assigned = 0;
  for (let i = 0; i < years; i++) {
    let v = Math.round((baseTotal * weights[i]) / wSum / 10_000) * 10_000;
    v = Math.max(minimum, v);
    baseSalary.push(v);
    assigned += v;
  }
  // A floor-bound final season can leave a residual in earlier years.
  let drift = baseTotal - assigned;
  for (let i = years - 1; i >= 0 && drift !== 0; i--) {
    const change = Math.max(minimum - baseSalary[i], drift);
    baseSalary[i] += change;
    drift -= change;
    if (!exact) break;
  }

  void annualProration;
  void rng;

  return {
    years,
    yearsRemaining: years,
    baseSalary,
    signingBonus,
    bonusProrationYears: prorationYears,
    ...(exact ? { exactAllocation: true } : {}),
    signedSeason: season,
    guaranteedYears: clamp(guaranteedYears, 0, years),
    apy,
  };
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export interface MakePlayerOpts {
  pos: Position;
  targetOvr: number;
  age: number;
  season: number;
  prospect?: boolean;
  potBoost?: number;
  usedNames?: Set<string>;
  openingName?: boolean;
}

export function makePlayer(rng: Rng, id: number, o: MakePlayerOpts): Player {
  const { firstName, lastName } = makeName(rng, o.season - o.age, o.usedNames, o.openingName);
  const attrs = generateAttrs(rng, o.pos, o.targetOvr);
  const ovr = computeOvr(attrs, o.pos);

  // Younger players have more room; potential is never below current.
  //
  // This number is the single biggest lever on the league's long-run talent
  // level. At 1.6 points of headroom per year to peak, essentially every
  // prospect grew into a starter and the 85+ population grew six-fold over
  // twenty seasons. Most prospects have to fall short of their ceiling for the
  // ceiling to mean anything.
  const yearsToPeak = Math.max(0, 27 - o.age);
  // `pot` is the PROJECTION — the ceiling a scout would put on him — and it is
  // deliberately drawn twice as wide as the growth the league actually pays
  // out. `ceiling` is what he really tops out at: a share of that projection,
  // drawn per player and hidden forever.
  //
  // The two together preserve the league's equilibrium (mean realisation of
  // 0.5 against a doubled projection is the same expected growth as before)
  // while making the SPREAD enormous. Same projected ceiling, two players, and
  // one of them never gets there.
  // Growth scales with talent. It used to be a flat additive, so a 50 OVR camp
  // body was handed the same expected +14 as an 80 OVR blue chip and simply
  // caught up — which is why a seventh-round pick became a multi-year starter
  // 17% of the time against a real 5.9%. A marginal prospect has a low floor
  // AND a low ceiling; that is most of what makes him marginal.
  // Centred so a league-average player (~68 OVR) scales at 1.0 and the league's
  // total growth is unchanged. Centring it at 42/32 instead deflated mean OVR
  // by 1.9 points over 20 seasons and tripped the inflation guard — the SHAPE
  // was right and the LEVEL was wrong, which is a distinction worth keeping in
  // mind for anything that touches progression.
  const talentScale = clamp((ovr - 42) / 26, 0.30, 1.30);
  const rawPot = ovr + rng.normal(
    (yearsToPeak * 1.15 + (o.potBoost ?? 0)) * POT_SPREAD * talentScale,
    5 * POT_SPREAD * talentScale
  );
  const pot = clamp(Math.round(Math.max(ovr, rawPot)), ovr, 99);
  // Capped at 1, not 1.1.
  //
  // `realize` is the share of his projected growth this particular man
  // actually gets, so anything above 1 is a player who beats the ceiling his
  // own projection put on him. At 1.1 it happened to about one player in
  // fifty, by up to two points — invisible while nothing depended on it, and
  // load-bearing now that it does: the whole argument that staff investment
  // cannot manufacture a roster of late-round Pro Bowlers is that `pot` is a
  // wall, and a wall with a hole in it is a suggestion. The spread that makes
  // two identical prospects turn out differently comes from the 0.34 standard
  // deviation, not from the top of the clamp.
  const realize = clamp(rng.normal(MEAN_REALIZATION, 0.34), 0, 1);
  const ceiling = clamp(Math.round(ovr + (pot - ovr) * realize), ovr, pot);

  return {
    id,
    firstName,
    lastName,
    pos: o.pos,
    age: o.age,
    teamId: null,
    attrs,
    ovr,
    pot,
    // Wide on purpose: a tight distribution meant every player developed at
    // roughly the same rate and therefore every player reached his ceiling.
    // Busts are what make a scouting report worth reading.
    ceiling,
    devSpeed: clamp(rng.normal(0.92, 0.32), 0.30, 1.65),
    peakAge: Math.round(clamp(rng.normal(o.pos === "RB" ? 26 : 28, 1.8), 24, MAX_GENERATED_PEAK)),
    durability: clamp(Math.round(rng.normal(70, 15)), 20, 99),
    contract: null,
    yearsPro: Math.max(0, o.age - 22),
    retired: false,
    prospect: o.prospect ?? false,
    draftClassSeason: o.prospect ? o.season : null,
    scouted: 0,
    scoutedOvrLow: null,
    scoutedOvrHigh: null,
    draftedRound: null,
    draftedPick: null,
    injuryWeeks: 0,
    injuryDesc: null,
    stats: [],
    careerAwards: [],
  };
}

// ---------------------------------------------------------------------------
// Coaches
// ---------------------------------------------------------------------------

export function makeCoach(rng: Rng): Coach {
  return {
    name: makeCoachName(rng),
    offense: clamp(Math.round(rng.normal(60, 14)), 25, 95),
    defense: clamp(Math.round(rng.normal(60, 14)), 25, 95),
    development: clamp(Math.round(rng.normal(60, 14)), 25, 95),
    aggression: clamp(Math.round(rng.normal(50, 18)), 10, 95),
    passBias: clamp(rng.normal(0, 0.125), -0.30, 0.30),
    shadowTendency: clamp(rng.normal(0.42, 0.26), 0, 0.95),
  };
}

// ---------------------------------------------------------------------------
// Roster construction
// ---------------------------------------------------------------------------

/**
 * OVR targets for the Nth-best player at a position on a given team.
 * Produces starters in the 70s-80s, real stars, and replacement-level depth.
 */
const strengthPoints = (strength: number) => strength * 3.15;

// Veterans reflect the inherited team's quality. A rookie arrives from
// the common draft pool, before that club can develop him. Keep the same
// entry range used for zero years of service in openingAge.
export function openingRookieTarget(target: number, strength: number) {
  return clamp(target - Math.round(strengthPoints(strength)), 47, 78);
}

function rosterSlotOvr(rng: Rng, pos: Position, depthIndex: number, teamStrength: number): number {
  // teamStrength ~ N(0,1): good franchises get better players.
  // The multiplier controls league parity. At 4.5 the best and worst teams were
  // separated by 15 OVR points at every starting spot, which produced a scoring
  // range of 11-34 per game against a real NFL spread closer to 14-30.
  //
  // The rest of these numbers exist to make season one look like season
  // fifteen. Left alone, a generated league opened with ONE player above 90 and
  // a bench that bottomed out in the 40s, then drifted up three and a half OVR
  // points over twenty seasons as the progression system pulled it toward its
  // own equilibrium. That drift is not the simulation being wrong — it is the
  // starting league being wrong. So the opening roster is generated at the
  // level the league settles at: a slightly fatter star tail, and depth that
  // sits at the replacement level the roster filler actually signs.
  const starterBase = 76.2 + strengthPoints(teamStrength);
  const decay = pos === "QB" ? 11 : 5.1;
  const base = starterBase - depthIndex * decay;
  // Wider at the top of the chart: stars are the tail of the distribution, and
  // a uniform spread produced a league whose best player was a 92.
  const sd = depthIndex === 0 ? 6.6 : 5.5;
  return clamp(Math.round(rng.normal(base, sd)), 47, 99);
}

function makeRosterForTeam(
  rng: Rng, state: GameState, team: Team, teamStrength: number, usedNames: Set<string>
): void {
  const created: Player[] = [];

  const modern = state.economyVersion === 2;
  const counts = modern ? openingCounts(rng) : POSITION_TARGET;
  // A market that redistributes expensive veterans compresses the
  // opening spread. Allow a little more variation in inherited talent
  // before placement. Use the same shuffled strengths for every GM.
  // The shuffled strengths are uniform ranks, not normal draws. Keep
  // middle rosters unchanged and spread the ends a little more. This acts
  // before payroll fitting, without inspecting the user or any results.
  const tail = Math.sign(teamStrength) * Math.max(0, Math.abs(teamStrength) - .95);
  const inheritedStrength = modern ? teamStrength * 1.10 + tail * .18 : teamStrength;
  let rookies = 0;
  const tilt = modern ? rng.float(-.075,.075) : 0;
  for (const pos of POSITIONS) {
    const count = counts[pos];
    for (let i = 0; i < count; i++) {
      // WR3 and the nickel corner are regular starters. Partially offset
      // the second depth penalty without raising the top of either unit.
      const slot = modern && i === 2 && STARTERS[pos] === 3;
      const target = Math.min(99, rosterSlotOvr(rng, pos, i, inheritedStrength) + (slot ? 4 : 0));
      // Age curve: starters skew prime, depth skews young.
      // A successful pipeline puts recent picks in starting jobs and
      // frees room for veteran depth. Other clubs rely more on stopgaps.
      const starter = i < STARTERS[pos];
      const serviceTilt = tilt - teamStrength * .12 * (starter ? 1 : -.35);
      // A club with a large incoming class has fewer spots left for
      // other rookies. Keep this a soft preference so classes can vary.
      const rookieWeight = Math.exp(.08 * (created.length * (8.34 / 53) - rookies));
      const entry = modern ? openingAge(rng, starter, serviceTilt, pos, target, rookieWeight) : null;
      if (entry?.years === 0) rookies++;
      const age = entry?.age ?? clamp(Math.round(rng.normal(i === 0 ? 27 : 25.5, 3.2)), 21, 37);
      const p = makePlayer(rng, state.nextPlayerId++, {
        pos, targetOvr: entry?.years === 0 ? openingRookieTarget(target, inheritedStrength) : target,
        age, season: state.season, usedNames, openingName: modern,
      });
      if (entry) p.yearsPro = entry.years;
      p.teamId = team.id;
      state.players.push(p);
      created.push(p);
    }
  }

  if (modern) return; // Price surviving draft classes together in openingBooks.

  // Paying every player full market value would put every team $100M+ over the
  // cap, and letting the cap-enforcer sort that out afterwards produced teams
  // with anywhere from $1M to $146M of space. Instead, scale the whole roster
  // to a realistic committed payroll up front so every franchise starts in a
  // coherent — but individually varied — cap position.
  const cap = salaryCap(state.season, state.season);
  const targetSpend = cap * rng.float(0.80, 0.94);
  const rawTotal = created.reduce(
    (sum, p) => sum + marketApy(p.ovr, p.pos, p.age, state.season, state.season),
    0
  );
  // Upper bound raised from 1.4: once marketApy gained a soft ceiling the raw
  // sum of market values fell, and a roster full of stars could no longer be
  // scaled UP to its target payroll — one generated club opened at 57% of the
  // cap purely because this clamp bound.
  const scale = rawTotal > 0 ? clamp(targetSpend / rawTotal, 0.2, 3.0) : 1;

  for (const p of created) {
    // Through the same ceiling every negotiation goes through. Without it the
    // payroll scaling (up to 3.0x) could open the league with a contract
    // averaging 29% of the cap, which no in-game negotiation could ever
    // produce and which then sat on the books tripping the cap guard.
    const ceiling = salaryCap(state.season, state.season) * MAX_CONTRACT_SHARE;
    const apy = clamp(
      Math.round((marketApy(p.ovr, p.pos, p.age, state.season, state.season) * scale) / 50_000) * 50_000,
      LEAGUE_MINIMUM,
      Math.round(ceiling)
    );
    const years = clamp(Math.round(rng.normal(3.2, 1.2)), 1, 5);
    // Only genuine money carries guarantees. Handing every contract two
    // guaranteed years made cutting anyone cost more than keeping them, which
    // removed roster churn from the game entirely.
    const guaranteed = apy > 12_000_000 ? 2 : apy > 4_000_000 ? 1 : 0;
    p.contract = leagueContract(state, rng, apy, years, state.season, Math.min(guaranteed, years));

    // Stagger existing deals so they don't all expire in the same offseason.
    // An older man is further into his: nobody signs a thirty-year-old for
    // more than two years in this league (`yearsForAgeAndOvr`), so he does
    // not open the game with four left and most of a bonus still to charge.
    const maxLeft = p.age >= 33 ? 1 : p.age >= 30 ? 2 : years;
    const elapsed = rng.int(Math.max(0, years - maxLeft), years - 1);
    if (elapsed > 0) {
      p.contract.yearsRemaining = years - elapsed;
      p.contract.baseSalary = p.contract.baseSalary.slice(elapsed);
      p.contract.guaranteedYears = Math.max(0, p.contract.guaranteedYears - elapsed);
    }
  }
}

// ---------------------------------------------------------------------------
// Depth chart
// ---------------------------------------------------------------------------

function depthSlot(p: Player): number {
  return p.status === "ir" || p.status === "ps" ? 2 : p.injuryWeeks > 0 ? 1 : 0;
}

/** Injured, IR, and PS fall to the bottom. Rating breaks the rest. Id is stable. */
export function compareDepth(a: Player, b: Player): number {
  const as = depthSlot(a);
  const bs = depthSlot(b);
  if (as !== bs) return as - bs;
  if (a.ovr !== b.ovr) return b.ovr - a.ovr;
  return a.id - b.id;
}

function rosterAt(state: GameState, team: Team, pos: Position): Player[] {
  return teamPool(state, team.id).filter((p) => p.teamId === team.id && !p.retired && p.pos === pos);
}

function sortedAt(state: GameState, team: Team, pos: Position): Player[] {
  const room = rosterAt(state, team, pos).sort(compareDepth);
  const user = team.id === state.userTeamId;
  // Maintain the same starter tie-break through the takeover season.
  // Manual positions bypass sortedAt, and user reserves keep their order.
  const opening = state.history.length === 0;
  if (state.economyVersion !== 2 || (user && !opening) ||
      pos === "QB" || pos === "K" || pos === "P") return room;

  // Current ability decides the starters. Break ties on development,
  // then let a close understudy compete for the first reserve role.
  const upside = (p: Player) => {
    if (p.age > 25 || p.yearsPro > 2 || p.age >= p.peakAge) return 0;
    const growth = Math.min(4, Math.max(0, p.pot - p.ovr) / 2);
    return growth + (team.devFocus?.includes(p.id) && canFocus(p) ? 1 : 0);
  };
  room.sort((a,b) => depthSlot(a)-depthSlot(b) || b.ovr-a.ovr || upside(b)-upside(a) || a.id-b.id);
  const first = STARTERS[pos];
  if (user || room.length <= first + 1) return room;
  const reserves = room.splice(first);
  reserves.sort((a,b) => depthSlot(a)-depthSlot(b) ||
    (b.ovr + upside(b)) - (a.ovr + upside(a)) || compareDepth(a,b));
  return room.concat(reserves);
}

/**
 * Keep the stored relative order. Drop anyone who left the position.
 * New arrivals join the end of a manually managed position.
 */
function reconciledAt(state: GameState, team: Team, pos: Position): Player[] {
  return reconcileDepthOrder(rosterAt(state, team, pos), team.depthChart[pos] ?? [], appendToManualDepth(state, team, pos));
}

/** Playable franchises keep manual starters and backups in place.
 * Unversioned replays retain the original insertion rule. */
export function appendToManualDepth(state: GameState, team: Team, pos: Position): boolean {
  return !!state.economyVersion && team.id === state.userTeamId && positionIsManual(team, pos);
}

/**
 * Pure form of the reconciliation above: `roster` is the club's current
 * players at one position, `stored` that position's saved chart. Shared with
 * read-only role projections (`depthChart.ts`) so they place newcomers exactly
 * as the weekly refresh does.
 */
export function reconcileDepthOrder(roster: readonly Player[], stored: readonly number[], append = false): Player[] {
  const byId = new Map(roster.map((p) => [p.id, p]));
  const seen = new Set<number>();
  const kept: Player[] = [];
  for (const id of stored) {
    const p = byId.get(id);
    if (p && !seen.has(id)) {
      kept.push(p);
      seen.add(id);
    }
  }
  const newcomers = roster.filter((p) => !seen.has(p.id)).sort(compareDepth);
  if (append) return kept.concat(newcomers);
  for (const incoming of newcomers) {
    let i = 0;
    while (i < kept.length && compareDepth(kept[i], incoming) <= 0) i++;
    kept.splice(i, 0, incoming);
  }
  return kept;
}

/**
 * A legacy manual flag with no position list freezes every position's
 * relative order. A list freezes only the positions the user moved.
 */
export function positionIsManual(team: Team, pos: Position): boolean {
  if (!team.depthChartManual) return false;
  const listed = team.depthChartManualAt;
  if (!listed || listed.length === 0) return true;
  return listed.includes(pos);
}

/** Chart order the screen and the weekly refresh both use. */
export function depthList(state: GameState, team: Team, pos: Position): Player[] {
  if (positionIsManual(team, pos)) return reconciledAt(state, team, pos);
  return sortedAt(state, team, pos);
}

export function markDepthManual(team: Team, pos: Position): void {
  team.depthChartManual = true;
  const list = team.depthChartManualAt ? team.depthChartManualAt.slice() : [];
  if (!list.includes(pos)) list.push(pos);
  team.depthChartManualAt = list;
}

export function autoSortDepthChart(state: GameState, team: Team): void {
  for (const pos of POSITIONS) team.depthChart[pos] = sortedAt(state, team, pos).map((p) => p.id);
  team.depthChartManual = false;
  delete team.depthChartManualAt;
}

/** Re-sort untouched positions. Edited positions keep their order and slot newcomers. */
export function refreshTeamDepthChart(state: GameState, team: Team, force = false): void {
  if (force || !team.depthChartManual) {
    autoSortDepthChart(state, team);
    return;
  }
  for (const pos of POSITIONS) team.depthChart[pos] = depthList(state, team, pos).map((p) => p.id);
}

/** `compareDepth` with the injury tier removed: IR and PS still sort last. */
function compareHealthyStanding(a: Player, b: Player): number {
  return compareDepth({ ...a, injuryWeeks: 0 }, { ...b, injuryWeeks: 0 });
}

/**
 * The user's chart after one of his own roster moves (a signing, a release,
 * Auto-fill). Untouched positions re-sort by rating, but a player who is
 * only hurt keeps his healthy standing (`healthyIndex`): playtest 2
 * (2026-12-08, minor 6) watched a signing drop an 81-OVR QB1, out one week,
 * to QB3, and the inbox's injured-starter list changed with it. The weekly
 * refresh before kickoff still sorts the hurt below the healthy, so who
 * plays is unchanged. Edited positions keep their order, as in
 * `refreshTeamDepthChart`. User club only; no RNG.
 */
export function refreshUserDepthChart(state: GameState, team: Team): void {
  for (const pos of POSITIONS) {
    team.depthChart[pos] = positionIsManual(team, pos)
      ? reconciledAt(state, team, pos).map((p) => p.id)
      : rosterAt(state, team, pos).sort(compareHealthyStanding).map((p) => p.id);
  }
}

/** Re-sort every team that hasn't been hand-edited. Edited charts are reconciled. */
export function refreshDepthCharts(state: GameState, force = false): void {
  for (const t of state.teams) refreshTeamDepthChart(state, t, force);
}

function emptyDepthChart(): Record<Position, number[]> {
  const d = {} as Record<Position, number[]>;
  for (const pos of POSITIONS) d[pos] = [];
  return d;
}

// ---------------------------------------------------------------------------
// League
// ---------------------------------------------------------------------------

export interface NewGameOptions {
  economyVersion?: 1 | 2;
  clevelandDome?: boolean;
  seed?: number;
  userTeamId?: number;
  startSeason?: number;
  name?: string;
  /** Gameplay options chosen at creation; defaults apply when omitted. */
  settings?: Partial<GameSettings>;
}

export function createNewGame(opts: NewGameOptions = {}): GameState {
  const seed = opts.seed ?? Math.floor(Date.now() % 2147483647);
  const rng = new Rng(seed);
  const season = opts.startSeason ?? 2026;

  const state: GameState = {
    version: STATE_VERSION,
    ...(opts.economyVersion === 2 ? { economyVersion: 2 as const } : {}),
    id: `save-${seed}-${season}`,
    name: opts.name ?? "New Franchise",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    seed,
    rngState: rng.state,
    userTeamId: opts.userTeamId ?? 0,
    season,
    phase: "preseason",
    week: 0,
    nextPlayerId: 1,
    nextGameId: 1,
    teams: [],
    players: [],
    games: [],
    playoffs: null,
    draft: null,
    fa: null,
    settings: { ...defaultSettings(), ...opts.settings },
    history: [],
    records: blankRecordBook(),
    log: [],
    seasonCounters: {
      tradesExecuted: 0,
      tradesExecutedLast: 0,
      hcFires: 0,
      hcFiresLast: 0,
      hcExpiries: 0,
      hcExpiriesLast: 0,
      hcFireTenureWins: 0,
      hcFireTenureWinsLast: 0,
      hcFireTenureSeasons: 0,
      hcFireTenureSeasonsLast: 0,
      hcFiredLastSeasonWins: 0,
      hcFiredLastSeasonWinsLast: 0,
      hcOneAndDone: 0,
      hcOneAndDoneLast: 0,
      holdouts: 0,
      holdoutsLast: 0,
      tradeRequests: 0,
      tradeRequestsLast: 0,
      holdoutGamesMissed: 0,
      holdoutGamesMissedLast: 0,
    },
  };

  const offices = assignFrontOffices(rng, FRANCHISES.length);

  state.teams = FRANCHISES.map((f, i) => ({
    id: i,
    city: f.city,
    name: f.name,
    abbr: f.abbr,
    conference: f.conference,
    division: f.division,
    primary: f.primary,
    secondary: f.secondary,
    depthChart: emptyDepthChart(),
    depthChartManual: false,
    coach: makeCoach(rng),
    frontOffice: offices[i],
    deadCap: 0,
    // An even split to start. `refreshCpuStaff` gives the CPU clubs their own
    // allocation at the first rollover; the user's stays even until they
    // change it, so nobody is committed to anything on day one.
    staff: evenBudget(),
    devFocus: [],
    offScheme: SCHEMES.filter((s) => s.side === "offense")[
      i % SCHEMES.filter((s) => s.side === "offense").length
    ].id,
    defScheme: SCHEMES.filter((s) => s.side === "defense")[
      (i + 1) % SCHEMES.filter((s) => s.side === "defense").length
    ].id,
  }));

  if (opts.clevelandDome) state.teams.find(t => t.abbr === "CLE")!.venue = "foundry";
  dedupeOwnerAndCoachNames(state);

  // Team strength spread, shuffled so franchise order isn't destiny.
  const strengths = rng.shuffle(
    state.teams.map((_, i) => (i - 15.5) / 9.5) // roughly -1.6 .. +1.6
  );

  const usedNames = namePool(state.players);
  state.teams.forEach((team, i) => makeRosterForTeam(rng, state, team, strengths[i], usedNames));

  // A pool of veteran free agents so rosters can always be filled legally.
  for (let i = 0; i < 140; i++) {
    const pos = rng.weighted(POSITIONS, (p) => POSITION_TARGET[p]);
    const p = makePlayer(rng, state.nextPlayerId++, {
      pos,
      targetOvr: clamp(Math.round(rng.normal(64, 6)), 47, 82),
      age: clamp(Math.round(rng.normal(28, 3.5)), 22, 36),
      season, usedNames,
    });
    state.players.push(p);
  }

  refreshDepthCharts(state, true);
  ensureJerseyNumbers(state);

  state.rngState = rng.state;
  pushLog(state, {
    season, week: 0, kind: "system",
    text: `New franchise created. You are the GM of the ${state.teams[state.userTeamId].city} ${state.teams[state.userTeamId].name}.`,
  });

  return state;
}

/** Convenience used by roster-filling code. */
export function makeFreeAgent(rng: Rng, state: GameState, pos: Position, ovr: number): Player {
  const p = makePlayer(rng, state.nextPlayerId++, {
    pos,
    targetOvr: ovr,
    age: clamp(Math.round(rng.normal(26, 3)), 21, 34),
    season: state.season, usedNames: namePool(state.players),
  });
  state.players.push(p);
  assignJerseyOnJoin(state, p);
  return p;
}

export {
  assignJerseyOnJoin,
  ensureJerseyNumbers,
  maybeRetireNumbersForHallOfFame,
  retireUserNumber,
} from "./jersey";

export { ROSTER_LIMIT };
