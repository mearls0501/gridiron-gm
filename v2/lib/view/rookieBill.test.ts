/**
 * The user's draft class against his cap room (follow-up to #288/#291).
 *
 * Asserts: the shared projection equals the FA camp hold (`userFaCampHold`)
 * in the tag window and FA, and in the draft phase equals the cap charge the
 * picks actually put on the books; the FA bid and re-sign review dialogs
 * warn only when the room a deal leaves is below that bill; the decision
 * inbox item appears in FA/draft when room is short and not otherwise; the
 * Finish the Draft confirm (draft page and hub Continue) shows the total
 * and the resulting room, flagged when it goes negative. Every read leaves
 * the save and its rngState untouched.
 *
 * Run: npx tsx lib/view/rookieBill.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { Rng } from "../core/rng";
import { advance } from "../core/season/engine";
import { advanceOffseason, isOffseason } from "../core/offseason";
import { previewDraftPicks, rookieContract, runFullDraft } from "../core/offseason/draft";
import {
  askingPrice, expiringPlayers, projectedRookieBill, projectedRoomAfterRookies, tagWindowCap, userFaCampHold,
} from "../core/offseason/contracts";
import { buildActionItems } from "../core/season/briefing";
import { capHit, formatMoney, rosterCount, teamCap } from "../core/select";
import { GameState, ROSTER_LIMIT } from "../core/types";
import { offseasonContinueCapNote } from "../store/offseasonContinue";
import { planContractProposal, planFreeAgentOffer } from "./contractProposal";
import { screenCap } from "./resignStep";
import { draftFinishCap, rookieBillSigningWarning } from "./rookieBill";

const ok = (msg: string) => console.log(`ok    ${msg}`);
const snap = (st: GameState) => JSON.stringify(st);

function reach(st: GameState, phase: GameState["phase"]): void {
  let g = 0;
  while (!isOffseason(st.phase) && g++ < 40) advance(st);
  let o = 0;
  while (st.phase !== phase && o++ < 6) advanceOffseason(st);
  assert.equal(st.phase, phase);
}

/** Move the user's room on the `screenCap` meter to `target`. */
function setRoom(st: GameState, target: number): void {
  const t = st.teams[st.userTeamId];
  if (st.phase === "offseason-tag") {
    const now = tagWindowCap(st, st.userTeamId).space;
    t.retirementDeadPending = (t.retirementDeadPending ?? 0) + (now - target);
  } else {
    const now = teamCap(st, st.userTeamId).space;
    t.deadCap = (t.deadCap ?? 0) + (now - target);
  }
  assert.equal(screenCap(st).space, target);
}

/** The camp hold's own pricing, spelled out. */
function slotBill(st: GameState): number {
  const rng = new Rng(1);
  return previewDraftPicks(st, st.season)
    .filter((p) => p.teamId === st.userTeamId)
    .reduce((n, p) => n + capHit(rookieContract(st, p.round, rng, p.pick)), 0);
}

const rookieItem = (st: GameState) => buildActionItems(st).action.find((a) => /^Draft class puts you/.test(a.label));

// ---- Tag window: projection = camp hold, re-sign dialog warns ---------------
{
  const st = newGame({ seed: 42, startSeason: 2026 });
  reach(st, "offseason-tag");
  const id = st.userTeamId;
  const before = snap(st);
  const bill = projectedRookieBill(st);
  assert.ok(bill.picks > 0 && bill.bill > 0, "the user has picks to pay for");
  assert.equal(bill.bill, userFaCampHold(st, id), "tag window: the projection is the camp hold");
  assert.equal(bill.bill, slotBill(st));
  const room = projectedRoomAfterRookies(st);
  assert.equal(room.room, tagWindowCap(st, id).space, "tag window reads the coming-year meter");
  assert.equal(room.roomAfter, room.room - room.bill);
  assert.equal(snap(st), before, "projection does not write or draw");
  ok("tag window: projected rookie bill equals userFaCampHold on the screenCap meter");

  const p = expiringPlayers(st, id).slice().sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
  assert.ok(p, "an expiring player to re-sign");
  setRoom(st, 200_000_000);
  const roomy = planContractProposal(st, "meet-asking", p.id);
  assert.ok(roomy.ok, roomy.message);
  const cost = roomy.roomBefore - roomy.roomAfter;
  assert.ok(cost > 0, "a re-sign spends room");
  assert.equal(roomy.rookieWarning, null, "plenty of room: no warning");

  setRoom(st, cost + Math.round(bill.bill / 2));
  const tight = planContractProposal(st, "meet-asking", p.id);
  assert.ok(tight.ok, tight.message);
  assert.ok(tight.roomAfter < bill.bill);
  assert.equal(
    tight.rookieWarning,
    `Leaves ${formatMoney(tight.roomAfter)}; your draft class will cost about ${formatMoney(bill.bill)}. `
      + `You'd be ${formatMoney(bill.bill - tight.roomAfter)} over at cutdown.`,
  );
  ok(`re-sign review warns only when the room left is below the draft class (${tight.rookieWarning})`);

  assert.equal(rookieItem(st), undefined, "no inbox item in the tag window (FA and draft only)");
}

