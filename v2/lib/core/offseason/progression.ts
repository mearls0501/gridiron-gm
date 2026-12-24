import { postCharge, settlePending } from "../accounting";
import { Rng, clamp } from "../rng";
import { refreshOvr, relevantAttrs, POSITION_WEIGHTS } from "../ratings";
import { AttrKey, Contract, GameState, Player, Team, ROOKIE_WINDOW_SEASONS, SeasonHistory } from "../types";
export { ROOKIE_WINDOW_SEASONS } from "../types";
import { isReceivingLeaderPos, playedSnaps } from "../season/stats";
import { healOffseason } from "../season/injuries";
import { leagueStandings, stampDivisionPlaces } from "../season/standings";
import { computeRecords, bonusCharge, remainingBonusProration } from "../select";
import { REPLACEMENT_OVR } from "../frontOffice";
import {
  ceilingRecovery, declineMultiplier, developmentMultiplier, schemeDevelopmentMultiplier,
} from "../staff";
import { applySecondScenes } from "../secondScene";
import { rosterMoved } from "../rosterIndex";

/**
 * Aging, development and retirement.
 *
 * The old build had none of this wired up: nobody aged, developed or retired,
 * so rosters were frozen forever and there was no franchise arc. Here it runs
 * every offseason and moves the underlying ATTRIBUTES, not a cosmetic overall.
 */

/**
 * Growth: the share of a player's remaining room to his ceiling that he closes
 * in one offseason, by distance from his personal peak age.
 */
function growthRate(age: number, peakAge: number): number {
  const d = age - peakAge;
  if (d >= 0) return 0;
  if (d <= -6) return 0.30;
  if (d <= -4) return 0.28;
  if (d <= -2) return 0.22;
  return 0.13;
}

/**
 * Decline: OVR points lost per season, by years past peak. Accelerating.
 *
 * The old table topped out at -2.1 a year and was rounded to an integer before
 * being applied, so anything shallower than half a point vanished entirely and
 * a player one year past his peak lost literally nothing. Across a 20-season
 * run that produced a league where the average 34-year-old rated HIGHER than
 * the average 27-year-old — nobody was ever a declining asset, so there was
 * never a reason to move on from anyone.
 */
function declineRate(age: number, peakAge: number): number {
  const d = age - peakAge;
  if (d < 0) return 0;
  if (d === 0) return 0.25;
  if (d === 1) return 0.95;
  if (d === 2) return 1.70;
  if (d === 3) return 2.50;
  if (d === 4) return 3.30;
  if (d === 5) return 4.10;
  return 4.10 + (d - 5) * 1.30;
}

/**
 * How a year of change is distributed across a player's attributes.
 *
 * Ageing is not uniform. A 34-year-old corner has lost a step but knows the
 * route concept; a 23-year-old is the reverse. Weights are normalised against
 * the position's OVR weights below, so the net OVR movement still lands on the
 * intended number no matter how the position is built.
 */
const ATHLETIC = new Set<AttrKey>(["spd", "acc", "agi", "jmp", "str", "sta", "elu"]);
const MENTAL = new Set<AttrKey>(["awr", "dec", "dsc"]);

function driftWeight(k: AttrKey, declining: boolean): number {
  if (declining) return ATHLETIC.has(k) ? 1.45 : MENTAL.has(k) ? 0.30 : 1.00;
  return ATHLETIC.has(k) ? 0.90 : MENTAL.has(k) ? 1.25 : 1.10;
}

/**
 * Round a fractional change to an integer without losing the fraction.
 *
 * Attributes are integers, so `Math.round(70 - 0.4)` is 70 and a slow decline
 * never happens at all. Rounding stochastically preserves the expectation: a
 * -0.4 lands as -1 four times in ten. Uses the seeded rng, so it still replays.
 */
function stochasticRound(rng: Rng, x: number): number {
  const base = Math.floor(x);
  return base + (rng.next() < x - base ? 1 : 0);
}

