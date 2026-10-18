"use client";
import Link from "next/link";
import { useState } from "react";
import { DecisionRecord, GameState } from "@/lib/core/types";
import { presentNewsText } from "@/lib/view/draftYear";
import { formatMoney } from "@/lib/core/select";
import { retainedClubNotes } from "@/lib/view/decisionHistory";
import { Button, Card, Empty } from "@/components/ui";

function DecisionChanges({ changes, knownIds }: { changes: DecisionRecord["changes"]; knownIds: Set<number> }) {
  const list = <ul className="mt-2 space-y-1">{changes.map((c, i) => <li key={i}><span className="font-medium">{c.playerId !== undefined && knownIds.has(c.playerId) ? <Link href={`/player/${c.playerId}`} className="text-[var(--color-accent)]">{c.label}</Link> : c.label}</span>: {c.label === "Draft capital" ? presentNewsText(c.before) : c.before} → {c.label === "Draft capital" ? presentNewsText(c.after) : c.after}</li>)}</ul>;
  return changes.length > 3 ? <details className="mt-2"><summary>Review {changes.length} changes</summary>{list}</details> : list;
}

export function DecisionHistory({ state }: { state: GameState }) {
  const [selected, setSelected] = useState("all");
  const [expanded, setExpanded] = useState(false);
  const [allNotes, setAllNotes] = useState(false);
  const knownIds = new Set(state.players.map((p) => p.id));
  const own = (state.decisionHistory ?? []).filter((e) => e.teamId === state.userTeamId);
  const years = [...new Set([...own.map((e) => e.season), ...retainedClubNotes(state).map((e) => e.season)])].sort((a, b) => b - a);
  const season = selected === "all" ? undefined : Number(selected);
  const timing = (phase: string, week: number) => ({ preseason: "Preseason", playoffs: "Postseason", "offseason-recap": "Season Review", "offseason-tag": "Franchise Tag", "offseason-fa": "Free Agency", "offseason-draft": "Draft", "offseason-final": "Roster Cutdown" }[phase] ?? `Week ${week}`);
  const entries = own.filter((e) => season === undefined || e.season === season).slice().reverse();
  const notes = retainedClubNotes(state, season).slice().reverse();
  return <Card title="Decision history" subtitle="Up to 600 recorded decisions and ten annual observations. Existing saves keep their retained notes; missing history is not reconstructed.">
    <label className="text-sm">Decision season <select aria-label="Decision season" value={selected} onChange={(e) => { setSelected(e.target.value); setExpanded(false); setAllNotes(false); }} className="bg-[var(--color-surface-2)] p-2 rounded">
      <option value="all">All seasons</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}
    </select></label>
    {entries.length === 0 ? <Empty title="No structured decisions recorded for this selection" hint="New roster, contract, draft, staff, budget, bid and depth-order changes will appear here after you act." /> : <div className="mt-3 space-y-3">{entries.slice(0, expanded ? undefined : 10).map((e) => <article key={e.id} className="border border-[var(--color-line-soft)] rounded p-3 text-sm break-words">
      <p className="font-medium">{e.season} · {timing(e.phase, e.week)} · {e.summary}</p>
      <p className="text-xs text-[var(--color-muted)]">Cap space {formatMoney(e.capBefore)} → {formatMoney(e.capAfter)}</p>
      <DecisionChanges changes={e.changes} knownIds={knownIds} />
    </article>)}</div>}
    {entries.length > 10 && <Button size="sm" variant="ghost" onClick={() => setExpanded(!expanded)}>{expanded ? "Show fewer decisions" : `Show all ${entries.length} decisions`}</Button>}
    <details className="mt-4 text-sm"><summary>Retained transaction and injury notes ({notes.length})</summary>
      <p className="my-2 text-xs text-[var(--color-muted)]">Original log text. These notes can include CPU actions involving this club; they do not establish who made a decision or how many games were missed.</p>
      <ul className="space-y-2">{notes.slice(0, allNotes ? undefined : 50).map((e, i) => <li key={i}>{e.season} · Week {e.week}: {e.text}</li>)}</ul>
      {notes.length > 50 && <Button size="sm" variant="ghost" onClick={() => setAllNotes(!allNotes)}>{allNotes ? "Show fewer retained notes" : `Show all ${notes.length} retained notes`}</Button>}
    </details>
  </Card>;
}
