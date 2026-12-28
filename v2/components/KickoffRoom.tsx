import type { GameState } from "@/lib/core/types";
import { currentCap, formatMoney, kickoffSpace } from "@/lib/core/select";

export function KickoffRoom({ state }: { state: GameState }) {
  const room = kickoffSpace(state);
  if (room === null) return null;
  const tag = state.phase === "offseason-tag";
  return (
    <aside aria-label="Kickoff cap projection" className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] px-3 py-2 text-sm">
      <div className="flex flex-wrap gap-x-5 gap-y-1 font-semibold tnum">
        <span>{tag ? "Coming year" : "Top 51"} · {formatMoney(currentCap(state).space)} room</span>
        <span className={room < 0 ? "text-[var(--color-bad)]" : undefined}>
          Kickoff · {formatMoney(Math.abs(room))} {room < 0 ? "over cap" : "room"}
        </span>
      </div>
      <p className="text-xs text-[var(--color-muted)] mt-1">
        {tag ? "Expiring deals drop off unless renewed or tagged." : "Bonuses and excess base pay still count outside the top 51."}{" "}
        Kickoff counts all current commitments before further signings or cuts.
      </p>
    </aside>
  );
}
