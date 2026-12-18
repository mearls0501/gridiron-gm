"use client";

import { useState } from "react";
import Link from "next/link";
import type { SeasonProjection } from "@/lib/view/seasonProjection";
import { GameState } from "@/lib/core/types";
import { presentDevelopmentOutcomes } from "@/lib/view/developmentOutcomes";
import { presentDecisionOutcomes } from "@/lib/view/ledger";
import { Button, Card, Cell, Empty, Pill, PlayerLink, Row, Table } from "@/components/ui";

const LIMIT = 10;
const DECISIONS = 8;

/**
 * Annual development outcomes for the user's club: recorded before/after OVR
 * next to priority, usage, absences and commitments. Evidence, not causation.
 */
export function DevelopmentOutcomes({ state, season, pending, projection }: { state: GameState; season: number; pending: boolean; projection?: SeasonProjection }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [allDecisions, setAllDecisions] = useState(false);
  const source = projection ? { ...state, developmentReview: projection.review } : state;
  const view = presentDevelopmentOutcomes(source, season, pending, selected);
  const projected = projection && view.season === season;
  const decisions = presentDecisionOutcomes(state, view.season);
  const shownDecisions = allDecisions ? decisions : decisions.slice(0, DECISIONS);
  const shown = showAll ? view.rows : view.rows.slice(0, LIMIT);
  const retained = showAll ? view.retained : view.retained.slice(0, LIMIT);

  return (
    <Card
      title="Your decisions: season evidence"
      subtitle="Recorded outcomes and commitments; rating gains do not establish which decision caused them."
    >
      {view.years.length > 1 && (
        <label className="text-sm flex items-center gap-2 mb-3">
          Outcome season
          <select
            aria-label="Outcome season"
            className="bg-[var(--color-surface-2)] p-2 rounded"
            value={view.season}
            onChange={(e) => { setSelected(Number(e.target.value)); setShowAll(false); setAllDecisions(false); }}
          >
            {view.years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      )}
      {view.budget && <p className="text-xs mb-3">{view.budget}</p>}
      {view.record && <p className="text-sm mb-3">{view.record}</p>}

      <div className="mb-4" data-season-decisions={decisions.length}>
        <h3 className="text-xs font-semibold mb-2">Decisions on record · {view.season} season</h3>
        {decisions.length === 0 ? (
          <Empty
            title="No decisions on record for this season."
            hint="The ledger records moves from the build that added it; earlier seasons are not reconstructed."
          />
        ) : (
          <ol className="space-y-2">
            {shownDecisions.map((d) => (
              <li key={d.key} className="border border-[var(--color-line-soft)] rounded-lg p-2.5 text-sm break-words">
                <p className="text-xs text-[var(--color-muted)] flex flex-wrap items-center gap-2">
                  <span>{d.when}</span>
                  <Pill tone={d.by === "You" ? "info" : "neutral"}>{d.by === "You" ? "You" : "Game"}</Pill>
                  {d.cause && <span>{d.cause}</span>}
                </p>
                <p className="mt-1">{d.decision}</p>
                <p className="mt-1 text-xs"><span className="text-[var(--color-muted)]">Then: </span>{d.outcome}</p>
              </li>
            ))}
          </ol>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
          {decisions.length > DECISIONS && (
            <Button size="sm" variant="ghost" onClick={() => setAllDecisions((v) => !v)}>
              {allDecisions ? "Show fewer decisions" : `Show all ${decisions.length} decisions`}
            </Button>
          )}
          <Link href={`/history?season=${view.season}#ledger`} className="text-link">
            Full decision ledger →
          </Link>
        </div>
      </div>

      {view.status !== "recorded" ? (
        <Empty title={view.title!} hint={view.hint ?? undefined} />
      ) : (
        <>
          <h3 id="review-ratings" className="scroll-mt-24 text-sm font-semibold mb-2">
            {projected ? "Projected Rating Changes" : "Rating Changes"} · {view.season}
          </h3>
          <Table head={["Player", projected ? "OVR now → projected" : "OVR before → after", "Season role / availability", "Commitment at review"]}>
            {shown.map((r) => (
              <Row key={r.playerId} highlight={r.focus}>
                <Cell align="left">
                  {r.player ? <PlayerLink p={r.player} /> : <span>{r.origin}</span>}
                  {projected && projection.departures.some(d => d.player.id === r.playerId) && <Pill tone="warn">Projected retirement</Pill>}
                  {r.focus && <> <Pill tone="accent">Development priority</Pill></>}
                  {r.player && <p className="text-xs text-[var(--color-muted)]">{r.origin}</p>}
                </Cell>
                <Cell>{r.ovr}</Cell>
                <Cell>
                  <p>{r.regular}</p>
                  <p className="text-xs">{r.postseason}</p>
                  <p className="text-xs">{r.availability}</p>
                  {r.close && <p className="text-xs text-[var(--color-muted)]">{r.close}</p>}
                </Cell>
                <Cell>{r.commitment}</Cell>
              </Row>
            ))}
          </Table>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-muted)]">
            <span>Showing {shown.length} of {view.rows.length} players · development priorities first</span>
            {view.rows.length > LIMIT && (
              <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show fewer players" : `Show all ${view.rows.length} players`}
              </Button>
            )}
          </div>
        </>
      )}

      {view.status !== "recorded" && view.retained.length > 0 && (
        <div className="mt-3">
          <p className="text-sm mb-2">
            Retained player context · {view.season}. Ability changes and absence counts are unavailable.
          </p>
          <Table head={["Player", "Regular season", "Postseason"]}>
            {retained.map((r) => (
              <Row key={r.player.id}>
                <Cell align="left"><PlayerLink p={r.player} /></Cell>
                <Cell>{r.regular}</Cell>
                <Cell>{r.postseason}</Cell>
              </Row>
            ))}
          </Table>
          {view.retained.length > LIMIT && (
            <Button size="sm" variant="ghost" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer retained players" : `Show all ${view.retained.length} retained players`}
            </Button>
          )}
        </div>
      )}

      <div className="mt-3 text-xs text-[var(--color-muted)]">
        {view.retention}{" "}
        <Link href="/finances" className="text-link">Review retention costs →</Link>
      </div>
    </Card>
  );
}
