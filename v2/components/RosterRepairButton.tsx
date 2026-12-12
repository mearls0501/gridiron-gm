"use client";

import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  adoptPlannedState, planRosterRepair, type RosterRepairMode, type RosterRepairPlan,
} from "@/lib/view/rosterRepair";
import { Button } from "./ui";

/**
 * Auto-fill / Auto-fix with a review step. The click plans the repair on a
 * copy; nothing changes until the user applies it. A plan made before the
 * franchise changed cannot be applied.
 */
export function RosterRepairButton({
  mode, label, title, variant = "default", size = "sm",
}: {
  mode: RosterRepairMode;
  label: string;
  title?: string;
  variant?: "default" | "primary";
  size?: "sm" | "md";
}) {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const setError = useGame((s) => s.setError);
  const [proposal, setProposal] = useState<{ plan: RosterRepairPlan; rev: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (proposal && !dialog.current?.open) dialog.current?.showModal();
  }, [proposal]);

  if (!state) return null;
  const stale = proposal !== null && proposal.rev !== rev;

  function open() {
    if (!state) return;
    try {
      setProposal({ plan: planRosterRepair(state, mode), rev });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not plan a roster repair.");
    }
  }

  function close() {
    dialog.current?.close();
    setProposal(null);
  }

  return (
    <>
      <Button writes size={size} variant={variant} onClick={open} title={title}>
        {label}
      </Button>
      {proposal && (
        <dialog
          ref={dialog}
          onCancel={() => setProposal(null)}
          aria-labelledby="roster-repair-title"
          className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-xl dialog-h overflow-y-auto space-y-4"
        >
          <h2 id="roster-repair-title" className="font-semibold">Review roster repair</h2>
          <p className="text-sm">After: {proposal.plan.summary}</p>
          <p className="text-xs text-[var(--color-muted)]">
            Pending waiver claims are not counted as additions. Positions you ordered by hand keep their depth-chart order.
          </p>
          {proposal.plan.changes.length > 0 ? (
            <ul className="text-sm space-y-1.5 list-disc pl-5">
              {proposal.plan.changes.map((change, i) => <li key={i}>{change}</li>)}
            </ul>
          ) : (
            <p className="text-sm" data-repair-noop>
              {proposal.plan.compliant
                ? `No player or contract moves needed. ${proposal.plan.toast}.`
                : `No move that fits was found. ${proposal.plan.toast}`}
            </p>
          )}
          {stale && (
            <p className="text-sm text-[var(--color-bad)]">The franchise changed. Cancel and plan the repair again.</p>
          )}
          <div className="dialog-footer flex justify-end gap-2">
            <Button onClick={close}>Cancel</Button>
            <Button writes
              variant="primary"
              disabled={stale || proposal.plan.changes.length === 0}
              onClick={() => {
                const planned = proposal;
                close();
                apply((s) => {
                  if (useGame.getState().rev !== planned.rev) return "The franchise changed. Plan the repair again.";
                  adoptPlannedState(s, planned.plan.state);
                  return planned.plan.toast;
                }, { cause: planned.plan.mode === "fix" ? "autofix" : "autofill" });
              }}
            >
              Apply
            </Button>
          </div>
        </dialog>
      )}
    </>
  );
}
