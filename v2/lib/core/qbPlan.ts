import { contractApy } from "./contractApy";
import { capHit, deadMoney, teamCap } from "./select";
import { teamPool } from "./rosterIndex";
import { REPLACEMENT_OVR } from "./frontOffice";
import { GameState, Player } from "./types";

/**
 * What a CPU club will pay a quarterback, read from the job he would have
 * (playtest 3, M2).
 *
 * Every CPU route priced a quarterback on his own overall alone, and the
 * need test counted bodies (`POSITION_TARGET.QB` is 3), so a club with a
 * paid starter still "needed" a QB and paid the next one starter money as a
 * backup. By 2038 three clubs paid two QBs $75–119M each.
 *
 * Both numbers are `docs/nfl-reference.md` §2.7d (Over The Cap contracts via
 * nflverse, 2015–2025, 352 club-seasons):
 *
 * - The second-highest-paid QB on a club earns a median 1.0% of the cap in
 *   APY; 95% earn under **3.9%**; the most in eleven seasons was 7.4%.
 * - No club in those eleven seasons carried two QBs at 8% or more of the
 *   cap, and two at 5% or more happened 3 times in 352 club-seasons.
 *
 * So a QB who will not start is paid at most 3.9% of the cap, and a QB
 * paid above that is on a starter's contract.
 */
export const BACKUP_QB_APY_SHARE = 0.039;

/**
 * How much better a newcomer must be to take the job outright. The same
 * margin `upgradeRoster` asks for (`UPGRADE_MARGIN`); a game dial, not a
 * league rate.
 */
export const QB_CLEAR_UPGRADE = 4;

/**
 * An incumbent this old can be succeeded by any better man. 33 is where
 * `suggestedYears` already drops a player to one-year deals.
 */
export const QB_SUCCESSION_AGE = 33;

/**
 * Draft read of a quarterback (playtest 3, m6), shared by the CPU board
 * (`cpuBoardValue`) and the media consensus (`qbDemandFactor`) so the two
 * describe the same market.
 *
 * - QB_SUCCESSION_OPEN: share of the way from the incumbent to replacement
 *   level a club reads its job when the succession test above applies (old,
 *   or in his last year): the job opens inside a rookie's four-year deal.
 * - QB_DRAFT_GROWTH: share of a prospect's believed room counted as growth
 *   inside his rookie deal; a quarterback is drafted to take the job then,
 *   not on draft night.
 *
 * Game dials, not league rates: fitted so CPU drafts land on the real QB
 * slots in `docs/nfl-reference.md` §2.6b (12 seeds × 12 seasons there).
 */
export const QB_SUCCESSION_OPEN = 0.25;
export const QB_DRAFT_GROWTH = 0.5;

/**
 * How many recent classes a drafted quarterback counts as the club's
 * successor, and the latest round that counts. A club that already has one
 * reads its job as its starter's again and credits no growth to another QB
 * prospect: need tapers once the successor is in place (playtest 3 round 2).
 */
export const QB_SUCCESSOR_CLASSES = 3;
export const QB_SUCCESSOR_ROUND = 3;

/** The club already drafted its next quarterback: rounds 1–3, this class or the two before. No draw. */
export function hasQbSuccessor(state: GameState, teamId: number, exceptId = -1): boolean {
  for (const q of teamPool(state, teamId)) {
    if (q.teamId !== teamId || q.pos !== "QB" || q.id === exceptId || q.retired || q.prospect) continue;
    if (q.draftedRound == null || q.draftedRound > QB_SUCCESSOR_ROUND) continue;
    if ((q.draftClassSeason ?? -Infinity) > state.season - QB_SUCCESSOR_CLASSES) return true;
  }
  return false;
}

