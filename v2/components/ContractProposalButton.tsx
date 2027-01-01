"use client";

import { renewalDecision } from "@/lib/view/renewalBudget";
import { SpendingPreview } from "@/components/CapOutlook";
import { useEffect, useId, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { adoptPlannedState } from "@/lib/view/rosterRepair";
import {
  CONTRACT_PROPOSAL_ACTION,
  pendingMessage,
  guaranteeChange,
  remainingDeal,
  extensionComparison,
  newlyGuaranteedBalance,
  planContractProposal,
  restructureReleaseNote,
  restructureSummary,
  type ContractProposalKind,
  type ContractProposalPlan,
} from "@/lib/view/contractProposal";
import { extensionLeverage, securityTerms, counterApy, extensionResponse, officeDeal, keepsExistingDeal, extensionAskingApy, officeExtensionTerms } from "@/lib/core/offseason/contracts";
import { MAX_CONTRACT_SHARE } from "@/lib/core/types";
import { screenCapHit } from "@/lib/view/resignStep";
import { deadMoney } from "@/lib/core/select";
import { formatMoney } from "@/lib/view/format";
import { ContractFinancials } from "./ContractFinancials";
import { ReviewIdentity } from "./ReviewIdentity";
import { TagReview } from "./TagReview";
import { Button } from "./ui";

const EXPLAIN: Record<ContractProposalKind, string> = {
  security: "Keep the club rate by guaranteeing more base salary than his counter. Check the release costs below.",
  counter: "His counter uses the club’s salary structure at a higher annual price.",
  offer: "Club price with escalating salaries. Unpaid guarantees and remaining bonus charges follow you if you release him.",
  "meet-asking": "Flat salary at his asking price. No new signing bonus. Guaranteed salary still counts if you release him.",
  restructure: "Converts base salary into signing bonus for the league year shown. Room now comes from charges moved into later years.",
  void: "Converts unpaid base into a new bonus over up to five years. Earlier bonus charges stay fixed. When playing years end, the remaining charge becomes dead money.",
  tag: "Uses this year's one exclusive franchise tag. He will play next season on a 1-year tender instead of entering free agency.",
  "tag-extension": "Replaces the 1-year tag tender with the July 15 multi-year deal shown here.",
};

/**
 * One contract action with a review step. The click runs the real writer on
 * a copy; the dialog shows that result, and Confirm adopts it. A plan made
 * before the franchise changed cannot be confirmed.
 */
export function ContractProposalButton({
  kind: initialKind, playerId, label, title, disabled, variant = "default",
}: {
  kind: ContractProposalKind;
  playerId: number;
  label: string;
  title?: string;
  disabled?: boolean;
  variant?: "default" | "primary" | "ghost";
}) {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const busy = useGame((s) => s.busy || s.simming);
  const apply = useGame((s) => s.apply);
  const setError = useGame((s) => s.setError);
  const [proposal, setProposal] = useState<{ plan: ContractProposalPlan; rev: number; counter?: ContractProposalPlan } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (proposal && !dialog.current?.open) dialog.current?.showModal();
  }, [proposal]);

  if (!state) return null;
  const stale = proposal !== null && proposal.rev !== rev;

  function open(choice: ContractProposalKind) {
    if (!state) return;
    try {
      const plan = planContractProposal(state, choice, playerId);
      const player = state.players.find(p=>p.id === playerId);
      const counter = choice === "offer" && !plan.ok && player &&
        extensionResponse(state,state.userTeamId,player) === "counter"
        ? planContractProposal(state,"counter",playerId) : undefined;
      setProposal({ plan, counter, rev });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not prepare that proposal.");
    }
  }

  function close() {
    dialog.current?.close();
    setProposal(null);
  }

  const kind = proposal?.plan.kind ?? initialKind;
  const action = CONTRACT_PROPOSAL_ACTION[kind];
  const previewCounter = proposal?.counter?.ok && !stale;
  const subject = proposal ? state.players.find((p) => p.id === proposal.plan.playerId) ?? null : null;
  const offerState = previewCounter ? proposal?.counter?.state : proposal?.plan.state;
  const decision = !stale && state?.phase === "offseason-tag" && state.economyVersion === 2 &&
    proposal && offerState && ["offer","counter","meet-asking","security","tag"].includes(kind)
    ? renewalDecision(state,offerState,proposal.plan.playerId) : null;
  const budget = decision?.budget;
  const defer = decision && !decision.recommend;
  const existingRisk = proposal?.plan.ok && proposal.plan.before && proposal.plan.after && subject &&
    keepsExistingDeal(state,subject) && ["offer","counter","security","meet-asking"].includes(kind) && !stale
    ? newlyGuaranteedBalance(state,proposal.plan.before,proposal.plan.after) : 0;
  return (
    <>
      <Button writes size="sm" variant={variant} disabled={disabled || busy} title={title} onClick={() => open(initialKind)}>
        {label}
      </Button>
      {proposal && (
        <dialog
          ref={dialog}
          onCancel={() => setProposal(null)}
          aria-labelledby={titleId}
          className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-2xl dialog-h contract-review text-left whitespace-normal"
        >
          <div className="space-y-4 overflow-y-auto min-h-0 px-5 py-4">
          <h2 id={titleId} className="font-semibold">Review {previewCounter ? "counteroffer" : action.toLowerCase()} · {proposal.plan.name}</h2>
          {subject && <ReviewIdentity state={state} player={subject} />}
          {budget && decision && <section className="space-y-1 rounded-lg border border-[var(--color-line)] p-3 text-sm tnum" data-renewal-budget>
            <h3 className="font-semibold">{previewCounter ? "If you accept the counter" : "After this deal"}</h3>
            <p className={defer ? "font-semibold text-[var(--color-warn)]" : "font-semibold"} data-renewal-decision>
              {decision.reason === "reserve" ? "Wait · This deal cuts into your in-season reserve." :
               decision.reason === "future" ? `Wait · The deal adds to a projected shortfall in ${decision.risk?.season}.` :
               decision.reason === "depth" ? "Wait · A starter is already under contract and this is a costly depth deal." :
               "Fits the roster budget"}
            </p>
            <p>Kickoff room without this deal {formatMoney(decision.prior.kickoff)} · With it {formatMoney(budget.kickoff)}</p>
            <p>{budget.signed} active under contract · {budget.picks} draft picks ({formatMoney(budget.bill)}) · {budget.open} remaining spots at minimum pay ({formatMoney(budget.fill)})</p>

            <p>In-season reserve (5%) · {formatMoney(budget.cushion)}</p>
            {budget.remaining < 0 ? <p role="status" className="text-[var(--color-warn)] font-semibold">
              {budget.kickoff < 0 ? `You’ll need to free about ${formatMoney(-budget.kickoff)} to finish the roster.` :
                `This leaves you ${formatMoney(-budget.remaining)} below the reserve.`} You can still proceed.
            </p> : <p>Left after reserve · <b>{formatMoney(budget.remaining)}</b></p>}
            <p className="text-xs text-[var(--color-muted)]">Assumes every pick makes the roster and other expiring players leave.</p>
          </section>}
          {proposal.plan.ok && proposal.plan.state && !stale && <SpendingPreview before={state} state={proposal.plan.state} />}
          <p className="text-sm text-[var(--color-muted)]">
            {subject && keepsExistingDeal(state,subject) && ["offer","counter","security","meet-asking"].includes(kind)
              ? <>{state.phase === "offseason-recap"
                ? "The year just played counts in the remaining term. New pay begins in " + (state.season + subject.contract!.yearsRemaining) + "."
                : "The existing " + subject.contract!.yearsRemaining + "-year balance stays in place."} Existing guarantees stay in place. New guarantees cover unpaid base salaries in order, starting with the earliest unprotected season.</>
              : kind === "tag-extension" && state.settings?.difficulty
                ? "The entire tag salary remains guaranteed this year. New pay begins next season."
                : EXPLAIN[kind]}
            {kind === "restructure" && proposal.plan.ok && (
              <>
                {" "}{restructureSummary(proposal.plan.before, proposal.plan.after)}
                {" "}{restructureReleaseNote(proposal.plan.before, proposal.plan.after, state)}
              </>
            )}
          </p>
          {subject && (kind === "offer" || kind === "security" || kind === "counter" || kind === "meet-asking") && (() => {
            const { years, apy } = officeExtensionTerms(state, state.userTeamId, subject);
            const ask = Math.max(apy, extensionAskingApy(state, state.userTeamId, subject));
            const counter = counterApy(state, state.userTeamId, subject);
            const secured = securityTerms(state, state.userTeamId, subject);
            const hasCounter = extensionResponse(state, state.userTeamId, subject) === "counter" && counter > apy;
            const counterDeal = hasCounter ? officeDeal(state,subject,years,counter,false) : null;
            const offers = [officeDeal(state,subject,years,apy,false), officeDeal(state,subject,years,ask,true)];
            const existing = keepsExistingDeal(state,subject) ? subject.contract!.yearsRemaining : 0;
            const details = (c: typeof offers[number]) => {
              const elapsed = existing + 1;
              const guaranteed = c.baseSalary.slice(existing, c.guaranteedYears).reduce((sum,v) => sum + v, 0)
                + (existing ? 0 : c.signingBonus) + (c.guaranteedYears >= existing ? c.partialGuarantee ?? 0 : 0);
              const {total,change} = guaranteeChange(state, subject.contract, c);
              const exit = deadMoney({ ...c, yearsRemaining: c.yearsRemaining - elapsed, weeksBefore: 0,
                partialGuarantee: c.guaranteedYears >= elapsed ? c.partialGuarantee : undefined,
                baseSalary: c.baseSalary.slice(elapsed), guaranteedYears: Math.max(0, c.guaranteedYears - elapsed) });
              return {total, change, guaranteed, exit};
            };
            const counterDetails = counterDeal && details(counterDeal);
            const current = remainingDeal(state,subject.contract);
            const comparison = keepsExistingDeal(state,subject) && subject.contract && years > 0
              ? extensionComparison(state,subject.contract,offers[0],offers[1]) : null;
            return (<>
              {comparison && <div className="rounded-lg border border-[var(--color-line)] p-3 text-sm space-y-1">
                {current && current.yearsRemaining > 0 && <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3 tabular-nums">
                  <div><dt className="text-xs text-[var(--color-muted)]">Current cap hit</dt>
                    <dd className="font-semibold">{formatMoney(screenCapHit(state,subject))}</dd></div>
                  <div><dt className="text-xs text-[var(--color-muted)]">Value left per year</dt>
                    <dd className="font-semibold">{formatMoney(current.totalCash / current.yearsRemaining)}</dd></div>
                  <div><dt className="text-xs text-[var(--color-muted)]">Ask per added year</dt>
                    <dd className="font-semibold">{formatMoney(ask)}</dd></div>
                </dl>}
                {state.economyVersion === 2 && <p className="text-xs text-[var(--color-muted)]">
                  <b>Negotiating leverage</b> · {extensionLeverage(state,state.userTeamId,subject).factors}
                </p>}
                <p>New pay starts in <b>{comparison.firstYear}</b>. The annual asking price equals {(100 * comparison.askShare).toFixed(1)}% of that year’s projected base cap.
                  {comparison.atLimit && <> The ask reached the game limit of {Math.round(100 * MAX_CONTRACT_SHARE)}% of the current base cap.</>}</p>
                {comparison.extraRisk > 0 && <p className="font-semibold text-[var(--color-warning)]">
                  Guarantee risk · Compared with meeting the ask, the club offer {comparison.savings > 0 ? <>saves {formatMoney(comparison.savings)} over the added term</> : "costs the same"} but guarantees {formatMoney(comparison.extraRisk)} more. Unpaid guarantees still count if you release him.
                </p>}
              </div>}
              {hasCounter && <button type="button" className="w-full rounded-lg border p-3 text-sm text-left" aria-pressed={kind === "counter"}
                disabled={busy || stale} onClick={() => open("counter")}>
                <b>{kind === "counter" ? "Counteroffer selected ✓" : "Review counteroffer"}</b> · {formatMoney(counter)} / yr · {years} {years === 1 ? "year" : "years"} · club structure
                {counterDeal && counterDetails && <>
                  <span className="block font-semibold">
                    {formatMoney(counter * years)} total · Guaranteed left · {formatMoney(counterDetails.total)}
                  </span>
                  {existing > 0 && <span className="block">
                    {formatMoney(newlyGuaranteedBalance(state,subject.contract!,counterDeal))} newly guaranteed on existing years · {formatMoney(counterDetails.guaranteed)} guaranteed in added years
                  </span>}
                  <span className="block">Cut after {existing ? "first added year" : "year 1"} · {formatMoney(counterDetails.exit)} dead</span>
                </>}
              </button>}
              {secured && <button type="button" className="w-full rounded-lg border p-3 text-sm text-left" aria-pressed={kind === "security"}
                disabled={busy || stale} onClick={() => open("security")}>
                <b>{kind === "security" ? "Guarantee offer selected ✓" : "Trade salary for guarantees"}</b> · {formatMoney(apy)} / yr · {secured.guaranteedYears} of {secured.yearsRemaining} base years guaranteed
              </button>}
              <div className="deal-choice">
                {[false, true].map((flat) => {
                  const price = flat ? ask : apy;
                  const c = offers[flat ? 1 : 0];
                  const {total, change, guaranteed, exit} = details(c);
                  const chosen = proposal.plan.ok && kind === (flat ? "meet-asking" : "offer");
                  const choice = flat ? "meet-asking" : "offer";
                  return <button key={choice} type="button" aria-pressed={chosen}
                    disabled={stale || busy || (!flat && hasCounter)} onClick={() => { if (!chosen) open(choice); }}>
                    <b>{flat ? "Meet asking" : "Club offer"}{chosen ? " ✓" : ""}</b>
                    <strong>{formatMoney(price)} / yr</strong>
                    <span>{years} {keepsExistingDeal(state,subject) ? "added" : ""} {years === 1 ? "year" : "years"} · {formatMoney(price * years)} total</span>
                    <span className="font-semibold">Guaranteed left · {formatMoney(total)} ({change < 0 ? "−" : "+"}{formatMoney(Math.abs(change))})</span>
                    {existing > 0 && <>
                      <span>{formatMoney(newlyGuaranteedBalance(state, subject.contract!, c))} newly guaranteed on existing years</span>
                      <span>{formatMoney(guaranteed)} guaranteed in added years</span>
                    </>}
                    <span>Cut after {existing ? "first added year" : "year 1"} · {formatMoney(exit)} dead</span>
                    {!flat && hasCounter && <span>Declined by player</span>}
                  </button>;
                })}
              </div>
              {state.settings?.difficulty && !state.settings.difficulty.commissioner && proposal.plan.ok &&
                <p className="text-xs">New extensions cannot be traded until {state.phase.startsWith("offseason") ? "the season opens" : "the next game week"}.</p>}
            </>);
          })()}
          {proposal.plan.ok ? (
            <>
              <p className="text-sm">{pendingMessage(proposal.plan.message)}.</p>
              {proposal.plan.tag ? (
                <TagReview
                  tag={proposal.plan.tag}
                  roomBefore={proposal.plan.roomBefore}
                  roomAfter={proposal.plan.roomAfter}
                />
              ) : (
                <ContractFinancials counter={kind === "counter"}
                  state={state}
                  before={proposal.plan.before}
                  after={proposal.plan.after}
                  roomBefore={proposal.plan.roomBefore}
                  roomAfter={proposal.plan.roomAfter}
                />
              )}
              {proposal.plan.rookieWarning && (
                <p role="status" className="text-sm text-[var(--color-warning)]" data-rookie-bill-warning>
                  {proposal.plan.rookieWarning}
                </p>
              )}
            </>
          ) : (
            <>
              <p role="status" className="text-sm text-[var(--color-bad)]">{proposal.plan.message}</p>
              {proposal.counter?.ok && !stale && <>
                <h3 className="text-sm font-semibold">Counteroffer preview · The table shows the player’s terms</h3>
                <ContractFinancials counter state={state} before={proposal.counter.before} after={proposal.counter.after}
                  roomBefore={proposal.counter.roomBefore} roomAfter={proposal.counter.roomAfter} />
              </>}
            </>
          )}
          {stale && (
            <p role="status" className="text-sm text-[var(--color-bad)]">The franchise changed. Cancel and review again.</p>
          )}
          </div>
          <div className="dialog-footer flex flex-wrap items-center justify-end gap-2">
            {existingRisk > 0 && <p role="status" className="mr-auto text-xs text-[var(--color-warning)]">
              {formatMoney(existingRisk)} newly guaranteed on the existing deal
            </p>}
            <Button onClick={close}>{defer ? "Wait on this deal" : "Cancel"}</Button>
            <Button writes
              variant="primary"
              disabled={stale || busy || !proposal.plan.ok}
              onClick={() => {
                const planned = proposal;
                close();
                apply((s) => {
                  if (useGame.getState().rev !== planned.rev) return "The franchise changed. Review the proposal again.";
                  if (!planned.plan.ok || !planned.plan.state) return planned.plan.message;
                  adoptPlannedState(s, planned.plan.state);
                  return planned.plan.message;
                });
              }}
            >
              {previewCounter ? "Select the counteroffer above" : defer ? "Proceed anyway · " + action.toLowerCase() : "Confirm " + action.toLowerCase()}
            </Button>
          </div>
        </dialog>
      )}
    </>
  );
}
