"use client";

import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { planRosterRepair } from "@/lib/view/rosterRepair";
import { Button } from "./ui";

export function RosterRepairButton({ label = "Auto-fill roster" }: { label?: string }) {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const [proposal, setProposal] = useState<{ plan: ReturnType<typeof planRosterRepair>; rev: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (proposal && !dialog.current?.open) dialog.current?.showModal();
  }, [proposal]);
  if (!state) return null;
  return <>
    <Button size="sm" onClick={() => setProposal({ plan: planRosterRepair(state), rev })}>
      {label}
    </Button>
    {proposal && <dialog ref={dialog} onCancel={() => setProposal(null)} aria-labelledby="roster-repair-title" className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-xl max-h-[85vh] overflow-y-auto space-y-4">
        <h2 id="roster-repair-title" className="font-semibold">Review roster repair</h2>
        <p className="text-sm">{proposal.plan.summary}</p>
        <p className="text-xs text-[var(--color-muted)]">Pending waiver claims are not guaranteed additions. Manual depth-chart order is preserved. Review your depth chart after applying.</p>
        {proposal.plan.changes.length ? <ul className="text-sm space-y-2 list-disc pl-5">
          {proposal.plan.changes.map((change, i) => <li key={i}>{change}</li>)}
        </ul> : <p className="text-sm">No player or contract moves needed.</p>}
        {proposal.rev !== rev && <p className="text-sm text-[var(--color-bad)]">The franchise changed. Cancel and generate a fresh proposal.</p>}
        <div className="flex gap-2">
          <Button onClick={() => setProposal(null)}>Cancel</Button>
          <Button variant="primary" disabled={proposal.rev !== rev} onClick={() => {
            apply((s) => {
              if (useGame.getState().rev !== proposal.rev) return "The franchise changed. Generate a fresh proposal.";
              Object.assign(s, proposal.plan.state);
              return `Roster repair applied: ${proposal.plan.summary}. Review your depth chart.`;
            });
            setProposal(null);
          }}>Apply roster repair</Button>
        </div>
    </dialog>}
  </>;
}
