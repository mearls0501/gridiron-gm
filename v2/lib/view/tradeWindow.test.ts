/**
 * Regression: closed trade window + leftover incoming offer.
 *
 * Playtest sit (GM Playtest year 0901, Boston, Week 10): banner said
 * nothing can be accepted or proposed; Propose was dead; Accept on the
 * Kansas City offer stayed a live-looking primary button.
 *
 * 2026-09-04: prior-year pick assets must not advertise as live, and
 * leftover inbox must not survive year rollover into Recap / tag.
 *
 * 2026-10-22: a call still on the table after Week 9 was listed and looked
 * actionable. Rolling past the deadline drops it. Accept cannot complete
 * one, and the desk does not list it.
 *
 * Run: npx tsx lib/view/tradeWindow.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { advanceOffseason } from "../core/offseason";
import {
  acceptOffer,
  checkTrade,
  describeAsset,
  generateUserOffers,
  incomingOffersOnTheTable,
  isSpentPick,
  picksOwnedBy,
  pruneStaleTradeInbox,
  rejectOffer,
  tradeWindowOpen,
} from "../core/trades";
import { defaultSettings, TRADE_DEADLINE_WEEK, TradeAsset, TradeOffer } from "../core/types";
import { advance, startRegularSeason } from "../core/season/engine";
import { Rng } from "../core/rng";
import { runSimTo } from "../store/simTo";
import {
  CLOSED_WINDOW_ACTIONS,
  incomingOfferAccept,
  incomingOfferReject,
  proposeTradeControl,
} from "./tradeWindow";

function plantIncoming(
  st: ReturnType<typeof newGame>,
  pick?: { season: number },
): {
  offer: TradeOffer;
  incomingId: number;
  outgoingId: number;
  pickAsset?: TradeAsset;
} {
  const user = st.userTeamId;
  const from = st.teams.find((t) => t.id !== user);
  assert.ok(from, "need a counterparty");
  const incoming = st.players.find(
    (p) => p.teamId === from.id && !p.prospect && !p.retired,
  );
  const outgoing = st.players.find(
    (p) => p.teamId === user && !p.prospect && !p.retired,
  );
  assert.ok(incoming && outgoing, "need a player on each side");
  const give: TradeAsset[] = [{ kind: "player", playerId: incoming.id }];
  let pickAsset: TradeAsset | undefined;
  if (pick) {
    if (!st.pickOwners) st.pickOwners = [];
    st.pickOwners.push({
      season: pick.season,
      round: 1,
      originalTeamId: from.id,
      teamId: from.id,
    });
    pickAsset = { kind: "pick", season: pick.season, round: 1, originalTeamId: from.id };
    give.push(pickAsset);
  }
  const offer: TradeOffer = {
    id: 99,
    fromTeamId: from.id,
    toTeamId: user,
    give,
    get: [{ kind: "player", playerId: outgoing.id }],
    season: st.season,
    week: TRADE_DEADLINE_WEEK,
    rationale: "leftover from deadline week",
  };
  st.tradeOffers = [offer];
  return { offer, incomingId: incoming.id, outgoingId: outgoing.id, pickAsset };
}

assert.match(
  CLOSED_WINDOW_ACTIONS,
  /accepted/,
  "closed copy must say nothing can be accepted",
);
assert.match(
  CLOSED_WINDOW_ACTIONS,
  /proposed/,
  "closed copy must say nothing can be proposed",
);

// Open window: Accept is a live primary; Propose can be when a deal is ready.
{
  const accept = incomingOfferAccept(true);
  assert.equal(accept.enabled, true);
  assert.equal(accept.variant, "primary");
  const propose = proposeTradeControl(true, true);
  assert.equal(propose.enabled, true);
  assert.equal(propose.variant, "primary");
}

// Closed window: copy and controls agree. Accept is not a live trade.
{
  const accept = incomingOfferAccept(false);
  const reject = incomingOfferReject();
  const propose = proposeTradeControl(false, true);

  assert.equal(accept.enabled, false, "Accept must not be live after the deadline");
  assert.notEqual(accept.variant, "primary", "disabled primary still looks like a live Accept");
  assert.equal(accept.variant, "default");
  assert.equal(reject.enabled, true, "Reject may clear a stale offer");
  assert.equal(propose.enabled, false, "Propose stays disabled");
  assert.equal(propose.variant, "default");
  assert.ok(
    !accept.enabled && CLOSED_WINDOW_ACTIONS.includes("accepted"),
    "copy says nothing can be accepted and Accept is not a live control",
  );
  assert.ok(
    !propose.enabled && CLOSED_WINDOW_ACTIONS.includes("proposed"),
    "copy says nothing can be proposed and Propose is not a live control",
  );
}

// Click path: Week 10 leftover offer cannot complete; Reject clears it.
{
  const st = newGame({ seed: 1 });
  st.phase = "regular";
  st.week = TRADE_DEADLINE_WEEK + 1;
  assert.equal(st.week, 10, "sit is Week 10");
  assert.equal(tradeWindowOpen(st), false, "Week 10 is after the deadline");

  const { offer, incomingId, outgoingId } = plantIncoming(st);
  const beforeIn = st.players.find((p) => p.id === incomingId)!.teamId;
  const beforeOut = st.players.find((p) => p.id === outgoingId)!.teamId;

  const gate = incomingOfferAccept(tradeWindowOpen(st));
  assert.equal(gate.enabled, false);
  assert.notEqual(gate.variant, "primary");

  const res = acceptOffer(st, offer.id);
  assert.equal(res.ok, false);
  assert.match(res.reason ?? "", /closed/i);
  assert.equal(st.players.find((p) => p.id === incomingId)!.teamId, beforeIn);
  assert.equal(st.players.find((p) => p.id === outgoingId)!.teamId, beforeOut);
  assert.equal(st.tradeOffers?.some((o) => o.id === offer.id), true, "failed Accept leaves the offer");
  assert.equal(incomingOffersOnTheTable(st).length, 0, "the desk does not list a post-deadline call");

  rejectOffer(st, offer.id);
  assert.equal(st.tradeOffers?.some((o) => o.id === offer.id), false, "Reject clears the stale offer");
}

// Deadline week itself is still open (do not move the week).
{
  const st = newGame({ seed: 1 });
  st.phase = "regular";
  st.week = TRADE_DEADLINE_WEEK;
  assert.equal(tradeWindowOpen(st), true);
  assert.equal(incomingOfferAccept(true).enabled, true);
}

console.log("ok    tradeWindow — closed-window incoming offer is not a live Accept");

function runToTheStop(st: ReturnType<typeof newGame>): void {
  const cur = st.settings ?? defaultSettings();
  st.settings = { ...cur, pauseOnStartingQb: false };
}

// After week 9, generateUserOffers must not grow the inbox, and the
// leftover from the deadline week comes off the table.
{
  const st = newGame({ seed: 1 });
  st.phase = "regular";
  st.week = TRADE_DEADLINE_WEEK + 1;
  const { offer } = plantIncoming(st);
  const before = (st.tradeOffers ?? []).length;
  assert.equal(before, 1);
  generateUserOffers(st, new Rng(1), 2);
  assert.equal((st.tradeOffers ?? []).length, 0, "closed window drops leftover calls and does not add any");
  assert.equal(st.tradeOffers?.some((o) => o.id === offer.id), false, "deadline leftover is not still offered");
  assert.equal(incomingOffersOnTheTable(st).length, 0);
  assert.equal(acceptOffer(st, offer.id).ok, false);
}

// Open window: week 8 can still put a call on the table.
{
  const st = newGame({ seed: 1 });
  st.phase = "regular";
  st.week = 8;
  st.tradeOffers = [];
  generateUserOffers(st, new Rng(1), 1);
  assert.ok((st.tradeOffers?.length ?? 0) >= 1, "week 8 can still put an offer on the table");
}

// Week 10 leftover + simTo seasonEnd: do not stop for that leftover.
// Playing the week takes it off the table. Accept stays dead.
{
  const st = newGame({ seed: 1 });
  startRegularSeason(st);
  st.week = TRADE_DEADLINE_WEEK + 1;
  runToTheStop(st);
  const { offer } = plantIncoming(st);
  assert.equal(st.week, 10);
  assert.equal(incomingOffersOnTheTable(st).length, 0, "week 10 does not list the call before the week is played");

  const seasonEnd = runSimTo(st, "seasonEnd");
  assert.ok(
    !/trade offer/i.test(seasonEnd),
    `seasonEnd must not pause on leftover, got: ${seasonEnd}`,
  );
  assert.equal(st.phase, "playoffs", "seasonEnd lands on the playoff field");
  assert.equal(
    st.tradeOffers?.some((o) => o.id === offer.id),
    false,
    "bulk sim clears a post-deadline leftover",
  );
  assert.equal(incomingOffersOnTheTable(st).length, 0);
  const accept = incomingOfferAccept(tradeWindowOpen(st));
  assert.equal(accept.enabled, false, "Accept stays dead after the deadline");
  const closed = acceptOffer(st, offer.id);
  assert.equal(closed.ok, false);
}

{
  const st = newGame({ seed: 1 });
  startRegularSeason(st);
  st.week = TRADE_DEADLINE_WEEK + 1;
  runToTheStop(st);
  plantIncoming(st);

  const champ = runSimTo(st, "champion");
  assert.ok(
    !/trade offer/i.test(champ),
    `champion must not pause on leftover, got: ${champ}`,
  );
  assert.ok(st.phase.startsWith("offseason"), "Through the Playoffs hands off to the offseason");
  assert.equal((st.tradeOffers ?? []).length, 0, "year rollover clears leftover at Recap");
}

console.log("ok    tradeWindow — leftover after deadline does not pause bulk sim");

// Prior-year pick: inventory / describe / checkTrade agree it is dead.
{
  const st = newGame({ seed: 1 });
  st.phase = "regular";
  st.week = 8;
  const priorYear = st.season - 1;
  const { offer, pickAsset } = plantIncoming(st, { season: priorYear });
  assert.ok(pickAsset && pickAsset.kind === "pick");
  assert.equal(isSpentPick(st, pickAsset), true, "prior-year row is spent");
  assert.equal(
    picksOwnedBy(st, offer.fromTeamId).some((p) => p.season === priorYear),
    false,
    "inventory must not list a prior-year pick",
  );
  const label = describeAsset(st, pickAsset);
  assert.match(label, /used|invalid/i, `dead pick must not advertise as live, got: ${label}`);
  assert.ok(!label.includes(`${st.season} R`), "must not relabel a spent class as this year");

  const check = checkTrade(st, offer);
  assert.equal(check.ok, false, "checkTrade refuses a prior-year pick");
  assert.match(check.reason ?? "", /used|exist/i);

  const accepted = acceptOffer(st, offer.id);
  assert.equal(accepted.ok, false, "Accept cannot complete a spent-pick leftover");

  st.tradeOffers = [];
  generateUserOffers(st, new Rng(1), 2);
  for (const o of st.tradeOffers ?? []) {
    for (const a of [...o.give, ...o.get]) {
      if (a.kind !== "pick") continue;
      assert.ok(a.season >= st.season, `generated offer advertised ${a.season} pick`);
      assert.equal(isSpentPick(st, a), false);
      const live = describeAsset(st, a);
      assert.ok(live.startsWith(String(a.season)), `live label must use the pick year, got: ${live}`);
      assert.ok(!/used|invalid/i.test(live), `live pick must not be marked used: ${live}`);
    }
  }

  const current = (st.pickOwners ?? []).find((p) => p.season === st.season);
  assert.ok(current, "current-year inventory exists");
  const currentLabel = describeAsset(st, {
    kind: "pick",
    season: current.season,
    round: current.round,
    originalTeamId: current.originalTeamId,
  });
  assert.ok(currentLabel.startsWith(`${st.season}`), `current year label, got: ${currentLabel}`);
  assert.ok(!/used|invalid/i.test(currentLabel));
}

// Playing the deadline week closes the inbox before Week 10 is on screen.
// The deadline week itself still keeps a live call.
{
  const open = newGame({ seed: 1 });
  open.phase = "regular";
  open.week = TRADE_DEADLINE_WEEK;
  const live = plantIncoming(open);
  pruneStaleTradeInbox(open);
  assert.equal(open.tradeOffers?.some((o) => o.id === live.offer.id), true, "deadline week does not drop the call");
  assert.equal(incomingOffersOnTheTable(open).length, 1);

  const st = newGame({ seed: 1 });
  startRegularSeason(st);
  st.week = TRADE_DEADLINE_WEEK;
  const { offer } = plantIncoming(st);
  assert.equal(tradeWindowOpen(st), true);
  advance(st);
  assert.equal(st.week, TRADE_DEADLINE_WEEK + 1, "the deadline week advances to week 10");
  assert.equal(tradeWindowOpen(st), false);
  assert.equal(
    st.tradeOffers?.some((o) => o.id === offer.id),
    false,
    "rolling past the deadline takes the call off the table",
  );
  assert.equal(incomingOffersOnTheTable(st).length, 0);
  const res = acceptOffer(st, offer.id);
  assert.equal(res.ok, false);
  assert.match(res.reason ?? "", /no longer on the table|closed/i);
}

console.log("ok    tradeWindow — deadline roll clears incoming offers");

// Recap → tag rollover clears a week-10 leftover.
{
  const st = newGame({ seed: 1 });
  st.phase = "offseason-recap";
  const { offer } = plantIncoming(st);
  assert.equal(st.tradeOffers?.some((o) => o.id === offer.id), true);
  const msg = advanceOffseason(st);
  assert.equal(st.phase, "offseason-tag", msg);
  assert.equal((st.tradeOffers ?? []).length, 0, "tag window inbox is empty after rollover");
}

console.log("ok    tradeWindow — prior-year pick honesty and year-boundary inbox");

import { buildActionItems } from "../core/season/briefing";
import { lastOfferWeek, offerExpiryText, tradeDeadlineText } from "../core/tradeTiming";
import { exportSaveText, readSaveFile } from "../store/save";
import { franchiseCalendar } from "./franchiseCalendar";

// A quiet inbox must age without a new call, including on reload and direct Accept.
{
  const st = newGame({ seed: 11 });
  startRegularSeason(st);
  const { offer } = plantIncoming(st);
  offer.week = 3;
  st.week = 5;
  assert.equal(lastOfferWeek(offer),5);
  assert.equal(incomingOffersOnTheTable(st).length,1);
  assert.match(offerExpiryText(st,offer),/Last chance.*Week 5/);
  const quiet = structuredClone(st);
  advance(quiet);
  assert.equal(quiet.week,6);
  assert.ok(!quiet.tradeOffers?.some(o=>o.id===offer.id));
  st.week = 8;
  const before = JSON.stringify(st);
  assert.equal(incomingOffersOnTheTable(st).length,0);
  assert.ok(!buildActionItems(st).action.some(item=>item.category==="trade"));
  assert.match(acceptOffer(st,offer.id).reason ?? "",/expired/);
  assert.equal(JSON.stringify(st),before);
  assert.deepEqual(readSaveFile(exportSaveText(st)).tradeOffers,[]);
  pruneStaleTradeInbox(st);
  assert.deepEqual(st.tradeOffers,[]);
}

{
  const st = newGame({ seed: 42 });
  startRegularSeason(st);
  const { offer } = plantIncoming(st);
  offer.week = TRADE_DEADLINE_WEEK-1;
  st.week = offer.week;
  st.tradeOffers!.push({...offer,id:101,week:6},{...offer,id:102,season:st.season-1});
  pruneStaleTradeInbox(st);
  assert.deepEqual(st.tradeOffers!.map(o=>o.id),[99,101]);
  assert.equal(lastOfferWeek(offer),TRADE_DEADLINE_WEEK);
  assert.match(offerExpiryText(st,offer),/Expires after Week 9/);
  const item = () => buildActionItems(st).action.find(a=>a.category==="trade")!;
  assert.match(item().detail,/offer expires after Week 8.*deadline next week, after Week 9/);
  assert.ok(franchiseCalendar(st).detail.includes(tradeDeadlineText(st.week)));
  st.week++;
  pruneStaleTradeInbox(st);
  assert.deepEqual(st.tradeOffers!.map(o=>o.id),[99]);
  assert.match(item().detail,/deadline this week, after Week 9/);
  assert.equal(franchiseCalendar(st).detail,item().detail);
  assert.match(offerExpiryText(st,offer),/Last chance/);
  st.phase="offseason-fa";
  st.week=22;
  st.tradeOffers!.push({...offer,id:103,week:22});
  pruneStaleTradeInbox(st);
  assert.deepEqual(st.tradeOffers!.map(o=>o.id),[103]);
}
console.log("ok    tradeWindow — quiet weeks, saved offers and deadline messages");
