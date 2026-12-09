import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { postseasonView } from "@/lib/view/postseason";
import { playoffContributions, playoffGameFacts, playoffRunContext } from "@/lib/view/playoffPayoff";
import { roundLabel } from "@/lib/core/season/playoffs";
import { computeRecords, recordString } from "@/lib/core/select";
import { availabilityReason, hasUpcomingUserGame } from "@/lib/core/franchiseContext";
import { ledgerSeasonCounts } from "@/lib/view/ledger";
import { Button, Card, Pill, PlayerLink, TeamMark } from "@/components/ui";

/**
 * The user's postseason in one card: status (alive, #1 bye, eliminated,
 * champion, missed), the latest result with box-backed facts, the playoff
 * path, and the next stored matchup. Read-only.
 */
export function PostseasonStatus({ state, compact = false }: {
  state: GameState;
  /** One line under the phase action (Season Review): result, box score, history. */
  compact?: boolean;
}) {
  const view = postseasonView(state);
  if (!view) return null;
  const id = state.userTeamId;
  const user = state.teams[id];
  const next = view.next;
  const opp = next ? state.teams[next.homeId === id ? next.awayId : next.homeId] : null;
  const opponentRecord = opp ? computeRecords(state, state.season).get(opp.id) : null;
  const oppSeed = opp ? state.playoffs!.seeds.find((s) => s.teamId === opp.id)?.seed : null;
  const latest = view.games.at(-1);
  const won = latest ? (latest.homeId === id ? latest.homeScore > latest.awayScore : latest.awayScore > latest.homeScore) : false;
  const run = playoffRunContext(state, view.games);
  const facts = latest ? playoffGameFacts(latest, id) : [];
  const contributions = latest ? playoffContributions(state, latest) : [];
  const finished = view.status === "champion" || view.status === "eliminated" || view.status === "missed";
  const advanced = !finished && !!latest && won;
  const title = advanced ? `${roundLabel(latest!.playoffRound!)} won — you're through` : view.title;
  const upcoming = hasUpcomingUserGame(state);
  const moves = ledgerSeasonCounts(state, state.season);
  const unavailable = state.players
    .filter((p) => p.teamId === id && !p.retired && !p.prospect && p.status !== "ps")
    .map((p) => ({ p, reason: availabilityReason(state, p) }))
    .filter((x): x is { p: typeof x.p; reason: string } => x.reason !== null);

  if (compact) {
    const opponent = latest ? state.teams[latest.homeId === id ? latest.awayId : latest.homeId] : null;
    const us = latest ? (latest.homeId === id ? latest.homeScore : latest.awayScore) : 0;
    const them = latest ? (latest.homeId === id ? latest.awayScore : latest.homeScore) : 0;
    return (
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] px-4 py-2.5 text-sm"
        data-postseason-compact
      >
        <span className="font-medium">{view.title}</span>
        {latest && opponent && (
          <span className="text-[var(--color-muted)] tnum">
            {roundLabel(latest.playoffRound!)} · {won ? "W" : "L"} {us}–{them} vs {opponent.abbr}
          </span>
        )}
        {latest && (
          <Link href={`/game/${latest.id}`} className="text-xs text-[var(--color-accent)]">Box score →</Link>
        )}
        <Link href="/playoffs" className="text-xs text-[var(--color-accent)]">Bracket →</Link>
      </div>
    );
  }

  return (
    <Card title={title} subtitle={`${state.season} postseason`}>
      {view.status === "champion" && (
        <div className="flex items-center gap-3 mb-3">
          <TeamMark team={user} size={52} />
          <div>
            <Pill tone="good">Title secured</Pill>
            <p className="text-lg font-semibold mt-1">{user.city} {user.name}</p>
          </div>
        </div>
      )}

      {latest && (
        <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface-2)] p-3 mb-3" aria-label="Latest playoff result">
          <p className="text-xs text-[var(--color-muted)]">
            {roundLabel(latest.playoffRound!)} · {latest.playoffRound === "SB" ? "Neutral site" : latest.homeId === id ? "Home" : "Away"}
          </p>
          <p className="text-xl font-semibold tnum mt-1">
            {won ? "W" : "L"} · {state.teams[latest.awayId].abbr} {latest.awayScore}–{latest.homeScore} {state.teams[latest.homeId].abbr}
          </p>
          {facts.map((fact) => <p key={fact} className="text-sm mt-1">{fact}</p>)}
          <Link href={`/game/${latest.id}`} className="text-xs text-[var(--color-accent)] inline-block mt-2">
            {view.status === "champion" ? "Championship box score" : view.loss ? "Elimination box score" : "Round box score"} →
          </Link>
        </div>
      )}
      {latest && !latest.boxScore && (
        <p className="text-xs text-[var(--color-muted)] mb-3">
          Detailed box evidence is unavailable in this save. The recorded result and path are retained.
        </p>
      )}

      <p className="text-sm">{advanced ? `You advanced from the ${roundLabel(latest!.playoffRound!)}. ${view.detail}` : view.detail}</p>
      <p className="text-xs text-[var(--color-muted)] mt-2 tnum">
        {run.record ? `${run.record} regular season · ` : ""}
        {view.seed ? `#${view.seed} seed · ` : ""}
        {run.wins}–{run.losses} postseason
        {run.roadWins ? ` · ${run.roadWins} road win${run.roadWins === 1 ? "" : "s"}` : ""}
      </p>
      {view.rivalry && <p className="mt-2 text-xs text-[var(--color-muted)]">{view.rivalry}</p>}

      {contributions.length > 0 && (
        <div className="mt-3 space-y-1">
          <h3 className="text-xs font-semibold">From the {roundLabel(latest!.playoffRound!)} box</h3>
          {contributions.map((c) => (
            <p key={c.key} className="text-xs">
              {c.player ? <PlayerLink p={c.player} /> : `Player #${c.playerId}`} · {c.text}
            </p>
          ))}
        </div>
      )}

      {(view.games.length > 0 || view.seed === 1) && (
        <details className="mt-3 text-xs" open={finished}>
          <summary className="cursor-pointer font-semibold">Your playoff path</summary>
          <ol className="space-y-2 mt-2">
            {view.seed === 1 && <li>Wild Card · #1 seed bye</li>}
            {view.games.map((g) => {
              const home = g.homeId === id;
              const opponent = state.teams[home ? g.awayId : g.homeId];
              const w = home ? g.homeScore > g.awayScore : g.awayScore > g.homeScore;
              return (
                <li key={g.id}>
                  <Link href={`/game/${g.id}`} className="text-[var(--color-accent)]">
                    {roundLabel(g.playoffRound!)} · {g.playoffRound === "SB" ? "Neutral" : home ? "Home" : "Away"} vs {opponent.city} · {w ? "W" : "L"} {home ? g.homeScore : g.awayScore}–{home ? g.awayScore : g.homeScore} →
                  </Link>
                </li>
              );
            })}
          </ol>
        </details>
      )}

      {unavailable.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer">
            {upcoming ? "Availability before the next round" : "Roster availability at review"} · {unavailable.length} unavailable
          </summary>
          <p className="mt-2 text-[var(--color-muted)]">Current roster status; this does not establish who was unavailable at earlier kickoffs.</p>
          {unavailable.map(({ p, reason }) => (
            <p key={p.id} className="mt-1"><PlayerLink p={p} /> · {reason}</p>
          ))}
        </details>
      )}

      {next && opp && (
        <div className="border-t border-[var(--color-line-soft)] pt-3 mt-3">
          <h3 className="text-xs font-semibold mb-2">Next: {roundLabel(next.playoffRound!)}</h3>
          <div className="flex items-center gap-3">
            <TeamMark team={opp} size={36} />
            <div>
              <div className="font-semibold">
                {oppSeed ? `#${oppSeed} ` : ""}{opp.city} {opp.name}{opponentRecord ? ` · ${recordString(opponentRecord)}` : ""}
              </div>
              <div className="text-xs text-[var(--color-muted)]">
                {next.playoffRound === "SB" ? "Neutral site · Win and take the title" : `${next.homeId === id ? "Home" : "Away"} · Win and advance`} · Your #{view.seed} seed
              </div>
            </div>
          </div>
        </div>
      )}
      {view.awaitingDraw && (
        <div className="border-t border-[var(--color-line-soft)] pt-3 mt-3 text-xs text-[var(--color-muted)]">
          Next: {roundLabel(view.round)} · matchup set when the round opens.
        </div>
      )}

      {(moves.yours > 0 || moves.game > 0) && (
        <p className="text-xs text-[var(--color-muted)] mt-3" data-postseason-ledger>
          On record for {state.season}: {moves.yours} move{moves.yours === 1 ? "" : "s"} of yours and {moves.game} the game made for your club.{" "}
          <Link href={`/history?season=${state.season}#ledger`} className="text-[var(--color-accent)]">See them beside each other →</Link>
        </p>
      )}

      <div className="flex flex-wrap gap-2 mt-3">
        <Link href="/playoffs"><Button size="sm">View playoff bracket</Button></Link>
        {state.phase.startsWith("offseason-") && <Link href="/recap"><Button size="sm">Review your season</Button></Link>}
        {finished && <Link href="/history"><Button size="sm">Franchise history</Button></Link>}
      </div>
      {view.status === "eliminated" && !state.playoffs!.complete && (
        <p className="text-xs text-[var(--color-muted)] mt-2">
          Your run is over. Continue league advances the remaining bracket; your result stays here.
        </p>
      )}
    </Card>
  );
}
