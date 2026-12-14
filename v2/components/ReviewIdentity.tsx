import type { GameState, Player } from "@/lib/core/types";
import { playerIdentity } from "@/lib/view/bidCheck";
import { PlayerPortrait } from "./ClubArt";
import { OvrBadge, PosBadge } from "./ui";

/**
 * Who the review is about, under the dialog title: position, OVR as the
 * user's scouts see it, age and club (playtest 3, M3: a wrong-row bid on a
 * namesake was invisible because the review showed only the name).
 */
export function ReviewIdentity({ state, player, extra }: { state: GameState; player: Player; extra?: string }) {
  const id = playerIdentity(state, player);
  return (
    <p
      data-review-identity
      aria-label={`${id.pos}, age ${id.age}, OVR ${id.ovr}, ${id.club === "FA" ? "free agent" : id.club}`}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--color-muted)] -mt-2"
    >
      <PlayerPortrait player={player} size={38} />
      <PosBadge pos={id.pos} />
      <span className="inline-flex items-center gap-1">
        <span className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">OVR</span>
        <OvrBadge ovr={id.ovr} size="sm" />
      </span>
      <span aria-hidden>·</span>
      <span className="tnum">Age {id.age}</span>
      <span aria-hidden>·</span>
      <span>{id.club}</span>
      {extra && (
        <>
          <span aria-hidden>·</span>
          <span className="tnum">{extra}</span>
        </>
      )}
    </p>
  );
}