export function headCoachDevelopment(team: Team): number {
  // Pre-staff saves rely on the original coach. A vacancy is neutral.
  return team.coaches ? team.coaches.hc?.development ?? 50 : team.coach.development;
}

export function developPlayer(
  state: GameState, p: Player, rng: Rng,
  development = p.teamId === null ? 50 : headCoachDevelopment(state.teams[p.teamId]),
): number {
  const before = p.ovr;
  const coachBonus = (development - 50) / 220;

  // Staff investment first: a club that has built itself around this man buys
  // back some of the gap between what he will reach and what he could have.
  // `ceiling` moves, `pot` never does — see `lib/core/staff.ts`.
  const recovered = ceilingRecovery(state, p);
  if (recovered > 0) p.ceiling = Math.min(p.pot, p.ceiling + recovered);

  // Toward what he will actually reach, not what he was projected to reach.
  const room = Math.max(0, p.ceiling - p.ovr);
  const growing = p.age < p.peakAge;

  // Playing time accelerates development for young players.
  const snapShare = clamp(playedSnaps(p, state.season) / 700, 0, 1);

  // Both are exactly 1.0 for a club on an even staff budget with nobody named,
  // so an unallocated league develops precisely as it did before.
  const staff = developmentMultiplier(state, p) * schemeDevelopmentMultiplier(state, p);

  let delta: number;
  if (growing) {
    const rate = growthRate(p.age, p.peakAge);
    const growth = room * rate * p.devSpeed * (1 + coachBonus + snapShare * 0.35) * staff;
    delta = Math.min(rng.normal(growth, 0.9), room);
  } else {
    const wear = 1 + (1 - p.durability / 100) * 0.6;
    // A well-funded training staff does not stop a man ageing, it slows it.
    const kept = p.teamId !== null ? declineMultiplier(state.teams[p.teamId]) : 1;
    const decline = -declineRate(p.age, p.peakAge) * wear * (1 - coachBonus * 0.4) * kept;
    delta = rng.normal(decline, 0.9);
  }

  // Compress only unusually large changes. Keep differences from playing
  // time, staff, durability and individual peak age, including late decline.
  if (state.settings?.difficulty) {
    if (delta > 4) delta = 4 + 3 * Math.tanh((delta - 4) / 5);
    if (delta < -3) delta = -3 - 2 * Math.tanh((-delta - 3) / 4);
  }

  // Spread the change over the attributes that define the position, weighted so
  // athleticism and technique move at different speeds, and normalised so the
  // resulting OVR change is the delta we actually intended.
  const rel = relevantAttrs(p.pos);
  const w = POSITION_WEIGHTS[p.pos];
  let wBar = 0;
  for (const k of rel) wBar += (w[k] ?? 0) * driftWeight(k, delta < 0);
  if (wBar > 0) {
    for (const k of rel) {
      const share = (delta * driftWeight(k, delta < 0)) / wBar;
      p.attrs[k] = clamp(stochasticRound(rng, p.attrs[k] + share), 15, 99);
    }
  }

  // Raw athleticism fades whether or not the position is graded on it — a
  // 35-year-old guard is slower even though nobody was ever timing him.
  if (!growing) {
    const fade = -declineRate(p.age, p.peakAge) * 0.35;
    for (const k of ["spd", "acc", "agi", "jmp"] as const) {
      if (rel.includes(k)) continue;
      p.attrs[k] = clamp(stochasticRound(rng, p.attrs[k] + fade), 15, 99);
    }
  }

  refreshOvr(p);

  // Potential is a wall, and until now it wasn't one.
  //
  // Growth is capped at `room = ceiling - ovr`, so the INTENDED delta can never
  // break the ceiling. The realised one could: the delta is spread across the
  // position's attributes, each is stochastically rounded to an integer and
  // clamped to 15..99, and the recomposed OVR lands a little either side of
  // what was asked for. Every one of those steps is correct on its own and the
  // error is unbiased, but half the time it lands high, and nothing walked it
  // back — `pot` was only reconciled at peak age, where the line
  // `p.pot = Math.max(p.ovr, ...)` silently RAISED potential to meet whatever
  // the player had already become. Potential quietly followed ability upward
  // instead of bounding it.
  //
  // Measured at ~5% of all player-seasons in a league with no staff investment
  // at all, so this predates the budget system. It matters much more now: the
  // entire argument that development spending cannot manufacture a roster of
  // late-round Pro Bowlers rests on `pot` being a hard stop.
  if (p.ovr > p.pot) {
    const overshoot = p.ovr - p.pot;
    const rel2 = relevantAttrs(p.pos);
    for (const k of rel2) p.attrs[k] = clamp(p.attrs[k] - overshoot, 15, 99);
    refreshOvr(p);
  }

  // Potential converges toward realised ability as a player ages.
  if (p.age >= p.peakAge) {
    p.pot = Math.max(p.ovr, p.pot - rng.int(0, 2));
    p.ceiling = Math.max(p.ovr, Math.min(p.ceiling, p.pot));
  }
  return p.ovr - before;
}

