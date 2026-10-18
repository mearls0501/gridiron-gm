"use client";
import { useState } from "react";
import { GameState } from "@/lib/core/types";
import { playerDecisionNotes } from "@/lib/view/decisionHistory";
import { Button, Cell, PlayerLink, Row, Table } from "@/components/ui";

/** Existing usage and original notes remain useful even when OVR history is absent. */
export function RetainedSeasonContext({ state, season }: { state: GameState; season: number }) {
  const [all, setAll] = useState(false);
  const players = state.players.filter((p) => p.stats.some((l) => l.season === season && l.teamId === state.userTeamId))
    .sort((a, b) => Number(state.teams[state.userTeamId].devFocus?.includes(b.id) ?? false) - Number(state.teams[state.userTeamId].devFocus?.includes(a.id) ?? false) || a.id - b.id);
  return <div className="mt-3"><p className="text-sm mb-2">Retained player context · {season}. Ability changes and absence counts are unavailable.</p>
    <Table head={["Player", "Regular season", "Postseason / retained notes"]}>{players.slice(0, all ? undefined : 10).map((p) => {
      const l = p.stats.find((l) => l.season === season && l.teamId === state.userTeamId)!;
      const post = p.postseasonUsage?.find((l) => l.season === season && l.teamId === state.userTeamId);
      const notes = playerDecisionNotes(state, p, season).filter((note) => note.startsWith(`${season}:`));
      return <Row key={p.id}><Cell align="left"><PlayerLink p={p} /></Cell><Cell>{l.games} GP · {l.gamesStarted} GS · {l.snaps} snaps</Cell>
        <Cell><p>{post ? `${post.snaps} postseason snaps` : "Postseason usage unavailable"}</p>{notes.map((e, i) => <p key={i} className="text-xs">{e}</p>)}</Cell></Row>;
    })}</Table>{players.length > 10 && <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer retained players" : `Show all ${players.length} retained players`}</Button>}
  </div>;
}
