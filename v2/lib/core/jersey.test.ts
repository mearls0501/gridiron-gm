/**
 * Jersey numbers: assignment uniqueness, migrate determinism, retire action.
 *
 * Child stream only — parent rngState must not move.
 *
 * Run: npx tsx lib/core/jersey.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { createNewGame } from "./generate";
import { decodeSave, encodeSave } from "../store/codec";
import { migrate } from "../store/save";
import { runRecap } from "./offseason";
import { blankSeasonLine } from "./season/stats";
import { GameState, Player } from "./types";
import { resolveWaivers } from "./waivers";
import {
  HOF_RETIRE_SEASONS,
  JERSEY_NUMBERS,
  assignJerseyOnJoin,
  ensureJerseyNumbers,
  hasFreeJersey,
  isLegalJersey,
  maybeRetireNumbersForHallOfFame,
  preferredJersey,
  retireUserNumber,
} from "./jersey";

function ok(label: string) { console.log("ok   ", label); }

function stripJerseys(state: GameState): GameState {
  const raw = JSON.parse(JSON.stringify(state)) as GameState;
  delete raw.jerseyRetireSeason;
  for (const p of raw.players) delete p.number;
  for (const t of raw.teams) delete t.retiredNumbers;
  return raw;
}

function clubNumbers(state: GameState, teamId: number): number[] {
  return state.players
    .filter((p) => p.teamId === teamId && typeof p.number === "number")
    .map((p) => p.number as number);
}

function snapshot(state: GameState): string {
  return JSON.stringify({
    players: state.players.map((p) => [p.id, p.number]),
    retired: state.teams.map((t) => [t.id, t.retiredNumbers ?? []]),
    rng: state.rngState,
  });
}

{
  const st = newGame({ seed: 21 });
  for (const t of st.teams) {
    const nums = clubNumbers(st, t.id);
    assert.equal(new Set(nums).size, nums.length, `${t.abbr} numbers are unique`);
    for (const p of st.players.filter((x) => x.teamId === t.id)) {
      assert.equal(typeof p.number, "number", `${p.id} has a number`);
      assert.equal(isLegalJersey(p.pos, p.number!), true, `${p.pos} #${p.number} is legal`);
    }
  }
  for (const p of st.players.filter((x) => x.teamId === null)) {
    assert.equal(typeof p.number, "number", `unrostered ${p.id} has a preferred number`);
    assert.equal(isLegalJersey(p.pos, p.number!), true);
  }
  ok("assignment is unique per club and position-legal");
}

{
  const a = createNewGame({ seed: 22 });
  const before = a.rngState;
  ensureJerseyNumbers(a);
  assert.equal(a.rngState, before, "ensure must not move the parent stream");
  const b = newGame({ seed: 22 });
  assert.equal(b.rngState, newGame({ seed: 22 }).rngState);
  ok("child stream does not move parent rngState");
}

{
  const live = newGame({ seed: 23 });
  const parent = live.rngState;
  const old = stripJerseys(decodeSave(encodeSave(live)));
  for (const p of old.players) assert.equal(p.number, undefined);
  const first = migrate(old);
  assert.equal(first.rngState, parent, "migrate does not touch parent RNG");
  const nums1 = snapshot(first);
  const old2 = stripJerseys(decodeSave(encodeSave(live)));
  old2.rngState = parent;
  const second = migrate(old2);
  assert.equal(snapshot(second), nums1, "migrate is deterministic");
  assert.equal(
    preferredJersey(live.seed, live.players[0]!.id, live.players[0]!.pos),
    preferredJersey(live.seed, live.players[0]!.id, live.players[0]!.pos),
  );
  ok("migrate assigns deterministically from (seed, jersey, playerId)");
}

{
  const st = newGame({ seed: 24 });
  const p = st.players.find((x) => x.teamId === st.userTeamId && !x.retired && !x.prospect);
  assert.ok(p, "need a rostered player");
  const worn = p.number;
  assert.equal(typeof worn, "number");
  const res = retireUserNumber(st, p.id);
  assert.equal(res.ok, true);
  if (res.ok) assert.equal(res.number, worn);
  const wall = st.teams[st.userTeamId].retiredNumbers ?? [];
  assert.equal(wall.some((r) => r.number === worn && r.playerId === p.id && r.reason === "user"), true);
  assert.equal(st.jerseyRetireSeason, st.season);
  assert.notEqual(p.number, worn, "wearer is reassigned off the retired number");
  assert.equal(clubNumbers(st, st.userTeamId).includes(worn!), false);

  const other = st.players.find(
    (x) => x.teamId === st.userTeamId && x.id !== p.id && !x.retired && !x.prospect
  );
  assert.ok(other);
  const again = retireUserNumber(st, other.id);
  assert.equal(again.ok, false);
  assert.equal(again.ok === false && again.reason.includes("one number per season"), true);
  ok("user retire writes the wall and is one per season");
}

{
  const st = newGame({ seed: 25 });
  const before = (st.teams[st.userTeamId].retiredNumbers ?? []).length;
  maybeRetireNumbersForHallOfFame(st);
  assert.equal((st.teams[st.userTeamId].retiredNumbers ?? []).length, before, "no-op without hallOfFame");

  const p = st.players.find((x) => x.teamId === st.userTeamId && x.pos === "QB" && !x.prospect)!;
  const lines = [];
  for (let i = 0; i < HOF_RETIRE_SEASONS; i++) {
    const line = blankSeasonLine(st.season - HOF_RETIRE_SEASONS + i, st.userTeamId);
    line.games = 16;
    lines.push(line);
  }
  p.stats = lines;
  const n = p.number;
  st.hallOfFame = [{
    playerId: p.id,
    inductedSeason: st.season,
    teamId: st.userTeamId,
    seasons: HOF_RETIRE_SEASONS,
    firstSeason: lines[0]!.season,
    lastSeason: lines[lines.length - 1]!.season,
    championships: 0,
  }];
  maybeRetireNumbersForHallOfFame(st);
  const wall = st.teams[st.userTeamId].retiredNumbers ?? [];
  assert.equal(wall.some((r) => r.number === n && r.reason === "hof"), true);
  ok("HOF hook no-ops until hallOfFame is present, then retires at 8 seasons");
}

{
  const st = newGame({ seed: 28 });
  st.phase = "offseason-recap";
  st.season = 2032;
  const p = st.players.find((x) => x.teamId === st.userTeamId && !x.prospect && !x.retired)!;
  const n = p.number;
  const years = [2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027];
  p.stats = years.map((season) => {
    const line = blankSeasonLine(season, st.userTeamId);
    line.games = 16;
    line.gamesStarted = 16;
    return line;
  });
  p.retired = true;
  p.teamId = null;
  p.prospect = false;
  p.retiredSeason = 2027;
  p.eliteSeasons = 8;
  p.number = n;
  runRecap(st);
  assert.equal((st.hallOfFame ?? []).some((e) => e.playerId === p.id), true, "recap inducts");
  const wall = st.teams[st.userTeamId].retiredNumbers ?? [];
  assert.equal(wall.some((r) => r.number === n && r.playerId === p.id && r.reason === "hof"), true);
  ok("runRecap induction retires the number at a club with 8 seasons");
}

{
  const st = newGame({ seed: 26 });
  const fa = st.players.find((x) => x.teamId === null && !x.retired && !x.prospect);
  assert.ok(fa);
  const club = st.userTeamId;
  const taken = new Set(clubNumbers(st, club));
  fa.teamId = club;
  assignJerseyOnJoin(st, fa);
  assert.equal(typeof fa.number, "number");
  assert.equal(isLegalJersey(fa.pos, fa.number!), true);
  assert.equal(taken.has(fa.number!), false, "join does not collide");
  ok("assign on join is unique against the live club");
}

{
  // Visual review 2026-12-09: three #77s on one roster. A trade, claim or
  // re-sign carries the old number onto the new club, and the store pass
  // kept every holder of a legal number, not just the first one.
  const st = newGame({ seed: 20261209 });
  const club = st.userTeamId;
  const ol = st.players
    .filter((p) => p.teamId === club && (p.pos === "OT" || p.pos === "OG" || p.pos === "C"))
    .sort((x, y) => x.id - y.id)
    .slice(0, 3);
  assert.equal(ol.length, 3);
  for (const p of ol) p.number = 77;
  const qbs = st.players.filter((p) => p.teamId === club && p.pos === "QB").sort((x, y) => x.id - y.id);
  qbs[1].number = qbs[0].number;
  const rng = st.rngState;
  ensureJerseyNumbers(st);
  for (const t of st.teams) {
    const nums = clubNumbers(st, t.id);
    assert.equal(new Set(nums).size, nums.length, `${t.abbr} has no duplicate numbers after the pass`);
  }
  assert.equal(ol[0].number, 77, "the lowest id keeps the shared number");
  assert.notEqual(ol[1].number, 77);
  assert.notEqual(ol[2].number, 77);
  for (const p of [...ol, ...qbs]) assert.equal(isLegalJersey(p.pos, p.number!), true);
  assert.equal(st.rngState, rng, "repair draws no parent RNG");
  const again = snapshot(st);
  ensureJerseyNumbers(st);
  assert.equal(snapshot(st), again, "the pass is idempotent");
  const twin = newGame({ seed: 20261209 });
  for (const p of twin.players.filter((x) => ol.some((o) => o.id === x.id))) p.number = 77;
  const twinQbs = twin.players.filter((p) => p.teamId === club && p.pos === "QB").sort((x, y) => x.id - y.id);
  twinQbs[1].number = twinQbs[0].number;
  ensureJerseyNumbers(twin);
  assert.equal(snapshot(twin), again, "the repair is deterministic");
  ok("the store pass repairs duplicate numbers on one roster");
}

{
  const a = newGame({ seed: 27 });
  const b = newGame({ seed: 27 });
  assert.deepEqual(
    a.players.map((p: Player) => p.number),
    b.players.map((p: Player) => p.number),
  );
  ok("same seed same numbers");
}

// Playtest 3 (2028 cutdown save): one camp week of waiver claims stashed cuts
// on a CPU practice squad while the club already carried 90 in camp, plus IR.
// MIN held 104 men for 100 numbers, so two pairs had to share. Every move
// that puts a man on a club now hands him a free number, and a club with no
// number left does not stash: he clears to free agency instead.
{
  /** A clean, cheap, young cut nobody else wants, on the wire from `teamId`. */
  const wire = (st: GameState, teamId: number): Player => {
    const p = st.players.find((x) => x.teamId === null && !x.retired && !x.prospect)!;
    p.pos = "WR"; p.ovr = 20; p.pot = 20; p.ceiling = 20; p.age = 22; p.yearsPro = 0;
    p.draftedRound = null; p.contract = null;
    st.waivers = [{ playerId: p.id, originalTeamId: teamId, bookedAtCut: true }];
    return p;
  };
  /** Carry `n` men on the club: extra free agents parked on IR. */
  const carry = (st: GameState, teamId: number, n: number): void => {
    const pool = st.players.filter((x) => x.teamId === null && !x.retired && !x.prospect);
    let have = st.players.filter((x) => x.teamId === teamId).length;
    for (const x of pool) {
      if (have >= n) break;
      x.teamId = teamId; x.status = "ir"; x.irSeason = st.season; x.irGames = 0;
      assignJerseyOnJoin(st, x);
      have++;
    }
    assert.equal(st.players.filter((x) => x.teamId === teamId).length, n);
  };

  for (const [carried, stashed] of [[JERSEY_NUMBERS - 1, true], [JERSEY_NUMBERS, false]] as const) {
    const st = newGame({ seed: 20261214 });
    st.phase = "offseason-final";
    const cpu = st.teams.find((t) => t.id !== st.userTeamId)!.id;
    carry(st, cpu, carried);
    const p = wire(st, cpu);
    // His old club's number is taken on this club.
    p.number = st.players.find((x) => x.teamId === cpu && x.pos === "WR")!.number;
    assert.equal(hasFreeJersey(st, cpu), stashed, `${carried} carried: a number is free`);
    const rng = st.rngState;
    resolveWaivers(st);
    assert.equal(st.rngState, rng, "no parent draw");
    assert.equal(p.teamId, stashed ? cpu : null, stashed ? "stashed on his squad" : "cleared to free agency");
    const nums = clubNumbers(st, cpu);
    assert.ok(nums.length <= JERSEY_NUMBERS, `${carried} carried: at most ${JERSEY_NUMBERS} men`);
    assert.equal(new Set(nums).size, nums.length, `${carried} carried: no two men share a number`);
    if (stashed) assert.equal(isLegalJersey(p.pos, p.number!), true);
  }
  ok("a club with no free number does not stash; a stash takes a free number");

  // A claim hands the claimed man a free number on his new club.
  const st = newGame({ seed: 20261215 });
  const user = st.userTeamId;
  const from = st.teams.find((t) => t.id !== user)!.id;
  const p = st.players.find((x) => x.teamId === from && x.pos === "WR" && !x.status)!;
  const mine = st.players.find((x) => x.teamId === user && x.pos === "WR")!;
  const cut = st.players.find((x) => x.teamId === user && x.pos === "OT" && x.id !== mine.id)!;
  cut.teamId = null; // room on the 53
  p.number = mine.number;
  p.teamId = null;
  p.ovr = 20; p.pot = 20; p.ceiling = 20; // only the user wants him
  p.contract = { ...p.contract!, baseSalary: p.contract!.baseSalary.map(() => 800_000), signingBonus: 0, guaranteedYears: 0 };
  st.waivers = [{ playerId: p.id, originalTeamId: from, claims: [user], bookedAtCut: true }];
  resolveWaivers(st);
  assert.equal(p.teamId, user, "the claim landed");
  assert.notEqual(p.number, mine.number, "he does not keep a number his new club already wears");
  const nums = clubNumbers(st, user);
  assert.equal(new Set(nums).size, nums.length, "no two men share a number");
  ok("a waiver claim takes a free number");
}
