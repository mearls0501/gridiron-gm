/**
 * Postseason result card: status, next opponent from stored round games,
 * box-backed facts, road wins and purity.
 *
 * Run: npx tsx lib/view/postseason.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { advance } from "../core/season/engine";
import { roundLabel } from "../core/season/playoffs";
import { Game, GameState, PlayoffRound } from "../core/types";
import { availabilityReason, hasUpcomingUserGame } from "../core/franchiseContext";
import { postseasonView } from "./postseason";
import { playoffContributions, playoffGameFacts, playoffRunContext } from "./playoffPayoff";

function ok(label: string) { console.log("ok   ", label); }

/** A league at the opening of the Wild Card round, WC games stored. */
function openPlayoffs(seed = 7): GameState {
  const st = newGame({ seed });
  advance(st);
  for (const g of st.games) {
    if (g.playoffRound !== null || g.week > 17) continue;
    g.played = true; g.homeScore = 21; g.awayScore = 14;
  }
  st.week = 18;
  advance(st);
  assert.equal(st.phase, "playoffs");
  assert.equal(st.playoffs?.round, "WC");
  return st;
}

function seedTeam(st: GameState, seed: number, conf: "AFC" | "NFC" = "AFC"): number {
  return st.playoffs!.seeds.find((s) => s.seed === seed && s.conference === conf)!.teamId;
}

function roundGames(st: GameState, round: PlayoffRound): Game[] {
  return st.games.filter((g) => g.season === st.season && g.playoffRound === round);
}

function userGame(st: GameState, round: PlayoffRound): Game {
  return roundGames(st, round).find((g) => g.homeId === st.userTeamId || g.awayId === st.userTeamId)!;
}

/** Score a game with reconciling quarters (home first). */
function score(g: Game, home: number[], away: number[]): void {
  g.played = true;
  g.homeScore = home.reduce((a, b) => a + b, 0);
  g.awayScore = away.reduce((a, b) => a + b, 0);
  g.boxScore = {
    home: {} as never, away: {} as never,
    quarters: { home, away }, scoringPlays: [], players: [],
  };
}

/** Mark the rest of a round played (home wins) and open the next one. */
function finishRound(st: GameState): void {
  const round = st.playoffs!.round;
  for (const g of roundGames(st, round)) if (!g.played) score(g, [7, 7, 7, 0], [0, 7, 0, 7]);
  advance(st);
}

const snapshot = (st: GameState) => JSON.stringify(st);

// ---- missed -----------------------------------------------------------------
{
  const st = openPlayoffs();
  const out = st.teams.find((t) => !st.playoffs!.seeds.some((s) => s.teamId === t.id))!;
  st.userTeamId = out.id;
  const v = postseasonView(st)!;
  assert.equal(v.status, "missed");
  assert.equal(v.next, null);
  assert.equal(v.title, "Your season is complete");
  assert.equal(hasUpcomingUserGame(st), false);
  ok("non-qualifier reads missed, no next game, nothing upcoming");
}

// ---- #1 bye -------------------------------------------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 1);
  const v = postseasonView(st)!;
  assert.equal(v.status, "bye");
  assert.equal(v.title, "First-round bye");
  assert.equal(v.next, null, "a bye has no stored WC game");
  assert.equal(v.awaitingDraw, false);
  assert.equal(hasUpcomingUserGame(st), true);
  ok("#1 seed in the Wild Card round reads bye and still has a game to come");
}

// ---- alive: next opponent from stored games ------------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 2);
  const stored = userGame(st, "WC");
  const v = postseasonView(st)!;
  assert.equal(v.status, "alive");
  assert.equal(v.title, `${roundLabel("WC")} up next`);
  assert.equal(v.next, stored, "next is the stored WC game object");
  assert.equal(v.next!.homeId, st.userTeamId, "#2 hosts");
  assert.equal(v.next!.awayId, seedTeam(st, 7), "#2 plays #7");
  assert.equal(hasUpcomingUserGame(st), true);
  ok("alive seed reads its next opponent from stored round games");
}

// ---- old save: round not drawn yet ---------------------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 3);
  st.games = st.games.filter((g) => g.playoffRound === null);
  const before = snapshot(st);
  const v = postseasonView(st)!;
  assert.equal(v.status, "alive");
  assert.equal(v.next, null);
  assert.equal(v.awaitingDraw, true);
  assert.match(v.detail, /matchup is set when the round opens/);
  assert.equal(hasUpcomingUserGame(st), true);
  assert.equal(snapshot(st), before, "undrawn round stays undrawn");
  ok("undrawn round shows the pending-matchup line and draws nothing");
}

