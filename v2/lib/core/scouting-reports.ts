import { AttrKey, ATTR_LABEL, GameState, Player, Position, STARTERS } from "./types";
import { POSITION_VALUE, relevantAttrs } from "./ratings";
import { REPLACEMENT_OVR } from "./frontOffice";
import { QB_SUCCESSOR_CLASSES, QB_SUCCESSOR_ROUND, draftQbBar } from "./qbPlan";
import { clamp } from "./rng";
import { attrBand, consensusScore, getIntel, publicIntel } from "./scouting";
import {
  collegeRegion,
  coveringScout,
  leanWord,
  nationalScout,
  roleWord,
} from "./scoutStaff";
import { Scheme, SCHEMES, schemeFor } from "./staff";

/**
 * The judgment layer: everything the war room SAYS about a prospect.
 *
 * The philosophy (Matt, 2026-08-01): a real front office never gets a number.
 * It gets a round grade, written reports, and sources it has learned to
 * read. The numeric estimate bands still exist underneath — they feed the
 * engine and these functions — but no prospect surface renders them.
 *
 * The board rank is the department's order of its own blends. Consensus is
 * the media's order of the public blends. Both ranks weight surplus ability
 * by the square-root positional value the CPU board uses, so a kicker does
 * not sort with a quarterback of the same grade, plus a display-only
 * specialist discount so a kicker rarely grades inside two rounds.
 * Consensus also prices quarterback demand: the CPU only pays the QB premium
 * to a man who would beat its starter, so the media board scales a QB by how
 * many clubs would start him (`qbDemandFactor`). Consensus is centred on
 * `consensusScore`, the number CPU clubs anchor their draft reads to, so the
 * media board and the actual draft describe the same market. All of this is
 * display only — no CPU decision reads `consensusValue`. They share a shade
 * vocabulary and nothing else, so a shallow file can disagree without
 * anyone printing OVR.
 *
 * Everything here is DERIVED and deterministic: stable hashes only, no RNG
 * draws, no stored state, no save growth. The same save produces the same
 * grades, the same prose, the same sources, forever.
 */

// ---------------------------------------------------------------------------
// Sources — your department, generated from the franchise, stable forever
// ---------------------------------------------------------------------------

