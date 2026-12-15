import type { CSSProperties } from "react";
import type { GameSky } from "@/lib/view/atmosphere";
import { roundLabel } from "@/lib/core/season/playoffs";

export function StadiumSky({ sky }: { sky: GameSky }) {
  return (
    <div aria-hidden="true" className="stadium-sky" data-light={sky.night ? "night" : "day"}
      data-weather={sky.precip} data-round={sky.round ?? undefined}
      style={{ "--scene": `url(${sky.image})`, "--drift": `${Math.min(34, sky.wind)}deg` } as CSSProperties}>
      {sky.night && <div className="floodlights" />}
      {sky.precip !== "none" && <div className="precipitation" />}
    </div>
  );
}

export function BroadcastBadge({ sky }: { sky: GameSky }) {
  if (!sky.round && !sky.night) return null;
  return (
    <span className="broadcast-badge" data-round={sky.round ?? undefined}>
      {sky.round === "SB" ? (
        <svg viewBox="0 0 24 28" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 5H2q0 9 7 9m9-9h4q0 9-7 9M12 17v6m-6 2h12" />
          <path d="M6 3h12q0 14-6 14T6 3Z" fill="currentColor" />
        </svg>
      ) : sky.round ? (
        <svg viewBox="0 0 24 28" aria-hidden="true">
          <path d="M2 4 12 1l10 3v11q0 6-10 12Q2 21 2 15Z" fill="#07152c" stroke="currentColor" strokeWidth="2" />
          <path d="m12 5 1.8 4.4 4.8.3-3.7 3.2 1.2 4.6-4.1-2.6-4.1 2.6 1.2-4.6-3.7-3.2 4.8-.3Z" fill="currentColor" />
          <path d="m8 19 4 3 4-3" stroke="currentColor" strokeWidth="1.7" fill="none" />
        </svg>
      ) : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 16A10 10 0 0 1 8 3a10 10 0 1 0 12 13Z" fill="currentColor" /></svg>}
      {sky.round ? roundLabel(sky.round) : "Night game"}
    </span>
  );
}
