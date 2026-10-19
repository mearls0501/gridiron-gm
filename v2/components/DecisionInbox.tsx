"use client";
import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { buildActionItems, type ActionItem } from "@/lib/core/season/briefing";
import { Card, Empty, cx } from "@/components/ui";
import { weeklyDemands, reportedThisWeek, type WeeklyDemand } from "@/lib/view/weeklyAttention";
import { playerName } from "@/lib/core/ratings";
import { isOfficeExtensionEligible } from "@/lib/core/offseason/contracts";
import { tradeWindowOpen } from "@/lib/core/trades";
import { TRADE_DEADLINE_WEEK } from "@/lib/core/types";
import { ContractProposalButton } from "./ContractProposalButton";
import { useGame } from "@/lib/store/game";

function DemandRow({ state, demand: d }: { state: GameState; demand: WeeklyDemand }) {
  const p = d.player;
  const rev = useGame(s => s.rev);
  return <div className="px-4 py-3 space-y-2 text-xs border-b border-[var(--color-line-soft)]" data-demand-player={p.id}>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Link href={`/player/${p.id}`} className="text-sm font-medium text-[var(--color-accent)]">{playerName(p)}</Link>
      <span>{d.role}</span><span className={d.urgent ? "text-[var(--color-bad)]" : "text-[var(--color-muted)]"}>{d.kind === "holdout" ? d.urgent ? "holdout — inactive" : "holdout demand" : "trade request"}</span>
    </div>
    <p className="text-[var(--color-muted)]">{d.fresh ? "Filed this week" : "Ongoing"} · {d.filed} · {d.reason}.</p>
    <p>{d.cost}</p><p className="text-[var(--color-muted)]">{d.clock}</p>
    {d.kind === "holdout" && d.recordedGames !== null && <p className="text-[var(--color-muted)]">Recorded this season: {d.recordedGames} club game{d.recordedGames === 1 ? "" : "s"} with a holdout flag at kickoff; injury/IR absences may overlap.</p>}
    <div className="flex flex-wrap gap-x-4 gap-y-2 items-center">
      <Link href="/finances" className="text-[var(--color-accent)]">{d.kind === "holdout" ? d.urgent ? "Review holdout contract — inactive" : "Review holdout contract" : "Review pay"} →</Link>
      {(d.kind === "holdout" || p.psychology?.reason !== "role") && isOfficeExtensionEligible(state, p) && <ContractProposalButton state={state} rev={rev} player={p} kind="extension" label="Review extension" meetAsk />}
      <Link href="/depth-chart" className="text-[var(--color-accent)]">{d.kind === "holdout" ? "Review cover" : "Review role"} →</Link>
      {tradeWindowOpen(state) && <Link href="/trades" className="text-[var(--color-accent)]">Explore trade →</Link>}
    </div>
    {d.kind === "tradeRequest" && <p className="text-[var(--color-muted)]">A starting role and adequate pay can settle the request at the next evaluation. A pay change alone may leave a role complaint unresolved.</p>}
  </div>;
}

function ActionRows({ items }: { items: ActionItem[] }) {
  return <div className="divide-y divide-[var(--color-line-soft)]">{items.map((a) => <Link key={`${a.href}:${a.label}`} href={a.href} className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--color-surface-2)]">
    <span className={cx("mt-1.5 w-2 h-2 rounded-full shrink-0", a.urgent ? "bg-[var(--color-bad)]" : "bg-[var(--color-warn)]")} />
    <span className="min-w-0"><span className="block text-sm font-medium">{a.label}</span><span className="block text-xs text-[var(--color-muted)]">{a.detail}</span></span>
    <span className="ml-auto" aria-hidden>→</span>
  </Link>)}</div>;
}

export function DecisionInbox({ state, items }: { state: GameState; items?: ActionItem[] }) {
  const action = items ?? buildActionItems(state).action;
  const demands = weeklyDemands(state), returns = reportedThisWeek(state);
  const holdouts = demands.filter(d => d.kind === "holdout");
  const fresh = demands.filter(d => d.kind === "tradeRequest" && d.fresh);
  const ongoing = demands.filter(d => d.kind === "tradeRequest" && !d.fresh);
  const choices = action.filter(a => !a.category), automatic = action.filter(a => a.category === "automatic");
  return <Card title="Needs Your Decision" subtitle="Availability, new filings and ongoing choices" padded={false}>
    {returns.length > 0 && <div className="px-4 py-3 text-xs text-[var(--color-good)]">Reported this week: {returns.map(playerName).join(", ")}. The holdout has ended; other roster and injury restrictions still apply.</div>}
    {holdouts.length > 0 && <div><h3 className="px-4 pt-3 text-sm font-medium">Holdouts · {holdouts.length}</h3>{holdouts.map(d => <DemandRow key={d.player.id} state={state} demand={d} />)}</div>}
    {fresh.length > 0 && <div><h3 className="px-4 pt-3 text-sm font-medium">New trade requests · {fresh.length}</h3>{fresh.map(d => <DemandRow key={d.player.id} state={state} demand={d} />)}</div>}
    {ongoing.length > 0 && <details key={`${state.season}:${state.week}`} open={state.phase === "regular" && state.week === TRADE_DEADLINE_WEEK}>
      <summary className="px-4 py-3 text-sm cursor-pointer">Ongoing trade requests · {ongoing.length}{state.phase === "regular" && state.week === TRADE_DEADLINE_WEEK ? " · trade deadline this week" : ongoing.some(d => d.filed === "Filing date unrecorded") ? " · includes undated filings" : " · no new filing"}</summary>
      <p className="px-4 pb-2 text-xs text-[var(--color-muted)]">These recorded requests remain open. A request itself does not make a player inactive.</p>
      {ongoing.map(d => <DemandRow key={d.player.id} state={state} demand={d} />)}
    </details>}
    <ActionRows items={choices} />
    {choices.length === 0 && demands.length === 0 && <Empty title="Nothing needs action" />}
    {automatic.length > 0 && <details><summary className="px-4 py-3 text-sm cursor-pointer">Automatic game preparation · handled on Play Week</summary><ActionRows items={automatic} /><p className="px-4 pb-3 text-xs text-[var(--color-muted)]">Keep your own selections or delegate remaining scratches on This Week. You can advance without filling them manually.</p></details>}
  </Card>;
}
