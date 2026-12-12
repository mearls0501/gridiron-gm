/**
 * A CPU club prices a quarterback by the job he would have (playtest 3, M2):
 * behind a paid starter he is a backup, paid at most BACKUP_QB_APY_SHARE of
 * the cap (`docs/nfl-reference.md` §2.7d). A clear upgrade, or a better man
 * behind an old or expiring starter, is a starter, and the club releases
 * the paid incumbent rather than carry both.
 *
 * Run: npx tsx lib/core/qbPlan.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "./newGame";
import { Rng } from "./rng";
import { makeContract } from "./generate";
import { contractApy } from "./contractApy";
import { REPLACEMENT_OVR } from "./frontOffice";
import { teamCap } from "./select";
import { GameState, Player } from "./types";
import { BACKUP_QB_APY_SHARE, cpuQbPlan, draftQbBar, QB_CLEAR_UPGRADE, QB_SUCCESSION_AGE, QB_SUCCESSION_OPEN } from "./qbPlan";
import { cpuResign } from "./offseason/contracts";
import { ensureFaState, openCpuBidding } from "./offseason/freeAgency";
import { runFreeAgencyOpen } from "./offseason";

function ok(label: string) { console.log("ok   ", label); }

const rng = new Rng(7);

function cpuClub(st: GameState): number {
  return st.teams.find((t) => t.id !== st.userTeamId)!.id;
}

/** Strip the club's QB room and install one QB on a deal at `share` of the cap. */
function soleQb(
  st: GameState, teamId: number, ovr: number, age: number, share: number, years: number, guaranteed = 0,
): Player {
  const qbs = st.players.filter((p) => p.teamId === teamId && p.pos === "QB" && !p.retired && !p.prospect);
  for (const q of qbs.slice(1)) { q.teamId = null; q.retired = true; }
  const q = qbs[0];
  q.ovr = ovr;
  q.age = age;
  const cap = teamCap(st, teamId).cap;
  q.contract = makeContract(rng, Math.round(cap * share), years, st.season, guaranteed);
  return q;
}

function streetQb(st: GameState, ovr: number, age = 27): Player {
  const q = st.players.find((p) => p.pos === "QB" && p.teamId !== null && !p.retired && !p.prospect && p.teamId !== st.userTeamId)!;
  const fresh: Player = { ...structuredClone(q), id: st.nextPlayerId++, teamId: null, contract: null, ovr, age };
  st.players.push(fresh);
  return fresh;
}

// 1. A paid starter: a lesser QB is a backup at backup money.
{
  const st = newGame({ seed: 4101 });
  const t = cpuClub(st);
  const inc = soleQb(st, t, 86, 28, 0.18, 3);
  inc.contract!.signingBonus = 0; // nothing accelerates: the release is clean
  const cand = streetQb(st, 84);
  const plan = cpuQbPlan(st, t, cand, cand.ovr);
  const cap = teamCap(st, t).cap;
  assert.equal(plan.role, "backup");
  assert.equal(plan.ceiling, Math.round(cap * BACKUP_QB_APY_SHARE));
  assert.equal(plan.moveOn, null);
  // A better man by less than the margin is still a backup.
  const near = cpuQbPlan(st, t, cand, inc.ovr + QB_CLEAR_UPGRADE - 1);
  assert.equal(near.role, "backup");
  ok("paid 86 starter: an 84 (or a 89) is a backup, capped at 3.9% of the cap");

  // 2. A clear upgrade is a starter, and the paid incumbent goes.
  const up = cpuQbPlan(st, t, cand, inc.ovr + QB_CLEAR_UPGRADE);
  assert.equal(up.role, "starter");
  assert.equal(up.ceiling, Infinity);
  assert.equal(up.moveOn?.id, inc.id);
  ok("clear upgrade: starter, and the club moves on from the paid incumbent");
}

// 3. An old or expiring paid starter can be succeeded by any better man.
{
  const st = newGame({ seed: 4102 });
  const t = cpuClub(st);
  const inc = soleQb(st, t, 85, QB_SUCCESSION_AGE, 0.16, 3);
  inc.contract!.signingBonus = 0;
  const cand = streetQb(st, 86);
  assert.equal(cpuQbPlan(st, t, cand, 86).moveOn?.id, inc.id);
  assert.equal(cpuQbPlan(st, t, cand, 85).role, "backup", "not better: still a backup");
  inc.age = 29;
  inc.contract = makeContract(rng, Math.round(teamCap(st, t).cap * 0.16), 1, st.season, 0);
  assert.equal(cpuQbPlan(st, t, cand, 86).moveOn?.id, inc.id);
  ok("old (33+) or last-year incumbent: a better QB is the successor");
}

// 4. A cheap incumbent (rookie deal) is no reason to cap a clear upgrade, and nobody is cut.
{
  const st = newGame({ seed: 4103 });
  const t = cpuClub(st);
  soleQb(st, t, 78, 24, 0.02, 3);
  const cand = streetQb(st, 85);
  const plan = cpuQbPlan(st, t, cand, 85);
  assert.equal(plan.role, "starter");
  assert.equal(plan.moveOn, null);
  ok("cheap incumbent: a clear upgrade starts and the rookie-deal QB stays as the backup");
}

