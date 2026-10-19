/**
 * User re-sign step before the tag window closes.
 *
 * Every expiring player on the user's club is listed with the contract
 * office asking price. Meet asking is that office's accept. The Hub
 * walk count is who Continue still releases. CPU re-sign is untouched.
 *
 * Run: npx tsx lib/view/resignStep.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newGame } from "../core/newGame";
import { Rng } from "../core/rng";
import { LEAGUE_MINIMUM, Player } from "../core/types";
import {
  applyFranchiseTag, expiringPlayers, extensionAskingApy, isFranchiseTagged,
  submitOfficeOffer,
} from "../core/offseason/contracts";
import { runFreeAgencyOpen } from "../core/offseason";
import { hubResignWalkWarning, resignPot, resignStepRows, resignWalkCount } from "./resignStep";

function clubRoster(st: ReturnType<typeof newGame>, teamId: number): Player[] {
  return st.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect && p.contract);
}

function plantExpiring(st: ReturnType<typeof newGame>, teamId: number, ovr = 76): Player {
  const p = clubRoster(st, teamId).slice().sort((a, b) => a.ovr - b.ovr)[0];
  assert.ok(p && p.contract, "need a rostered player");
  p.ovr = ovr;
  p.age = 26;
  p.retired = false;
  p.prospect = false;
  p.contract.yearsRemaining = 1;
  p.contract.baseSalary = [p.contract.baseSalary[0] ?? LEAGUE_MINIMUM];
  return p;
}

function walking(st: ReturnType<typeof newGame>): Player[] {
  return expiringPlayers(st, st.userTeamId).filter((p) => !isFranchiseTagged(st, p.id));
}

function ok(label: string) { console.log("ok   ", label); }

// (1) Every user expiring player appears with an asking price.
{
  const st = newGame({ seed: 21 });
  st.phase = "offseason-tag";
  const roster = clubRoster(st, st.userTeamId);
  assert.ok(roster.length >= 4, "need a roster");
  for (const p of roster.slice(0, 4)) {
    assert.ok(p.contract);
    p.contract.yearsRemaining = 1;
    p.contract.baseSalary = [p.contract.baseSalary[0] ?? LEAGUE_MINIMUM];
  }
  const expiring = expiringPlayers(st, st.userTeamId);
  assert.ok(expiring.length >= 4, "planted expiring players");
  const rows = resignStepRows(st, st.userTeamId);
  assert.equal(rows.length, expiring.length, "every user expiring player appears");
  const seen = new Set(rows.map((r) => r.player.id));
  for (const p of expiring) {
    assert.ok(seen.has(p.id), `${p.lastName} missing from the re-sign step`);
    const row = rows.find((r) => r.player.id === p.id);
    assert.ok(row);
    assert.equal(row.asking, extensionAskingApy(st, st.userTeamId, p));
    assert.ok(row.asking > 0, "asking price");
  }
  ok("every user expiring player appears with an asking price");
}

// (2) Meet asking re-signs. Offer is the same desk and stays under the ask.
{
  const st = newGame({ seed: 22 });
  st.phase = "offseason-tag";
  const p = plantExpiring(st, st.userTeamId, 74);
  assert.equal(expiringPlayers(st, st.userTeamId).some((x) => x.id === p.id), true);
  const beforeRng = st.rngState;
  const offer = submitOfficeOffer(st, st.userTeamId, p.id, false);
  assert.equal(offer.ok, false, offer.message);
  assert.match(offer.message, /turned down|wants/i);
  assert.equal(p.contract?.yearsRemaining, 1, "a refused Offer does not re-sign");
  assert.equal(st.rngState, beforeRng, "office must not touch the parent stream");

  const meet = submitOfficeOffer(st, st.userTeamId, p.id, true);
  assert.equal(meet.ok, true, meet.message);
  assert.equal(p.teamId, st.userTeamId);
  assert.ok(p.contract);
  assert.ok(p.contract.yearsRemaining > 1, "Meet asking replaces the expiring year");
  assert.equal(expiringPlayers(st, st.userTeamId).some((x) => x.id === p.id), false);
  assert.equal(st.rngState, beforeRng, "Meet asking must not touch the parent stream");
  ok("Meet asking re-signs the player");
}

// (3) Hub walk count equals the expiring players not yet re-signed.
{
  const st = newGame({ seed: 23 });
  st.phase = "offseason-tag";
  const roster = clubRoster(st, st.userTeamId);
  for (const p of roster.slice(0, 3)) {
    assert.ok(p.contract);
    p.contract.yearsRemaining = 1;
    p.contract.baseSalary = [p.contract.baseSalary[0] ?? LEAGUE_MINIMUM];
  }
  const before = walking(st);
  assert.ok(before.length >= 2, "need two who would walk");
  assert.equal(resignWalkCount(st), before.length, "walk count before any re-sign");
  const warning = hubResignWalkWarning(st);
  assert.ok(warning);
  assert.match(warning, new RegExp(`${before.length} expiring players? will walk if you Continue now`));

  const target = before.slice().sort((a, b) => a.ovr - b.ovr)[0];
  assert.ok(target);
  const meet = submitOfficeOffer(st, st.userTeamId, target.id, true);
  assert.equal(meet.ok, true, meet.message);
  const after = walking(st);
  assert.equal(after.some((p) => p.id === target.id), false);
  assert.equal(resignWalkCount(st), after.length);
  assert.equal(resignWalkCount(st), before.length - 1, "re-signed player is no longer a walk");
  const next = hubResignWalkWarning(st);
  assert.ok(next);
  assert.match(next, /will walk if you Continue now/);
  assert.match(next, new RegExp(String(resignWalkCount(st))));

  st.phase = "offseason-fa";
  assert.equal(hubResignWalkWarning(st), null, "the warning is the tag window");
  st.phase = "offseason-tag";

  const still = walking(st)[0];
  assert.ok(still);
  const rng = new Rng(st.rngState);
  assert.equal(applyFranchiseTag(st, st.userTeamId, still.id, rng).ok, true);
  assert.equal(isFranchiseTagged(st, still.id), true);
  assert.equal(
    resignWalkCount(st),
    expiringPlayers(st, st.userTeamId).filter((p) => !isFranchiseTagged(st, p.id)).length,
    "a tag is not a walk",
  );
  assert.ok(resignWalkCount(st) < expiringPlayers(st, st.userTeamId).length);
  ok("the Hub walk count equals the expiring players not yet re-signed");
}

// (4) CPU re-sign outcomes are unchanged by a user Meet asking.
{
  const raw = JSON.stringify(newGame({ seed: 24 }));
  const resigned = JSON.parse(raw) as ReturnType<typeof newGame>;
  const plain = JSON.parse(raw) as ReturnType<typeof newGame>;
  resigned.phase = "offseason-tag";
  plain.phase = "offseason-tag";
  const target = plantExpiring(resigned, resigned.userTeamId, 73);
  const twin = plain.players.find((p) => p.id === target.id);
  assert.ok(twin && twin.contract);
  twin.ovr = target.ovr;
  twin.age = target.age;
  twin.contract.yearsRemaining = 1;
  twin.contract.baseSalary = [twin.contract.baseSalary[0] ?? LEAGUE_MINIMUM];
  assert.equal(resigned.rngState, plain.rngState);
  const meet = submitOfficeOffer(resigned, resigned.userTeamId, target.id, true);
  assert.equal(meet.ok, true, meet.message);
  assert.equal(resigned.rngState, plain.rngState, "user re-sign must not move the parent stream");

  const origin = new Map(plain.players.map((p) => [p.id, p.teamId]));
  runFreeAgencyOpen(resigned);
  runFreeAgencyOpen(plain);
  assert.equal(resigned.rngState, plain.rngState, "CPU re-sign drew the same stream");
  assert.equal(target.teamId, resigned.userTeamId, "the re-signed player stayed");
  assert.equal(twin.teamId, null, "the same player walked when he was not re-signed");

  for (const p of resigned.players) {
    if (origin.get(p.id) === resigned.userTeamId) continue;
    const q = plain.players.find((x) => x.id === p.id);
    assert.ok(q);
    assert.equal(p.teamId, q.teamId, `CPU club for ${p.id}`);
    assert.equal(p.contract?.years, q.contract?.years, `CPU years for ${p.id}`);
    assert.equal(p.contract?.yearsRemaining, q.contract?.yearsRemaining, `CPU term for ${p.id}`);
    const ap = p.contract?.baseSalary[0] ?? null;
    const aq = q.contract?.baseSalary[0] ?? null;
    assert.equal(ap, aq, `CPU base for ${p.id}`);
  }
  ok("CPU re-sign outcomes are unchanged");
}

// Hub and /finances both call the office. The step is not a second desk.
{
  const hub = readFileSync(new URL("../../app/page.tsx", import.meta.url), "utf8");
  const finances = readFileSync(new URL("../../app/finances/page.tsx", import.meta.url), "utf8");
  assert.match(hub, /resignStepRows/);
  assert.match(hub, /hubResignWalkWarning/);
  assert.match(hub, /ContractProposalButton/);
  assert.match(hub, /Meet asking/);
  assert.match(finances, /ContractProposalButton/);
  assert.match(finances, /Meet asking/);
  ok("Hub and /finances share the contract-office offer");
}

{
  const young = plantExpiring(newGame({ seed: 3 }), 0, 70);
  young.age = 25;
  assert.equal(typeof resignPot(young), "number");
  young.age = 26;
  assert.equal(resignPot(young), null, "potential stays off the row after 25");
  ok("re-sign potential is only for players 25 and under");
}

import { contractProposal, contractTimeline, freeAgentFinancials, applyContractProposal } from "./contractProposal";
import { capHit, deadMoney, teamCap } from "../core/select";
import { applyOfficeExtension, applyRestructure, applyVoidYears, expireContracts, officeExtensionTerms } from "../core/offseason/contracts";
import { makeContract } from "../core/generate";
{
  const st = newGame({ seed: 1344531619 }), p = plantExpiring(st, st.userTeamId, 60);
  p.contract = makeContract(new Rng(1), 2e6, 3, st.season, 1);
  const ask = extensionAskingApy(st, st.userTeamId, p), before = JSON.stringify(st);
  const preview = contractProposal(st, p, "extension", ask);
  assert.equal(preview.ok, true, preview.reason ?? "valid proposal"); assert.equal(JSON.stringify(st), before);
  const accepted = structuredClone(st); assert.equal(applyOfficeExtension(accepted, st.userTeamId, p.id, ask).ok, true);
  const actual = accepted.players.find((x) => x.id === p.id)!;
  assert.deepEqual(preview.contract, actual.contract, "proposal matches the existing actual writer exactly");
  assert.equal(preview.spaceAfter, teamCap(accepted, st.userTeamId).space);
  const schedule = contractTimeline(actual.contract, st.season);
  for (const row of schedule) {
    assert.equal(row.cap, capHit(actual.contract)); assert.equal(row.dead, deadMoney(actual.contract));
    expireContracts(accepted); accepted.season++;
  }
  assert.equal(contractProposal(st, p, "extension", ask - 1).ok, false, "under-ask refusal is visible before submission");
  assert.equal(contractProposal(st, p, "extension", NaN).contract, null);
  assert.equal(contractProposal(st, p, "extension", ask + 1e10).ok, false, "over-cap proposal is blocked");
  for (const kind of ["restructure", "void"] as const) {
    const quoted = contractProposal(st, p, kind, 0), copy = structuredClone(st);
    const result = kind === "restructure" ? applyRestructure(copy, st.userTeamId, p.id) : applyVoidYears(copy, st.userTeamId, p.id);
    assert.equal(quoted.ok, result.ok); assert.deepEqual(quoted.contract, copy.players.find((x) => x.id === p.id)!.contract);
    assert.equal(JSON.stringify(st), before);
  }
  const voided = structuredClone(st); applyVoidYears(voided, st.userTeamId, p.id);
  const vc = voided.players.find((x) => x.id === p.id)!.contract!;
  const expiryRow = contractTimeline(vc, st.season).at(-1)!;
  for (let i = 0; i < vc.yearsRemaining; ) { if (!voided.players.find((x) => x.id === p.id)!.contract) break; expireContracts(voided); voided.season++; }
  assert.equal(expiryRow.base, 0); assert.ok(expiryRow.cap > 0, "voids show their expiry acceleration");
  const empty = freeAgentFinancials(st, 99999, 3, 2e6)!;
  st.phase = "offseason-fa";
  st.fa = { round: 1, maxRounds: 4, complete: false, bids: [{ teamId: st.userTeamId, playerId: 99998, years: 3, apy: 2e6, totalValue: 6e6, signingBonus: empty.contract.signingBonus }] };
  const reserved = freeAgentFinancials(st, 99999, 2, 1e6)!;
  assert.equal(reserved.reserved, capHit(empty.contract));
  assert.equal(freeAgentFinancials(st, 99998, 2, 1e6)!.reserved, 0, "revising a bid replaces its own reservation");
  assert.equal(freeAgentFinancials(st, 1, 0, 1e6), null);
  assert.equal(contractProposal(st, p, "extension", officeExtensionTerms(st, st.userTeamId, p).apy).asking, extensionAskingApy(st, st.userTeamId, p));
  console.log("CONTRACT PROPOSALS PASSED: exact writer, cap, guarantees, future roll, void expiry, rejection, immutable review and bid reservations");
}
