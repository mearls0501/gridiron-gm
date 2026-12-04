import { Game, GameState, PlayoffRound } from "../core/types";
import { roundLabel } from "../core/season/playoffs";

export type PostseasonStatusKind = "alive" | "bye" | "eliminated" | "champion" | "missed";

export interface PostseasonView {
  status: PostseasonStatusKind;
  title: string;
  detail: string;
  /** The user's stored, unplayed game in the open round. Null before the draw. */
  next: Game | null;
  /** True when the open round has no stored games yet (older saves). */
  awaitingDraw: boolean;
  loss: Game | null;
  seed: number | undefined;
  /** The user's played postseason games, oldest first. */
  games: Game[];
  rivalry: string | null;
  round: PlayoffRound;
}

const won = (g: Game, id: number) => (g.homeId === id ? g.homeScore > g.awayScore : g.awayScore > g.homeScore);

/**
 * The user's postseason, read from stored round games only (#194). Pure:
 * never draws a round, so an old save whose round has not opened shows
 * "matchup set when the round opens" rather than writing games.
 */
export function postseasonView(state: GameState): PostseasonView | null {
  const ps = state.playoffs;
  if (!ps || (state.phase !== "playoffs" && !state.phase.startsWith("offseason-"))) return null;
  const id = state.userTeamId;
  const seed = ps.seeds.find((s) => s.teamId === id)?.seed;
  const mine = (g: Game) => g.season === state.season && g.playoffRound !== null && (g.homeId === id || g.awayId === id);
  const games = state.games.filter((g) => mine(g) && g.played).sort((a, b) => a.week - b.week || a.id - b.id);
  const loss = games.find((g) => !won(g, id)) ?? null;
  const roundGames = ps.complete ? [] : state.games.filter((g) => g.season === state.season && g.playoffRound === ps.round);
  const next = roundGames.find((g) => !g.played && (g.homeId === id || g.awayId === id)) ?? null;

  const status: PostseasonStatusKind =
    ps.complete && ps.championId === id ? "champion"
      : loss ? "eliminated"
        : seed === undefined ? "missed"
          : ps.round === "WC" && seed === 1 && !ps.complete ? "bye"
            : "alive";
  const awaitingDraw = status === "alive" && !ps.complete && roundGames.length === 0;

  const opponentId = loss ? (loss.homeId === id ? loss.awayId : loss.homeId) : null;
  const opponent = opponentId === null ? null : state.teams[opponentId];
  const title =
    status === "champion" ? `${state.season} champions`
      : status === "eliminated" ? `Eliminated in the ${roundLabel(loss!.playoffRound!)}`
        : status === "missed" ? "Your season is complete"
          : status === "bye" ? "First-round bye"
            : `${roundLabel(ps.round)} up next`;
  const detail =
    loss ? `The ${opponent!.city} ${opponent!.name} ended your run, ${loss.homeId === id ? loss.homeScore : loss.awayScore}–${loss.homeId === id ? loss.awayScore : loss.homeScore}.`
      : status === "champion" ? "You won the title. Review the final, then plan how to defend it."
        : status === "missed" ? "You did not qualify. Your regular season is complete; review the roster and the league bracket."
          : status === "bye" ? "Your #1 seed rests during Wild Card weekend. Your Divisional opponent is decided by the remaining seeds."
            : awaitingDraw ? `Your #${seed} seed is still in contention. Your ${roundLabel(ps.round)} matchup is set when the round opens.`
              : `Your #${seed} seed is still in contention.`;

  // A verified former-coordinator connection to the opponent, from the log text the carousel writes.
  const storyOpponent = opponent ?? (next ? state.teams[next.homeId === id ? next.awayId : next.homeId] : null);
  const user = state.teams[id];
  const coach = storyOpponent?.coaches?.hc;
  const connection = storyOpponent && coach
    ? state.log.find((e) => e.season <= state.season &&
      e.text === `The ${storyOpponent.city} ${storyOpponent.name} hired ${coach.name} as head coach, poaching him from the ${user.city} ${user.name}.`)
    : null;
  const rivalry = connection
    ? `${storyOpponent!.city} is coached by your former coordinator ${coach!.name}, hired away after the ${connection.season} season.`
    : null;

  return { status, title, detail, next, awaitingDraw, loss, seed, games, rivalry, round: ps.round };
}