function hash32(a: number, b: number, c: number): number {
  let h = (a ^ (b * 0x9e3779b1) ^ (c * 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export interface Source {
  name: string;
  role: string;
}

/** The area scout whose region this school sits in. Stable for the franchise. */
export function sourceFor(state: GameState, p: Player): Source {
  const scout = coveringScout(state, p);
  const region = collegeRegion(p.profile?.college ?? "");
  const where = scout.role === "area" && region ? region : (scout.lensLabel || "the board");
  return {
    name: scout.name,
    role: `${roleWord(scout)} · ${leanWord(scout.lean)} on ${where}`,
  };
}

// ---------------------------------------------------------------------------
// Grades — round-and-shade, ranked against the class
// ---------------------------------------------------------------------------

export interface GradeContext {
  /**
   * Starting-QB OVR of every club, by draft class season, as the media sees
   * it when that class is graded. Built once per context.
   */
  qbIncumbents: Map<number, number[]>;
  /** Consensus rank by player id. 1 is the top of the media board. */
  market: Map<number, number>;
  /** Department rank by player id. 1 is the top of your board. */
  department: Map<number, number>;
}

/**
 * Positional score a neutral CPU desk uses, applied to a band.
 *
 * Perceived ability is the band midpoint. Headroom is priced with risk at
 * 0.5, so the risk term is zero and upside is room times 0.33. That product
 * is multiplied by the square root of positional value. Raw ability is not.
 * Club need, scheme, and whether he would start here stay on the pick.
 */
function positionWeighted(
  i: { ovrLow: number; ovrHigh: number; potLow: number; potHigh: number },
  pos: Position,
): number {
  const ovr = (i.ovrLow + i.ovrHigh) / 2;
  const room = Math.max(0, (i.potLow + i.potHigh) / 2 - ovr);
  const upside = room * (0.18 + 0.5 * 0.30);
  return Math.max(1, ovr - REPLACEMENT_OVR + upside) * Math.sqrt(POSITION_VALUE[pos]) *
    (SPECIALIST_BOARD_DISCOUNT[pos] ?? 1);
}

/**
 * Extra board discount for kickers and punters. Ranking and display only.
 *
 * The square root of POSITION_VALUE still let a high-grade specialist sort
 * into round two. Real clubs take two to four specialists a year, almost all
 * on day three, and the CPU here only drafts one into an empty room
 * (`cpuPick`). This weight puts the best specialist in a class around the
 * middle rounds and keeps them out of the top 64. CPU draft logic does not
 * read it.
 */
export const SPECIALIST_BOARD_DISCOUNT: Partial<Record<Position, number>> = { K: 0.5, P: 0.5 };

/**
 * League QB demand the media prices in. A quarterback's consensus value is
 * the full sqrt(POSITION_VALUE.QB) premium only when at least this many
 * clubs (summed as partial starts) would put him ahead of their starter.
 */
export const QB_DEMAND_TARGET = 12;

/**
 * The starting-QB OVR of every club, as the public sees it before
 * `season`'s draft. The class itself is excluded, so a QB drafted on draft
 * night does not become an incumbent that re-prices his classmates — the
 * board holds still through the draft. Same shape as the CPU's
 * `startersAt`: the best non-prospect QB, or replacement level if none.
 */
export function qbIncumbents(state: GameState, season: number): number[] {
  const best = new Map<number, Player[]>();
  for (const q of state.players) {
    if (q.pos !== "QB" || q.retired || q.prospect || q.teamId == null) continue;
    if (q.draftClassSeason === season) continue;
    const list = best.get(q.teamId) ?? [];
    list.push(q);
    best.set(q.teamId, list);
  }
  const jobs = STARTERS.QB;
  return state.teams.map((t) => {
    const group = (best.get(t.id) ?? []).sort((a, b) => b.ovr - a.ovr || a.id - b.id);
    if (group.length < jobs) return REPLACEMENT_OVR;
    // The same succession read the CPU board uses (`draftQbBar`): age and
    // contract years are public, so the media sees an open job coming too.
    const top = group.find((q) => q.contract) ?? null;
    // A club that already drafted its next QB reads its job as held, as the
    // CPU board does (`hasQbSuccessor`).
    const successor = group.some((q) => q.draftedRound != null && q.draftedRound <= QB_SUCCESSOR_ROUND
      && (q.draftClassSeason ?? -Infinity) > season - QB_SUCCESSOR_CLASSES);
    return successor ? group[jobs - 1].ovr : draftQbBar(group[jobs - 1].ovr, top);
  });
}

/**
 * Display-only quarterback demand multiplier, in [1/sqrt(3.4), 1].
 *
 * The CPU board multiplies a QB by `startsHere` — clamp((ovr − incumbent +
 * 6) / 12, 0, 1) — so a man who would not beat a club's starter is worth
 * nothing to that club. The media board sums that same shape over every
 * club, reading only public numbers (`consensusScore` against each starter,
 * the starter read as partly open by the succession test `draftQbBar`),
 * and scales the QB by demand / QB_DEMAND_TARGET. It does not count the
 * growth the CPU board credits (`QB_DRAFT_GROWTH`): that is each club's own
 * projection, and summed over 32 clubs it saturated the demand and put
 * every QB back at the full premium (playtest 3, m6). The floor is the premium
 * itself: an unwanted QB sorts like a non-premium position, never below it.
 */
export function qbDemandFactor(state: GameState, p: Player, incumbents: readonly number[]): number {
  const c = consensusScore(state, p);
  let demand = 0;
  for (const inc of incumbents) demand += clamp((c - inc + 6) / 12, 0, 1);
  return Math.max(1 / Math.sqrt(POSITION_VALUE.QB), Math.min(1, demand / QB_DEMAND_TARGET));
}

function incumbentsFor(state: GameState, p: Player, cache: Map<number, number[]>): number[] {
  const season = p.draftClassSeason ?? state.season;
  let inc = cache.get(season);
  if (!inc) {
    inc = qbIncumbents(state, season);
    cache.set(season, inc);
  }
  return inc;
}

/**
 * The public consensus value of a prospect — the number the media board is
 * ordered by. Centred on `consensusScore` (the CPU's anchor) through
 * `publicIntel`, and QBs scaled by league demand (`qbDemandFactor`). The
 * draft list, the consensus column and the future-class sheet all sort by
 * this one number. Display only: CPU picks never read it.
 *
 * Pass `incumbents` (a context's `qbIncumbents`) when valuing many players;
 * without it each QB rebuilds the league's starter list.
 */
export function consensusValue(
  state: GameState,
  p: Player,
  incumbents: Map<number, number[]> = new Map(),
): number {
  const base = positionWeighted(publicIntel(state, p), p.pos);
  if (p.pos !== "QB") return base;
  return base * qbDemandFactor(state, p, incumbentsFor(state, p, incumbents));
}

/** Consensus value for every player in `pool`, sharing one starter list per class. */
export function consensusValues(
  state: GameState,
  pool: readonly Player[],
  incumbents: Map<number, number[]> = new Map(),
): Map<number, number> {
  return new Map(pool.map((p) => [p.id, consensusValue(state, p, incumbents)]));
}

function rankMap(pool: Player[], value: (p: Player) => number): Map<number, number> {
  const order = pool.slice().sort((a, b) => value(b) - value(a) || a.id - b.id);
  const ranks = new Map<number, number>();
  for (let i = 0; i < order.length; i++) ranks.set(order[i].id, i + 1);
  return ranks;
}

/**
 * Build once per screen. Consensus ranks the public blends against each
 * other. Your board ranks the department's blends against each other.
 * Both use the CPU's positional weight; both price QB demand
 * from one starter list per class, built here and held for the context.
 * Ties break on player id so every
 * prospect has a slot to hang a judgment on — a shared shade is not a rank.
 * No draw. The parent RNG does not move.
 */
export function gradeContext(state: GameState, pool: Player[]): GradeContext {
  const qbIncumbents = new Map<number, number[]>();
  const market = consensusValues(state, pool, qbIncumbents);
  return {
    qbIncumbents,
    market: rankMap(pool, (q) => market.get(q.id) ?? 0),
    department: rankMap(pool, (q) => positionWeighted(getIntel(state, q), q.pos) *
      (q.pos === "QB" ? qbDemandFactor(state, q, incumbentsFor(state, q, qbIncumbents)) : 1)),
  };
}

function ordinal(round: number): string {
  if (round === 1) return "1st";
  if (round === 2) return "2nd";
  if (round === 3) return "3rd";
  return `${round}th`;
}

/** Shade only. The rank lives beside it so a one-slot move is visible. */
export function slotShade(slot: number): string {
  if (slot <= 5) return "Top 5";
  if (slot <= 10) return "Top 10";
  if (slot <= 224) {
    const round = Math.ceil(slot / 32);
    const idx = slot - 32 * (round - 1);
    const shade =
      round === 1
        ? idx <= 16
          ? "Early"
          : idx <= 24
            ? "Mid"
            : "Late"
        : idx <= 11
          ? "Early"
          : idx <= 22
            ? "Mid"
            : "Late";
    return `${shade} ${ordinal(round)}`;
  }
  if (slot <= 320) return "Priority UDFA";
  return "Camp invite";
}

function slotLabel(slot: number): string {
  const shade = slotShade(slot);
  if (shade === "Camp invite") return shade;
  return `#${slot} · ${shade}`;
}

export type Conviction = "low" | "medium" | "high";

export interface Grade {
  label: string;
  /** Board order. 1 is the best player on that board. */
  slot: number;
  /** Round shade without the rank — "Mid 1st", "Top 10". */
  shade: string;
  conviction: Conviction;
}

function gradeAt(slot: number, conviction: Conviction): Grade {
  return { label: slotLabel(slot), slot, shade: slotShade(slot), conviction };
}

/** What the market thinks. Public, free, sometimes wrong. */
export function consensusGrade(state: GameState, p: Player, ctx: GradeContext): Grade {
  const slot = ctx.market.get(p.id) ?? ctx.market.size + 1;
  return gradeAt(slot, "medium");
}

/**
 * Spots your board is higher than consensus. Negative means the market
 * likes him more. Zero is "in line".
 */
export function boardLean(board: Grade, market: Grade): number {
  return market.slot - board.slot;
}

/**
 * Your board's grade: assembled from your department's estimate bands.
 * Present-day ability and projection blended the way a draft board weighs
 * them; conviction is honest about how much work is behind the opinion.
 */
export function boardGrade(state: GameState, p: Player, ctx: GradeContext): Grade {
  const intel = getIntel(state, p);
  const width = intel.ovrHigh - intel.ovrLow + (intel.potHigh - intel.potLow);
  const conviction: Conviction = width <= 14 ? "high" : width <= 22 ? "medium" : "low";
  const slot = ctx.department.get(p.id) ?? ctx.department.size + 1;
  return gradeAt(slot, conviction);
}

// ---------------------------------------------------------------------------
// Trait verdicts — the attribute panel, in scout-speak
// ---------------------------------------------------------------------------

export type TraitVerdict = "elite" | "good" | "adequate" | "limited";

export interface Trait {
  key: AttrKey;
  label: string;
  verdict: TraitVerdict;
  certain: boolean;
}

export function verdictFor(mid: number): TraitVerdict {
  if (mid >= 84) return "elite";
  if (mid >= 74) return "good";
  if (mid >= 62) return "adequate";
  return "limited";
}

/**
 * A band this wide or tighter is a finished read. Wider than this, the trait
 * line prints a question mark and a scheme-fit grade refuses to pick a word.
 */
export const TRAIT_CERTAIN_WIDTH = 6;

/** Position-relevant traits as verdicts, uncertain ones flagged. */
export function prospectTraits(state: GameState, p: Player): Trait[] {
  return relevantAttrs(p.pos).map((key) => {
    const band = attrBand(state, p, key);
    const mid = (band.low + band.high) / 2;
    return {
      key,
      label: ATTR_LABEL[key],
      verdict: verdictFor(mid),
      certain: band.high - band.low <= TRAIT_CERTAIN_WIDTH,
    };
  });
}

// ---------------------------------------------------------------------------
// Scheme fit — a word for the user's identity, from band midpoints
// ---------------------------------------------------------------------------

export type SchemeFitVerdict = "strong" | "some" | "poor" | "?";

/**
 * The user's scheme fit for someone outside his own roster.
 *
 * `verdict` is the identity that governs this position. `best` is the name of
 * the best of the eight identities, "?" when every identity that names the
 * position is still on a wide band, and null when none of them do (a kicker).
 * There is no score on this object.
 */
export interface ScoutedSchemeFit {
  verdict: SchemeFitVerdict;
  /** The user's offensive or defensive identity, whichever side he plays. */
  identity: string | null;
  /**
   * Best identity name. "?" when those bands are still wide. Null when no
   * identity names the position.
   */
  best: string | null;
  /** False when the user's identity does not lean on this position. */
  applies: boolean;
}

/** Same edge the Front Office page calls "suit" / "don't". A word, not a score. */
const FIT_SUIT = 0.15;

type Band = { low: number; high: number };

function bandWide(band: Band | undefined): boolean {
  if (!band) return true;
  return band.high - band.low > TRAIT_CERTAIN_WIDTH;
}

function bandMid(band: Band): number {
  return (band.low + band.high) / 2;
}

/**
 * The same measurement as `schemeFit`, read off band midpoints.
 *
 * A 15-point edge on the emphasised attributes is a full fit. Staff code is
 * not called with a prospect's true attributes — this function never sees them.
 */
function fitFromMids(pos: Position, scheme: Scheme, mid: (key: AttrKey) => number): number {
  const keys = scheme.emphasis[pos];
  if (!keys || !keys.length) return 0;
  const rel = relevantAttrs(pos);
  if (!rel.length) return 0;
  let base = 0;
  for (const k of rel) base += mid(k);
  base /= rel.length;
  let sum = 0;
  for (const k of keys) sum += mid(k) - base;
  return clamp(sum / keys.length / 15, -1, 1);
}

function wordFor(score: number): Exclude<SchemeFitVerdict, "?"> {
  if (score >= FIT_SUIT) return "strong";
  if (score <= -FIT_SUIT) return "poor";
  return "some";
}

/**
 * Verdict for one identity from band edges. Missing or wide emphasised
 * bands are "?". A position the identity does not name is "some".
 */
export function schemeVerdictFromBands(
  pos: Position,
  scheme: Scheme | null,
  bands: Partial<Record<AttrKey, Band>>,
): SchemeFitVerdict {
  if (!scheme) return "some";
  const keys = scheme.emphasis[pos];
  if (!keys || !keys.length) return "some";
  if (keys.some((k) => bandWide(bands[k]))) return "?";
  const rel = relevantAttrs(pos);
  if (!rel.length || rel.some((k) => !bands[k]) || keys.some((k) => !bands[k])) return "?";
  return wordFor(fitFromMids(pos, scheme, (k) => bandMid(bands[k]!)));
}

/** Board order for the four words. "?" sorts after a real read. */
export function schemeFitSortRank(verdict: SchemeFitVerdict): number {
  if (verdict === "strong") return 0;
  if (verdict === "some") return 1;
  if (verdict === "poor") return 2;
  return 3;
}

/**
 * Scheme-fit grades for a prospect or another club's player.
 *
 * Every attribute that enters the grade is an `attrBand` midpoint. Own-roster
 * truth stays on `schemeFit` in the Front Office; this path does not read
 * `p.attrs`.
 */
export function scoutedSchemeFit(state: GameState, p: Player): ScoutedSchemeFit {
  const need = new Set<AttrKey>(relevantAttrs(p.pos));
  for (const s of SCHEMES) {
    for (const k of s.emphasis[p.pos] ?? []) need.add(k);
  }
  const bands: Partial<Record<AttrKey, Band>> = {};
  for (const k of need) bands[k] = attrBand(state, p, k);

  const team = state.teams[state.userTeamId];
  const scheme = team ? schemeFor(team, p.pos) : null;
  const keys = scheme?.emphasis[p.pos];
  const applies = !!keys && keys.length > 0;

  let best: string | null = null;
  let bestScore = -Infinity;
  let anyNamed = false;
  let anyCertain = false;
  for (const s of SCHEMES) {
    const emphasised = s.emphasis[p.pos];
    if (!emphasised || !emphasised.length) continue;
    anyNamed = true;
    if (emphasised.some((k) => bandWide(bands[k]))) continue;
    anyCertain = true;
    const score = fitFromMids(p.pos, s, (k) => bandMid(bands[k]!));
    if (score > bestScore) {
      bestScore = score;
      best = s.name;
    }
  }

  return {
    verdict: schemeVerdictFromBands(p.pos, scheme, bands),
    identity: scheme?.name ?? null,
    best: anyNamed && !anyCertain ? "?" : best,
    applies,
  };
}

// ---------------------------------------------------------------------------
// Reports — written pros and cons with a name attached
// ---------------------------------------------------------------------------

const STRENGTH: Partial<Record<AttrKey, string[]>> = {
  spd: ["can flat-out run — the long speed is real", "a different gear in the open field"],
  acc: ["explosive out of his stance", "wins the first two steps almost every snap"],
  agi: ["easy mover, changes direction without gearing down", "loose hips, makes the first man miss"],
  str: ["plays with heavy hands and real power", "strength shows up at the point of attack"],
  jmp: ["elite play above the rim", "wins contested balls with pure explosion"],
  sta: ["motor never quits — same player in the fourth quarter", "plays every snap like the first"],
  thp: ["arm strength to make every throw on the tree", "the deep out is effortless"],
  tha: ["ball placement is surgical", "throws receivers open with touch and timing"],
  rte: ["route craft well beyond his years", "sets up defenders like a veteran"],
  cth: ["hands catcher — plucks it away from his frame", "drops almost nothing in traffic"],
  elu: ["special in space — first tackler rarely gets him", "makes defenders look silly one-on-one"],
  car: ["ball security is a strength, not a worry", "protects the football through contact"],
  rbk: ["moves people in the run game", "finishes run blocks through the whistle"],
  pbk: ["anchor holds against power", "mirror ability against speed off the edge"],
  tkl: ["reliable, wrap-up tackler", "brings his hips — people go backward"],
  prs: ["natural pass-rush instincts and a real plan", "bends the corner and finishes"],
  cov: ["sticky in coverage, finds the ball", "route recognition lets him drive on throws early"],
  pur: ["relentless in pursuit — never out of the play", "sideline-to-sideline range"],
  kpw: ["leg strength for 55+", "kickoffs are a weapon"],
  kac: ["metronome inside 45", "ball striking is repeatable and clean"],
  awr: ["processes fast — always where the play is", "football IQ jumps off the film"],
  dec: ["decision-making is calm and mostly clean", "takes what the defense gives"],
  dsc: ["disciplined — rarely fooled, rarely flagged", "assignment-sound every week"],
};

const WEAKNESS: Partial<Record<AttrKey, string[]>> = {
  spd: ["long speed is a real limitation", "gets caught from behind"],
  acc: ["slow to accelerate — builds speed gradually", "loses the first step too often"],
  agi: ["tight-hipped; struggles to redirect", "change of direction is laborious"],
  str: ["gets overpowered at the point", "functional strength has to come along"],
  jmp: ["below-the-rim athlete", "loses jump balls he should contest"],
  sta: ["fades late in games", "conditioning shows on long drives"],
  thp: ["arm is adequate, not special — the far hash out is a strain", "velocity dips on the move"],
  tha: ["accuracy comes and goes, especially past 15 yards", "misses high when pressured"],
  rte: ["route tree is raw — mostly verticals and screens", "rounds his breaks"],
  cth: ["body-catches too much", "concentration drops in traffic"],
  elu: ["goes down on first contact", "not a creator after the catch"],
  car: ["ball security is a genuine concern", "carries it loose in traffic"],
  rbk: ["gets little movement in the run game", "loses sustain when the defender counters"],
  pbk: ["anchor gives ground against power", "feet get crossed against counters"],
  tkl: ["misses more tackles than you can live with", "ankle-biter — dives at shoelaces"],
  prs: ["rush plan is one move and hope", "stalls when the first move is stopped"],
  cov: ["loses the route at the break point", "grabby downfield — will draw flags"],
  pur: ["takes bad angles in pursuit", "effort snaps show up on film"],
  kpw: ["leg maxes out around 50", "kickoffs invite returns"],
  kac: ["misses left, misses right — no pattern", "wobbles under pressure kicks"],
  awr: ["late to diagnose — a beat behind the play", "the game hasn't slowed down for him yet"],
  dec: ["forces throws he shouldn't", "decision clock runs slow"],
  dsc: ["freelances out of assignments", "penalties follow him"],
};

export interface Report {
  source: Source;
  text: string;
}

function pick<T>(arr: T[], h: number): T {
  return arr[h % arr.length];
}

/**
 * The written file on a prospect: the area scout's film report assembled
 * from his two loudest strengths and loudest weakness (by scouted estimate,
 * so a wrong band writes a wrong report — that is the game), plus flag
 * reports for anything a method uncovered, plus a divergence note when your
 * board disagrees with the market by half a round or more. A soft trait
 * read says so — the file does not talk like a finished grade at 12%.
 */
export function prospectReports(
  state: GameState, p: Player, ctx: GradeContext
): Report[] {
  const out: Report[] = [];
  const src = sourceFor(state, p);
  const intel = getIntel(state, p);
  const h = hash32(state.seed, p.id, 0x5c07);

  const traits = relevantAttrs(p.pos).map((key) => {
    const band = attrBand(state, p, key);
    return { key, mid: (band.low + band.high) / 2, certain: band.high - band.low <= 6 };
  });
  const sorted = [...traits].sort((a, b) => b.mid - a.mid);
  const best = sorted.slice(0, 2);
  const worst = sorted[sorted.length - 1];

  const soft = !best[0].certain || (best[1] != null && !best[1].certain) || !worst.certain;
  if (p.pos === "QB") {
    // Rank distinct skills within this player's report. A relative weakness
    // on an excellent prospect need not mean he is below league average.
    const labels: Partial<Record<AttrKey, string>> = {
      tha: "ball placement", thp: "throwing velocity", awr: "coverage recognition",
      dec: "throw selection", acc: "acceleration on scrambles", spd: "open-field speed",
      agi: "direction changes", elu: "evading tackles", car: "ball security",
    };
    const positives = best.filter(t => t.mid > worst.mid).map(t => labels[t.key] ?? ATTR_LABEL[t.key]);
    out.push({ source: src, text: (soft ? "Early look, still soft. " : "") + (positives.length
      ? "The clearest strength" + (positives.length > 1 ? "s are " : " is ") + positives.join(" and ") + ". Check " + (labels[worst.key] ?? ATTR_LABEL[worst.key]) + " on the next review."
      : "No clear separation between traits yet. Review his passing and pocket movement again.") });
  } else {
    const s1 = pick(STRENGTH[best[0].key] ?? ["does his job"], h);
    const s2 = best[1] ? pick(STRENGTH[best[1].key] ?? ["contributes"], h >>> 3) : null;
    const w1 = pick(WEAKNESS[worst.key] ?? ["needs polish"], h >>> 6);
    out.push({
      source: src,
      text: soft
        ? `Early look, still soft: ${s1}${s2 ? `; ${s2}` : ""}. On the other side of the ledger: ${w1}.`
        : `${cap(s1)}${s2 ? `; ${s2}` : ""}. On the other side of the ledger: ${w1}.`,
    });
  }

  if (intel.medical) {
    out.push({
      source: { name: "Medical", role: "team physicians" },
      text:
        intel.medical === "clean"
          ? "Checked out clean. No structural concerns in the exam."
          : intel.medical === "minor"
            ? "Minor wear in the exam — nothing that changes the grade on its own."
            : intel.medical === "moderate"
              ? "The exam raised a flag — durability history is a real part of this evaluation."
              : "Failed our physical standards. Drafting him is a bet against the medical.",
    });
  }
  if (intel.character) {
    out.push({
      source: { name: "Personnel", role: "interview team" },
      text:
        intel.character === "clean"
          ? "Interviewed exceptionally. Football matters to him; teammates follow him."
          : intel.character === "minor"
            ? "A few yellow lights in the interview — coachable, but he'll need structure."
            : intel.character === "moderate"
              ? "The interview left questions about accountability and preparation habits."
              : "Multiple sources independently raised character concerns. Board decision, not a scouting one.",
    });
  }

  const board = boardGrade(state, p, ctx);
  const market = consensusGrade(state, p, ctx);
  const gap = Math.abs(board.slot - market.slot);
  if (gap >= 16) {
    const hedge = board.conviction === "low" ? "Shallow file. " : "";
    const national = nationalScout(state);
    out.push({
      source: {
        name: national.name,
        role: `${roleWord(national)} · ${leanWord(national.lean)} on ${national.lensLabel}`,
      },
      text:
        board.slot < market.slot
          ? `${hedge}We have him ${gap} spots higher than the market (#${board.slot} on our board, #${market.slot} on theirs). If the room believes the file, he's a target.`
          : `${hedge}The market has him ${gap} spots higher than we do (theirs #${market.slot}, ours #${board.slot}). Let someone else pay the consensus price.`,
    });
  }
  return out;
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
