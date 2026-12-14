import Link from "next/link";
import type { CSSProperties } from "react";
import { isSat } from "@/lib/core/inactives";
import { isHoldoutInactive } from "@/lib/core/psychology";
import { playerName, presentedOvr } from "@/lib/core/ratings";
import { isActiveRoster, recordString } from "@/lib/core/select";
import { type Game, type GameState, type Player, type TeamRecord, isHarsh, weatherLabel } from "@/lib/core/types";
import { Button } from "./ui";

// Tile boundaries in the two source contact sheets, including their uneven margins.
const portraits = [
  { src: "bos-portraits", x: [0,313,627,940,1254], y: [0,313,626,939,1254] },
  { src: "bos-squad", x: [0,205,378,552,723,900,1077,1254], y: [0,190,370,554,740,910,1084,1254] },
];

// IDs 1–53 are Boston's opening roster. Never key faces by depth order or jersey.
export function BostonPortrait({ player, size }: { player: Player; size: number }) {
  const index = (player.id - 1) % 65;
  const { src, x, y } = portraits[index < 16 ? 0 : 1];
  const cell = index < 16 ? index : index - 16;
  const col = cell % (x.length - 1);
  const row = Math.floor(cell / (x.length - 1));
  const side = Math.min(x[col+1] - x[col], y[row+1] - y[row]) - 5;
  const left = (x[col] + x[col+1] - side) / 2;
  const top = y[row] + 2;
  return <span aria-hidden className="bos-portrait" style={{
    width: size, height: size,
    backgroundImage: `url(/teams/${src}.webp)`,
    backgroundSize: `${125400 / side}%`,
    backgroundPosition: `${100 * left / (1254 - side)}% ${100 * top / (1254 - side)}%`,
  }} />;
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