/** Probability a player hangs it up this offseason. */
export function retirementChance(p: Player): number {
  if (p.age < 28) return 0;
  const ageFactor = Math.pow((p.age - 27) / 10, 1.8);
  const abilityFactor = clamp((72 - p.ovr) / 40, -0.25, 1);
  const noContract = p.teamId === null ? 0.22 : 0;
  const chance = clamp(ageFactor * 0.55 + abilityFactor * 0.30 + noContract, 0, 0.97);
  // A man with signing bonus still to earn out plays on. Retiring means
  // handing it back, and the club carries what is left of it as dead money.
  // He goes when the deal is done or the club lets him go.
  return owedBonus(p) ? chance * BONUS_OWED_RETIRE_SCALE : chance;
}

/** How much less often a rostered man with bonus left on his deal retires. */
const BONUS_OWED_RETIRE_SCALE = 0.25;

function owedBonus(p: Player): boolean {
  return p.teamId !== null && !!p.contract && remainingBonusProration(p.contract) > 0;
}

export interface OffseasonReport {
  retirements: { player: Player; age: number; dead: number }[];
  risers: { player: Player; delta: number }[];
  fallers: { player: Player; delta: number }[];
  expiring: Player[];
}

/**
 * Accelerate a retirement onto the club's dead cap before the contract is
 * cleared: the remaining bonus proration, void-year remainder included, plus
 * the guaranteed base of the seasons he has not played
 * (`retirementDeadMoney`). `docs/nfl-reference.md` §4 "Retirement
 * acceleration". Matt SIGNED 2026-09-27 "retirement accelerates remaining
 * proration as dead money, per the CBA"; 2026-11-14 "charge the bonus only"
 * is superseded by Matt's 2026-12-09 decision to match the reference and
 * count the guaranteed base too.
 *
 * The amount is also remembered on the team. `clearDeadCap` at FA open wipes
 * every prior-year dollar, including this post; `reapplyRetirementDead` puts
 * the same figure back so it is the new league year's dead money.
 */
export function chargeRetirementAcceleration(state: GameState, p: Player): number {
  const teamId = p.teamId
    ?? state.waivers?.find((w) => w.playerId === p.id)?.originalTeamId
    ?? null;
  if (teamId === null) return 0;
  const dead = p.contract ? retirementDeadMoney(p.contract) : 0;
  if (dead <= 0) return 0;
  if (!state.economyVersion) postCharge(state,teamId,"dead",dead,p.id,"retirement");
  if (state.economyVersion === 2 && p.contract) {
    const team = state.teams[teamId];
    team.guaranteesPaid = (team.guaranteesPaid ?? 0) + retirementGuarantee(p.contract);
  }
  postCharge(state,teamId,"retirement",dead,p.id,"retirement");
  return dead;
}

