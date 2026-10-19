import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { postseasonView } from "@/lib/view/postseason";
import { playoffContributions, playoffGameFacts, playoffRunContext } from "@/lib/view/playoffPayoff";
import { roundLabel } from "@/lib/core/season/playoffs";
import { isHoldoutInactive } from "@/lib/core/psychology";
import { computeRecords, recordString } from "@/lib/core/select";
import { availabilityReason } from "@/lib/core/franchiseContext";
import { Button, Card, Pill, PlayerLink, TeamMark } from "@/components/ui";

export function PostseasonStatus({ state }: { state: GameState }) {
  const view = postseasonView(state);
  if (!view) return null;
  const next = view.next;
  const opp = next ? state.teams[next.homeId === state.userTeamId ? next.awayId : next.homeId] : null;
  const opponentRecord = opp ? computeRecords(state, state.season).get(opp.id) : null;
  const seed = opp ? state.playoffs!.seeds.find((s) => s.teamId === opp.id)?.seed : null;
  const latest = view.games.at(-1);
  const won = latest ? (latest.homeId === state.userTeamId ? latest.homeScore > latest.awayScore : latest.awayScore > latest.homeScore) : false;
  const run = playoffRunContext(state, view.games);
  const facts = latest ? playoffGameFacts(latest, state.userTeamId) : [];
  const contributions = latest ? playoffContributions(state, latest) : [];
  const finished = view.status === "champion" || view.status === "eliminated" || view.status === "missed";
  const title = !finished && latest && won ? `${roundLabel(latest.playoffRound!)} won — you're through` : view.title;
  const unavailable = state.players.filter((p) => p.teamId === state.userTeamId && !p.retired && !p.prospect && p.status !== "ps" && (p.injuryWeeks > 0 || p.status === "ir" || isHoldoutInactive(state, p)));
  const recentDecisions = latest ? (state.decisionHistory ?? []).filter((e) => e.teamId === state.userTeamId && (e.season < state.season || (e.season === state.season && ["preseason", "regular", "playoffs"].includes(e.phase) && e.week <= latest.week)) && e.playerIds.some((id) => contributions.some((p) => p.playerId === id))).slice(-2) : [];
  return <Card title={title} subtitle={`${state.season} postseason`}>
    {view.status === "champion" && <div className="flex items-center gap-3 mb-3"><TeamMark team={state.teams[state.userTeamId]} size={52} /><div><Pill tone="good">Title secured</Pill><p className="text-lg font-semibold mt-1">{state.teams[state.userTeamId].city} {state.teams[state.userTeamId].name}</p></div></div>}
    {latest && <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] p-3 mb-3" aria-label="Latest playoff result">
      <p className="text-xs text-[var(--color-muted)]">{roundLabel(latest.playoffRound!)} · {latest.playoffRound === "SB" ? "Neutral site" : latest.homeId === state.userTeamId ? "Home" : "Away"}</p>
      <p className="text-xl font-semibold tnum mt-1">{won ? "W" : "L"} · {state.teams[latest.awayId].abbr} {latest.awayScore}–{latest.homeScore} {state.teams[latest.homeId].abbr}</p>
      {facts.map((fact) => <p key={fact} className="text-sm mt-1">{fact}</p>)}
      <Link href={`/game/${latest.id}`} className="text-xs text-[var(--color-accent)] inline-block mt-2">{view.status === "champion" ? "Championship box score" : view.loss ? "Elimination box score" : "Round box score"} →</Link>
    </div>}
    {latest && !latest.boxScore && <p className="text-xs text-[var(--color-muted)] mb-3">Detailed box evidence is unavailable in this save. The recorded result and path are retained.</p>}
    <p className="text-sm">{!finished && latest && won ? `You advanced from the ${roundLabel(latest.playoffRound!)}. ${view.detail}` : view.detail}</p>
    <p className="text-xs text-[var(--color-muted)] mt-2">{run.record ? `${run.record} regular season · ` : ""}{view.seed ? `#${view.seed} seed · ` : ""}{run.wins}–{run.losses} postseason{run.roadWins ? ` · ${run.roadWins} road win${run.roadWins === 1 ? "" : "s"}` : ""}</p>
    {view.rivalry && <p className="mt-2 text-xs text-[var(--color-muted)]">{view.rivalry}</p>}
    {contributions.length > 0 && <div className="mt-3 space-y-1"><h3 className="text-xs font-semibold">From the {roundLabel(latest!.playoffRound!)} box</h3>{contributions.map((p) => <p key={p.key} className="text-xs">{p.player ? <PlayerLink p={p.player} /> : `Player #${p.playerId}`} · {p.text}</p>)}</div>}
    {recentDecisions.length > 0 && <details className="mt-3 text-xs"><summary className="cursor-pointer text-[var(--color-accent)]">Your recorded commitments to these contributors</summary><p className="text-[var(--color-muted)] mt-2">Recorded decisions, without attributing this result to them.</p>{recentDecisions.map((e) => <p key={e.id} className="mt-1">{e.season} · W{e.week}: {e.summary}</p>)}<Link href="/history" className="text-[var(--color-accent)]">Review terms and cap history →</Link></details>}
    {(view.games.length > 0 || view.seed === 1) && <details className="mt-3 text-xs" open={finished}><summary className="cursor-pointer font-semibold">Your playoff path</summary><ol className="space-y-2 mt-2">
      {view.seed === 1 && <li>Wild Card · #1 seed bye</li>}
      {view.games.map((g) => { const home = g.homeId === state.userTeamId, opponent = state.teams[home ? g.awayId : g.homeId], w = home ? g.homeScore > g.awayScore : g.awayScore > g.homeScore; return <li key={g.id}><Link href={`/game/${g.id}`} className="text-[var(--color-accent)]">{roundLabel(g.playoffRound!)} · {g.playoffRound === "SB" ? "Neutral" : home ? "Home" : "Away"} vs {opponent.city} · {w ? "W" : "L"} {home ? g.homeScore : g.awayScore}–{home ? g.awayScore : g.homeScore} →</Link></li>; })}
    </ol></details>}
    {unavailable.length > 0 && <details className="mt-3 text-xs"><summary className="cursor-pointer">{finished ? "Roster availability at review" : "Availability before the next round"} · {unavailable.length} injured / on IR / holding out</summary><p className="mt-2 text-[var(--color-muted)]">Current roster status; this does not establish who was unavailable at earlier kickoffs.</p>{unavailable.map((p) => <p key={p.id} className="mt-1"><PlayerLink p={p} /> · {availabilityReason(state, p)}</p>)}</details>}
    {next && opp && <div className="border-t border-[var(--color-line-soft)] pt-3 mt-3"><h3 className="text-xs font-semibold mb-2">Next: {roundLabel(next.playoffRound!)}</h3><div className="flex items-center gap-3">
      <TeamMark team={opp} size={36} /><div><div className="font-semibold">#{seed} {opp.city} {opp.name}{opponentRecord ? ` · ${recordString(opponentRecord)}` : ""}</div>
      <div className="text-xs text-[var(--color-muted)]">{next.playoffRound === "SB" ? "Neutral site · Win and take the title" : `${next.homeId === state.userTeamId ? "Home" : "Away"} · Win and advance`} · Your #{view.seed} seed</div></div>
    </div></div>}
    <div className="flex flex-wrap gap-2 mt-3">
      <Link href="/playoffs"><Button size="sm">View playoff bracket</Button></Link>
      {state.phase.startsWith("offseason-") && <Link href="/recap"><Button size="sm">Review your season</Button></Link>}
      {finished && <Link href="/history"><Button size="sm">Franchise history</Button></Link>}
    </div>
    {view.status === "eliminated" && !state.playoffs!.complete && <p className="text-xs text-[var(--color-muted)] mt-2">Your run is over. Continue league advances the remaining bracket; your result stays here.</p>}
  </Card>;
}
