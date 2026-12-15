import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import type { SnapInfo } from "@/lib/core/callSheet";
import { weatherLabel, isHarsh, type Game, type Team, type BoxScore, type Player, type DriveSummary } from "@/lib/core/types";
import { BroadcastBadge, StadiumSky } from "./Atmosphere";
import type { GameSky } from "@/lib/view/atmosphere";
import { quarterLabel, clockLabel, spotLabel, wentToOvertime } from "@/lib/view/playByPlay";
import { homeGround } from "@/lib/view/stadium";
import { divisionName } from "@/lib/core/names";
import { MatchHelmet, PlayerPortrait } from "./ClubArt";

export function Broadcast({ game, sky, home, away, score, info, box, links, title }: {
  game: Game; sky: GameSky; home: Team; away: Team; score: Pick<Game, "homeScore" | "awayScore">;
  info?: SnapInfo; box?: BoxScore; links: ReactNode; title: string;
}) {
  const weather = game.conditions?.weather;
  const possession = info && (info.offenseIsHome ? home : away);
  const period = info ? quarterLabel(info.quarter) : box && wentToOvertime(box, box.plays ?? []) ? "Final / OT" : "Final";
  const margin = Math.abs(score.homeScore - score.awayScore);
  const leader = score.homeScore > score.awayScore ? home : away;
  return (
    <header className="cast" style={{
      "--visitor": away.primary, "--host": home.primary,
    } as CSSProperties}>
      <StadiumSky sky={sky} />
      <div className="cast-nav">
        <h1>{title}</h1>
        <span>{game.season}{!game.playoffRound && ` · Week ${game.week}`}</span>
        <BroadcastBadge sky={sky} />
        <nav>{links}</nav>
      </div>
      <div className="cast-score" aria-live="polite" aria-atomic="true">
        {[away, home].map((club) => (
          <div key={club.id} className={club === away ? "cast-away" : "cast-home"}>
            <MatchHelmet club={club} left={club === home} />
            <div className="cast-name">
              <small>{club.city}</small><strong>{club.name}</strong>
              <span>{club === possession ? "● Possession" : divisionName(club.division)}</span>
            </div>
            <b>{club === home ? score.homeScore : score.awayScore}</b>
          </div>
        ))}
        <div className="cast-clock">
          <small>{info ? "Live · " : ""}{period}</small>
          <strong>{info ? clockLabel(info.clock) : margin ? `${leader.abbr} +${margin}` : "Tie"}</strong>
          {info && <span>{["", "1st", "2nd", "3rd", "4th"][info.down]} &amp; {info.yardLine + info.toGo >= 100 ? "Goal" : info.toGo}</span>}
        </div>
      </div>
      <div className="cast-foot">
        <span>{homeGround(home)?.name ?? home.city} · {away.abbr} at {home.abbr}{sky.round && sky.night && " · Night game"}</span>
        {weather && <span>{weatherLabel(weather)}{isHarsh(weather) && " · Tough conditions"}</span>}
      </div>
    </header>
  );
}

export function LiveField({ info, sky, offense, defense, drive }: {
  info: SnapInfo; sky: GameSky; offense: Team; defense: Team; drive?: DriveSummary;
}) {
  const ball = Math.max(0, Math.min(100, info.yardLine));
  const target = Math.min(100, ball + info.toGo);
  const start = drive?.startYl ?? ball;
  return (
    <div className="field-wrap">
      <div className="field-read">
        <strong>{offense.abbr} drive →</strong>
        <span>{drive?.plays ?? 0} {drive?.plays === 1 ? "play" : "plays"} · {drive?.yards ?? 0} yds</span>
        {ball >= 80 && <b>Red zone</b>}
      </div>
      <div className="pitch" data-weather={sky.precip} data-light={sky.night ? "night" : "day"} data-round={sky.round ?? undefined} role="img" aria-label={`${offense.abbr} started at ${spotLabel(start)}. Ball at ${spotLabel(ball)}, ${info.toGo} to go.`}>
        <span style={{ background: offense.primary }}>{offense.abbr}</span>
        <div className="gridiron">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} style={{ left: `${(i + 1) * 10}%` }}>{Math.min(i + 1, 9 - i) * 10}</i>
          ))}
          <div className="march" style={{ left: `${Math.min(start, ball)}%`, width: `${Math.abs(ball - start)}%` }} />
          <div className="sticks" style={{ left: `${target}%` }} />
          <div className="scrimmage" style={{ left: `${ball}%` }}><span /></div>
        </div>
        <span style={{ background: defense.primary }}>{defense.abbr}</span>
      </div>
      <div className="field-key"><span>Start · {spotLabel(start)}</span><span>Ball · {spotLabel(ball)}</span><span>{target === 100 ? "Goal line" : "First down"}</span></div>
    </div>
  );
}

export function GameHighlights({ box, home, away, players }: {
  box: BoxScore; home: Team; away: Team; players: Map<number, Player>;
}) {
  const scores = box.scoringPlays;
  const last = scores.at(-1);
  const tied = last?.homeScore === last?.awayScore;
  // The first score after the winner last trailed or was tied.
  let deciding = last;
  if (last && !tied) {
    for (let i = scores.length - 2; i >= 0; i--) {
      const diff = scores[i].homeScore - scores[i].awayScore;
      if (diff * (last.homeScore - last.awayScore) <= 0) break;
      deciding = scores[i];
    }
  }
  const categories = [
    ["Passing", "passYds", "passAtt", "passTd"],
    ["Rushing", "rushYds", "rushAtt", "rushTd"],
    ["Receiving", "recYds", "rec", "recTd"],
  ] as const;
  return (
    <div className="game-highlights">
      {deciding && (
        <div className="decider">
          <small>{tied ? "Tying score" : "Go-ahead score"} · {quarterLabel(deciding.q)} {clockLabel(deciding.clock)}</small>
          <strong>{deciding.desc}</strong>
          <span>{away.abbr} {deciding.awayScore} · {home.abbr} {deciding.homeScore}</span>
        </div>
      )}
      {categories.map(([title, yards, touches, td]) => {
        const row = box.players.filter(p => p[touches] > 0).sort((a, b) => b[yards] - a[yards] || b[td] - a[td])[0];
        const player = row && players.get(row.playerId);
        if (!player) return null;
        return (
          <Link href={`/player/${player.id}`} key={title}>
            <PlayerPortrait player={player} size={50} />
            <div><small>{title} · {row.teamId === home.id ? home.abbr : away.abbr}</small>
              <strong>{player.firstName} {player.lastName}</strong>
              {row[yards]} yds · {row[td]} TD
            </div>
          </Link>
        );
      })}
    </div>
  );
}
