import { Attributes, AttrKey, DevelopmentReview, Position, Player } from "./types";
import { clamp } from "./rng";

/**
 * Position-specific weights. OVR is a *display* convenience derived from these;
 * the simulation reads individual attributes, never OVR. Each set sums to 1.0 —
 * asserted by a unit check in scripts/verify.ts so a typo can't silently skew a
 * whole position group.
 */
export const POSITION_WEIGHTS: Record<Position, Partial<Record<AttrKey, number>>> = {
  QB: { tha: 0.30, dec: 0.20, awr: 0.15, thp: 0.14, acc: 0.06, agi: 0.05, spd: 0.04, elu: 0.03, car: 0.03 },
  RB: { elu: 0.20, spd: 0.18, acc: 0.16, agi: 0.14, car: 0.10, str: 0.08, cth: 0.06, awr: 0.04, rbk: 0.04 },
  WR: { rte: 0.24, cth: 0.22, spd: 0.18, acc: 0.12, agi: 0.10, jmp: 0.08, awr: 0.04, elu: 0.02 },
  TE: { cth: 0.22, rte: 0.18, rbk: 0.16, str: 0.12, spd: 0.10, awr: 0.08, jmp: 0.08, agi: 0.06 },
  OT: { pbk: 0.40, rbk: 0.26, str: 0.16, agi: 0.08, awr: 0.06, dsc: 0.04 },
  OG: { rbk: 0.34, pbk: 0.32, str: 0.20, awr: 0.07, agi: 0.04, dsc: 0.03 },
  C:  { rbk: 0.28, pbk: 0.28, awr: 0.20, str: 0.16, dsc: 0.05, agi: 0.03 },
  EDGE: { prs: 0.34, spd: 0.16, str: 0.14, acc: 0.12, tkl: 0.10, pur: 0.08, awr: 0.06 },
  DT: { str: 0.28, prs: 0.24, pur: 0.16, tkl: 0.14, awr: 0.10, acc: 0.08 },
  LB: { tkl: 0.24, pur: 0.20, awr: 0.16, cov: 0.14, spd: 0.12, str: 0.08, acc: 0.06 },
  CB: { cov: 0.36, spd: 0.22, agi: 0.14, acc: 0.10, awr: 0.08, jmp: 0.06, tkl: 0.04 },
  S:  { cov: 0.26, awr: 0.20, tkl: 0.18, spd: 0.14, pur: 0.12, agi: 0.06, jmp: 0.04 },
  K:  { kac: 0.60, kpw: 0.35, dsc: 0.05 },
  P:  { kpw: 0.55, kac: 0.40, dsc: 0.05 },
};

/** Attributes that actually matter for a position — used when generating and progressing. */
export function relevantAttrs(pos: Position): AttrKey[] {
  return Object.keys(POSITION_WEIGHTS[pos]) as AttrKey[];
}

export function computeOvr(attrs: Attributes, pos: Position): number {
  const w = POSITION_WEIGHTS[pos];
  let total = 0;
  for (const k in w) {
    const key = k as AttrKey;
    // Sum whole hundredths so an exact half cannot drift below the tie.
    total += attrs[key] * Math.round(w[key]! * 100);
  }
  return clamp(Math.round(total / 100), 1, 99);
}

export function refreshOvr(p: Player): void {
  p.ovr = computeOvr(p.attrs, p.pos);
}

/**
 * Positional value multiplier — how much a point of OVR is worth at this
 * position. Drives contract value, trade value and CPU draft boards, so a 78
 * QB is not interchangeable with a 78 punter.
 */
export const POSITION_VALUE: Record<Position, number> = {
  QB: 3.4, EDGE: 1.7, OT: 1.6, WR: 1.4, CB: 1.4, DT: 1.15, S: 1.0,
  TE: 0.95, LB: 0.9, OG: 0.9, C: 0.85, RB: 0.7, K: 0.35, P: 0.3,
};

/**
 * Roster scale for specialists.
 *
 * Stored overall is a position grade. Every depth-chart starter, including
 * the only kicker and both punters, is drawn from the same band, so a
 * league-average specialist sorts with the skill players. The kick engine
 * reads `kac` / `kpw`, not this number. A 12-point drop in those attributes
 * moves field-goal probability by about 5.5 points, outside `calibrate.fgPct`
 * (86 ± 4), so the attributes stay and only the number a roster prints moves.
 * Fogged bands shift by the same amount — the center is still the belief,
 * not the stored grade.
 */
