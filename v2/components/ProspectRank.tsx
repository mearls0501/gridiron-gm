"use client";

import { playerName } from "@/lib/core/ratings";
import { rankProspect } from "@/lib/core/scouting";
import type { Player } from "@/lib/core/types";
import { useGame } from "@/lib/store/game";
import { Button } from "./ui";

export function ProspectRank({ player: p, rank, count }: {
  player: Player;
  rank?: number;
  count: number;
}) {
  const apply = useGame(s => s.apply);
  const readOnly = useGame(s => s.readOnly);
  const busy = useGame(s => s.busy || s.simming);
  const change = (next: number | null) => apply(s => {
    rankProspect(s, p.id, next);
    return next === null ? `Removed ${playerName(p)} from My board` : `${playerName(p)} · My board #${next}`;
  });
  return (
    <div className="flex items-center gap-1.5">
      {rank && (
        <select aria-label={`Rank ${playerName(p)} on My board`} value={rank}
          disabled={readOnly || busy} onChange={e => change(Number(e.target.value))}
          className="rounded-md bg-[var(--color-surface-2)] border border-[var(--color-line)] px-1 py-1 text-xs text-[var(--color-info)]">
          {Array.from({ length: count }, (_, i) => <option key={i} value={i + 1}>#{i + 1}</option>)}
        </select>
      )}
      <Button writes size="sm" variant="ghost" disabled={busy}
        onClick={() => change(rank ? null : count + 1)}
        title={rank ? "Remove from My board" : "Add to the end of My board"}>
        {rank ? "Remove" : "+ Add to board"}
      </Button>
    </div>
  );
}