/**
 * Dead money a retirement charges: the bonus proration not yet charged (void
 * remainder included) plus the guaranteed base of the seasons still to play.
 * Retirement runs at the recap, after the league year's games, so this
 * year's base (index 0) has been paid in full and this year's bonus
 * proration has been charged in full; neither is counted again. A playoff
 * signing's first year has not started, so its index 0 and its first
 * proration are owed. The same figure as `deadMoney` once the year rolls.
 * No draw.
 *
 * Playtest 3 (m9): this used to count the closing year's proration a second
 * time. The contract has not rolled at the recap, so "uncharged" still
 * included the season just played, and the figure re-posted on the new
 * league year was one year of bonus larger than the reference rule.
 */
export function retirementDeadMoney(c: Contract): number {
  if (c.yearsRemaining <= 0) return 0;
  const first = c.startsNextLeagueYear ? 0 : 1;
  const bonus = remainingBonusProration(c);
  const charged = first === 1 ? bonusCharge(c) : 0;
  return Math.round(Math.max(0, bonus - charged) + retirementGuarantee(c));
}

function retirementGuarantee(c: Contract): number {
  const first = c.startsNextLeagueYear ? 0 : 1;
  let guaranteed = c.guaranteedYears >= first ? c.partialGuarantee ?? 0 : 0;
  for (let i = first; i < Math.min(c.guaranteedYears, c.yearsRemaining); i++) {
    guaranteed += c.baseSalary[i] ?? 0;
  }
  return guaranteed;
}

/** Re-post this offseason's retirement acceleration after the annual wipe. */
export function reapplyRetirementDead(state: GameState): void {
  for (const t of state.teams) settlePending(state,t);
}

/**
 * Extra chance a man who could not find a club walks away.
 *
 * Nobody spends a career waiting for a call. Without this the unsigned pool
 * only ever grows — measured at 258 free agents after one season and 542 after
 * twelve, none of them ever leaving — which bloats the save and slows every
 * scan over `state.players` in the bargain.
 *
 * Scaled by how far below replacement he is and by age, so a 24-year-old who
 * just missed a roster hangs around for another camp while a 31-year-old who
 * nobody wanted is finished. Zero for anyone under contract.
 */
export function unsignedAttrition(p: Player): number {
  if (p.teamId !== null || p.retired || p.prospect) return 0;
  const old = clamp((p.age - 26) / 8, 0, 1);
  if (p.draftedRound === null) {
    const belowReplacement = clamp((REPLACEMENT_OVR + 4 - p.ovr) / 12, 0, 1);
    return clamp(0.18 + belowReplacement * 0.45 + old * 0.35, 0, 0.9);
  }
  const belowReplacement = clamp((REPLACEMENT_OVR - p.ovr) / 12, 0, 1);
  return clamp(belowReplacement * 0.45 + old * 0.50, 0, 0.9);
}

/**
 * Chance a man who sat out a whole league year never plays again, by his age
 * after the birthday this recap gives him. nflverse weekly rosters 2017–2025
 * (`docs/nfl-reference.md` §4 "Free-agent pool"): of players off every
 * roster (practice squad and reserve lists included) for a full regular
 * season, 7.3% / 5.2% / 2.6% / 1.7% were on a club the next season (ages
 * ≤25 / 26–28 / 29–31 / 32+), and 2.1% / 0.9% / 0.3% / 0.4% of the rest
 * ever came back. So 90.7% / 93.9% / 97.1% / 97.9% never did.
 */
export function satOutNeverReturns(age: number): number {
  if (age <= 25) return 0.907;
  if (age <= 28) return 0.939;
  if (age <= 31) return 0.971;
  return 0.979;
}

