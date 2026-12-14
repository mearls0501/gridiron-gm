import Link from "next/link";
import { boxAttempts } from "@/lib/core/callSheet";
import type { BoxScore, Game, GameState, Team } from "@/lib/core/types";

export function GameRead({ box, home, away, focus }: { box: BoxScore; home: Team; away: Team; focus: number }) {
  const [club, rival, a, b] = focus === away.id ? [away,home,box.away,box.home] : [home,away,box.home,box.away];
  const attempts = boxAttempts(box, club.id);
  const lost = a.giveaways - b.giveaways;
  const big = (id: number) => box.plays?.filter(p => p.offenseId === id && (p.kind === "pass" || p.kind === "run") && p.yards >= 20).length;
  const metrics = [
    ["Giveaways", a.giveaways, b.giveaways],
    ["Sacks allowed", a.sacksAllowed, b.sacksAllowed],
    ["Third downs", a.thirdDownConv + "/" + a.thirdDownAtt, b.thirdDownConv + "/" + b.thirdDownAtt],
    ["Red zone TD", a.redZoneTd + "/" + a.redZoneAtt, b.redZoneTd + "/" + b.redZoneAtt],
    ...(box.plays?.length ? [["Gains of 20+", big(club.id), big(rival.id)]] : []),
  ];
  const key = lost > 0 ? `${club.abbr} gave away ${lost} more possession${lost === 1 ? "" : "s"} than ${rival.abbr}. Review those drives before changing the game plan.`
    : a.sacksAllowed > b.sacksAllowed ? `${club.abbr} allowed ${a.sacksAllowed} sacks on ${attempts.passAtt + a.sacksAllowed} pass attempts and sacks combined. Check the offensive line and available backups.`
    : a.redZoneAtt > a.redZoneTd ? `${club.abbr} came away without a touchdown on ${a.redZoneAtt - a.redZoneTd} of ${a.redZoneAtt} red zone trips. Review the calls inside the 20.`
    : lost < 0 ? `${club.abbr} finished +${-lost} in turnovers. Compare the scoring drives to see how well the offense used those chances.`
    : `${club.abbr} gained ${a.totalYards} yards on ${a.plays} plays. ${rival.abbr} gained ${b.totalYards} on ${b.plays}.`;
  return <section className="game-read">
    <h2>Game breakdown</h2><p>{key}</p>
    <div className="read-grid">{metrics.map(([label,ours,theirs]) =>
      <div key={label}><small>{label}</small><b>{club.abbr} {ours}</b><span>{rival.abbr} {theirs}</span></div>)}</div>
    <p>{club.abbr} · {attempts.rushAtt} rushing attempts · {attempts.passAtt} passing attempts</p>
  </section>;
}

function gamesFor(state: GameState, id: number) {
  return state.games.filter(g => g.season === state.season && g.played && g.boxScore && (g.homeId === id || g.awayId === id))
    .sort((a,b) => a.week - b.week);
}

export function OpponentForm({ state, id }: { state: GameState; id: number }) {
  const games = gamesFor(state,id).slice(-3);
  if (!games.length) return null;
  const faced = games.map(g => g.homeId === id ? g.boxScore!.away : g.boxScore!.home);
  const total = (k: "rushYards" | "passYards" | "sacksAllowed" | "giveaways") => faced.reduce((n,t) => n + t[k],0);
  const rush = Math.round(total("rushYards") / games.length);
  const pass = Math.round(total("passYards") / games.length);
  return <div className="game-read">
    <h2>{state.teams[id].abbr} defense · last {games.length} games</h2>
    <p>Allowed {rush} rushing and {pass} passing yards per game. Recorded {total("sacksAllowed")} sacks and {total("giveaways")} takeaways in that span.</p>
    <Link href="#call-sheet">Adjust this week’s calls ↓</Link>
  </div>;
}

export function SeasonSplit({ state, season }: { state: GameState; season: number }) {
  if (season !== state.season) return null;
  const id = state.userTeamId;
  const games = gamesFor(state,id).filter(g => !g.playoffRound);
  if (games.length < 2) return null;
  const mid = Math.floor(games.length/2);
  const split = (list: Game[], label: string) => {
    let diff = 0, net = 0, sacks = 0;
    for (const g of list) {
      const box = g.boxScore!;
      const [a,b] = g.homeId === id ? [box.home,box.away] : [box.away,box.home];
      diff += a.points - b.points;
      net += b.giveaways - a.giveaways;
      sacks += a.sacksAllowed;
    }
    return <div><small>{label} {list.length} games</small><b>{diff > 0 ? "+" : ""}{diff} points</b>
      <span>{net > 0 ? "+" : ""}{net} turnover margin · {sacks} sacks allowed</span></div>;
  };
  return <section className="game-read"><h2>Regular season · scoring margin</h2>
    <div className="read-grid">{split(games.slice(0,mid),"First")}{split(games.slice(mid),"Last")}</div>
  </section>;
}