// ---- Free agency: projection, bid dialog, inbox ------------------------------
{
  const st = newGame({ seed: 42, startSeason: 2026 });
  reach(st, "offseason-fa");
  const id = st.userTeamId;
  const bill = projectedRookieBill(st);
  assert.ok(bill.bill > 0);
  assert.equal(bill.bill, userFaCampHold(st, id), "FA: the projection is the camp hold");
  assert.equal(bill.bill, slotBill(st));
  assert.equal(projectedRoomAfterRookies(st).room, teamCap(st, id).space);
  ok("FA: projected rookie bill equals userFaCampHold");

  // Room for a bid: open roster spots.
  while (rosterCount(st, id) > ROSTER_LIMIT - 5) {
    const cut = st.players.filter((p) => p.teamId === id && !p.retired && !p.prospect)
      .sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
    cut.teamId = null;
    cut.contract = null;
  }
  const fa = st.players
    .filter((p) => p.teamId === null && !p.retired && !p.prospect)
    .sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
  const apy = askingPrice(st, fa);
  setRoom(st, 200_000_000);
  const roomy = planFreeAgentOffer(st, fa.id, 2, apy);
  assert.ok(roomy.ok, roomy.message);
  assert.ok(roomy.bidding, "the market is open");
  assert.equal(roomy.rookieWarning, null, "plenty of room: no warning");
  const cost = roomy.roomBefore - roomy.roomAfter;

  setRoom(st, cost + Math.round(bill.bill / 2));
  const before = snap(st);
  const tight = planFreeAgentOffer(st, fa.id, 2, apy);
  assert.ok(tight.ok, tight.message);
  assert.match(tight.rookieWarning ?? "", /^Leaves .*; your draft class will cost about .*\. You'd be .* over at cutdown\.$/);
  assert.match(tight.rookieWarning!, new RegExp(`over at cutdown`));
  assert.ok(tight.rookieWarning!.includes(formatMoney(bill.bill - tight.roomAfter)));
  assert.equal(snap(st), before, "planning a bid does not touch the save");

  setRoom(st, bill.bill + cost + 1_000_000);
  assert.equal(planFreeAgentOffer(st, fa.id, 2, apy).rookieWarning, null, "room after covers the class: no warning");
  ok("FA bid review warns when room after the bid is below the draft class, and not otherwise");

  assert.equal(rookieBillSigningWarning(st, 5_000_000, 6_000_000), null, "a move that frees room never warns");

  // Inbox: short → item; covered → gone.
  setRoom(st, bill.bill - 1_500_000);
  const item = rookieItem(st);
  assert.ok(item, "room below the draft class is an inbox item");
  assert.equal(item!.label, `Draft class puts you ${formatMoney(1_500_000)} over the cap`);
  assert.equal(item!.href, "/finances");
  assert.equal(item!.category, "cap");
  assert.match(item!.detail, /Restructure or release on \/finances, or trade picks on \/trades/);
  assert.ok(item!.detail.includes(formatMoney(bill.bill)));
  setRoom(st, bill.bill + 100_000);
  assert.equal(rookieItem(st), undefined, "room that covers the class: no item");
  ok("decision inbox item appears when FA room is below the draft class and disappears when it is covered");

  // Hub Continue confirm in FA projects the same class.
  setRoom(st, bill.bill - 2_000_000);
  const note = offseasonContinueCapNote(st);
  assert.ok(note && note.over);
  assert.ok(note!.line.includes(formatMoney(bill.bill)));
}

// ---- Draft: actual post-draft charge; Finish the Draft confirm --------------
{
  const st = newGame({ seed: 42, startSeason: 2026 });
  reach(st, "offseason-draft");
  const id = st.userTeamId;
  const d = st.draft!;
  assert.ok(d && !d.complete && d.season === st.season);
  assert.equal(userFaCampHold(st, id), 0, "the camp hold is FA/tag only");

  const proj = projectedRoomAfterRookies(st);
  const unmade = d.picks.filter((p, i) => i >= d.onClock && p.teamId === id && p.playerId === null);
  assert.equal(proj.picks, unmade.length);
  assert.ok(proj.picks > 0);

  // Short of room: the confirm is flagged.
  const t = st.teams[id];
  const deadBefore = t.deadCap ?? 0;
  setRoom(st, proj.bill - 3_000_000);
  const before = snap(st);
  const fin = draftFinishCap(st);
  assert.ok(fin);
  assert.equal(fin!.bill, proj.bill);
  assert.equal(fin!.room, proj.bill - 3_000_000);
  assert.equal(fin!.roomAfter, -3_000_000);
  assert.equal(fin!.over, true);
  assert.equal(
    fin!.line,
    `Rookie contracts for your ${proj.picks} remaining pick${proj.picks === 1 ? "" : "s"}: ${formatMoney(proj.bill)} cap charge. `
      + `Cap room ${formatMoney(fin!.room)} → ${formatMoney(-3_000_000)}. `
      + `That is ${formatMoney(3_000_000)} over the cap; Roster Cutdown stays blocked until you release or restructure on /finances.`,
  );
  assert.deepEqual(offseasonContinueCapNote(st), { line: fin!.line, over: true }, "hub Continue confirm shows the same figures");
  const item = rookieItem(st);
  assert.ok(item && item.urgent, "draft phase: the inbox item is urgent");
  assert.equal(snap(st), before, "confirm figures do not touch the save");
  ok(`Finish the Draft confirm shows the rookie total and resulting room, flagged when negative (${fin!.line})`);

  // Room enough: same figures, not flagged.
  setRoom(st, proj.bill + 4_000_000);
  const fine = draftFinishCap(st)!;
  assert.equal(fine.over, false);
  assert.equal(fine.roomAfter, 4_000_000);
  assert.ok(!/over the cap/.test(fine.line));
  assert.equal(rookieItem(st), undefined);

  // The real draft: the projection is exactly what the picks put on the cap.
  t.deadCap = deadBefore;
  const expected = projectedRoomAfterRookies(st);
  const ids = new Set(st.players.filter((p) => p.teamId === id).map((p) => p.id));
  const rng = new Rng(st.rngState);
  runFullDraft(st, rng);
  st.rngState = rng.state;
  const rookies = st.players.filter((p) => p.teamId === id && !ids.has(p.id) && p.draftedRound);
  assert.equal(rookies.length, expected.picks, "every projected pick was made");
  const charged = rookies.reduce((n, p) => n + capHit(p.contract), 0);
  assert.equal(charged, expected.bill, "projected bill = actual rookie cap charge");
  assert.equal(teamCap(st, id).space, expected.roomAfter, "projected room after rookies = actual room");
  assert.equal(draftFinishCap(st), null, "no confirm figures once the draft is over");
  assert.equal(projectedRookieBill(st).bill, 0);
  ok(`projected rookie bill equals the actual post-draft cap charge (${formatMoney(charged)}, ${rookies.length} picks)`);
}

// ---- Outside the offseason: nothing ------------------------------------------
{
  const st = newGame({ seed: 7, startSeason: 2026 });
  assert.equal(projectedRookieBill(st).bill, 0);
  assert.equal(draftFinishCap(st), null);
  assert.equal(offseasonContinueCapNote(st), null);
  assert.equal(rookieItem(st), undefined);
  ok("no projection, confirm note or inbox item outside the tag/FA/draft phases");
}
