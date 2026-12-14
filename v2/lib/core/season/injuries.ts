import { factor } from "../difficulty";
import { injuryRiskMultiplier, recoveryMultiplier } from "../staff";
import { Rng, clamp } from "../rng";
import { Game, GameState, Player, Position, RiskGrade } from "../types";
import { pushLog } from "../news";

/**
 * The injury model that lives outside the game.
 *
 * `sim/game.ts` handles what happens on the field — a player goes down on a
 * particular play and does not return that day. This file handles the week: who
 * else breaks down, how long everyone is out, and what a serious one costs a
 * career. It lives in its own module because the playoffs need it too, and
 * `playoffs.ts` cannot import `engine.ts` without a cycle. That is not
 * incidental — the postseason previously ran with no injuries and no healing at
 * all, so nobody got hurt in January and nobody came back for the final.
 *
 * Three things this replaces:
 *
 *  - Rolling injuries and then healing them IN THE SAME CALL, which meant every
 *    injury was one week shorter than it claimed and the most common entry in
 *    the table (bruised ribs, one week, weight 30 of 100) cost zero games.
 *  - A flat ~1.2% chance applied to all 53 players regardless of position,
 *    workload, age, or whether the club even played that week. A punter on a
 *    bye carried the same risk as a left tackle who took 65 snaps.
 *  - Wiping every injury at the season rollover, so a week-17 knee was fine by
 *    the opener and the biggest consequence in the game had no consequence.
 */

export interface InjuryEntry {
  desc: string;
  min: number;
  max: number;
  weight: number;
}

/**
 * Non-contact and cumulative injuries — the ones that don't happen on a
 * tackle. The in-game model carries the traumatic tail; this is the soft-tissue
 * and wear side, which is why it skews short.
 */
const WEEKLY_TABLE: InjuryEntry[] = [
  { desc: "Hamstring strain", min: 1, max: 3, weight: 26 },
  { desc: "Groin strain", min: 1, max: 3, weight: 18 },
  { desc: "Back spasms", min: 1, max: 2, weight: 14 },
  { desc: "Ankle sprain", min: 1, max: 3, weight: 13 },
  { desc: "Calf strain", min: 2, max: 4, weight: 9 },
  { desc: "Shoulder soreness", min: 1, max: 2, weight: 7 },
  { desc: "Quad strain", min: 2, max: 5, weight: 5 },
  { desc: "High ankle sprain", min: 3, max: 6, weight: 4 },
  { desc: "Foot fracture", min: 5, max: 10, weight: 2.5 },
  { desc: "Achilles tear", min: 22, max: 44, weight: 0.8 },
  { desc: "Torn ACL", min: 22, max: 44, weight: 0.7 },
];

/**
 * How exposed each position is over a week of practice and play. Backs and
 * receivers pull soft tissue; the trenches grind; specialists barely feature.
 *
 * These are a per-position PROPENSITY, not the availability dial. The first
 * attempt at the S6.5 fit raised every entry here by roughly 2x, which lands
 * the starter moments but also doubles the hazard carried by a fourth
 * cornerback who takes twenty snaps a week — and a real backup does not miss
 * time in proportion to a starter. `WORKLOAD_EXP` below carries the increase
 * instead, and these sit most of the way back toward their original values.
 */
const POSITION_RISK: Record<Position, number> = {
  QB: 1.62, RB: 1.58, WR: 1.18, TE: 1.36,
  OT: 1.05, OG: 1.05, C: 0.93,
  EDGE: 1.19, DT: 1.14, LB: 1.03, CB: 1.29, S: 1.09,
  K: 0.15, P: 0.15,
};

/**
 * How sharply a week's exposure scales with how much a man actually played.
 *
 * Availability is a function of EXPOSURE first. The flat multiplier above
 * cannot express that, because it moves a starter and his backup together, and
 * the difference between the two is the whole subject: a full-time starter
 * takes sixty-odd snaps a week, a rotational reserve takes twenty, and the
 * reserve's real injury rate is not a third of the starter's — it is far less
 * than that, because most of the risk is in the volume of contact.
 *
 * The clamped snap ratio is raised to this power, so the same curve that used
 * to run 0.25 -> 1.6 across the roster now runs 0.013 -> 3.7. A starter's own
 * exposure barely moves (a 63-snap week goes 1.15 -> 1.48); a twenty-snap
 * reserve's falls by three quarters. That is where the availability increase
 * comes from, and it is why `POSITION_RISK` could be walked back.
 *
 * Two consequences worth knowing. The upper clamp (0.09/week) now binds for an
 * old, fragile player at a near-full snap load, where before it only grazed
 * him. And the non-participant floor is now INERT: 0.18 raised to this power
 * puts a healthy scratch under the lower clamp, so he sits at the model's
 * floor of 0.0008 a week whatever that constant says.
 */
