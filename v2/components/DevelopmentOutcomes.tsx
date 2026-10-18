"use client";

import { useState } from "react";
import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { computeRecords, formatMoney, recordString } from "@/lib/core/select";
import { presentedOvr } from "@/lib/core/ratings";
import { Button, Card, Cell, Empty, Pill, PlayerLink, Row, Table } from "@/components/ui";

export function DevelopmentOutcomes({ state, season, pending }: { state: GameState; season: number; pending: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const report = state.developmentReview;
  const available = report?.season === season && report.teamId === state.userTeamId;
  const rows = available ? [...report!.players].sort((a, b) => Number(b.focus) - Number(a.focus) || Math.abs(b.after - b.before) - Math.abs(a.after - a.before) || a.playerId - b.playerId) : [];
  const shown = showAll ? rows : rows.slice(0, 10);
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const rec = computeRecords(state, season).get(state.userTeamId);
  const games = rec ? rec.w + rec.l + rec.t : 0;
  const expiring = state.players.filter((p) => p.teamId === state.userTeamId && !p.retired && p.contract?.years === 1);
  return <Card title="Your decisions: season evidence" subtitle="Recorded outcomes and commitments; rating gains do not establish which decision caused them.">
    {rec && games > 0 && <p className="text-sm mb-3">Regular season: {recordString(rec)} · {(rec.pf / games).toFixed(1)} points scored/game · {(rec.pa / games).toFixed(1)} allowed/game · {rec.pf - rec.pa >= 0 ? "+" : ""}{rec.pf - rec.pa} differential.</p>}
    {!available ? <Empty title={pending ? "Ability development is pending" : "Rating history unavailable for this season"} hint={pending ? "Continue from Season Review to record before/after ratings when annual progression runs. Production below is already final." : "No recorded rating snapshot is available for this team and season. Ratings are not reconstructed from production."} /> : <><Table head={["Player / recorded history", "OVR before → after", "Season role / availability", "Commitment at review"]}>
      {shown.map((r) => {
        const p = byId.get(r.playerId);
        if (!p) return null;
        const l = p.stats.find((s) => s.season === season);
        const before = presentedOvr(p.pos, r.before), after = presentedOvr(p.pos, r.after);
        const acquisition = state.log.filter((e) => e.kind === "transaction" && e.playerId === p.id && e.season <= season).at(-1);
        return <Row key={p.id} highlight={r.focus}>
          <Cell align="left"><PlayerLink p={p} />{r.focus && <Pill tone="accent">Development priority</Pill>}
            <p className="text-xs text-[var(--color-muted)]">{p.draftedRound !== null ? `Drafted R${p.draftedRound}${p.draftedPick ? ` · #${p.draftedPick}` : ""}` : "Undrafted"}{acquisition ? ` · ${acquisition.text}` : " · Acquisition history not recorded"}</p></Cell>
          <Cell>{before} → {after} ({after - before >= 0 ? "+" : ""}{after - before})</Cell>
          <Cell><p>{l ? `${l.games} GP · ${l.gamesStarted} GS · ${l.snaps} snaps` : "No regular-season usage recorded"}</p><p className="text-xs text-[var(--color-muted)]">{r.injuryWeeks ? `${r.injuryWeeks} injury weeks remaining at season close` : "Healthy at season close"}{p.retired ? " · Retired after progression" : ""}</p></Cell>
          <Cell>{formatMoney(r.capHit)} cap · {r.contractYears} contract years at close</Cell>
        </Row>;
      })}
    </Table>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-muted)]">
        <span>Showing {shown.length} of {rows.length} players · development priorities first</span>
        {rows.length > 10 && <Button size="sm" variant="ghost" onClick={() => setShowAll((value) => !value)}>{showAll ? "Show fewer players" : `Show all ${rows.length} players`}</Button>}
      </div>
    </>}
    <div className="mt-3 text-xs text-[var(--color-muted)]">{expiring.length} current contracts in their final year. <Link href="/finances" className="text-[var(--color-accent)]">Review retention costs →</Link></div>
  </Card>;
}