// ---- eliminated -----------------------------------------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 7);
  const g = userGame(st, "WC");
  assert.equal(g.awayId, st.userTeamId);
  score(g, [10, 7, 3, 7], [7, 0, 7, 3]); // home 27, away 17
  const v = postseasonView(st)!;
  assert.equal(v.status, "eliminated");
  assert.equal(v.loss, g);
  assert.equal(v.title, `Eliminated in the ${roundLabel("WC")}`);
  assert.match(v.detail, /ended your run, 17–27\./);
  assert.equal(v.next, null);
  assert.equal(hasUpcomingUserGame(st), false);
  finishRound(st);
  assert.equal(st.playoffs!.round, "DIV");
  const later = postseasonView(st)!;
  assert.equal(later.status, "eliminated", "elimination survives the league continuing");
  assert.equal(later.games.length, 1);
  ok("loss reads eliminated with the final score and persists as the league continues");
}

// ---- champion, road wins exclude SB ----------------------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 6);
  const id = st.userTeamId;
  // Win every round as the road team (the SB is neutral-site; nominally home or away).
  for (const round of ["WC", "DIV", "CONF", "SB"] as PlayoffRound[]) {
    assert.equal(st.playoffs!.round, round);
    const g = userGame(st, round);
    assert.ok(g, `user has a ${round} game`);
    const home = g.homeId === id;
    if (round !== "SB") assert.equal(home, false, `#6 is away in ${round}`);
    const mine = [3, 7, 14, 7], theirs = [10, 7, 0, 3];
    score(g, home ? mine : theirs, home ? theirs : mine);
    finishRound(st);
  }
  assert.equal(st.playoffs!.complete, true);
  assert.equal(st.playoffs!.championId, id);
  const v = postseasonView(st)!;
  assert.equal(v.status, "champion");
  assert.equal(v.title, `${st.season} champions`);
  assert.deepEqual(v.games.map((g) => g.playoffRound), ["WC", "DIV", "CONF", "SB"]);
  const run = playoffRunContext(st, v.games);
  assert.equal(run.wins, 4);
  assert.equal(run.losses, 0);
  assert.equal(run.roadWins, 3, "three road wins; the neutral-site final is excluded");
  // Force the SB to be nominally away: still not a road win.
  const sb = v.games[3];
  if (sb.homeId === id) {
    [sb.homeId, sb.awayId] = [sb.awayId, sb.homeId];
    [sb.homeScore, sb.awayScore] = [sb.awayScore, sb.homeScore];
  }
  assert.equal(sb.awayId, id);
  assert.equal(playoffRunContext(st, v.games).roadWins, 3);
  ok("champion run: 4–0, three road wins, SB never counted as a road win");

  // Comeback facts from reconciling quarters.
  const facts = playoffGameFacts(v.games[0], id);
  assert.deepEqual(facts, ["Trailed 17–10 at halftime.", "Outscored the opponent 21–3 after halftime to win."]);
  ok("halftime and comeback facts from reconciling quarter totals");
}

// ---- facts suppressed when quarters do not reconcile ------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 2);
  const g = userGame(st, "WC");
  score(g, [0, 3, 14, 14], [10, 10, 0, 0]); // 31–20, trailed 20–3
  assert.equal(playoffGameFacts(g, st.userTeamId).length, 2);
  g.homeScore += 3; // box no longer sums to the final
  assert.deepEqual(playoffGameFacts(g, st.userTeamId), []);
  g.homeScore -= 3;
  g.boxScore!.quarters.away = [10, 10];
  assert.deepEqual(playoffGameFacts(g, st.userTeamId), [], "short period list tells no story");
  g.boxScore = null;
  assert.deepEqual(playoffGameFacts(g, st.userTeamId), []);
  ok("facts suppressed when quarter totals do not reconcile or are missing");

  // Overtime fact.
  score(g, [7, 7, 0, 3, 6], [7, 0, 7, 3, 0]);
  assert.ok(playoffGameFacts(g, st.userTeamId).includes("Decided in overtime."));
  ok("overtime period yields the overtime fact");
}