const WORKLOAD_EXP = 2.8;

/**
 * Per-game (weekly) hazard multiplier from the hidden medical grade.
 *
 * Proposed defaults — Matt signs. `docs/nfl-reference.md` has no
 * injury-rate-by-medical-grade series in T/D/S/P. Brophy 2008
 * (combine orthopedic grade → career games: high 41.5 / low 34.2 /
 * fail 19.0) is career length, not a weekly hazard, and is cited in
 * §4 as context only. Applied after the existing [0.0008, 0.09]
 * clamp so a major grade still raises chance when the cap already
 * binds. Clean / missing profile is 1.
 */
export const MEDICAL_HAZARD: Record<RiskGrade, number> = {
  clean: 1,
  minor: 1.08,
  moderate: 1.20,
  major: 1.40,
};

export function medicalRiskOf(p: Player): RiskGrade {
  return p.profile?.medicalRisk ?? "clean";
}

export function medicalHazard(p: Player): number {
  return MEDICAL_HAZARD[medicalRiskOf(p)];
}

/** Child stream keyed (seed, season, week, "medical", playerId). */
export function medicalChildRng(
  seed: number, season: number, week: number, playerId: number,
): Rng {
  let h = seed >>> 0;
  h = Math.imul(h ^ season, 0x9e3779b9);
  h = Math.imul(h ^ (week + 1), 0x85ebca6b);
  const tag = "medical";
  for (let i = 0; i < tag.length; i++) h = Math.imul(h ^ tag.charCodeAt(i), 0xc2b2ae35);
  h = Math.imul(h ^ (playerId + 1), 0x85ebca6b);
  return new Rng((h >>> 0) || 0x9e3779b9);
}

/**
 * Weekly soft-tissue chance after the historical clamp, then medicalRisk.
 * `staff` is 1.0 on an even budget.
 */
export function weeklyInjuryChance(p: Player, played: number, staff: number): number {
  const workload = Math.pow(played > 0 ? clamp(played / 55, 0.25, 1.6) : 0.18, WORKLOAD_EXP);
  const durability = 1 + (70 - p.durability) / 90;
  const age = 1 + Math.max(0, p.age - 27) * 0.075;
  const base = 0.0205 * workload * POSITION_RISK[p.pos] * durability * age * staff;
  return clamp(base, 0.0008, 0.09) * medicalHazard(p);
}

/**
 * How long a week's injury keeps each position out, relative to the table.
 *
 * Incidence alone cannot describe availability. A real quarterback is hit less
 * often than anyone else on the field and is still the LEAST available starter
 * in football (nfl-reference.md S6.5: 14.1 games, 34% missing four or more) —
 * he is hurt rarely and out long, and when he does go down the backup tends to
 * keep the job. Fitting the mean games missed by raising incidence alone would
 * land the right total through the wrong mechanism: too many one-week absences
 * and too few long ones.
 *
 * So incidence and duration are fitted JOINTLY, per group, against the two
 * moments S6.5 provides — mean games missed pins the total, share available for
 * 16+ games pins the split between often-and-brief and rare-and-long.
 *
 * This scales a draw that already happened; it adds no RNG draw and does not
 * touch the stream.
 */
const POSITION_DURATION: Record<Position, number> = {
  QB: 1.78, RB: 1.6, WR: 1.8, TE: 1.2,
  OT: 1.4, OG: 1.4, C: 1.4,
  EDGE: 1.4, DT: 1.4, LB: 2.0, CB: 1.6, S: 1.6,
  K: 1.0, P: 1.0,
};

/** Injuries of at least this many weeks leave a mark on a career. */
export const SERIOUS_WEEKS = 8;

/** How much of an offseason a long-term injury gets to heal into. */
export const OFFSEASON_RECOVERY_WEEKS = 26;

/**
 * Heal one week.
 *
 * Called BEFORE the new week's injuries are rolled. That ordering is the whole
 * fix: a player hurt this week has not yet sat out a game, so decrementing him
 * in the same breath refunded a week he never missed.
 */
export function healWeek(state: GameState): void {
  for (const p of state.players) {
    if (p.injuryWeeks > 0) {
      p.injuryWeeks -= 1;
      if (p.injuryWeeks <= 0) {
        p.injuryWeeks = 0;
        p.injuryDesc = null;
      }
    }
  }
}

