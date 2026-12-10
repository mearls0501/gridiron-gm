import { contractApy } from "./contractApy";
import { capHit, deadMoney, teamCap } from "./select";
import { teamPool } from "./rosterIndex";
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