// 5. An incumbent who costs more to cut than to keep stays the starter.
{
  const st = newGame({ seed: 4104 });
  const t = cpuClub(st);
  soleQb(st, t, 80, 30, 0.18, 5, 5);
  const cand = streetQb(st, 90);
  assert.equal(cpuQbPlan(st, t, cand, 90).role, "backup");
  ok("uncuttable paid incumbent: the newcomer is a backup, not a second starter");
}

// 6. No other QB, or not a QB: no ceiling.
{
  const st = newGame({ seed: 4105 });
  const t = cpuClub(st);
  for (const q of st.players.filter((p) => p.teamId === t && p.pos === "QB")) { q.teamId = null; q.retired = true; }
  const cand = streetQb(st, 80);
  assert.equal(cpuQbPlan(st, t, cand, 80).ceiling, Infinity);
  const wr = st.players.find((p) => p.pos === "WR" && p.teamId !== null)!;
  assert.equal(cpuQbPlan(st, t, wr, wr.ovr).ceiling, Infinity);
  ok("empty QB room, or a non-QB: no ceiling");
}

// 7. Free agency: no CPU bid on a QB above the bidder's own plan ceiling.
{
  const st = newGame({ seed: 4106 });
  st.phase = "offseason-fa";
  // Eight clubs with only a cheap 60 under centre: they want a starter.
  const weak = st.teams.filter((tm) => tm.id !== st.userTeamId).slice(0, 8).map((tm) => tm.id);
  for (const id of weak) soleQb(st, id, 60, 27, 0.005, 1);
  for (let i = 0; i < 4; i++) streetQb(st, 86 - i, 27);
  const star = streetQb(st, 88, 27);
  ensureFaState(st);
  openCpuBidding(st, new Rng(99));
  let qbBids = 0;
  for (const b of st.fa!.bids) {
    const p = st.players.find((x) => x.id === b.playerId)!;
    if (p.pos !== "QB") continue;
    qbBids++;
    // Bids are placed against the roster as it stood; re-read the plan there.
    const view = cpuQbPlan(st, b.teamId, p, p.ovr);
    assert.ok(b.apy <= view.ceiling || view.role === "starter",
      `${st.teams[b.teamId].abbr} bid $${b.apy} on a QB it sees as a backup (ceiling ${view.ceiling})`);
  }
  assert.ok(star.id > 0 && qbBids > 0, "clubs with a cheap 60 bid for a starter");
  ok(`opening wave: ${qbBids} QB bids, none above the bidder's backup ceiling`);
}

// 8. Re-signing: an expiring QB behind a paid starter is not kept at a starter's price.
{
  const st = newGame({ seed: 4107 });
  const t = cpuClub(st);
  soleQb(st, t, 88, 28, 0.18, 4);
  const backup = streetQb(st, 84, 26);
  backup.teamId = null;
  const kept = cpuResign(st, t, [backup], new Rng(3));
  for (const k of kept) {
    assert.ok(contractApy(k.contract) <= Math.round(teamCap(st, t).cap * BACKUP_QB_APY_SHARE) + 1);
  }
  ok("re-sign: an 84 behind a paid 88 is not kept on a starter's deal");
}

// 9. Whole offseason open: no CPU club leaves FA-open with two QBs over 8% of the cap
//    that it did not already have going in.
{
  const st = newGame({ seed: 4108 });
  st.phase = "offseason-tag";
  const doubled = (s: GameState) => new Set(s.teams.filter((tm) => tm.id !== s.userTeamId && s.players.filter(
    (p) => p.teamId === tm.id && p.pos === "QB" && !p.retired && contractApy(p.contract) >= 0.08 * teamCap(s, tm.id).cap,
  ).length >= 2).map((tm) => tm.id));
  const before = doubled(st);
  runFreeAgencyOpen(st);
  for (const id of doubled(st)) assert.ok(before.has(id), `${st.teams[id].abbr} re-signed a second paid QB`);
  ok("contracts expire and CPU clubs re-sign: no new club pays two QBs 8%+");
}

// 10. Playtest 3 (m6): the draft reads a QB job by the same succession test.
//     An old starter or one in his last year leaves the job partly open; a
//     young starter signed long does not. Media consensus uses the same bar.
{
  const deal = (yearsRemaining: number) => ({ years: 4, yearsRemaining, baseSalary: Array(yearsRemaining).fill(30_000_000),
    signingBonus: 0, bonusProrationYears: 0, signedSeason: 2026, guaranteedYears: 0 });
  assert.equal(draftQbBar(82, { age: 27, contract: deal(3) }), 82, "a young starter on a long deal holds the job");
  const old = draftQbBar(82, { age: QB_SUCCESSION_AGE, contract: deal(3) });
  const expiring = draftQbBar(82, { age: 27, contract: deal(1) });
  assert.equal(old, 82 - QB_SUCCESSION_OPEN * (82 - REPLACEMENT_OVR));
  assert.equal(expiring, old, "an expiring deal opens the job the same way");
  assert.equal(draftQbBar(55, { age: 35, contract: deal(1) }), 55, "never below the starter he has");
  assert.equal(draftQbBar(70, null), 70, "no contracted starter: the bar is his rating");
  ok("draft QB bar: succession opens the job a quarter of the way to replacement");
}

console.log("qbPlan: all passed");
