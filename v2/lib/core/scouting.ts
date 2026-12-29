import { commissioner, factor, veteranError } from "./difficulty";
import { clamp, Rng } from "./rng";
import { playerName, presentOvrText, presentPotText, presentedOvr, presentedPot, projectedPotential } from "./ratings";
import { frontOffice } from "./frontOffice";
import { NEUTRAL_SHARE, schemeFit, schemeFor, share } from "./staff";
import {
  COLLEGE_REGIONS,
  FOCUS_CAP,
  FOCUS_FILM_PER_WEEK,
  coveringScout,
  focusChildRng,
  focusPickRng,
  focusStudyRng,
  prospectReadAdjust,
  userScouts,
} from "./scoutStaff";
import {
  AttrKey, BoardNote, CombineMetric, GameState, Player, Position,
  ProspectProfile, RiskGrade, SCOUTING_WINDOWS, ScoutingMethod,
  ScoutingState, ScoutingWindow, UserIntel,
} from "./types";
import { pushLog } from "./news";

/**
 * The fog of war over a draft class.
 *
 * Three layers, three owners:
 *
 * 1. PUBLIC — the prospect's profile: school, measurements, testing numbers,
 *    and a media consensus board. Everyone reads the same sheet for free.
 * 2. THE USER'S — `state.scouting`: OVR and potential bands centred on
 *    genuinely wrong estimates, tightened by work done inside the current
 *    calendar window. Stored, because the user did the work. Miss a window
 *    and that intel kind does not exist this cycle. The scarce currency is
 *    30 private visits, not a point pool.
 * 3. EACH CPU CLUB'S — derived, never stored. A club's read of a prospect is
 *    truth plus stable noise from a pure integer hash of (seed, season, club,
 *    player). No save growth, no RNG stream consumption, fully deterministic —
 *    and every club holds a durable, DIFFERENT opinion, which is what makes
 *    scouting competitive information rather than a shared spreadsheet.
 *
 * The old model had both halves backwards: the CPU read the user's paid-for
 * band (so user scouting sharpened all 31 rivals) and read true `pot` directly
 * (so on the dimension that decides a draft the CPU was omniscient). Both
 * reads are gone; `cpuProspectView` is now the only window a club gets.
 */

// ---------------------------------------------------------------------------
// Stable noise — a pure hash, not the RNG stream
// ---------------------------------------------------------------------------

/** SplitMix32-style avalanche. Pure function of its inputs, no state. */
function hash32(a: number, b: number, c: number, d: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ b, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ c, 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ d, 0x27d4eb2f) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

/** Uniform in (0,1), never exactly 0. */
function unit(a: number, b: number, c: number, d: number): number {
  return (hash32(a, b, c, d) + 1) / 4294967297;
}

