/**
 * The per-club roster index is a cache, not a rule. It must never change a
 * result: same answers inside a scope as a full scan, fresh after every core
 * move, nothing outside a scope, and a season played with it is the same save
 * as a season played without it.
 *
 * Run: npx tsx lib/core/rosterIndex.test.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { newGame } from "./newGame";
import { advance } from "./season/engine";
import { advanceOffseason, isOffseason } from "./offseason";
import { cutPlayer } from "./offseason/contracts";
import {
  playerById, rosterMoved, setRosterIndexAudit, setRosterIndexEnabled, teamPool, withRosterIndex,
} from "./rosterIndex";
import { freeAgents, getPlayer, positionCount, rosterCount, teamCap, teamRoster } from "./select";
import type { GameState } from "./types";

function hash(s: GameState): string {
  const copy = { ...s } as Record<string, unknown>;
  delete copy.createdAt;
  delete copy.updatedAt;
  return createHash("sha256").update(JSON.stringify(copy)).digest("hex");
}

function fullScanCount(s: GameState, teamId: number): number {
  return s.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect && p.status !== "ir" && p.status !== "ps").length;
}

/** One regular season, the playoffs and the whole offseason. */
function playYear(s: GameState): void {
  let g = 0;
  while (s.phase !== "offseason-recap" && g++ < 60) advance(s);
  let o = 0;
  while (isOffseason(s.phase) && o++ < 20) advanceOffseason(s);
}

// --- Outside a scope nothing is indexed.
{
  const s = newGame({ seed: 4242 });
  assert.equal(teamPool(s, 0), s.players, "outside a scope the pool is the whole array");
  // A hand move outside a scope is always seen.
  const p = s.players.find((x) => x.teamId === 0 && !x.prospect)!;
  const before = rosterCount(s, 1);
  p.teamId = 1;
  assert.equal(rosterCount(s, 1), before + (p.status === "ir" || p.status === "ps" ? 0 : 1));
}

// --- Inside a scope: same answers, fresh after core moves and appends.
{
  const s = newGame({ seed: 4243 });
  setRosterIndexAudit(true);
  withRosterIndex(s, () => {
    for (const t of s.teams) {
      assert.equal(rosterCount(s, t.id), fullScanCount(s, t.id));
      assert.deepEqual(
        teamRoster(s, t.id).map((p) => p.id),
        s.players.filter((p) => p.teamId === t.id && !p.retired && !p.prospect).map((p) => p.id),
      );
    }
    assert.notEqual(teamPool(s, 0), s.players, "inside a scope the pool is the club's bucket");

    // A core cut moves him to the free-agent bucket at once.
    const victim = teamRoster(s, 3).find((p) => p.status !== "ir" && p.status !== "ps")!;
    const n = rosterCount(s, 3);
    const capBefore = teamCap(s, 3).players;
    assert.ok(cutPlayer(s, victim.id).ok);
    assert.equal(rosterCount(s, 3), n - 1);
    assert.equal(teamCap(s, 3).players, capBefore - 1);
    assert.ok(freeAgents(s).includes(victim) || (s.waivers ?? []).some((w) => w.playerId === victim.id));

    // An appended player is seen without a call.
    const clone = { ...victim, id: s.nextPlayerId++, teamId: 5 };
    s.players.push(clone);
    assert.equal(getPlayer(s, clone.id), clone);
    assert.ok(teamPool(s, 5).includes(clone));

    // A hand write inside a scope is caught by the audit, and `rosterMoved` heals it.
    const mover = teamRoster(s, 7)[0];
    mover.teamId = 8;
    assert.throws(() => positionCount(s, 8, mover.pos), /stale bucket/);
    rosterMoved(s);
    assert.ok(teamPool(s, 8).includes(mover));
    assert.equal(playerById(s, mover.id), mover);
  });
  setRosterIndexAudit(false);
}

// --- A replaced array is re-read, and the next outer scope starts fresh.
{
  const s = newGame({ seed: 4244 });
  withRosterIndex(s, () => {
    assert.equal(rosterCount(s, 2), fullScanCount(s, 2));
    s.players = s.players.filter((p) => p.teamId !== 2);
    assert.equal(rosterCount(s, 2), 0);
  });
  // Between scopes the user moves a man by hand; the next scope must see it.
  const p = s.players.find((x) => x.teamId === 4 && !x.prospect && x.status !== "ir" && x.status !== "ps")!;
  p.teamId = 2;
  withRosterIndex(s, () => assert.equal(rosterCount(s, 2), 1));
}

// --- A year played with the index is the same save as a year without it.
{
  const indexed = newGame({ seed: 4245 });
  const plain = newGame({ seed: 4245 });
  setRosterIndexAudit(true);
  playYear(indexed);
  setRosterIndexAudit(false);
  setRosterIndexEnabled(false);
  playYear(plain);
  setRosterIndexEnabled(true);
  assert.equal(indexed.phase, "preseason");
  assert.equal(indexed.rngState, plain.rngState);
  assert.equal(hash(indexed), hash(plain), "a season with the index must be byte-identical");
}

console.log("ok    rosterIndex — buckets match full scans; a season is byte-identical with and without");
