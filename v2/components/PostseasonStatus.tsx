import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { postseasonView } from "@/lib/view/postseason";
import { roundLabel } from "@/lib/core/season/playoffs";
import { Button, Card, TeamMark } from "@/components/ui";

export function PostseasonStatus({ state }: { state: GameState }) {
  const view = postseasonView(state);
  if (!view) return null;
  const next = view.next;
  const opp = next ? state.teams[next.homeId === state.userTeamId ? next.awayId : next.homeId] : null;
  const seed = opp ? state.playoffs!.seeds.find((s) => s.teamId === opp.id)?.seed : null;
  return <Card title={view.title} subtitle={`${state.season} postseason`}>
    <p className="text-sm">{view.detail}</p>
    {view.rivalry && <p className="mt-2 text-xs text-[var(--color-muted)]">{view.rivalry}</p>}
    {next && opp && <div className="flex items-center gap-3 mt-3">
      <TeamMark team={opp} size={36} /><div><div className="font-semibold">#{seed} {opp.city} {opp.name}</div>
      <div className="text-xs text-[var(--color-muted)]">{roundLabel(next.playoffRound!)} · {next.playoffRound === "SB" ? "Neutral site" : next.homeId === state.userTeamId ? "Home" : "Away"} · Your #{view.seed} seed</div></div>
    </div>}
    <div className="flex flex-wrap gap-2 mt-3">
      {view.loss && <Link href={`/game/${view.loss.id}`}><Button size="sm">Elimination box score</Button></Link>}
      {view.status === "champion" && view.games.at(-1) && <Link href={`/game/${view.games.at(-1)!.id}`}><Button size="sm">Championship box score</Button></Link>}
      <Link href="/playoffs"><Button size="sm">View playoff bracket</Button></Link>
      {state.phase === "offseason-recap" && <Link href="/recap"><Button size="sm">Review your season</Button></Link>}
    </div>
  </Card>;
}