/** A stable standard normal for a given key. Box-Muller over two hash lanes. */
function stableNormal(a: number, b: number, c: number, d: number): number {
  const u1 = unit(a, b, c, d);
  const u2 = unit(a, b, c, d ^ 0x5bf03635);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// ---------------------------------------------------------------------------
// The public consensus board
// ---------------------------------------------------------------------------

/**
 * The media's read of a prospect. One number the whole league can see —
 * imperfect in the same direction for everyone, which is what lets a club
 * that does its own work find the players the consensus is wrong about.
 */
export function consensusScore(state: GameState, p: Player): number {
  const n = stableNormal(state.seed, p.draftClassSeason ?? 0, 0x0c0de, p.id);
  return clamp(p.ovr + n * CONSENSUS_SD, 35, 99);
}

/**
 * The error structure of a belief, in one place, because the correction that
 * prices it (`cpuExpectedView`) has to be derived from the same numbers.
 */
const CONSENSUS_SD = 6;
const COMMON_OVR_SD = 7;
const OWN_OVR_SD = 4.5;
const COMMON_POT_SD = 3.5;
const OWN_POT_SD = 4;
// Share of the consensus miss that independent work recovers. Zero leaves
// (view − consensus) anti-correlated with (truth − consensus), because
// COMMON_OVR_SD > CONSENSUS_SD on the same hash; the leftover common term
// amplifies groupthink and POSITION_VALUE multiplies that leftover error.
const PRIVATE_SIGNAL = 0.45;

// ---------------------------------------------------------------------------
// CPU beliefs
// ---------------------------------------------------------------------------

/**
 * What one CPU club believes a prospect is and could become.
 *
 * Error structure mirrors what the old shared-band model measured in
 * aggregate — a large component every club shares (the consensus groupthink)
 * plus a smaller independent read per club — so league-wide draft quality
 * stays in the calibrated range while WHO knows WHAT changes completely.
 *
 * A club that funds scouting above the neutral 25 share shrinks its
 * independent error and recovers more of the consensus miss; at exactly the
 * neutral share the factor is 1.0 and the extra lane is 0, which is
 * invariant 6: an even budget changes nothing.
 */
const viewCache = new Map<string, { ovr: number; pot: number }>();

export function cpuProspectView(
  state: GameState, teamId: number, p: Player
): { ovr: number; pot: number } {
  const season = p.draftClassSeason ?? 0;
  // Pure function of (seed, season, team, player, staff share, ovr, pot) —
  // ovr/pot are in the key because progression can move a prospect's truth
  // between the class being seeded and the draft. Bounded so a 30-season
  // headless run cannot grow it without limit.
  const key = `${state.seed}:${season}:${teamId}:${p.id}:${p.ovr}:${p.pot}:${scoutQuality(state, teamId).toFixed(6)}`;
  const hit = viewCache.get(key);
  if (hit) return hit;
  if (viewCache.size > 120_000) viewCache.clear();

  const q = scoutQuality(state, teamId);
  const common = stableNormal(state.seed, season, 0x0c0de, p.id);
  const ownOvr = stableNormal(state.seed, season, teamId + 1, p.id);
  const ownPot = stableNormal(state.seed, season, teamId + 1, p.id ^ 0x7a11);

  // Quality-scaled recovery of (truth − consensus). Zero at q=1 so even-budget
  // views stay byte-identical to the PRIVATE_SIGNAL=0.45 formula on main.
  // Own-noise already shrinks with q; without this lane a well-funded desk
  // just hears leftover groupthink more clearly. Pot uses the shared pot
  // error — there is no public potential board.
  const lane = q === 1 ? 0 : (1 - q) * PRIVATE_SIGNAL;
  const ovr = clamp(
    p.ovr + common * COMMON_OVR_SD * (1 - PRIVATE_SIGNAL) + ownOvr * OWN_OVR_SD * q
      + lane * (-common * CONSENSUS_SD),
    30, 99
  );
  const pot = clamp(
    p.pot + common * COMMON_POT_SD * (1 - PRIVATE_SIGNAL) + ownPot * OWN_POT_SD * q
      + lane * (-common * COMMON_POT_SD),
    ovr, 99
  );
  const out = { ovr, pot };
  viewCache.set(key, out);
  return out;
}

/**
 * The same belief, priced as an expectation instead of as truth.
 *
 * A club does not draft a random prospect: it drafts the one it likes most,
 * and it only wins him when its read is the optimistic one in the room. So the
 * error on a SELECTED man is not the error on an average man — it is the error
 * conditional on having been the high bidder, which is positive by
 * construction. Measured over 384 round-one picks, the drafting club's read ran
 * +10.4 OVR above truth while the league's mean read of the same men ran +5.5:
 * roughly five points of that is the buyer's own optimism, not shared
 * groupthink.
 *
 * The correction is ordinary shrinkage. A club's deviation from the public
 * consensus is, by construction, almost entirely its own private error — the
 * common component is shared with the consensus board and cancels out of the
 * difference — so that deviation is regressed toward the market by the share of
 * it the market's own uncertainty can account for. A club that reads a man the
 * way everyone else does barely moves; a club that has him five points clear of
 * the field keeps only part of that gap. Perceived headroom is shrunk the same
 * way and for the same reason, which is where most of the optimism lives: `pot`
 * is floored at `ovr`, so noise on the gap can only push it up.
 *
 * Deliberately uniform across positions. The QB share of round one is inflated
 * not because clubs are more wrong about quarterbacks — the selection premium
 * is flat across the board, ~5 points at QB and ~5 at EDGE and CB — but because
 * `POSITION_VALUE` multiplies whatever error survives, so the same optimism buys
 * 3.4x the board movement at QB that it buys at safety. Correcting the estimate
 * therefore bites hardest exactly where it is amplified, with nothing in here
 * that knows what a quarterback is.
 *
 * Pure: hashes only, no RNG draws, so the draft consumes the same stream it did
 * before.
 */
export function cpuExpectedView(
  state: GameState, teamId: number, p: Player
): { ovr: number; pot: number } {
  const view = cpuProspectView(state, teamId, p);
  const q = scoutQuality(state, teamId);

  // Reliability: how much of a private deviation to believe, given how noisy
  // this club's own read is against how uncertain the market itself is.
  const keepOvr = CONSENSUS_SD ** 2 / (CONSENSUS_SD ** 2 + (OWN_OVR_SD * q) ** 2);
  const keepRoom = COMMON_POT_SD ** 2 / (COMMON_POT_SD ** 2 + (OWN_POT_SD * q) ** 2);

  const anchor = consensusScore(state, p);
  const ovr = anchor + (view.ovr - anchor) * keepOvr;
  const room = Math.max(0, view.pot - view.ovr) * keepRoom;
  return { ovr, pot: ovr + room };
}

/**
 * Default width of one club's own error on scheme fit, at an even scouting
 * budget. The only new number in this packet. `scoutQuality` scales it:
 * below 1 when the club funds scouting, so the read tightens.
 */
export const FIT_ERR_SD = 0.35;

/** Hash lane and key from the reverted pure-hash belief. Noise only. */
const SCHEME_FIT_LANE = 0x5c1e11;

function schemeLane(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * What one club believes about how a prospect fits its identity, −1..+1.
 *
 * The same shape as `cpuProspectView`: the truth, seen through the club's
 * own error. Truth is `schemeFit` against that club's identity. The error
 * is a stable normal on the old hash lane (seed, class, club, scheme,
 * player), times `FIT_ERR_SD` times `scoutQuality`. A position the identity
 * does not name is 0 — no draw, no opinion.
 */
export function cpuSchemeFitBelief(
  state: GameState, teamId: number, p: Player
): number {
  const team = state.teams[teamId];
  if (!team) return 0;
  const scheme = schemeFor(team, p.pos);
  if (!scheme) return 0;
  const emphasised = scheme.emphasis[p.pos];
  if (!emphasised || emphasised.length === 0) return 0;
  const season = p.draftClassSeason ?? 0;
  const n = stableNormal(
    state.seed,
    season,
    (teamId + 1) ^ schemeLane(scheme.id),
    p.id ^ SCHEME_FIT_LANE
  );
  return clamp(
    schemeFit(p, scheme) + n * FIT_ERR_SD * scoutQuality(state, teamId),
    -1,
    1
  );
}

/** <1 = sees the class better than the league, 1.0 exactly at an even split. */
function staffError(state: GameState, teamId: number): number {
  const s = Math.max(0.05, share(state.teams[teamId], "scouting"));
  return clamp(Math.pow(NEUTRAL_SHARE / s, 0.5), 0.7, 1.6);
}

export function scoutQuality(state: GameState, teamId: number): number {
  const staff = staffError(state, teamId);
  return staff * factor(state, teamId === state.userTeamId ? "scouting" : "cpu");
}

// ---------------------------------------------------------------------------
// Veteran beliefs — same shape as CPU prospect views, smaller error
// ---------------------------------------------------------------------------

/**
 * Veterans have NFL film. The old FA path added `rng.normal(0, 2)` on top of
 * true OVR — ephemeral, shared-stream, the same draw for nobody in particular.
 * This is that amplitude, hash-keyed (seed, season, club, player) so two clubs
 * disagree and a reload does not reshuffle the board. No save bytes.
 *
 * No common term and no private-signal lane: those are the prospect formula
 * (PR #21) and stay untouched. Quality only scales own noise. At `q === 1`
 * the factor is exactly 1, so even-budget error is N(0, 2) on OVR — the old
 * amplitude — not a free accuracy gift. The old path consumed the save RNG;
 * this one does not. That is a documented stream change, not a quality effect.
 */
const VET_OWN_OVR_SD = 2;
const VET_OWN_POT_SD = 1.5;
const VET_HASH = 0x0e700;

const vetCache = new Map<string, { ovr: number; pot: number }>();

/**
 * What one club believes a non-prospect veteran is and could still become.
 *
 * Used by CPU FA ranking / bidding, and by the user's FA board as the centre
 * of a displayed band. Own-roster players are not read through this — the
 * club already has them.
 */
export function cpuVeteranView(
  state: GameState, teamId: number, p: Player
): { ovr: number; pot: number } {
  const q = staffError(state, teamId) * veteranError(state, teamId);
  if (!q) return { ovr: p.ovr, pot: p.pot };
  const key = `v:${state.seed}:${state.season}:${teamId}:${p.id}:${p.ovr}:${p.pot}:${q.toFixed(3)}`;
  const hit = vetCache.get(key);
  if (hit) return hit;
  if (vetCache.size > 80_000) vetCache.clear();

  const ownOvr = stableNormal(state.seed, state.season, VET_HASH + teamId + 1, p.id);
  const ownPot = stableNormal(state.seed, state.season, VET_HASH + teamId + 1, p.id ^ 0x51ed);
  const ovr = clamp(p.ovr + ownOvr * VET_OWN_OVR_SD * q, 30, 99);
  const pot = clamp(p.pot + ownPot * VET_OWN_POT_SD * q, ovr, 99);
  const out = { ovr, pot };
  vetCache.set(key, out);
  return out;
}

/** The user's desk — same derived belief, no stored veteran intel collection. */
export function userVeteranView(state: GameState, p: Player): { ovr: number; pot: number } {
  return cpuVeteranView(state, state.userTeamId, p);
}

/**
 * True ratings are only authoritative for the user's own roster. Prospects
 * already have their own fog; everyone else is a veteran the desk is
 * estimating.
 */
export function knowsTrueRatings(state: GameState, p: Player): boolean {
  return !p.prospect && (p.teamId === state.userTeamId || !veteranError(state, state.userTeamId));
}

/** Scouted band around the user's veteran belief. Width grows as `q` grows. */
export function veteranIntel(state: GameState, p: Player): {
  ovrLow: number; ovrHigh: number; potLow: number; potHigh: number;
} {
  const view = userVeteranView(state, p);
  const q = staffError(state, state.userTeamId) * veteranError(state, state.userTeamId);
  if (!q) return { ovrLow: p.ovr, ovrHigh: p.ovr, potLow: p.pot, potHigh: p.pot };
  // Keep uncertainty at the difficulty-specific width. Slide the whole
  // interval when a noisy point estimate would leave the rating outside.
  const band = (estimate: number, actual: number, width: number) => {
    const low = clamp(Math.round(estimate - width / 2),
      Math.max(1, actual - width), Math.min(actual, 99 - width));
    return [low, low + width];
  };
  const [ovrLow, ovrHigh] = band(view.ovr, p.ovr, Math.max(3, Math.round(4 * q)));
  const [potLow, potHigh] = band(view.pot, p.pot, Math.max(3, Math.round(6 * q)));
  return { ovrLow, ovrHigh, potLow, potHigh };
}

function formatBand(low: number, high: number): string {
  if (high - low <= 2) return String(Math.round((low + high) / 2));
  return `${low}-${high}`;
}

/** What a rendered surface may print for OVR. Never the answer key for a FA. */
export function visibleOvr(state: GameState, p: Player): string {
  if (p.prospect) {
    const i = getIntel(state, p);
    return presentOvrText(p.pos, formatBand(i.ovrLow, i.ovrHigh));
  }
  if (knowsTrueRatings(state, p)) return String(presentedOvr(p.pos, p.ovr));
  const i = veteranIntel(state, p);
  return presentOvrText(p.pos, formatBand(i.ovrLow, i.ovrHigh));
}

export function visiblePot(state: GameState, p: Player): string {
  if (p.prospect) {
    const i = getIntel(state, p);
    const anchor = (i.ovrLow + i.ovrHigh) / 2;
    return presentPotText(p.pos, anchor, formatBand(i.potLow, i.potHigh));
  }
  if (knowsTrueRatings(state, p)) return String(projectedPotential(p, state.history, state.developmentReview));
  const i = veteranIntel(state, p);
  // Unknown peak age means even a promising veteran may have no growth left.
  const low = presentedOvr(p.pos, i.ovrLow);
  const high = presentedPot(p.pos, i.ovrHigh, i.potHigh);
  return low === high ? String(low) : `${low}-${high}`;
}

/**
 * How a club prices known risk. Medical and character checks are table stakes
 * for a real department, so CPU clubs read the truth here — their edge or
 * blind spot is in the talent evaluation, not the physical.
 */
export function riskDiscount(p: Player): number {
  const med = p.profile?.medicalRisk ?? "clean";
  const cha = p.profile?.characterRisk ?? "clean";
  const m = med === "major" ? 0.82 : med === "moderate" ? 0.93 : med === "minor" ? 0.98 : 1;
  const c = cha === "major" ? 0.88 : cha === "moderate" ? 0.95 : cha === "minor" ? 0.99 : 1;
  return m * c;
}

// ---------------------------------------------------------------------------
// Prospect profiles — generation
// ---------------------------------------------------------------------------

const SCHOOL_KIND = ["State", "Tech", "A&M", "University", "College"] as const;

/** Height/weight priors by position: [meanIn, sdIn, meanLb, sdLb]. */
const BUILD: Record<Position, [number, number, number, number]> = {
  QB: [75, 1.5, 222, 10], RB: [70, 1.5, 214, 12], WR: [73, 2.0, 202, 12],
  TE: [77, 1.2, 251, 10], OT: [78, 1.2, 314, 12], OG: [76, 1.2, 315, 12],
  C: [75, 1.0, 306, 10], EDGE: [76, 1.4, 258, 12], DT: [75, 1.4, 305, 15],
  LB: [74, 1.4, 238, 10], CB: [71, 1.5, 192, 8], S: [72, 1.3, 203, 8],
  K: [72, 1.5, 195, 10], P: [74, 1.5, 210, 10],
};

function grade(rng: Rng, clean: number, minor: number, moderate: number): RiskGrade {
  const r = rng.next();
  if (r < clean) return "clean";
  if (r < clean + minor) return "minor";
  if (r < clean + minor + moderate) return "moderate";
  return "major";
}

/**
 * Give a prospect his public identity. Called from `generateDraftClass` on the
 * class's OWN child stream, so none of this touches the parent stream no
 * matter how many prospects are generated (the 2026-07-28 lesson).
 *
 * Testing numbers derive from true physical attributes plus honest measurement
 * noise: a 4.3 forty genuinely means speed. That is why combine data is public
 * AND real — it reveals tools, not football.
 */
export function generateProspectProfile(rng: Rng, p: Player, modern = false): void {
  const [hM, hS, wM, wS] = BUILD[p.pos];
  const a = p.attrs;
  const heightIn = Math.round(clamp(rng.normal(hM, hS), hM - 4, hM + 4));
  const weightLb = Math.round(clamp(rng.normal(wM, wS), wM - 3 * wS, wM + 3 * wS));

  // Attributes in this engine are graded WITHIN a position's context (a 63-spd
  // tackle is not a 63-spd receiver in sneakers), so the testing numbers have
  // to put the mass back in: every drill pays for weight at roughly the real
  // exchange rate. Calibrated so medians land near real combine medians —
  // receivers ~4.5, tackles ~5.0, a 33" vertical for a skill man.
  const w = weightLb - 210;
  const combine: Partial<Record<CombineMetric, number>> = {};
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  if (rng.chance(0.9)) combine.forty = r2(clamp(4.98 - a.spd * 0.0075 + w * 0.005 + rng.normal(0, 0.05), 4.22, 5.6));
  if (combine.forty != null) combine.tenSplit = r2(clamp(combine.forty * 0.345 + rng.normal(0, 0.015), 1.45, 2.0));
  if (rng.chance(p.pos === "QB" ? 0.25 : 0.7)) combine.bench = Math.round(clamp(1 + a.str * 0.28 + w * 0.045 + rng.normal(0, 2.2), 6, 45));
  if (rng.chance(0.85)) combine.vertical = r1(clamp(19.5 + a.jmp * 0.2 - w * 0.02 + rng.normal(0, 1.4), 21, 46));
  if (rng.chance(0.8)) combine.broad = Math.round(clamp(90 + a.jmp * 0.35 - w * 0.05 + rng.normal(0, 2.6), 94, 141));
  if (rng.chance(0.7)) combine.threeCone = r2(clamp(7.9 - a.agi * 0.011 + w * 0.003 + rng.normal(0, 0.08), 6.4, 8.45));
  if (rng.chance(0.7)) combine.shortShuttle = r2(clamp(4.65 - a.agi * 0.006 + w * 0.0026 + rng.normal(0, 0.05), 3.85, 5.1));

  const yr = rng.next();
  // Keep the original program draws for pre-economy class streams.
  let college: string;
  let classYear: ProspectProfile["classYear"];
  if (!modern) {
    college = rng.chance(0.85)
      ? `${rng.pick(COLLEGE_REGIONS as unknown as string[])} ${rng.pick(SCHOOL_KIND as unknown as string[])}`
      : rng.pick(COLLEGE_REGIONS as unknown as string[]);
    classYear = yr < 0.1 ? "SO" : yr < 0.52 ? "JR" : yr < 0.88 ? "SR" : "RS_SR";
  } else {
    // Stable fictional programs within the existing recruiting regions.
    // Top prospects cluster at a handful of flagships, with a long small-school tail.
    const talent = clamp((p.ovr - 56) / 20, 0, 1);
    const tier = rng.next();
    const flagship = tier < 0.29 + 0.50 * talent;
    const national = tier < 0.14 + 0.48 * talent;
    const school = rng.int(0, (national ? 12 : COLLEGE_REGIONS.length) - 1);
    // Each region has one flagship and five smaller programs of varying size.
    const share = [43, 26, 16, 10, 5];
    const kind = flagship ? school % SCHOOL_KIND.length
      : (school % SCHOOL_KIND.length + rng.weighted([1, 2, 3, 4, 5], (_, i) => share[i])) % (SCHOOL_KIND.length + 1);
    const suffix = SCHOOL_KIND[kind];
    college = [COLLEGE_REGIONS[school], suffix].filter(Boolean).join(" ");
    classYear = p.age <= 20 ? "SO" : p.age === 21 ? (yr < 0.18 ? "SO" : "JR")
      : p.age === 22 ? (yr < 0.32 ? "JR" : "SR")
      : p.age === 23 && yr < 0.45 ? "SR" : "RS_SR";
  }
  const profile: ProspectProfile = {
    college,
    classYear,
    heightIn,
    weightLb,
    combine,
    medicalRisk: grade(rng, 0.62, 0.22, 0.11),
    characterRisk: grade(rng, 0.70, 0.18, 0.08),
    coachability: Math.round(clamp(rng.normal(60, 16), 10, 99)),
  };
  p.profile = profile;

  // Risk grades are REAL, not flavor: they act through channels that already
  // exist, so no downstream system needs a new special case.
  if (profile.medicalRisk === "moderate") p.durability = Math.max(1, p.durability - 8);
  if (profile.medicalRisk === "major") p.durability = Math.max(1, p.durability - 18);
  if (profile.characterRisk === "moderate") p.devSpeed = Math.max(0.5, p.devSpeed - 0.08);
  if (profile.characterRisk === "major") p.devSpeed = Math.max(0.5, p.devSpeed - 0.18);
}

// ---------------------------------------------------------------------------
// Calendar — windows, not a point pool
// ---------------------------------------------------------------------------

export const PRIVATE_VISIT_CAP = 30;

/**
 * Per-prospect method caps. Escalate class — Matt signs.
 * Count is `intel.methods` for the current class (one season).
 * `privateWorkout` stays on the 30-visit budget, not a per-man cap.
 */
export const METHOD_PER_PROSPECT: Partial<Record<ScoutingMethod, number>> = {
  film: 2,
  proDay: 1,
  interview: 1,
  medical: 1,
};

export const METHOD_LABEL: Record<ScoutingMethod, string> = {
  film: "Film Study", proDay: "Pro Day", privateWorkout: "Private Workout",
  medical: "Medical Check", interview: "Interview",
};

export const WINDOW_LABEL: Record<ScoutingWindow, string> = {
  filmFocus: "In-season film",
  allStar: "All-star week",
  combine: "Combine",
  proDays: "Pro days",
  privateVisits: "Private visits",
  udfaPrep: "UDFA prep",
};

export const WINDOW_METHODS: Record<ScoutingWindow, ScoutingMethod[]> = {
  filmFocus: ["film"],
  allStar: ["interview"],
  combine: ["medical"],
  proDays: ["proDay"],
  privateVisits: ["privateWorkout"],
  udfaPrep: ["film", "interview"],
};

function windowIndex(w: ScoutingWindow): number {
  return SCOUTING_WINDOWS.indexOf(w);
}

/** Earliest window the current game phase will accept. */
export function windowFloor(state: GameState): ScoutingWindow {
  switch (state.phase) {
    case "preseason":
    case "regular":
    case "playoffs":
      return "filmFocus";
    case "offseason-recap":
    case "offseason-tag":
      return "allStar";
    case "offseason-fa":
      return "combine";
    case "offseason-draft":
      return state.draft?.complete ? "udfaPrep" : "privateVisits";
    case "offseason-final":
      return "udfaPrep";
  }
}

/**
 * Latest window the current game phase will accept. In-season and recap are
 * locked to one window. Free agency is March — the GM can walk combine →
 * pro days → private visits before the Hub click burns the rest. The draft
 * itself is visits, then UDFA prep once the last pick is in.
 */
export function windowCeiling(state: GameState): ScoutingWindow {
  switch (state.phase) {
    case "preseason":
    case "regular":
    case "playoffs":
      return "filmFocus";
    case "offseason-recap":
    case "offseason-tag":
      return "allStar";
    case "offseason-fa":
      return "privateVisits";
    case "offseason-draft":
      return state.draft?.complete ? "udfaPrep" : "privateVisits";
    case "offseason-final":
      return "udfaPrep";
  }
}

function markOpened(s: ScoutingState, w: ScoutingWindow): void {
  if (!s.opened.includes(w)) s.opened.push(w);
}

function markClosed(s: ScoutingState, w: ScoutingWindow): void {
  if (!s.closed.includes(w)) s.closed.push(w);
}

function closeThrough(s: ScoutingState, before: ScoutingWindow): void {
  const cut = windowIndex(before);
  for (const w of SCOUTING_WINDOWS) {
    if (windowIndex(w) < cut) markClosed(s, w);
  }
}

function freshCalendar(state: GameState): ScoutingState {
  const w = windowFloor(state);
  return {
    season: state.season,
    intel: {},
    board: {},
    window: w,
    visitsRemaining: PRIVATE_VISIT_CAP,
    opened: [w],
    closed: [],
    focus: [],
  };
}

function migrateCalendar(state: GameState, s: ScoutingState): void {
  const floor = windowFloor(state);
  if (!s.window || !SCOUTING_WINDOWS.includes(s.window)) s.window = floor;
  if (typeof s.visitsRemaining !== "number") s.visitsRemaining = PRIVATE_VISIT_CAP;
  if (!Array.isArray(s.opened)) s.opened = [];
  if (!Array.isArray(s.closed)) s.closed = [];
  if (!Array.isArray(s.focus)) s.focus = [];
  if (s.opened.length === 0) {
    for (const w of SCOUTING_WINDOWS) {
      if (windowIndex(w) <= windowIndex(s.window)) s.opened.push(w);
    }
  }
  if (s.closed.length === 0) closeThrough(s, s.window);
  // Leftover point-pool field is not a visit count. Discard it and start
  // the calendar honestly — documented in HANDOFF.
  for (const t of state.teams) {
    if (t.scoutingPoints != null) delete t.scoutingPoints;
  }
}

function syncCalendar(state: GameState, s: ScoutingState): void {
  const floor = windowFloor(state);
  const ceil = windowCeiling(state);
  if (windowIndex(s.window) < windowIndex(floor)) {
    closeThrough(s, floor);
    s.window = floor;
    markOpened(s, floor);
  }
  if (windowIndex(s.window) > windowIndex(ceil)) {
    s.window = ceil;
    markOpened(s, ceil);
  }
}

export function canAdvanceScoutingWindow(state: GameState): boolean {
  const w = calendarView(state).window;
  const next = SCOUTING_WINDOWS[windowIndex(w) + 1];
  return !!next && windowIndex(next) <= windowIndex(windowCeiling(state));
}

/** Close the current window and open the next one, if the phase allows it. */
export function advanceScoutingWindow(state: GameState): boolean {
  if (!canAdvanceScoutingWindow(state)) return false;
  const s = ensureScouting(state);
  const next = SCOUTING_WINDOWS[windowIndex(s.window) + 1];
  markClosed(s, s.window);
  s.window = next;
  markOpened(s, next);
  return true;
}

export function methodsForWindow(w: ScoutingWindow): ScoutingMethod[] {
  return WINDOW_METHODS[w];
}

export function methodAllowed(state: GameState, method: ScoutingMethod): boolean {
  const s = ensureScouting(state);
  return WINDOW_METHODS[s.window].includes(method);
}

/** Times this method has been run on this prospect this cycle. Read-only. */
export function methodUses(state: GameState, playerId: number, method: ScoutingMethod): number {
  const row = state.scouting?.season === state.season ? state.scouting.intel[playerId] : undefined;
  return row?.methods[method] ?? 0;
}

/** True when `intel.methods[method]` has hit the proposed per-prospect cap. */
export function methodAtCap(state: GameState, playerId: number, method: ScoutingMethod): boolean {
  const cap = METHOD_PER_PROSPECT[method];
  return cap != null && methodUses(state, playerId, method) >= cap;
}

/** Copy for a spent per-prospect cap. Pure — safe to call from a render. */
export function methodCapReason(method: ScoutingMethod): string | null {
  const cap = METHOD_PER_PROSPECT[method];
  if (cap == null) return null;
  if (method === "film") {
    return `Already studied this prospect (${cap} film studies per prospect in ${WINDOW_LABEL.filmFocus}).`;
  }
  if (method === "proDay") {
    return `Already attended this prospect's pro day (${cap} per prospect in ${WINDOW_LABEL.proDays}).`;
  }
  if (method === "interview") {
    return `Already interviewed this prospect (${cap} per cycle).`;
  }
  if (method === "medical") {
    return "Already on file.";
  }
  return `Already used ${METHOD_LABEL[method]} on this prospect (${cap} per cycle).`;
}

/** Film, visits, and medicals are the current class only. */
function scoutingThisClass(state: GameState, playerId: number): boolean {
  const p = state.players.find((x) => x.id === playerId);
  if (!p?.prospect) return false;
  return (p.draftClassSeason ?? state.season) === state.season;
}

// Staff workload per class, shared across all windows (including UDFA).
// Count saved reports so old saves and resumed windows cannot refill it.
export const REVIEW_LIMIT: Partial<Record<ScoutingMethod, number>> = {
  interview: 45, medical: 40, proDay: 50,
};

export function reviewsLeft(state: GameState, method: ScoutingMethod): number {
  const limit = REVIEW_LIMIT[method];
  if (limit == null) return Infinity;
  const s = state.scouting;
  if (s?.season !== state.season) return limit;
  const used = Object.values(s.intel).reduce((n, row) => n + (row.methods[method] ?? 0), 0);
  return Math.max(0, limit - used);
}

export function reportComplete(state: GameState, p: Player): boolean {
  const row = state.scouting?.season === state.season ? state.scouting.intel[p.id] : undefined;
  return (row?.effort ?? 0) >= 100 || p.scouted >= 100;
}

export function canRunScoutingMethod(
  state: GameState, method: ScoutingMethod, playerId?: number
): boolean {
  return scoutingBlockReason(state, method, playerId) === null;
}

export function scoutingBlockReason(
  state: GameState, method: ScoutingMethod, playerId?: number
): string | null {
  if (playerId != null && !scoutingThisClass(state, playerId)) {
    return "That class is not scoutable yet. Film, visits, and medicals open the year it enters the draft.";
  }
  const s = ensureScouting(state);
  if (!WINDOW_METHODS[s.window].includes(method)) {
    return `${METHOD_LABEL[method]} is not available during ${WINDOW_LABEL[s.window]}. Miss that window and the information does not exist this cycle.`;
  }
  if (method === "privateWorkout" && s.visitsRemaining <= 0) {
    return `No private visits remaining (${PRIVATE_VISIT_CAP} per season).`;
  }
  if (!reviewsLeft(state, method)) return `No ${METHOD_LABEL[method]} slots left this class.`;
  if (playerId != null && reportComplete(state, state.players.find(p => p.id === playerId)!)) {
    return "Fully scouted";
  }
  if (playerId != null && methodAtCap(state, playerId, method)) {
    return methodCapReason(method);
  }
  return null;
}

/** Read-only view for Hub/briefing. Does not write the save. */
export function calendarView(state: GameState): {
  window: ScoutingWindow;
  label: string;
  visitsRemaining: number;
  methods: ScoutingMethod[];
} {
  const s = state.scouting;
  const stored = s?.season === state.season && SCOUTING_WINDOWS.includes(s.window) ? s.window : windowFloor(state);
  const w = SCOUTING_WINDOWS[Math.min(windowIndex(windowCeiling(state)), Math.max(windowIndex(windowFloor(state)), windowIndex(stored)))];
  const visits = s?.season === state.season && typeof s.visitsRemaining === "number"
    ? s.visitsRemaining
    : PRIVATE_VISIT_CAP;
  return { window: w, label: WINDOW_LABEL[w], visitsRemaining: visits, methods: WINDOW_METHODS[w] };
}

function ovrErrSd(effort: number) { return Math.max(1.5, 10 - effort * 0.085); }
function ovrWidth(effort: number) { return Math.max(2, Math.round(12 - effort * 0.1)); }
function potErrSd(effort: number) { return Math.max(3, 12 - effort * 0.09); }
function potWidth(effort: number) { return Math.max(4, Math.round(16 - effort * 0.12)); }

export function ensureScouting(state: GameState): ScoutingState {
  if (!state.scouting || state.scouting.season !== state.season) {
    state.scouting = freshCalendar(state);
  } else {
    migrateCalendar(state, state.scouting);
    syncCalendar(state, state.scouting);
  }
  return state.scouting;
}

/**
 * The department's current belief about one prospect. A stored row is work
 * the user already paid for. Until then the grade is a shallow private read:
 * the public band, shifted by stable noise that is not the media's miss and
 * not the answer key. That is what makes an unworked board disagree with
 * consensus instead of photocopying it.
 */
// Pair like quantiles without consulting the player's true ratings.
function coherent(intel: UserIntel): UserIntel {
  const shift = Math.max(0, intel.ovrLow - intel.potLow, intel.ovrHigh - intel.potHigh);
  const potHigh = Math.min(99, intel.potHigh + shift);
  const potLow = Math.max(intel.ovrLow, potHigh - (intel.potHigh - intel.potLow));
  return potLow === intel.potLow && potHigh === intel.potHigh
    ? intel : { ...intel, potLow, potHigh };
}

export function getIntel(state: GameState, p: Player): UserIntel {
  const row = state.scouting?.season === state.season ? state.scouting.intel[p.id] : undefined;
  const intel = coherent(row ?? departmentIntel(state, p));
  return commissioner(state)
    ? { ...intel, ovrLow: p.ovr, ovrHigh: p.ovr, potLow: p.pot, potHigh: p.pot }
    : intel;
}

/**
 * The market's view of a prospect — the intel everyone starts from before a
 * club does its own work. Exported so grades can rank a user's private read
 * against the same public scale (a board grade and a consensus grade must be
 * measured in the same currency or the comparison is meaningless).
 */
export function publicIntel(state: GameState, p: Player): UserIntel {
  return coherent(defaultIntel(state, p));
}

/**
 * The public band is always centred on `consensusScore` — the same number
 * every CPU club anchors its draft read to (`cpuExpectedView`) and the
 * clock-trade shortlist sorts by. It never reads the legacy `scoutedOvr*`
 * band. That band is a separate, noisier roll (`initialScoutingPass`) that
 * `makePick` wipes, so ranking on it printed a consensus the league did not
 * draft on and re-ranked a man the moment he was picked ("#2" before, "#129"
 * after; playtest M8). A future class reads this same function, so its
 * consensus does not move when the class is promoted to the live draft.
 */
function defaultIntel(state: GameState, p: Player): UserIntel {
  const season = p.draftClassSeason ?? 0;
  const consensus = Math.round(consensusScore(state, p));
  const ovrLow = Math.max(30, consensus - 6);
  const ovrHigh = Math.min(99, consensus + 6);
  const potMid = clamp(p.pot + stableNormal(state.seed, season, 0xfa11, p.id) * 7, 35, 99);
  return {
    effort: p.scouted ?? 0,
    methods: {},
    ovrLow, ovrHigh,
    potLow: Math.max(30, Math.round(potMid) - 8),
    potHigh: Math.min(99, Math.round(potMid) + 8),
    medical: null,
    character: null,
  };
}

// Shallow-read miss on top of the public band. Design noise, same family as
// OWN_OVR_SD — not an NFL rate. Wide enough that the free 12% pass is a
// different order from the media, narrow enough that the top of the class
// stays the top of the class. Width of the band is preserved; only the
// center moves. Keyed off the user's club so it is not consensusScore's hash.
const DEPT_OVR_SD = 3.4;
const DEPT_POT_SD = 4.0;

function shiftBand(low: number, high: number, shift: number): { low: number; high: number } {
  const width = high - low;
  let mid = (low + high) / 2 + shift;
  const minMid = 30 + width / 2;
  const maxMid = 99 - width / 2;
  if (mid < minMid) mid = minMid;
  if (mid > maxMid) mid = maxMid;
  const lo = Math.round(mid - width / 2);
  const hi = lo + width;
  return {
    low: clamp(lo, 30, 99),
    high: clamp(hi, lo, 99),
  };
}

/** Public band plus the department's own shallow miss. No stored row. */
function departmentIntel(state: GameState, p: Player): UserIntel {
  const pub = defaultIntel(state, p);
  const error = factor(state, "scouting");
  const season = p.draftClassSeason ?? 0;
  const ovrShift = stableNormal(state.seed, season, state.userTeamId + 0xd0a7d, p.id) * DEPT_OVR_SD;
  const potShift = stableNormal(state.seed, season, state.userTeamId + 0xd0a7d, p.id ^ 0x51a7) * DEPT_POT_SD;
  const ovr = shiftBand(pub.ovrLow, pub.ovrHigh, ovrShift);
  const pot = shiftBand(pub.potLow, pub.potHigh, potShift);
  if (error !== 1) {
    const bound = (truth: number, value: number) => clamp(Math.round(truth + (value - truth) * error), 30, 99);
    return { ...pub, ovrLow: bound(p.ovr, ovr.low), ovrHigh: bound(p.ovr, ovr.high),
      potLow: bound(p.pot, pot.low), potHigh: bound(p.pot, pot.high) };
  }
  return {
    ...pub,
    ovrLow: ovr.low,
    ovrHigh: ovr.high,
    potLow: pot.low,
    potHigh: pot.high,
  };
}

export function boardNote(state: GameState, playerId: number): BoardNote {
  return (state.scouting?.season === state.season ? state.scouting.board[playerId] : undefined) ?? {};
}

export function setBoardNote(state: GameState, playerId: number, patch: Partial<BoardNote>): void {
  const s = ensureScouting(state);
  const cur = s.board[playerId] ?? {};
  const next = { ...cur, ...patch };
  if (!next.tier && !next.watch && !next.avoid && !next.note) delete s.board[playerId];
  else s.board[playerId] = next;
}

/** Manual assignments and the staff focus queue have separate capacity.
 * Both write the same two-look file. Camp and UDFA prep share a period. */
export const MANUAL_FILM_LIMIT = FOCUS_FILM_PER_WEEK;

function filmPeriod(state: GameState): string {
  if (state.phase === "regular" || state.phase === "playoffs") return state.phase + "-" + state.week;
  return state.phase === "preseason" ? "preseason" : "udfaPrep";
}

export function manualFilmLeft(state: GameState): number {
  const work = state.scouting?.manualFilm;
  const used = state.scouting?.season === state.season && work?.period === filmPeriod(state) ? work.used : 0;
  return Math.max(0, MANUAL_FILM_LIMIT - used);
}

export function assignStudy(state: GameState, playerId: number, method: ScoutingMethod, _legacyRng?: Rng): boolean {
  // A report belongs to this club and prospect. Reordering work, reloading
  // or waiting a week must not reroll a report or consume game randomness.
  const rng = focusChildRng(state.seed, state.season, methodUses(state, playerId, method),
    `manual:${state.userTeamId}:${playerId}:${method}`);
  const left = manualFilmLeft(state);
  if (method === "film" && !left) return false;
  if (!runScoutingMethod(state, playerId, method, rng)) return false;
  if (method === "film") ensureScouting(state).manualFilm = { period: filmPeriod(state), used: MANUAL_FILM_LIMIT - left + 1 };
  return true;
}

/**
 * Run one method on one prospect, gated by the calendar window, the
 * visit cap for a private workout, and the per-prospect method cap.
 * The intel writers are unchanged: film and workouts tighten bands,
 * medicals and interviews reveal risk grades.
 */
export function runScoutingMethod(
  state: GameState, playerId: number, method: ScoutingMethod, rng: Rng
): boolean {
  if (!canRunScoutingMethod(state, method, playerId)) return false;
  const p = state.players.find((x) => x.id === playerId);
  if (!p || !p.prospect || !p.profile) return false;
  if ((p.draftClassSeason ?? state.season) !== state.season) return false;

  const s = ensureScouting(state);
  // Seed from the department prior, not the media band, so the first study
  // moves your grade instead of snapping it back onto consensus.
  const intel = coherent(s.intel[playerId] ?? { ...departmentIntel(state, p), methods: {} });

  if (method === "privateWorkout") s.visitsRemaining = Math.max(0, s.visitsRemaining - 1);
  intel.methods[method] = (intel.methods[method] ?? 0) + 1;

  const gain = method === "privateWorkout" ? 20 : method === "film" ? 14 : method === "proDay" ? 8 : 3;
  intel.effort = clamp(intel.effort + gain, 0, 100);

  if (method === "film" || method === "proDay" || method === "privateWorkout") {
    const w = method === "privateWorkout" ? 0.65 : method === "film" ? 0.5 : 0.35;
    // Lean is zero-sum across the class. Lens scale has unit mean square.
    // q is 1 at an even budget, so the class-average sample matches the
    // one this function took before named scouts existed. Two normals,
    // same as before — the caller's stream does not grow.
    const q = scoutQuality(state, state.userTeamId);
    const adj = prospectReadAdjust(state, p);
    const ovrSample = p.ovr + adj.shift + rng.normal(0, ovrErrSd(intel.effort) * adj.scale * q);
    const ovrMid = ((intel.ovrLow + intel.ovrHigh) / 2) * (1 - w) + ovrSample * w;
    const ow = ovrWidth(intel.effort);
    intel.ovrLow = clamp(Math.round(ovrMid - ow / 2), 30, 99);
    intel.ovrHigh = clamp(Math.round(ovrMid + ow / 2), intel.ovrLow, 99);

    const potSample = p.pot + adj.shift + rng.normal(0, potErrSd(intel.effort) * adj.scale * q);
    const potMid = ((intel.potLow + intel.potHigh) / 2) * (1 - w) + potSample * w;
    const pw = potWidth(intel.effort);
    intel.potLow = clamp(Math.round(potMid - pw / 2), 30, 99);
    intel.potHigh = clamp(Math.round(potMid + pw / 2), intel.potLow, 99);
  }
  if (method === "medical") intel.medical = p.profile.medicalRisk;
  if (method === "interview") intel.character = p.profile.characterRisk;

  // Effort mirrors to the legacy field for display and sorting. The BAND
  // does not: the public baseline the whole market grades from is
  // `consensusScore` (see `defaultIntel`), and mirroring the user's private
  // band onto the shared legacy `p.scoutedOvr*` made
  // the consensus follow the user's homework around — you could never
  // disagree with a market that was copying you (found by Matt, 2026-08-01).
  s.intel[playerId] = coherent(intel);
  p.scouted = intel.effort;
  return true;
}

/** A spent class's intel and board are dead weight. Called at the rollover. */
export function pruneScouting(state: GameState): void {
  if (state.scouting && state.scouting.season < state.season) delete state.scouting;
}

/** Available names in the GM's order. Picks leave the list without disturbing the rest. */
export function personalBoard(state: GameState): number[] {
  const ids = state.scouting?.season === state.season ? state.scouting.rankedIds : undefined;
  if (!ids?.length) return [];
  const available = new Set(state.players.filter(p => p.prospect && !p.retired &&
    p.teamId === null && p.draftClassSeason === state.season).map(p => p.id));
  return ids.filter(id => available.has(id));
}

/** One-based rank, or null to take a prospect off the board. */
export function rankProspect(state: GameState, id: number, rank: number | null): void {
  if (!scoutingThisClass(state, id)) return;
  const order = personalBoard(state).filter(other => other !== id);
  if (rank !== null) order.splice(Math.max(0, rank - 1), 0, id);
  ensureScouting(state).rankedIds = order;
}

/** Ids on the focus list this cycle. Empty when the calendar is another year. */
export function focusIds(state: GameState): number[] {
  const s = state.scouting;
  if (!s || s.season !== state.season || !Array.isArray(s.focus)) return [];
  return s.focus;
}

/**
 * Pin or unpin a current-class prospect. Unpinning deletes the id only.
 * Intel, board notes, and film counts stay.
 */
export function setFocus(
  state: GameState, playerId: number, on: boolean
): "added" | "removed" | "full" | "closed" {
  const s = ensureScouting(state);
  if (!s.focus) s.focus = [];
  const at = s.focus.indexOf(playerId);
  if (!on) {
    if (at >= 0) s.focus.splice(at, 1);
    return "removed";
  }
  if (at >= 0) return "added";
  if (!scoutingThisClass(state, playerId)) return "closed";
  if (s.focus.length >= FOCUS_CAP) return "full";
  s.focus.push(playerId);
  return "added";
}

/**
 * Weekly film on a few focus names during the in-season window.
 *
 * Child streams only, same shape as `tickFutureClasses`. Each study
 * counts against the existing per-prospect film cap. A second call
 * for the same week does nothing. An empty list writes the tick and
 * no intel.
 */
export function tickFocusFilm(state: GameState, week = state.week): void {
  if (week < 1) return;
  const s = ensureScouting(state);
  if (s.window !== "filmFocus") return;
  const prev = s.focusFilm;
  if (prev && prev.season === state.season && prev.week >= week) return;
  const ids = (s.focus ?? [])
    .filter((id) => scoutingThisClass(state, id))
    .sort((a, b) => a - b);
  const order = focusPickRng(state, week).shuffle(ids);
  const lines: { playerId: number; scoutId: string }[] = [];
  for (const id of order) {
    if (lines.length >= FOCUS_FILM_PER_WEEK) break;
    if (!canRunScoutingMethod(state, "film", id)) continue;
    const rng = focusStudyRng(state, week, id);
    if (!runScoutingMethod(state, id, "film", rng)) continue;
    const p = state.players.find((x) => x.id === id);
    lines.push({ playerId: id, scoutId: p ? coveringScout(state, p).id : "" });
  }
  s.focusFilm = { season: state.season, week, lines };
  if (!lines.length) return;
  const staff = userScouts(state);
  const names = lines.map((line) => {
    const p = state.players.find((x) => x.id === line.playerId);
    const scout = staff.find((sc) => sc.id === line.scoutId);
    const who = p ? playerName(p) : "a prospect";
    const by = scout ? scout.name : "The desk";
    return `${by} watched ${who}`;
  });
  pushLog(state, {
    season: state.season,
    week,
    kind: "system",
    text: `Focus film: ${names.join("; ")}.`,
  });
}

// ---------------------------------------------------------------------------
// What a page may show — attribute bands for prospects
// ---------------------------------------------------------------------------

const ATHLETIC: AttrKey[] = ["spd", "acc", "agi", "str", "jmp", "sta"];
const MENTAL: AttrKey[] = ["awr", "dec", "dsc"];

/**
 * The band a rendered attribute panel may show for a prospect.
 *
 * Centred on truth PLUS stable noise — never on truth alone, because a band
 * centred on truth is just the true rating with decoration, which is the v1
 * bug this codebase was built to never repeat. Physical estimates improve with film and workouts independently
 * of public drill results. Technical attributes tighten with film work,
 * mental ones only really open up after an interview.
 */
export function attrBand(
  state: GameState, p: Player, key: AttrKey
): { low: number; high: number } {
  const v = p.attrs[key];
  if (!p.prospect) {
    if (knowsTrueRatings(state, p)) return { low: v, high: v };
    return veteranAttrBand(state, p, key, v);
  }

  const intel = getIntel(state, p);
  let sd: number, width: number;
  if (ATHLETIC.includes(key)) {
    const looks = Math.min(2, (intel.methods.film ?? 0) + (intel.methods.proDay ?? 0)
      + 2 * (intel.methods.privateWorkout ?? 0));
    sd = [3, 2, 1.5][looks];
    width = [6, 5, 4][looks];
  } else if (MENTAL.includes(key)) {
    const seen = (intel.methods.interview ?? 0) > 0;
    sd = seen ? 3 : 8; width = seen ? 6 : 16;
  } else {
    sd = Math.max(2, 7 - intel.effort * 0.05);
    width = Math.max(4, Math.round(14 - intel.effort * 0.1));
  }
  const center = clamp(
    v + stableNormal(state.seed, p.draftClassSeason ?? 0, 0xa77 + state.userTeamId, p.id ^ hashKey(key)) * sd,
    1, 99
  );
  return {
    low: Math.max(1, Math.round(center - width / 2)),
    high: Math.min(99, Math.round(center + width / 2)),
  };
}

function hashKey(key: AttrKey): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Fog over a free agent / other-club veteran's attributes. Tighter than a
 * prospect (there is NFL film) and still not centred on truth — a band on
 * truth is the v1 leak. Quality widens the miss; at q=1 the widths stay
 * modest. Own-roster players never enter here.
 */
function veteranAttrBand(
  state: GameState, p: Player, key: AttrKey, v: number
): { low: number; high: number } {
  const q = scoutQuality(state, state.userTeamId);
  let sd: number, width: number;
  if (ATHLETIC.includes(key)) {
    sd = 1.5 * q; width = Math.max(4, Math.round(4 * q));
  } else if (MENTAL.includes(key)) {
    sd = 4 * q; width = Math.max(6, Math.round(8 * q));
  } else {
    sd = 4.5 * q; width = Math.max(6, Math.round(8 * q));
  }
  const center = clamp(
    v + stableNormal(state.seed, state.season, 0xb07 + state.userTeamId, p.id ^ hashKey(key)) * sd,
    1, 99
  );
  return {
    low: Math.max(1, Math.round(center - width / 2)),
    high: Math.min(99, Math.round(center + width / 2)),
  };
}
