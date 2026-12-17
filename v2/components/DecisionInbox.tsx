import { sentenceStart } from "@/lib/view/labels";
import { gamedayInactiveView } from "@/lib/core/inactives";
import Link from "next/link";
import { deskCopy } from "@/lib/view/deskCopy";
import type { ReactNode } from "react";
import type { ActionItem } from "@/lib/core/season/briefing";
import type { GameState } from "@/lib/core/types";
import { TRADE_DEADLINE_WEEK } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import { isOfficeExtensionEligible } from "@/lib/core/offseason/contracts";
import { tradeWindowOpen } from "@/lib/core/trades";
import {
  demandEndingsNow, demandLevers, holdoutPauseNote, reportedThisWeek, splitInbox, weeklyDemands, type WeeklyDemand,
} from "@/lib/view/weeklyAttention";
import { Card, Empty, Help, cx } from "@/components/ui";
import { SCOUTING_CALENDAR_HELP } from "@/lib/view/firstHub";
import { ContractProposalButton } from "./ContractProposalButton";
import { Term } from "@/components/Term";

/**
 * The shared decision inbox. The hub and This Week render the same
 * `buildActionItems` list (urgent first), so the two desks never disagree
 * about what needs doing. Callers own the read; this only presents it.
 *
 * Given the save, the demand section expands into one row per holdout and
 * trade request (`weeklyDemands`), replacing the summary demand items, and
 * game preparation Play Week does itself folds into a closed section.
 */
