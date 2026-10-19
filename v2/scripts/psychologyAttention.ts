/** Report-only passive-franchise census. No new bands or simulation writes. */
import { writeFileSync } from "node:fs";
import { newGame } from "../lib/core/newGame";
import { advance } from "../lib/core/season/engine";
import { advanceOffseason, isOffseason } from "../lib/core/offseason";
import { isActiveRoster } from "../lib/core/select";
import { isHoldoutInactive } from "../lib/core/psychology";
import { GameState, STARTERS } from "../lib/core/types";

const seasons = Number(process.argv[2] ?? 3);
const seeds = process.argv.slice(3).map(Number);
if (!seeds.length) seeds.push(12345, 54321, 98765);
if (!Number.isInteger(seasons) || seasons < 1 || seeds.some(seed => !Number.isSafeInteger(seed))) throw Error("Expected positive integer seasons and integer seeds");
type Episode = { playerId: number; teamId: number; kind: string; season: number; week: number; lastSeason: number; lastWeek: number; observations: number; games: number; snaps: number; starterSlotGames: number; injuryOverlap: number; ended: boolean };
const results = [];
for (const seed of seeds) {
  const state = newGame({ seed, userTeamId: 4 });
  const episodes = new Map<string, Episode>();
  const active = new Map<number, string>();
  let missed = 0, overlap = 0, starterSlots = 0, games = 0;
  const keyFor = (p: GameState["players"][number]) => `${p.id}:${p.psychology?.holdout ? "holdout" : "tradeRequest"}:${p.psychology?.teamId}:${p.psychology?.filedSeason}:${p.psychology?.filedWeek}`;
  function observe() {
    const now = new Set<number>();
    for (const p of state.players) {
      const psy = p.psychology;
      if (p.retired || p.prospect || p.teamId === null || (!psy?.holdout && !psy?.tradeRequest)) continue;
      now.add(p.id);
      const key = keyFor(p), old = active.get(p.id);
      if (old && old !== key) episodes.get(old)!.ended = true;
      active.set(p.id, key);
      const row = episodes.get(key) ?? { playerId: p.id, teamId: p.teamId, kind: psy.holdout ? "holdout" : "tradeRequest", season: psy.filedSeason ?? state.season, week: psy.filedWeek ?? state.week, lastSeason: state.season, lastWeek: state.week, observations: 0, games: 0, snaps: 0, starterSlotGames: 0, injuryOverlap: 0, ended: false };
      row.lastSeason = state.season; row.lastWeek = state.week; row.observations++;
      episodes.set(key, row);
    }
    for (const [id, key] of active) if (!now.has(id)) { episodes.get(key)!.ended = true; active.delete(id); }
  }
  for (let year = 0; year < seasons; year++) {
    let guard = 0;
    while (state.phase !== "offseason-recap" && guard++ < 50) {
      observe();
      const kickoff: { id: number; key: string; gameId: number }[] = [];
      advance(state, (s, slate) => {
        const playing = new Map(slate.flatMap(g => [[g.homeId, g.id], [g.awayId, g.id]] as [number, number][]));
        for (const p of s.players) {
          if (p.teamId === null || p.retired || p.prospect || !isActiveRoster(p) || !playing.has(p.teamId)) continue;
          games++;
          const held = isHoldoutInactive(s as GameState, p);
          const starter = (s.teams[p.teamId].depthChart[p.pos] ?? []).indexOf(p.id);
          if (held) { missed++; if (p.injuryWeeks > 0) overlap++; if (starter >= 0 && starter < STARTERS[p.pos]) starterSlots++; }
          const key = keyFor(p), row = episodes.get(key);
          if (row && (p.psychology?.holdout || p.psychology?.tradeRequest)) {
            row.games++; if (p.injuryWeeks > 0) row.injuryOverlap++;
            if (starter >= 0 && starter < STARTERS[p.pos]) row.starterSlotGames++;
            kickoff.push({ id: p.id, key, gameId: playing.get(p.teamId)! });
          }
        }
      });
      for (const r of kickoff) episodes.get(r.key)!.snaps += state.games.find(g => g.id === r.gameId)?.boxScore?.players.find(p => p.playerId === r.id)?.snaps ?? 0;
      observe();
    }
    if (state.phase !== "offseason-recap") throw Error("Season did not finish");
    if (year < seasons - 1) {
      let off = 0;
      while (isOffseason(state.phase) && off++ < 12) { observe(); advanceOffseason(state); observe(); }
      if (isOffseason(state.phase)) throw Error("Offseason did not finish");
    }
    console.error(`seed ${seed}: completed season ${year + 1}/${seasons}`);
  }
  const rows = [...episodes.values()];
  const summary = (subset: Episode[]) => {
    const seen = new Set<string>(); let repeatEpisodes = 0, sameSeasonRepeatEpisodes = 0;
    const perSeason = new Set<string>();
    for (const e of subset) {
      const identity = `${e.playerId}:${e.teamId}:${e.kind}`;
      if (seen.has(identity)) repeatEpisodes++;
      if (perSeason.has(`${identity}:${e.season}`)) sameSeasonRepeatEpisodes++;
      seen.add(identity); perSeason.add(`${identity}:${e.season}`);
    }
    return { episodes: subset.length, repeatEpisodes, sameSeasonRepeatEpisodes, ongoingAtEnd: subset.filter(e => !e.ended).length, regularPlayerGamesWithDemand: subset.reduce((n,e) => n+e.games,0), actualSnapsInThoseGames: subset.reduce((n,e) => n+e.snaps,0), starterSlotGames: subset.reduce((n,e) => n+e.starterSlotGames,0), persistedAcrossSeasons: subset.filter(e => e.lastSeason > e.season).length };
  };
  results.push({ seed, seasons, policy: "Normal advance/advanceOffseason; user club 4 makes no discretionary remedies. REG kickoff only; byes excluded. No counterfactual snaps or causality inferred.", regularActiveRosterPlayerGames: games, holdoutInactivePlayerGames: missed, holdoutInjuryOverlap: overlap, holdoutStarterSlotGames: starterSlots, holdouts: summary(rows.filter(e => e.kind === "holdout")), tradeRequests: summary(rows.filter(e => e.kind === "tradeRequest")), userHoldouts: summary(rows.filter(e => e.kind === "holdout" && e.teamId === 4)), userTradeRequests: summary(rows.filter(e => e.kind === "tradeRequest" && e.teamId === 4)), rows });
}
const json = JSON.stringify(results, null, 2);
if (process.env.ATTENTION_REPORT) writeFileSync(process.env.ATTENTION_REPORT, json);
console.log(JSON.stringify(results.map(({ rows, ...summary }) => summary), null, 2));