export const SPECIALIST_ROSTER_SHIFT = 12;

export function presentedOvr(pos: Position, ovr: number): number {
  if (pos !== "K" && pos !== "P") return ovr;
  return clamp(ovr - SPECIALIST_ROSTER_SHIFT, 1, 99);
}

/**
 * Headroom above 6 is compressed so a mid player cannot print 99. A 99
 * remains only when he is already a 93, which is the far tail of the
 * position grade. Mean growth is untouched: `ceiling` still reads stored `pot`.
 */
function presentedHeadroom(gap: number): number {
  if (gap <= 6) return gap;
  return 6 + Math.round((gap - 6) * 0.35);
}

export function presentedPot(pos: Position, ovr: number, pot: number): number {
  const shown = presentedOvr(pos, ovr);
  const gap = Math.max(0, pot - ovr);
  return clamp(shown + presentedHeadroom(gap), shown, 99);
}

/**
 * Growth: the share of a player's remaining room to his ceiling that he closes
 * in one offseason, by distance from his personal peak age.
 */
export function growthRate(age: number, peakAge: number): number {
  const d = age - peakAge;
  if (d >= 0) return 0;
  if (d <= -6) return 0.30;
  if (d <= -4) return 0.28;
  if (d <= -2) return 0.22;
  return 0.13;
}

/** Once at generation, after entry age is known. Running backs already
 * draw an earlier peak. Other short-window positions peak a year sooner.
 * The age increment precedes progression, so reserve a full growth event. */
export function setDevelopmentWindow(p: Player): void {
  if (p.pos === "RB" || p.pos === "WR" || p.pos === "TE" || p.pos === "CB" || p.pos === "S") {
    p.earlyGrowth = true;
    if (p.pos !== "RB") p.peakAge = Math.max(24, p.peakAge - 1);
  }
  if (p.yearsPro === 0) p.peakAge = Math.max(p.peakAge, p.age + 2);
}

/** Close more of the existing gap in fewer seasons. Forecasts and the
 * progression roll share this rate, without revealing individual talent. */
export function playerGrowthRate(p: Player, age: number): number {
  return growthRate(age, p.peakAge) * (p.earlyGrowth ? 1.5 : 1);
}

// Shared with player generation. Forecasts use the population mean, never
// an individual's hidden ceiling or development speed.
export const MEAN_REALIZATION = 0.50;
export const MAX_GENERATED_PEAK = 32;

function prePeakGrade(p: Player, realization: number, minimum = 1): number {
  const shown = presentedOvr(p.pos, p.ovr);
  if (p.retired || p.age + 1 >= p.peakAge || p.pot <= p.ovr) return shown;
  let remaining = 1;
  for (let age = p.age + 1; age < p.peakAge; age++) {
    remaining *= 1 - playerGrowthRate(p, age);
  }
  const opportunity = (p.pot - p.ovr) * (1 - remaining);
  const gain = Math.max(minimum, Math.round(opportunity * realization));
  return Math.min(shown + gain, presentedPot(p.pos, p.ovr, p.pot));
}

/** Estimate how much of today's gap is still reachable. Only completed
 * franchise seasons count. A rookie drafted after recap has not grown yet. */
export function reachableShare(p: Player, history: readonly { season: number }[]): number {
  let unspent = MEAN_REALIZATION;
  let age = p.age;
  for (let i = history.length - 1; i >= 0; i--) {
    if (p.draftClassSeason !== null && history[i].season <= p.draftClassSeason) break;
    unspent *= 1 - playerGrowthRate(p, age--);
  }
  // The unreachable share of the original gap is unchanged. As development
  // consumes the rest, it makes up a larger fraction of the remaining gap.
  return unspent / (1 - MEAN_REALIZATION + unspent);
}

/** Only use the last completed review from this club. No inference from
 * missing records, a previous club or a season before the player arrived. */