/** The rating a quarterback prospect is weighed against at a club whose best QB is `inc` (rated `ovr`). No draw. */
export function draftQbBar(ovr: number, inc: Pick<Player, "age" | "contract"> | null): number {
  if (inc?.contract && (inc.age >= QB_SUCCESSION_AGE || inc.contract.yearsRemaining <= 1)) {
    return ovr - QB_SUCCESSION_OPEN * Math.max(0, ovr - REPLACEMENT_OVR);
  }
  return ovr;
}

export interface QbPlan {
  /** The job the club sees for him. */
  role: "starter" | "backup";
  /** Most APY the club will pay him. Infinity for a starter. */
  ceiling: number;
  /**
   * A paid incumbent the club releases when he signs: it moves on rather
   * than pay two starters.
   */
  moveOn: Player | null;
}

/** The club's best quarterback other than `exceptId`, on true overall (own men are known). */
export function incumbentQb(state: GameState, teamId: number, exceptId: number): Player | null {
  let best: Player | null = null;
  for (const q of teamPool(state, teamId)) {
    if (q.teamId !== teamId || q.pos !== "QB" || q.id === exceptId) continue;
    if (q.retired || q.prospect || !q.contract) continue;
    if (!best || q.ovr > best.ovr || (q.ovr === best.ovr && q.id < best.id)) best = q;
  }
  return best;
}

/** The club's highest-APY quarterback other than `exceptId`. */
function highestPaidQb(state: GameState, teamId: number, exceptId: number): Player | null {
  let best: Player | null = null;
  let bestApy = -1;
  for (const q of teamPool(state, teamId)) {
    if (q.teamId !== teamId || q.pos !== "QB" || q.id === exceptId) continue;
    if (q.retired || q.prospect || !q.contract) continue;
    const apy = contractApy(q.contract);
    if (apy > bestApy || (apy === bestApy && best && q.id < best.id)) { best = q; bestApy = apy; }
  }
  return best;
}

/** Paid above any real backup: a starter's contract. */
export function onStarterQbContract(state: GameState, q: Player): boolean {
  if (q.teamId === null) return false;
  return contractApy(q.contract) > BACKUP_QB_APY_SHARE * teamCap(state, q.teamId).cap;
}

/**
 * The plan for quarterback `p` (rated `ovr` by this club) at `teamId`.
 *
 * - No other QB, or he clearly beats the incumbent, or the incumbent is old
 *   or in his last year and he is better: he is the starter.
 *   - If the club's highest-paid other QB is on a starter's contract it
 *     moves on from him (`moveOn`), but only when the release saves at least
 *     as much as it leaves in dead money. One who costs more to cut stays
 *     the starter, and `p` is a backup.
 * - Otherwise he is a backup, paid at most {@link BACKUP_QB_APY_SHARE}.
 *
 * Non-QBs are always "starter" with no ceiling. No draw.
 */
export function cpuQbPlan(state: GameState, teamId: number, p: Player, ovr: number): QbPlan {
  const free: QbPlan = { role: "starter", ceiling: Infinity, moveOn: null };
  if (p.pos !== "QB") return free;
  const inc = incumbentQb(state, teamId, p.id);
  if (!inc || !inc.contract) return free;
  const clearly = ovr >= inc.ovr + QB_CLEAR_UPGRADE;
  const succession = ovr > inc.ovr && (inc.age >= QB_SUCCESSION_AGE || inc.contract.yearsRemaining <= 1);
  if (clearly || succession) {
    // The paid man is usually the incumbent, but not always (a benched
    // veteran behind a rookie-deal starter).
    const paid = highestPaidQb(state, teamId, p.id);
    if (!paid || !onStarterQbContract(state, paid)) return free;
    // Only a release that saves at least what it leaves behind: the same
    // "saves more than he leaves" line the cap cover sorts releases by.
    const dead = deadMoney(paid.contract);
    if (capHit(paid.contract) - dead >= dead) return { ...free, moveOn: paid };
  }
  const cap = teamCap(state, teamId).cap;
  return { role: "backup", ceiling: Math.round(cap * BACKUP_QB_APY_SHARE), moveOn: null };
}
