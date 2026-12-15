import type { Game, Team } from "../core/types";
import { homeGround, stadiumImage } from "./stadium";

// Broadcast slots are presentation only. Use immutable matchup data so a
// result, a reload or a change in the order of games cannot move kickoff.
function slotRank(g: Game) {
  let x = Math.imul(g.season, 1009) + g.week * 1024 + g.homeId * 32 + g.awayId;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

export function nightGame(game: Game, games: readonly Game[]) {
  if (game.playoffRound === "SB") return true;
  const count = game.playoffRound === "CONF" ? 1 : game.playoffRound ? 2 : 3;
  const rank = slotRank(game);
  let earlier = 0;
  for (const other of games) {
    if (other.season !== game.season || other.week !== game.week || other.id === game.id) continue;
    if (slotRank(other) < rank && ++earlier === count) return false;
  }
  return true;
}

export function gameSky(game: Game, home: Team, games: readonly Game[]) {
  const night = nightGame(game, games);
  const venue = homeGround(home);
  const weather = game.conditions?.weather;
  const indoors = weather?.dome || (venue && ["vault", "tracks", "halo", "shed", "ridge", "iris", "dome"].includes(venue.roof));
  const precip = indoors ? "none" : weather?.precip ?? "none";
  const alternate = venue && (venue.light === "night") !== night;
  const image = alternate
    ? `/teams/${home.abbr.toLowerCase()}-${night ? "night" : "day"}.webp`
    : stadiumImage(home, "bowl");
  return { night, image, precip, wind: weather?.wind ?? 0, round: game.playoffRound };
}

export type GameSky = ReturnType<typeof gameSky>;
