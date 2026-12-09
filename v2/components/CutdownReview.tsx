"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useGame } from "@/lib/store/game";
import { formatMoney } from "@/lib/core/select";
import { adoptPlannedState, type RosterRepairPlan } from "@/lib/view/rosterRepair";
import { Button } from "./ui";
import { Term } from "./Term";

/**
 * Start the Season with an illegal roster (playtest 2, 2026-12-08, N1).
 * The cutdown plan was run on a copy; this lists its cuts, signings and cap
 * effect. Apply adopts exactly that plan and starts the season in the same
 * click. "Fix it myself" changes nothing. A plan made before the franchise
 * changed cannot be applied.
 */
export function CutdownReview({
  plan, rev, onClose,
}: {
  plan: RosterRepairPlan;
  rev: number;
  onClose: () => void;
}) {
  const liveRev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const advance = useGame((s) => s.advance);
  const dialog = useRef<HTMLDialogElement>(null);
  const stale = liveRev !== rev;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  function applyAndStart() {
    close();
    let adopted = false;
    const applied = apply((s) => {
      if (useGame.getState().rev !== rev) return "The franchise changed. Start the Season again to re-plan the cutdown.";
      adoptPlannedState(s, plan.state);
      adopted = true;
      return plan.toast;
    }, { cause: "cutdownplan" });
    if (applied && adopted) advance();
  }

  const capDelta = plan.capAfter - plan.capBefore;
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="cutdown-review-title"
      data-cutdown-review
      className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-xl dialog-h overflow-y-auto space-y-4"
    >
      <h2 id="cutdown-review-title" className="font-semibold">Review the cutdown to 53</h2>
      <p className="text-sm">
        Your roster is not a legal 53 yet. Nothing below has happened. Apply this plan and start the season,
        or set the 53 yourself on the roster page.
      </p>
      <ul className="text-sm space-y-1.5 list-disc pl-5">
        {plan.changes.map((change, i) => <li key={i}>{change}</li>)}
      </ul>
      <p className="text-sm tnum">
        After: {plan.summary}. Cap space {formatMoney(plan.capBefore)} → {formatMoney(plan.capAfter)}
        {capDelta !== 0 && ` (${capDelta > 0 ? "+" : ""}${formatMoney(capDelta)})`}.
      </p>
      {!plan.compliant && (
        <p className="text-sm text-[var(--color-warn)]">
          This plan does not reach a legal roster under the cap. Fix the rest on /roster or /finances.
        </p>
      )}
      <p className="text-xs text-[var(--color-muted)]">
        Released players pass <Term k="waivers">waivers</Term> first; unclaimed ones may land on your <Term k="practiceSquad">practice squad</Term>.
      </p>
      {stale && (
        <p className="text-sm text-[var(--color-bad)]">The franchise changed. Close this and start the season again.</p>
      )}
      <div className="dialog-footer flex flex-wrap justify-end gap-2">
        <Link href="/roster" onClick={close}><Button>Fix it myself</Button></Link>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={stale} onClick={applyAndStart}>
          Apply and start the season
        </Button>
      </div>
    </dialog>
  );
}
