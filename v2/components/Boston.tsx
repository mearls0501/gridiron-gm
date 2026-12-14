import Link from "next/link";
import { useId, type CSSProperties } from "react";
import { faces } from "@/lib/view/bostonPortraits";
import { useGame } from "@/lib/store/game";
import { isSat } from "@/lib/core/inactives";
import { isHoldoutInactive } from "@/lib/core/psychology";
import { playerName, presentedOvr } from "@/lib/core/ratings";
import { isActiveRoster, recordString } from "@/lib/core/select";
import { type Game, type GameState, type Player, type Team, type TeamRecord, isHarsh, weatherLabel } from "@/lib/core/types";
import { Button } from "./ui";

export function BostonPortrait({ player, size }: { player: Player; size: number }) {
  const slot = useGame(s => s.state?.bostonPortraits?.find(([id]) => id === player.id)?.[1]);
  const face = slot === undefined ? undefined : faces[slot];
  return (
    <span aria-hidden className="bos-portrait" style={{ width: size, height: size, ...face }}>
      {!face && `${player.firstName[0]}${player.lastName[0]}`}
    </span>
  );
}

// The template has an orange shell and neutral hardware. Map the shell's
// red-minus-blue channel to the club paint, preserving neutral highlights.
function MatchHelmet({ club, left }: { club: Team; left: boolean }) {
  const filter = useId().replace(/:/g, "");
  const label = `${club.city} ${club.name} helmet`;
  if (club.abbr === "BOS") {
    return (
      <img className="bos-helmet" src={left ? "/teams/bos-left.webp" : "/teams/bos.webp"} alt={label} />
    );
  }
  const paint = [1,3,5].map(start => parseInt(club.primary.slice(start,start+2), 16) / 255);
  const matrix = paint.map(v => `${v} 0 ${1-v} 0 0`).join(" ") + " 0 0 0 1 0";
  return (
    <svg className="bos-helmet" viewBox="0 0 480 410" role="img" aria-label={label}>
      <defs>
        <filter id={filter} colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={matrix} />
        </filter>
      </defs>
      <image href="/teams/visitor.webp" width="480" height="410" filter={`url(#${filter})`}
        transform={left ? "translate(480 0) scale(-1 1)" : undefined} />
      <g transform={`translate(${left ? 357 : 123} 135) rotate(${left ? 7 : -7}) skewX(-11)`}>
        <path d="M-57 32H55L-53 43Z" fill={club.secondary} stroke="white" strokeWidth="2" />
        <text textAnchor="middle" y="21" textLength="109" lengthAdjust="spacingAndGlyphs"
          fill="white" stroke="#07101f" strokeWidth="7" paintOrder="stroke"
          fontFamily="Arial Black, system-ui, sans-serif" fontWeight="900" fontSize="66">{club.abbr}</text>
      </g>
    </svg>
  );
}

export function BostonLineup({ state, roster }: { state: GameState; roster: Player[] }) {
  const club = state.teams[state.userTeamId];
  const eligible = new Map(roster.filter(p => isActiveRoster(p) && !p.injuryWeeks &&
    !isSat(club, p.id) && !isHoldoutInactive(state, p)).map(p => [p.id, p]));
  const players = (["QB", "RB", "WR"] as const).flatMap(pos => {
    const id = club.depthChart[pos].find(n => eligible.has(n));
    return id == null ? [] : [eligible.get(id)!];
  });
  if (!players.length) return null;
  return (
    <section className="bos-lineup" aria-label="Offensive depth chart">
      {players.map(p => (
        <Link key={p.id} href={`/player/${p.id}`}>
          <BostonPortrait player={p} size={72} />
          <div>
            <small>{p.pos} {p.number != null && ` · #${p.number}`}</small>
            <strong>{playerName(p)}</strong>
            <span>{presentedOvr(p.pos, p.ovr)} OVR</span>
          </div>
        </Link>
      ))}
    </section>
  );
}

export function BostonMatchup({ state, game, records, bye }: {
  state: GameState; game: Game; records: Map<number, TeamRecord>; bye: boolean;
}) {
  const home = state.teams[game.homeId];
  const away = state.teams[game.awayId];
  const forecast = game.conditions?.weather;
  const division = home.division === away.division;
  const round = game.playoffRound || (division ? "Division matchup" : "Next game");
  return (
    <section className="bos-matchup" aria-label="Next game">
      <div className="bos-broadcast">
        <h2>{bye ? "After the bye" : round} <span>Week {game.week}</span></h2>
        <div className="bos-sides">
          {[away, home].map(club => (
            <div key={club.id} style={{ "--side": club.primary } as CSSProperties}>
              <MatchHelmet club={club} left={club.id === home.id} />
              <small>{club.city}</small>
              <strong>{club.name}</strong>
              <span>{recordString(records.get(club.id)!)}</span>
            </div>
          ))}
          <i aria-hidden>VS</i>
        </div>
        <div className="bos-location">
          {home.city} · {home.id === state.userTeamId ? "Home" : "Away"}
          {forecast && <span className={isHarsh(forecast) ? "text-[var(--color-warn)]" : ""}>{weatherLabel(forecast)}</span>}
        </div>
      </div>
      <div className="bos-comparison">
        {(["pf", "pa"] as const).map(key => {
          const average = (id: number) => {
            const r = records.get(id)!;
            const games = r.w+r.l+r.t;
            return games ? (r[key]/games).toFixed(1) : "—";
          };
          return <div key={key}><b>{average(away.id)}</b>{key === "pf" ? "Points per game" : "Allowed per game"}<b>{average(home.id)}</b></div>;
        })}
      </div>
      <div className="flex items-center justify-center flex-wrap gap-2 pb-4 px-2">
        {!bye && (state.phase === "regular" || state.phase === "playoffs") &&
          <Button href="/play" variant="primary">Play the Game</Button>}
        <Button href="/depth-chart">Depth chart</Button>
      </div>
    </section>
  );
}