export function lastDevelopment(p: Player, history: readonly { season: number }[], review?: DevelopmentReview) {
  if (!review || review.teamId !== p.teamId || review.season !== history.at(-1)?.season ||
      (p.draftClassSeason != null && review.season <= p.draftClassSeason)) return;
  return review.players.find(row => row.playerId === p.id);
}

export function projectedPotential(p: Player, history: readonly { season: number }[] = [], review?: DevelopmentReview): number {
  const share = reachableShare(p, history);
  const seasons = p.peakAge - p.age - 1;
  // First forecasts in 56 leagues overstated specialist growth. Use the
  // measured discounts only on the displayed estimate. With one event left,
  // ordinary playing time adds about 10% for non-specialists. Round once,
  // after the expected share, so fractional growth need not add a full point.
  const scale = p.pos === "P" ? 0.8 : p.pos === "K" ? 0.95 : seasons === 1 ? 1.1 : 1;
  const baseline = prePeakGrade(p, share * (share === MEAN_REALIZATION ? scale : 1), 0);
  if (seasons < 1 || p.retired || p.pot <= p.ovr) return baseline;
  const row = lastDevelopment(p, history, review);
  if (!row || row.after !== p.ovr) return baseline;

  // Reconstruct last year's ordinary opportunity, allowing for typical
  // playing time. Never read the player's private speed or ceiling.
  const priorShare = reachableShare({ ...p, age: p.age - 1 }, history.slice(0, -1));
  const expected = Math.max(0, p.pot - row.before) * priorShare * playerGrowthRate(p, p.age) * 1.15;
  // Repeated-season trials support carrying forward about 60% of a surprise.
  // Fade near peak and bound the effect of a single unusually good/bad year.
  const surprise = Math.max(0, row.after - row.before) - expected;
  const adjustment = clamp(Math.round(0.6 * Math.min(1, seasons / 3) * surprise), -2, 3);
  return clamp(baseline + adjustment, presentedOvr(p.pos, p.ovr), presentedPot(p.pos, p.ovr, p.pot));
}

/** Staff compare the full opportunity they could unlock when choosing projects. */
export function developmentOpportunity(p: Player): number {
  return prePeakGrade(p, 1) - presentedOvr(p.pos, p.ovr);
}

/** Graded specialist attributes, shifted with the roster overall so the card still averages. */
export function presentedAttr(pos: Position, key: AttrKey, value: number): number {
  if (pos !== "K" && pos !== "P") return value;
  if (!relevantAttrs(pos).includes(key)) return value;
  return clamp(value - SPECIALIST_ROSTER_SHIFT, 1, 99);
}

export function presentedAttrBand(
  pos: Position, key: AttrKey, band: { low: number; high: number },
): { low: number; high: number } {
  const low = presentedAttr(pos, key, band.low);
  const high = presentedAttr(pos, key, band.high);
  return { low: Math.min(low, high), high: Math.max(low, high) };
}

/** Shift every integer in an OVR label (`86`, `84-88`, `?`). Non-specialists pass through. */
export function presentOvrText(pos: Position, label: string): string {
  if (pos !== "K" && pos !== "P") return label;
  return label.replace(/\d+/g, (n) => String(presentedOvr(pos, Number(n))));
}

/**
 * Compress every integer in a potential label. `anchorOvr` is the overall
 * the label is already allowed to sit next to — stored, for your own roster,
 * or the belief, for everyone else. Never the other one. A belief is a
 * fraction; the printed band is still whole numbers.
 */
export function presentPotText(pos: Position, anchorOvr: number, label: string): string {
  const anchor = Math.round(anchorOvr);
  return label.replace(/\d+/g, (n) => String(presentedPot(pos, anchor, Number(n))));
}

/** Human-readable tier for UI. */
export function ovrTier(ovr: number): { label: string; tone: string } {
  if (ovr >= 90) return { label: "Elite", tone: "elite" };
  if (ovr >= 82) return { label: "All-Star", tone: "great" };
  if (ovr >= 75) return { label: "Starter", tone: "good" };
  if (ovr >= 68) return { label: "Rotational", tone: "avg" };
  if (ovr >= 60) return { label: "Backup", tone: "weak" };
  return { label: "Depth", tone: "poor" };
}

export function playerName(p: Player): string {
  return `${p.firstName} ${p.lastName}`;
}
