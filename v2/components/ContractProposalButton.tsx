"use client";
import { useEffect, useRef, useState } from "react";
import { GameState, Player } from "@/lib/core/types";
import { useGame } from "@/lib/store/game";
import { officeExtensionTerms, extensionAskingApy, tagExtensionTerms } from "@/lib/core/offseason/contracts";
import { formatMoney } from "@/lib/core/select";
import { applyContractProposal, contractProposal, ContractProposalKind } from "@/lib/view/contractProposal";
import { ContractFinancials } from "./ContractFinancials";
import { Button } from "./ui";
export function ContractProposalButton({ state, rev, player, kind = "extension", meetAsk = false, label, disabled, title }: { state: GameState; rev: number; player: Player; kind?: ContractProposalKind; meetAsk?: boolean; label: string; disabled?: boolean; title?: string }) {
  const busy = useGame((s) => s.busy || s.simming);
  const [draft, setDraft] = useState<{ rev: number; apy: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (draft && !dialog.current?.open) dialog.current?.showModal(); }, [draft]);
  const apy = draft ? Math.round(Number(draft.apy) * 1e6) : 0;
  const preview = draft ? contractProposal(state, player, kind, apy) : null;
  const stale = draft?.rev !== rev;
  const name = `${player.firstName} ${player.lastName}`;
  const action = kind === "restructure" ? "restructure" : kind === "void" ? "void years" : "extension";
  return <><Button size="sm" disabled={disabled || busy} title={title} onClick={() => {
    const terms = kind === "tag-extension" ? tagExtensionTerms(state, state.userTeamId, player) : officeExtensionTerms(state, state.userTeamId, player);
    const value = meetAsk ? extensionAskingApy(state, state.userTeamId, player) : terms.apy;
    setDraft({ rev, apy: String(value / 1e6) });
  }}>{label}</Button>
    {draft && preview && <dialog ref={dialog} aria-label={`Review contract for ${name}`} onCancel={() => setDraft(null)} className="m-auto w-[min(900px,calc(100vw-2rem))] max-h-[85vh] overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-left whitespace-normal p-4 backdrop:bg-black/70">
      <h2 className="font-semibold">Review {action} · {name}</h2>
      {kind === "extension" || kind === "tag-extension" ? <div className="space-y-3 my-3 text-sm">
        <p>Replaces the current deal immediately. Term: {preview.terms.years} years. Term and guarantees follow the current extension rules; they are not independently negotiable.</p>
        {kind === "extension" ? <div className="flex flex-wrap items-center gap-2"><label>APY ($M) <input aria-label="Proposal APY in millions" type="number" min="0" step="0.01" className="w-32 rounded border border-[var(--color-line)] bg-[var(--color-surface-2)] p-2" value={draft.apy} onChange={(e) => setDraft({ ...draft, apy: e.target.value })} /></label><Button size="sm" onClick={() => setDraft({ ...draft, apy: String(preview.asking / 1e6) })}>Use asking price</Button><span>Asking: {formatMoney(preview.asking)}/year</span></div> : <p>Tag extension: {formatMoney(preview.terms.apy)}/year · fixed July 15 proposal.</p>}
        {preview.contract && <p>{formatMoney(preview.contract.signingBonus + preview.contract.baseSalary.reduce((a, b) => a + b, 0))} total contract cash · {formatMoney(preview.contract.signingBonus)} signing bonus.</p>}
        <p>Keeping the existing deal preserves its scheduled charges. Extending commits the replacement term now; the guarantee and release costs below show the exit risk.</p>
      </div> : <p className="text-sm my-3">{kind === "restructure" ? "Converts current base salary to bonus. Current cap relief moves charges into later years and can raise release costs." : "Adds accounting years without additional playing seasons. Current relief leaves bonus to accelerate when the playing term expires."}</p>}
      {preview.contract && <><p className="my-3 text-sm">Club cap space now: {formatMoney(preview.spaceBefore)} → {formatMoney(preview.spaceAfter)}</p><ContractFinancials current={player.contract} proposed={preview.contract} season={state.season} /></>}
      {preview.reason && <p role="status" className="text-sm text-[var(--color-warn)] my-3">{preview.reason}</p>}
      {stale && <p role="status" className="text-sm text-[var(--color-warn)] my-3">The franchise changed. Cancel and reopen to review current terms.</p>}
      <div className="flex flex-wrap gap-2 mt-4"><Button onClick={() => setDraft(null)}>Cancel</Button><Button variant="primary" disabled={stale || !preview.ok || busy} onClick={() => {
        useGame.getState().apply((s) => {
          if (useGame.getState().rev !== draft.rev) return "The franchise changed. Reopen the proposal.";
          const result = applyContractProposal(s, player.id, kind, kind === "tag-extension" ? preview.terms.apy : apy);
          return result.ok ? `${name}: ${action} confirmed${kind === "extension" || kind === "tag-extension" ? ` — ${preview.terms.years}yr / ${formatMoney(kind === "tag-extension" ? preview.terms.apy : apy)} per year` : ""}` : result.reason;
        }); setDraft(null);
      }}>Confirm {action}</Button></div>
    </dialog>}
  </>;
}
