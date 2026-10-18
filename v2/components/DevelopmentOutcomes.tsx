"use client";

import { useState } from "react";
import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { computeRecords, formatMoney, recordString } from "@/lib/core/select";
import { outcomeReports, playerDecisionNotes } from "@/lib/view/decisionHistory";
import { expiringPlayers } from "@/lib/core/offseason/contracts";
import { presentedOvr } from "@/lib/core/ratings";
import { RetainedSeasonContext } from "@/components/RetainedSeasonContext";
import { Button, Card, Cell, Empty, Pill, PlayerLink, Row, Table } from "@/components/ui";

export function DevelopmentOutcomes({ state, season, pending }: { state: GameState; season: number; pending: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const reports = outcomeReports(state);
  const years = [...new Set([season, ...reports.map((r) => r.season), ...state.history.map((r) => r.season)])].sort((a, b) => b - a);
  const shownSeason = selected !== null && years.includes(selected) ? selected : season;
  const report = reports.find((r) => r.season === shownSeason);
  const available = !!report;
  const chosen = new Set((state.decisionHistory ?? []).filter((e) => e.teamId === state.userTeamId && e.season <= shownSeason).flatMap((e) => e.playerIds));
  const rows = available ? [...report!.players].sort((a, b) => Number(b.focus) - Number(a.focus) || Number(chosen.has(b.playerId)) - Number(chosen.has(a.playerId)) || Math.abs(b.after - b.before) - Math.abs(a.after - a.before) || a.playerId - b.playerId) : [];
  const shown = showAll ? rows : rows.slice(0, 10);
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const rec = computeRecords(state, shownSeason).get(state.userTeamId);
  const games = rec ? rec.w + rec.l + rec.t : 0;
  const expiring = expiringPlayers(state, state.userTeamId);
  return <Card title="Your decisions: season evidence" subtitle="Recorded outcomes and commitments; rating gains do not establish which decision caused them.">
    <label className="text-sm">Outcome season <select aria-label="Outcome season" className="bg-[var(--color-surface-2)] p-2 rounded mb-3" value={shownSeason} onChange={(e) => { setSelected(Number(e.target.value)); setShowAll(false); }}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select></label>
    {report?.budget && <p className="text-xs mb-3">Recorded budget: development {report.budget.development} · scouting {report.budget.scouting} · medical {report.budget.training} · scheme {report.budget.scheme}</p>}
    {rec && games > 0 && <p className="text-sm mb-3">Regular season: {recordString(rec)} · {(rec.pf / games).toFixed(1)} points scored/game · {(rec.pa / games).toFixed(1)} allowed/game · {rec.pf - rec.pa >= 0 ? "+" : ""}{rec.pf - rec.pa} differential.</p>}
    {!available ? <Empty title={pending && shownSeason === season ? "Ability development is pending" : "Rating history unavailable for this season"} hint={pending && shownSeason === season ? "Continue from Season Review to record before/after ratings when annual progression runs. Production below is already final." : "No recorded rating snapshot is available for this team and season. Ratings are not reconstructed from production."} /> : <><Table head={["Player / recorded history", "OVR before → after", "Season role / availability", "Commitment at review"]}>
      {shown.map((r) => {
        const p = byId.get(r.playerId);
        if (!p) return <Row key={r.playerId}>
          <Cell align="left">Player #{r.playerId} · identity no longer retained</Cell>
          <Cell>Rating presentation unavailable without position context</Cell>
          <Cell>{r.regular ? `${r.regular.games} GP · ${r.regular.starts} GS · ${r.regular.snaps} regular-season snaps` : "Usage context unavailable"}</Cell>
          <Cell>{formatMoney(r.capHit)} recorded cap at close</Cell>
        </Row>;
        const l = p.stats.find((s) => s.season === shownSeason && s.teamId === state.userTeamId);
        const before = presentedOvr(p.pos, r.before), after = presentedOvr(p.pos, r.after);
        const notes = playerDecisionNotes(state, p, shownSeason);
        const regular = r.regular ?? (l ? { games: l.games, starts: l.gamesStarted, snaps: l.snaps } : undefined);
        const postseason = r.postseason ?? p.postseasonUsage?.find((s) => s.season === shownSeason && s.teamId === state.userTeamId);
        return <Row key={p.id} highlight={r.focus}>
          <Cell align="left"><PlayerLink p={p} />{r.focus && <Pill tone="accent">Development priority</Pill>}
            <p className="text-xs text-[var(--color-muted)]">{p.draftedRound !== null ? `Drafted R${p.draftedRound}${p.draftedPick ? ` · #${p.draftedPick}` : ""}` : "Draft origin unrecorded"}</p>{notes.map((note, i) => <p key={i} className="text-xs text-[var(--color-muted)]">{note}</p>)}</Cell>
          <Cell>{before} → {after} ({after - before >= 0 ? "+" : ""}{after - before})</Cell>
          <Cell><p>{regular ? `Regular season: ${regular.games} GP · ${regular.starts} GS · ${regular.snaps} snaps` : "No regular-season usage recorded"}</p>
            <p className="text-xs">{postseason ? `Postseason: ${"games" in postseason && postseason.games !== undefined ? `${postseason.games} GP · ${postseason.starts} GS · ` : ""}${postseason.snaps} snaps` : "Postseason usage unavailable"}</p>
            <p className="text-xs">{r.availability ? `Across ${r.availability.observedGames} observed kickoffs: injured ${r.availability.injuryGames} · on IR ${r.availability.irGames} · holdout ${r.availability.holdoutGames} (counts may overlap)` : "Season absence counts unavailable for this saved observation"}</p><p className="text-xs text-[var(--color-muted)]">{r.injuryWeeks ? `${r.injuryWeeks} injury weeks remaining at season close` : "Healthy at season close"}{p.retiredSeason === shownSeason ? " · Retired after progression" : ""}</p></Cell>
          <Cell>{formatMoney(r.capHit)} cap · {report?.contextVersion ? `${r.contractYears} years remaining at close` : `original term: ${r.contractYears} years (legacy observation)`}</Cell>
        </Row>;
      })}
    </Table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-muted)]">
        <span>Showing {shown.length} of {rows.length} players · priorities and recorded decisions first</span>
        {rows.length > 10 && <Button size="sm" variant="ghost" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show fewer players" : `Show all ${rows.length} players`}</Button>}
      </div>
    </>}
    {!available && <RetainedSeasonContext state={state} season={shownSeason} />}
    <div className="mt-3 text-xs text-[var(--color-muted)]">{state.season} retention desk: {expiring.length} contracts expire when free agency opens. <Link href="/finances" className="text-[var(--color-accent)]">Review retention costs →</Link></div>
  </Card>;
}