export function DecisionInbox({
  items, actions, subtitle, state, compactCalendar,
}: {
  items: ActionItem[];
  compactCalendar?: boolean;
  /** Header controls, e.g. the hub's roster Auto-fix. */
  actions?: ReactNode;
  subtitle?: ReactNode;
  /** Enables per-player demand rows. */
  state?: GameState;
}) {
  const demands = state ? weeklyDemands(state) : [];
  const returns = state ? reportedThisWeek(state) : [];
  const pauseNote = state ? holdoutPauseNote(state) : null;
  const endings = state ? demandEndingsNow(state) : [];
  const { choices, automatic, calendar } = splitInbox(items, !!state);
  const holdouts = demands.filter((d) => d.kind === "holdout");
  const fresh = demands.filter((d) => d.kind === "tradeRequest" && d.fresh);
  const ongoing = demands.filter((d) => d.kind === "tradeRequest" && !d.fresh);
  const deadlineWeek = state?.phase === "regular" && state.week === TRADE_DEADLINE_WEEK;
  const needsAction = choices.some(item => item.urgent) || demands.length > 0;
  const clear = choices.length === 0 && demands.length === 0 && automatic.length === 0 && returns.length === 0
    && endings.length === 0 && !pauseNote;

  return (
    <Card
      title={needsAction ? "Needs Your Decision" : "Week ahead"}
      subtitle={clear ? undefined : needsAction ? subtitle ?? "Handle these before you play the week." : "Optional updates and reminders"}
      actions={actions}
      padded={false}
    >
      {clear ? (
        <>
          <Empty title="Nothing needs action" hint={state?.phase.startsWith("offseason") ? "Check the calendar for optional work before advancing." : "Play the week when you’re ready."} />
          <CalendarRows compact={compactCalendar} items={calendar} weekly={state?.phase === "regular" || state?.phase === "playoffs"} />
        </>
      ) : (
        <div data-decision-inbox>
          {returns.length > 0 && (
            <div className="px-4 py-3 text-xs text-[var(--color-good)] border-b border-[var(--color-line-soft)]" data-reported>
              Reported this week: {returns.map(playerName).join(", ")}. The holdout has ended; other roster and injury restrictions still apply.{" "}
              <Link href={`/history?player=${returns[0].id}#ledger`} className="text-link">Why it ended →</Link>
            </div>
          )}
          {pauseNote && (
            <div className="px-4 py-3 text-xs border-b border-[var(--color-line-soft)]" data-holdout-pause>
              {pauseNote}
            </div>
          )}
          {endings.length > 0 && (
            <div className="px-4 py-3 text-xs text-[var(--color-good)] border-b border-[var(--color-line-soft)] space-y-1" data-demand-ended>
              {endings.map((e, i) => (
                <p key={`${e.playerId}:${i}`}>
                  Ended: {e.text}{" "}
                  <Link href={`/history?player=${e.playerId}#ledger`} className="text-link">History →</Link>
                </p>
              ))}
            </div>
          )}
          {state && holdouts.length > 0 && (
            <DemandGroup title={<><Term k="holdout">Holdouts</Term> · {holdouts.length}</>} state={state} rows={holdouts} />
          )}
          {state && fresh.length > 0 && (
            <DemandGroup title={<>New <Term k="tradeRequest">trade requests</Term> · {fresh.length}</>} state={state} rows={fresh} />
          )}
          {state && ongoing.length > 0 && (
            <details
              key={`${state.season}:${state.week}`}
              open={deadlineWeek}
              className="border-b border-[var(--color-line-soft)]"
              data-demand-group="ongoing"
            >
              <summary className="px-4 py-3 text-sm font-medium cursor-pointer">
                Ongoing trade requests · {ongoing.length}
                <span className="font-normal text-[var(--color-muted)]">
                  {deadlineWeek
                    ? " · trade deadline this week"
                    : ongoing.some((d) => d.filed === "Filing date unrecorded") ? " · includes undated filings" : " · no new filing"}
                </span>
              </summary>
              <p className="px-4 pb-2 text-xs text-[var(--color-muted)]">
                These recorded requests remain open. A request itself does not make a player inactive.
              </p>
              {ongoing.map((d) => <DemandRow key={d.player.id} state={state} demand={d} />)}
            </details>
          )}
          <ActionRows items={choices} />
          <CalendarRows compact={compactCalendar} items={calendar} weekly={state?.phase === "regular" || state?.phase === "playoffs"} />
          {automatic.length > 0 && (
            <details className="border-t border-[var(--color-line-soft)]" data-automatic-prep>
              <summary className="px-4 py-3 text-sm cursor-pointer">
                Automatic game preparation · Play Week will fill {state ? gamedayInactiveView(state, state.userTeamId).stillNeed : "remaining"} inactive slots
              </summary>
              <ActionRows items={automatic} />
              <p className="px-4 pb-3 text-xs text-[var(--color-muted)]">
                Keep your own selections or delegate remaining scratches on This Week. You can advance without filling them manually.
              </p>
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

/** Standing calendar notes (the scouting window): listed, never urgent. */
function CalendarRows({ items, weekly, compact }: { items: ActionItem[]; weekly: boolean; compact?: boolean }) {
  if (items.length === 0) return null;
  if (compact) return <div data-inbox-calendar className="px-4 py-2 text-sm">
    {items.map(a => <Link className="text-link block" key={a.label} href={a.href}>{a.label} · {a.detail.split(".")[0]} →</Link>)}
  </div>;
  return (
    <div className="border-t border-[var(--color-line-soft)]" data-inbox-calendar>
      <h3 className="px-4 pt-3 text-xs font-medium text-[var(--color-muted)]"><Term k="scoutingCalendar">Scouting calendar</Term> · optional{weekly && " · unused film studies expire when you advance"}</h3>
      <ActionRows items={items} quiet />
      <Help label="What the scouting calendar means" className="px-4 pb-3">
        {SCOUTING_CALENDAR_HELP.map((line) => <p key={line}>{line}</p>)}
      </Help>
    </div>
  );
}

function ActionRows({ items, quiet = false }: { items: ActionItem[]; quiet?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div className="divide-y divide-[var(--color-line-soft)]">
      {items.map((a) => (
        <Link
          key={`${a.category}:${a.href}:${a.label}`}
          href={a.href}
          data-category={a.category}
          className={cx("flex items-start gap-3 px-4 hover:bg-[var(--color-surface-2)] transition-colors", quiet ? "py-1" : "py-3")}
        >
          <span
            className={cx(
              "mt-1.5 w-2 h-2 rounded-full shrink-0",
              a.urgent ? "bg-[var(--color-bad)]" : quiet ? "bg-[var(--color-faint)]" : "bg-[var(--color-warn)]"
            )}
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{a.label}</span>
            <span className="block text-xs text-[var(--color-muted)]">{deskCopy(a.detail)}</span>
          </span>
          <span className="text-xs text-[var(--color-faint)] shrink-0" aria-hidden>→</span>
        </Link>
      ))}
    </div>
  );
}

function DemandGroup({ title, state, rows }: { title: ReactNode; state: GameState; rows: WeeklyDemand[] }) {
  return (
    <div className="border-b border-[var(--color-line-soft)]" data-demand-group={rows[0]?.kind}>
      <h3 className="px-4 pt-3 text-sm font-medium">{title}</h3>
      <div className="divide-y divide-[var(--color-line-soft)]">
        {rows.map((d) => <DemandRow key={d.player.id} state={state} demand={d} />)}
      </div>
    </div>
  );
}

function DemandRow({ state, demand: d }: { state: GameState; demand: WeeklyDemand }) {
  const p = d.player;
  const holdout = d.kind === "holdout";
  // Actions follow what keeps the demand open now (`openReason`), not the
  // filing reason: a role complaint is not settled by money, nor pay by a role.
  const { pay, role } = demandLevers(d);
  const extend = pay && isOfficeExtensionEligible(state, p);
  return (
    <div className="px-4 py-3 space-y-1.5 text-xs" data-demand-player={p.id} data-demand-kind={d.kind}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={cx(
            "w-2 h-2 rounded-full shrink-0",
            d.urgent ? "bg-[var(--color-bad)]" : "bg-[var(--color-warn)]"
          )}
        />
        <Link href={`/player/${p.id}`} className="text-sm font-medium text-[var(--color-info)] hover:underline">
          {playerName(p)}
        </Link>
        <span>{d.role}</span>
        <span className={d.urgent ? "text-[var(--color-bad)]" : "text-[var(--color-muted)]"}>
          {holdout ? (d.urgent ? "Holdout — Inactive" : "Holdout Demand") : "Trade Request"}
        </span>
      </div>
      <p className="text-[var(--color-muted)]">
        {d.fresh ? "Filed this week" : "Ongoing"} · {d.filed} · {sentenceStart(d.reason)}.
      </p>
      <p>{d.cost}</p>
      <p className="text-[var(--color-muted)]">{d.clock}</p>
      {holdout && d.recordedGames !== null && (
        <p className="text-[var(--color-muted)]">
          Recorded this season: {d.recordedGames} club game{d.recordedGames === 1 ? "" : "s"} with a holdout flag at kickoff.
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-2 items-center pt-1">
        {extend && <ContractProposalButton kind="offer" playerId={p.id} label="Review extension" />}
        {pay && (
          <Link href="/finances" className="text-link">
            {holdout ? "Review contract" : "Review pay"} →
          </Link>
        )}
        {role && (
          <Link href={`/depth-chart?player=${p.id}`} className="text-link">
            {holdout ? "Review cover" : "Review role"} →
          </Link>
        )}
        {tradeWindowOpen(state) && (
          <Link href={`/trades?player=${p.id}`} className="text-link">Explore trade →</Link>
        )}
        <Link href={`/history?player=${p.id}#ledger`} className="text-link">History →</Link>
      </div>
      {!holdout && d.reasonKind !== null && (
        <p className="text-[var(--color-muted)]">
          {d.reasonKind === "money"
            ? "He holds a starting role; pay closer to his market settles the request at the next evaluation."
            : d.reasonKind === "role"
              ? "His pay is not the issue; a starting role settles the request at the next evaluation."
              : "It needs both a starting role and pay closer to his market; either alone leaves it open."}
        </p>
      )}
    </div>
  );
}