/**
 * True when an unsigned man spent the whole league year `season` off every
 * club: no regular-season or playoff line, and not waived during it. A camp
 * cut is waived in the offseason before the calendar rolls, so he counts as
 * sitting out the season that followed, as he would in the roster data.
 */
export function satOutSeason(p: Player, season: number): boolean {
  if (p.teamId !== null || p.retired || p.prospect) return false;
  // A drafted man inside his four-year rookie window keeps the old curve.
  // Measured on main (4 seeds × 10 seasons), half of them are signed again
  // (camp or in season) and 11.6% play again, three times the 3.9% of
  // everyone else who sat out; retiring them at the sat-out rate cut the
  // drafted roster-survival rates (`careers.survivalMae` 5.6 → 9.9).
  if (p.draftedRound != null && p.draftClassSeason != null && season - p.draftClassSeason < ROOKIE_WINDOW_SEASONS) return false;
  if ((p.waivedSeason ?? -Infinity) >= season) return false;
  if (p.stats.some((s) => s.season === season)) return false;
  if (p.postseasonUsage?.some((s) => s.season === season)) return false;
  return true;
}

/**
 * This recap's chance he retires. A man who sat out the season just played
 * goes at the real rate for that (`satOutNeverReturns`, playtest 3 m10): the
 * old curve let a camp body sit out year after year, and the pool grew to
 * about 1,150 by season six. One draw either way.
 */
export function retireChanceAtRecap(p: Player, season: number): number {
  const base = retirementChance(p) + unsignedAttrition(p);
  return satOutSeason(p, season) ? Math.max(base, satOutNeverReturns(p.age)) : base;
}

export function runProgression(
  state: GameState, rng: Rng, seasonDevelopment = state.teams.map(headCoachDevelopment),
): OffseasonReport {
  const report: OffseasonReport = { retirements: [], risers: [], fallers: [], expiring: [] };

  applySecondScenes(state);

  for (const p of state.players) {
    if (p.retired || p.prospect) continue;

    p.age += 1;
    p.yearsPro += 1;
    // Not wiped. A knee in December is not fine in September.
    healOffseason(p);

    const delta = developPlayer(state, p, rng, p.teamId === null ? 50 : seasonDevelopment[p.teamId]);
    if (delta >= 3) report.risers.push({ player: p, delta });
    if (delta <= -3) report.fallers.push({ player: p, delta });

    // Unsigned draft picks get a second camp before early attrition
    // removes them from the market. Age-based retirement still applies.
    const secondCamp = state.economyVersion===2 && p.teamId===null && p.draftedRound!=null &&
      p.draftClassSeason===state.season-1 && p.age<=25;
    if (rng.chance(secondCamp ? retirementChance(p) : retireChanceAtRecap(p, state.season))) {
      const dead = chargeRetirementAcceleration(state, p);
      p.retired = true;
      p.teamId = null;
      rosterMoved(state);
      p.contract = null;
      report.retirements.push({ player: p, age: p.age, dead });
    }
  }

  report.risers.sort((a, b) => b.delta - a.delta);
  report.fallers.sort((a, b) => a.delta - b.delta);
  report.retirements.sort((a, b) => b.player.ovr - a.player.ovr);
  return report;
}

// ---------------------------------------------------------------------------
// Awards + history
// ---------------------------------------------------------------------------

function bestBy(state: GameState, score: (p: Player) => number): number | null {
  let best: Player | null = null;
  let bestScore = -Infinity;
  for (const p of state.players) {
    if (p.prospect || p.retired) continue;
    const line = p.stats.find((s) => s.season === state.season);
    if (!line || line.games === 0) continue;
    const s = score(p);
    if (s > bestScore) { bestScore = s; best = p; }
  }
  return best ? best.id : null;
}

/**
 * The row `recordSeasonHistory` would archive. Does not stamp
 * `careerAwards` and does not push onto `state.history`. The Season
 * Review reads this for the year that is not written until Continue.
 */
