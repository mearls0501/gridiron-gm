"use client";

import Link from "next/link";
import { ROSTER_LIMIT } from "@/lib/core/types";
import { useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { formatMoney } from "@/lib/view/format";
import { SpendingPreview } from "./CapOutlook";
import { adoptPlannedState, planRosterRepair, type RosterRepairPlan } from "@/lib/view/rosterRepair";
import { Button } from "./ui";
import { Term } from "./Term";

/**
 * Start the Season with an illegal roster (playtest 2, 2026-12-08, N1).
 * The cutdown plan was run on a copy; this lists its cuts, signings and cap
 * effect. Apply adopts exactly that plan and starts the season in the same
 * click. "Fix it myself" changes nothing. A plan made before the franchise
 * changed cannot be applied.
 *
 * The "after" cap figure is the season-start room: the plan applied and
 * camp closed by the same code Start the Season runs (`previewSeasonStart`),
 * every contract counted (playtest 3, 2026-12-10, M1). A plan that would
 * not start the season says so, names the next step, and offers only to
 * apply the cuts and stay in camp. It never starts a season it cannot
 * finish starting.
 */
export function CutdownReview({
  plan: original, rev, onClose,
}: {
  plan: RosterRepairPlan;
  rev: number;
  onClose: () => void;
}) {
  const live = useGame(s => s.state);
  const [alternative,setAlternative] = useState<RosterRepairPlan | null>(null);
  const [unavailable,setUnavailable] = useState(false);
  const plan = alternative ?? original;
  const liveRev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const startSeason = useGame((s) => s.startSeason);
  const dialog = useRef<HTMLDialogElement>(null);
  const stale = liveRev !== rev;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  function close() {
    dialog.current?.close();
    onClose();
  }

  function applyCutsOnly() {
    close();
    apply((s) => {
      if (useGame.getState().rev !== rev) return "The franchise changed. Start the Season again to re-plan the cutdown.";
      adoptPlannedState(s, plan.state);
      return plan.toast;
    }, { cause: "cutdownplan" });
  }

  function applyAndStart() {
    close();
    void startSeason(rev,plan.state);
  }

  const hasCuts = plan.changes.length > 0;
  const blocked = !plan.compliant;
  const door = plan.seasonStart;
  const short = door ? Math.max(0,ROSTER_LIMIT - door.roster) : 0;
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="cutdown-review-title"
      data-cutdown-review
      className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-xl dialog-h overflow-y-auto space-y-4"
    >
      <h2 id="cutdown-review-title" className="font-semibold">
        {plan.trimQbs ? "Review extra QB cuts" : hasCuts ? "Review the cutdown to 53" : "The season cannot start yet"}
      </h2>
      {live?.economyVersion === 2 && <p className="text-sm">Open jobs use one-year minimum contracts. To choose a different player or offer more, visit <Link href="/free-agency" className="underline" onClick={close}>Free Agency</Link> before starting.</p>}
      {alternative && live ? <>
        <p className="text-sm text-[var(--color-warn)]">This option moves salary into future years. Total pay stays the same. Review the changes below before confirming.</p>
        <Button size="sm" onClick={() => setAlternative(null)}>Back to original plan</Button>
        <SpendingPreview before={live} state={plan.state} />
      </> : short > 0 ? (
        <p className="text-sm">You still need {short} more active {short === 1 ? "player" : "players"} for opening day. Every contract counts at kickoff.</p>
      ) : plan.trimQbs ? (
        <p className="text-sm">This optional plan releases extra quarterbacks and fills open spots. Review every move before starting the season. Cancel to keep your roster unchanged.</p>
      ) : hasCuts ? (
        <p className="text-sm">
          Your roster is not a legal 53 yet. Nothing below has happened. Apply this plan and start the season,
          or set the 53 yourself on the roster page.
        </p>
      ) : (
        <p className="text-sm">
          Your 53 is set, but camp excludes some base pay outside the top 51. When the season starts, every contract counts.
        </p>
      )}
      {hasCuts && (
        <ul className="text-sm space-y-1.5 list-disc pl-5">
          {plan.changes.map((change, i) => <li key={i}>{change}</li>)}
        </ul>
      )}
      <div className="text-sm tnum space-y-1" data-cutdown-cap>
        <p>Cap space now: {formatMoney(plan.capBefore)} (camp count includes bonuses and excess base pay outside the top 51).</p>
        <p>
          When the season starts: <span data-cutdown-cap-after className={plan.capAfter < 0 ? "text-[var(--color-bad)]" : undefined}>{formatMoney(plan.capAfter)}</span>
          {door && <> · {door.roster} active</>} (every contract, {hasCuts ? "dead money from this plan, " : "dead money, "}practice squad and IR counted).
        </p>
        {plan.capAfter > plan.capBefore && <p>After the roster moves above, the net savings exceed the extra charges by {formatMoney(plan.capAfter - plan.capBefore)}. The opening figure includes both effects.</p>}
      </div>
      {blocked && (
        <div className="text-sm text-[var(--color-warn)] space-y-1" data-cutdown-blocked>
          {live?.economyVersion === 2 && !unavailable && <Button disabled={stale} onClick={() => {
            const option = planRosterRepair(live,"cutdown",{trimQbs:original.trimQbs,restructure:true});
            if (option.compliant) {
              setAlternative(option);
              dialog.current?.scrollTo(0,0);
            } else setUnavailable(true);
          }}>Review restructure option</Button>}
          {unavailable && <p>Restructuring alone cannot clear this cutdown. Your contracts are unchanged.</p>}
          <p>{door?.block ?? "This plan does not reach a legal roster under the cap."}</p>
          <p>
            {hasCuts ? "This plan is not enough on its own. " : ""}
            {short > 0 ? <>Check position needs on <Link href="/roster" onClick={close} className="underline">Roster</Link> and
              add players in <Link href="/free-agency" onClick={close} className="underline">Free Agency</Link>.
              If you need room, review restructures in <Link href="/finances" onClick={close} className="underline">Finances</Link>.</> : <>
            Restructure a contract on <Link href="/finances" onClick={close} className="underline">Finances</Link>, or
            release more players on <Link href="/roster" onClick={close} className="underline">Roster</Link>, then press
            Start the Season again.</>}
          </p>
        </div>
      )}
      {hasCuts && (
        <p className="text-xs text-[var(--color-muted)]">
          Released players pass <Term k="waivers">waivers</Term> first. Anyone unclaimed becomes a free agent; any guaranteed
          money left on his deal stays on your cap.
        </p>
      )}
      {stale && (
        <p className="text-sm text-[var(--color-bad)]">The franchise changed. Close this and start the season again.</p>
      )}
      <div className="dialog-footer flex flex-wrap justify-end gap-2">
        <Link href="/roster" onClick={close}><Button>Fix it myself</Button></Link>
        <Button onClick={close}>Cancel</Button>
        {blocked ? (
          hasCuts && (
            <Button writes variant="primary" disabled={stale} onClick={applyCutsOnly}>
              Apply the plan, stay in camp
            </Button>
          )
        ) : (
          <Button writes variant="primary" disabled={stale} onClick={applyAndStart}>
            {alternative ? "Confirm restructures and start" : "Apply and start the season"}
          </Button>
        )}
      </div>
    </dialog>
  );
}