/** Snaps each player took in the given games, for workload weighting. */
export function snapsThisWeek(games: Game[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const g of games) {
    if (!g.boxScore) continue;
    for (const s of g.boxScore.players) {
      m.set(s.playerId, (m.get(s.playerId) ?? 0) + s.snaps);
    }
  }
  return m;
}

/**
 * Roll the week's non-contact injuries.
 *
 * Risk is workload first: a man who took 60 snaps is exposed, a healthy scratch
 * is not, and a club on its bye is not exposed at all. Age and durability then
 * modulate it — a 34-year-old hamstring is not a 24-year-old hamstring, which
 * is the only place in the game where age carries a cost that isn't a rating.
 *
 * FIRST CHECK (Wave 4.0 Packet 5): this draw used the week's parent `rng`.
 * It now lives on a per-player child stream keyed
 * `(seed, season, week, "medical", playerId)` and reads `medicalRisk`.
 * Moving it off the parent is a parent-stream change — solo packet + panel.
 * `state.rngState` is not read or written here.
 */
export function rollWeeklyInjuries(state: GameState, games: Game[]): void {
  const snaps = snapsThisWeek(games);

  for (const p of state.players) {
    if (p.teamId === null || p.retired || p.prospect || p.injuryWeeks > 0) continue;

    const played = snaps.get(p.id) ?? 0;
    // Someone who took no snaps can still pull something in practice, but the
    // exposure is a fraction of a starter's. Even staff budget is exactly 1.0.
    const staff = injuryRiskMultiplier(state.teams[p.teamId]);
    const chance = weeklyInjuryChance(p, played, staff) * factor(state, "injuries");
    const draw = medicalChildRng(state.seed, state.season, state.week, p.id);
    if (!draw.chance(chance)) continue;

    const entry = draw.weighted(WEEKLY_TABLE, (e) => e.weight);
    p.injuryWeeks = Math.max(
      1,
      Math.round(
        draw.int(entry.min, entry.max) *
        POSITION_DURATION[p.pos] *
        recoveryMultiplier(state.teams[p.teamId])
      )
    );
    p.injuryDesc = entry.desc;
    if (p.injuryWeeks >= SERIOUS_WEEKS) applyWear(p, draw);

    // Reporting everything would bury every other kind of news under a hundred
    // hamstrings a week. All of the user's, and anything serious elsewhere.
    const isUser = p.teamId === state.userTeamId;
    if (!isUser && p.injuryWeeks < 4) continue;

    pushLog(state, {
      season: state.season,
      week: state.week,
      kind: "injury",
      text: `${p.firstName} ${p.lastName} (${state.teams[p.teamId].abbr} ${p.pos}) — ${entry.desc}, out ${p.injuryWeeks} week${p.injuryWeeks === 1 ? "" : "s"}`,
    });
  }
}

/**
 * A serious injury costs a player some of his durability permanently.
 *
 * This is what turns injuries from a weekly inconvenience into a franchise
 * consideration: a player with a history breaks down again, so "he can't stay
 * on the field" becomes a real reason not to pay him.
 */
export function applyWear(p: Player, rng: Rng): void {
  p.durability = clamp(Math.round(p.durability - rng.int(2, 7)), 10, 99);
}

/**
 * Take the durability hit for anything that turned serious during these games.
 *
 * The in-game model writes `injuryWeeks` directly and cannot reach this file,
 * so the caller snapshots who was healthy before kickoff and hands it back.
 */
export function applyGameWear(
  state: GameState, healthyBefore: Set<number>, rng: Rng
): void {
  for (const p of state.players) {
    if (!healthyBefore.has(p.id)) continue;
    if (p.injuryWeeks >= SERIOUS_WEEKS) applyWear(p, rng);
  }
}

export function healthySet(state: GameState): Set<number> {
  const s = new Set<number>();
  for (const p of state.players) if (p.injuryWeeks <= 0) s.add(p.id);
  return s;
}

/**
 * Carry injuries across the offseason instead of erasing them.
 *
 * A knee in December is not fine in September. Twenty-six weeks of recovery
 * covers everything short of the worst tear, which is exactly the intent: most
 * players report healthy, and once in a while a club opens the season without
 * its best player and has to have planned for it.
 */
export function healOffseason(p: Player): void {
  p.injuryWeeks = Math.max(0, p.injuryWeeks - OFFSEASON_RECOVERY_WEEKS);
  if (p.injuryWeeks <= 0) {
    p.injuryWeeks = 0;
    p.injuryDesc = null;
  }
}