export function previewSeasonHistory(state: GameState): SeasonHistory {
  const recs = computeRecords(state, state.season);
  const standings = leagueStandings(state, state.season);
  const champion = state.playoffs?.championId ?? -1;

  const sb = state.games.find(
    (g) => g.season === state.season && g.playoffRound === "SB" && g.played
  );
  const runnerUp = sb
    ? (sb.homeScore > sb.awayScore ? sb.awayId : sb.homeId)
    : -1;

  const lineOf = (p: Player) => p.stats.find((s) => s.season === state.season);

  const archivedStandings = standings.map((r) => {
    const expectedWins = state.teams[r.teamId]?.seasonExpectedWins;
    return expectedWins == null ? { ...r } : { ...r, expectedWins };
  });
  // Games are still on the save here. Rollover drops them, and with them
  // the head-to-head tiebreak, so the place has to be written down now.
  stampDivisionPlaces(state, archivedStandings, state.season);

  return {
    season: state.season,
    championId: champion,
    runnerUpId: runnerUp,
    gmTeamId: state.userTeamId,
    standings: archivedStandings,
    awards: {
      mvp: bestBy(state, (p) => {
        const l = lineOf(p);
        if (!l) return -Infinity;
        const teamWins = p.teamId !== null ? recs.get(p.teamId)!.w : 0;
        return l.passYds * 0.055 + l.passTd * 5.5 - l.passInt * 3
          + l.rushYds * 0.075 + l.rushTd * 5.5
          + l.recYds * 0.065 + l.recTd * 5 + teamWins * 2.2;
      }),
      opoy: bestBy(state, (p) => {
        const l = lineOf(p);
        if (!l || p.pos === "QB") return -Infinity;
        return l.rushYds * 0.09 + l.rushTd * 6 + l.recYds * 0.085 + l.recTd * 6;
      }),
      dpoy: bestBy(state, (p) => {
        const l = lineOf(p);
        if (!l) return -Infinity;
        return l.sacks * 9 + l.ints * 11 + l.tackles * 0.55 + l.ff * 5 + l.passDef * 1.5;
      }),
      roy: bestBy(state, (p) => {
        if (p.yearsPro !== 0) return -Infinity;
        const l = lineOf(p);
        if (!l) return -Infinity;
        return l.passYds * 0.05 + l.passTd * 5 - l.passInt * 3 + l.rushYds * 0.07
          + l.rushTd * 5 + l.recYds * 0.06 + l.recTd * 5
          + l.sacks * 8 + l.ints * 9 + l.tackles * 0.5;
      }),
    },
    leaders: {
      passYds: bestBy(state, (p) => lineOf(p)?.passYds ?? -Infinity),
      rushYds: bestBy(state, (p) => lineOf(p)?.rushYds ?? -Infinity),
      recYds: bestBy(state, (p) =>
        isReceivingLeaderPos(p.pos) ? (lineOf(p)?.recYds ?? -Infinity) : -Infinity
      ),
      sacks: bestBy(state, (p) => lineOf(p)?.sacks ?? -Infinity),
    },
  };
}

export function recordSeasonHistory(state: GameState): SeasonHistory {
  const history = previewSeasonHistory(state);
  const champion = history.championId;

  // Stamp award winners onto the players themselves for their career page.
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const stamp = (id: number | null, label: string) => {
    if (id == null) return;
    byId.get(id)?.careerAwards.push(`${state.season} ${label}`);
  };
  stamp(history.awards.mvp, "MVP");
  stamp(history.awards.opoy, "Offensive Player of the Year");
  stamp(history.awards.dpoy, "Defensive Player of the Year");
  stamp(history.awards.roy, "Rookie of the Year");
  if (champion >= 0) {
    for (const p of state.players) {
      if (p.teamId === champion && !p.prospect && !p.retired) {
        p.careerAwards.push(`${state.season} Champion`);
      }
    }
  }

  return history;
}
