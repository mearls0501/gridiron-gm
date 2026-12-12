import { prorationYearsUncharged, remainingBonusProration } from "./select";
import { Contract } from "./types";

/**
 * A contract's APY: the average per year as signed (`Contract.apy`), the
 * figure Over The Cap prints. Read by demands (`payRatio`), compensatory
 * picks, the QB plan, waiver claims, trades and the ledger. No draw.
 *
 * It is fixed at signing. A restructure moves base into bonus, void years
 * spread the bonus thinner, and a trade or cut leaves the bonus behind; none
 * of them changes what the deal was worth a year (#310). The old reading,
 * the value left on the deal over the real years left, charged the whole
 * void-year remainder to the last real year: a 22% deal with four void years
 * read 28% of the cap in its final season, and demands, comp picks and the
 * ledger took that as a raise (playtest 3, m8). `docs/nfl-reference.md` §4
 * "Per-year cap charge and APY".
 *
 * A deal written before the field existed (or hand-built in a test) falls
 * back to `estimateSigningApy`. The mutators stamp the field before they
 * change the deal (`stampApy`), so the reading cannot move afterwards.
 */
export function contractApy(c: Contract | null | undefined): number {
  if (!c || c.yearsRemaining <= 0) return 0;
  if (typeof c.apy === "number" && Number.isFinite(c.apy)) return c.apy;
  return estimateSigningApy(c);
}

/**
 * Best estimate of the signing APY of a deal that does not carry one: the
 * base still to be paid plus the bonus still to charge in the real years,
 * over the real years left, with any void-year remainder spread over the
 * whole real term instead of the years that happen to be left. On a deal
 * with no void years this is the #310 value left (restructures included).
 * Used by save migration 4→5 and as the fallback above. No draw.
 */
export function estimateSigningApy(c: Contract): number {
  if (c.yearsRemaining <= 0) return 0;
  const left = c.yearsRemaining;
  const base = c.baseSalary.slice(0, left).reduce((a, b) => a + b, 0);
  const uncharged = remainingBonusProration(c);
  const unchargedYears = prorationYearsUncharged(c);
  const perYear = unchargedYears > 0 ? uncharged / unchargedYears : 0;
  // Bonus that lands in the real years left, and the remainder that only a
  // void year (or its acceleration) will ever charge.
  const inReal = perYear * Math.min(unchargedYears, left);
  const voidRemainder = Math.max(0, uncharged - inReal);
  const term = Math.max(left, c.years);
  return Math.round((base + inReal) / left + voidRemainder / term);
}

/** Fix the APY on a deal before it is changed. Idempotent. */
export function stampApy<C extends Contract>(c: C): C {
  if (typeof c.apy !== "number" || !Number.isFinite(c.apy)) c.apy = estimateSigningApy(c);
  return c;
}
