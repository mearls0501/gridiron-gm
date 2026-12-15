import type { Player } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import { PlayerPortrait } from "./ClubArt";

export function OffseasonRail({ title, action, entries, onSelect }: {
  title: string;
  action: string;
  entries: { player: Player; label: string; detail: string }[];
  onSelect: (player: Player) => void;
}) {
  if (!entries.length) return null;
  return (
    <section className="off-rail" aria-label={title}>
      <h2>{title}</h2>
      <div className="off-targets">
        {entries.map(({ player, label, detail }) => (
          <button key={player.id} type="button" onClick={() => onSelect(player)}
            aria-label={`${action} · ${playerName(player)} · ${player.pos} · ${label} · ${detail}`}>
            <PlayerPortrait player={player} size={58} />
            <span><small>{player.pos} · {label}</small><strong>{playerName(player)}</strong>{detail}</span>
            <span aria-hidden="true">↗</span>
          </button>
        ))}
      </div>
    </section>
  );
}