// ---- top contributors from the game's own box -----------------------------------
{
  const st = openPlayoffs();
  st.userTeamId = seedTeam(st, 2);
  const id = st.userTeamId;
  const g = userGame(st, "WC");
  score(g, [7, 7, 7, 7], [0, 7, 0, 7]);
  const roster = st.players.filter((p) => p.teamId === id);
  const qb = roster.find((p) => p.pos === "QB")!, rb = roster.find((p) => p.pos === "RB")!, wr = roster.find((p) => p.pos === "WR")!;
  const blank = { passAtt: 0, passCmp: 0, passYds: 0, passTd: 0, passInt: 0, rushAtt: 0, rushYds: 0, rushTd: 0, rec: 0, recYds: 0, recTd: 0 };
  g.boxScore!.players = [
    { ...blank, playerId: qb.id, teamId: id, started: true, passAtt: 34, passCmp: 22, passYds: 280, passTd: 2, passInt: 1 },
    { ...blank, playerId: rb.id, teamId: id, started: true, rushAtt: 18, rushYds: 91, rushTd: 1 },
    { ...blank, playerId: wr.id, teamId: id, started: true, rec: 7, recYds: 118, recTd: 1 },
    { ...blank, playerId: 999_999, teamId: g.awayId, started: true, passAtt: 40, passCmp: 30, passYds: 400 },
  ] as never;
  const c = playoffContributions(st, g);
  assert.deepEqual(c.map((x) => x.playerId), [qb.id, rb.id, wr.id], "opponent lines never appear");
  assert.equal(c[0].text, "22/34 · 280 passing yards · 2 TD · 1 INT");
  assert.equal(c[1].text, "18 carries · 91 rushing yards · 1 TD");
  assert.equal(c[2].text, "7 catches · 118 receiving yards · 1 TD");
  ok("top box contributors come from the user's lines in that game");

  // Advancing: next round read from the newly stored DIV games.
  finishRound(st);
  const v = postseasonView(st)!;
  assert.equal(v.status, "alive");
  assert.equal(st.playoffs!.round, "DIV");
  assert.equal(v.next, userGame(st, "DIV"));
  ok("after a win the next opponent is the stored Divisional game");
}

// ---- availabilityReason ------------------------------------------------------------
{
  const st = openPlayoffs();
  const p = st.players.find((x) => x.teamId === st.userTeamId && !x.status && x.injuryWeeks === 0 && !x.psychology?.holdout)!;
  assert.equal(availabilityReason(st, p), null);
  p.injuryWeeks = 2; p.injuryDesc = "Ankle";
  assert.equal(availabilityReason(st, p), "Ankle · 2w");
  p.status = "ir";
  assert.equal(availabilityReason(st, p), "On IR");
  ok("availabilityReason reports current status");
}

// ---- purity ------------------------------------------------------------------------
{
  const st = openPlayoffs();
  const cases = [seedTeam(st, 1), seedTeam(st, 2), seedTeam(st, 5, "NFC"),
    st.teams.find((t) => !st.playoffs!.seeds.some((s) => s.teamId === t.id))!.id];
  // Include an undrawn-round variant: the view must not draw it.
  const undrawn = openPlayoffs();
  undrawn.games = undrawn.games.filter((g) => g.playoffRound === null);
  for (const s of [st, undrawn]) {
    for (const team of cases) {
      s.userTeamId = team;
      const before = snapshot(s);
      const rng = s.rngState;
      const nextId = s.nextGameId;
      const v = postseasonView(s);
      if (v) {
        playoffRunContext(s, v.games);
        for (const g of v.games) { playoffGameFacts(g, team); playoffContributions(s, g); }
      }
      hasUpcomingUserGame(s);
      for (const p of s.players.filter((x) => x.teamId === team)) availabilityReason(s, p);
      assert.equal(snapshot(s), before, "state unchanged");
      assert.equal(s.rngState, rng, "rngState unchanged");
      assert.equal(s.nextGameId, nextId, "no game ids allocated");
    }
  }
  ok("views are pure: JSON state, rngState and nextGameId unchanged");
}

// ---- out-of-season ---------------------------------------------------------------
{
  const st = newGame({ seed: 7 });
  assert.equal(postseasonView(st), null);
  ok("no card before a bracket exists");
}

console.log("postseason: all ok");
