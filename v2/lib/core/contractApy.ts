import { remainingBonusProration } from "./select";
import { Contract } from "./types";

/**
 * Average per year of what is left on a deal: the base still to be paid plus
 * the signing bonus not yet charged (void-year remainder included), over the
 * real years left. The same value-left the restructure dialog shows
 * (`contractTotals` in lib/view/contractProposal.ts).
 *
 * Never `signingBonus` raw. A restructure re-prorates the bonus by grossing
 * that field up over the years already elapsed
 * (`applyRestructure`), so the raw field counts bonus that was never paid,
 * and a restructure — which moves base into bonus and leaves the money on the
 * deal unchanged — read as a raise. Read by demands (`payRatio`),
 * compensatory picks and the ledger. No draw.
 */
export function contractApy(c: Contract | null | undefined): number {
  if (!c || c.yearsRemaining <= 0) return 0;
  const base = c.baseSalary.slice(0, c.yearsRemaining).reduce((a, b) => a + b, 0);
  return Math.round((base + remainingBonusProration(c)) / c.yearsRemaining);
}
