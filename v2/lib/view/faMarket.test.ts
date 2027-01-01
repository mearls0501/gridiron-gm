/**
 * Free-agency wording on the player's own read (playtest 2026-12-06, M6).
 *
 * The user's 5yr/$37.0M lost to JAX's 5yr/$35.6M because the player took
 * the contender (`offerScore`), and the screen said "You were outbid" while
 * the Leading bid column showed the highest APY. Asserts:
 * - `offerScore` is `offerAppeal × his noise`, draw for draw;
 * - a lower-APY winner is "chose ABC: contender pull … outweighed your
 *   $X/yr more", never "outbid"; a higher-APY winner is "outbid";
 * - the leading offer is the bid with the highest `offerAppeal`, and says
 *   "team pull" when that is not the highest APY;
 * - a resolved wave's lost bid carries both appeals, and its reason matches
 *   who won and why;
 * - the bid dialog tells the user team quality and guarantees count.
 *
 * Run: npx tsx lib/view/faMarket.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { Rng } from "../core/rng";
import { presentedOvr } from "../core/ratings";
import { askingPrice, freeAgentMinimum, minimumAcceptableApy, signPlayer } from "../core/offseason/contracts";
import {
  contractForBid, faPool, marketPriority, liveBids, withdrawUserBid, ensureFaState, leadingOfferByAppeal, offerAppeal, placeUserBid, previewUserBid, resolveFaWave,
} from "../core/offseason/freeAgency";
import { teamOutlook } from "../core/frontOffice";
import { FA_ROUNDS, openFaBidding, runFaWave, runFreeAgencyOpen } from "../core/offseason";
import { GameState, Player } from "../core/types";
import { bidGuide, bidPullNote, leadingOfferCell, lostBidReason } from "./faMarket";

function ok(label: string) { console.log("ok   ", label); }

/** Last-season wins as `teamOutlook` reads them: this season's played games. */
function plantRecord(st: GameState, teamId: number, wins: number, losses: number, avoid: number): void {
  const opp = st.teams.find((t) => t.id !== teamId && t.id !== avoid)!;
  let id = st.games.reduce((m, g) => Math.max(m, g.id), 0);
  for (let i = 0; i < wins + losses; i++) {
    id += 1;
    const won = i < wins;
    st.games.push({
      id, season: st.season, week: i + 1, homeId: teamId, awayId: opp.id, played: true,
      homeScore: won ? 24 : 10, awayScore: won ? 10 : 24, playoffRound: null, boxScore: null,
    });
  }
}

function market(seed: number): { st: GameState; p: Player; jax: number } {
  const st = newGame({ seed });
  st.phase = "offseason-fa";
  ensureFaState(st);
  const uid = st.userTeamId;
  const jax = st.teams.find((t) => t.id !== uid && t.abbr === "JAX")?.id ?? st.teams.find((t) => t.id !== uid)!.id;
  // Clean records: the user club 5-12, the rival 13-4.
  st.games = st.games.filter((g) => g.season !== st.season);
  plantRecord(st, uid, 5, 12, jax);
  plantRecord(st, jax, 13, 4, uid);
  // Room for a $45M bid: the test is about his choice, not the user's cap.
  st.teams[uid].capCarryover = 80_000_000;
  st.teams[jax].capCarryover = 80_000_000;
  // Both bidders need a legal roster spot for the preference test.
  const rivalSpare = st.players.find(x => x.teamId === jax && !x.prospect)!;
  rivalSpare.status = "ir";
  // And an open roster spot.
  const spare = st.players.filter((x) => x.teamId === uid && !x.prospect).sort((a, b) => a.ovr - b.ovr || a.id - b.id)[0];
  spare.teamId = null;
  spare.contract = null;
  assert.equal(teamOutlook(st, uid).wins, 5);
  assert.equal(teamOutlook(st, jax).wins, 13);
  const p = st.players
    .filter((x) => x.teamId === null && !x.retired && !x.prospect)
    .sort((a, b) => b.ovr - a.ovr || a.id - b.id)[0];
  return { st, p, jax };
}

// ---- offerScore = offerAppeal × noise ----------------------------------------
{
  const { st, p, jax } = market(42);
  const bid = { ...previewUserBid(st, p, 5, 20_000_000), teamId: jax };
  const a = offerAppeal(st, p, bid);
  const asking = askingPrice(st, p);
  assert.ok(Math.abs(a.money - bid.apy / asking) < 1e-12);
  assert.ok(Math.abs(a.contender - (1 + 0.16 * (13 / 17 - 0.5))) < 1e-12, "contender pull reads 13 wins");
  assert.ok(Math.abs(a.appeal - a.money * a.guarantee * a.contender) < 1e-12);
  ok("offerAppeal is money × guarantee × contender");
}

// ---- Lost-bid reason ------------------------------------------------------------
{
  const { st, p, jax } = market(42);
  const user = previewUserBid(st, p, 5, 37_000_000);
  const rival = { ...previewUserBid(st, p, 5, 35_600_000), teamId: jax };
  const userAppeal = offerAppeal(st, p, user);
  const winnerAppeal = offerAppeal(st, p, rival);
  assert.ok(winnerAppeal.appeal > userAppeal.appeal, "the contender's lower bid reads higher to him");
  const abbr = st.teams[jax].abbr;
  const why = lostBidReason({ apy: rival.apy, userBid: user, userAppeal, winnerAppeal }, abbr);
  assert.doesNotMatch(why, /outbid/);
  assert.match(why, new RegExp(`^chose ${abbr}: contender pull \\(${abbr} 13 wins last season, you 5 wins`));
  assert.match(why, /outweighed your \$1\.40M\/yr more$/);

  const higher = { ...rival, apy: 39_000_000 };
  const out = lostBidReason({ apy: higher.apy, userBid: user, userAppeal, winnerAppeal: offerAppeal(st, p, higher) }, abbr);
  assert.match(out, /^outbid: /);

  // His deterministic read favoured the user; noise flipped it.
  const close = lostBidReason({ apy: rival.apy, userBid: user, userAppeal: winnerAppeal, winnerAppeal: userAppeal }, abbr);
  assert.match(close, /close enough to be his call/);
  ok(`lost reason: "${why}"`);
}

// ---- Leading offer by the same score ----------------------------------------------
{
  const { st, p, jax } = market(42);
  const rival = { ...previewUserBid(st, p, 5, 35_600_000), teamId: jax };
  st.fa!.bids.push(rival);
  const res = placeUserBid(st, p.id, 5, 37_000_000);
  assert.ok(res.ok, res.reason ?? "bid placed");
  const lead = leadingOfferByAppeal(st, p.id)!;
  assert.equal(lead.bid.teamId, jax, "JAX leads by his read despite less money");
  const cell = leadingOfferCell(st, p.id)!;
  assert.equal(cell.mine, false);
  assert.match(cell.text, /^[A-Z]{2,3} \$35\.6M · team pull$/);
  assert.match(cell.title, /bigger \$37\.0M\/yr offer from you/);

  // A big enough raise takes the lead, and the cell says so.
  assert.ok(placeUserBid(st, p.id, 5, 45_000_000).ok);
  const mine = leadingOfferCell(st, p.id)!;
  assert.equal(mine.mine, true);
  assert.match(mine.text, /^You \$45\.0M$/);
  ok("leading offer follows offerAppeal and labels team pull");
}

// ---- A real wave: lost bid carries both reads; the reason matches ------------------------
{
  const { st, p, jax } = market(42);
  st.fa!.bids.push({ ...previewUserBid(st, p, 5, 35_600_000), teamId: jax });
  assert.ok(placeUserBid(st, p.id, 5, 37_000_000).ok);
  const rng = new Rng(st.rngState);
  const out = resolveFaWave(st, rng, 1);
  assert.equal(out.won.length + out.lost.length, 1, "the contested player was resolved");
  const lost = out.lost[0];
  assert.ok(lost, "the contender (or a keen rival) took him");
  assert.equal(lost.userBid.apy, 37_000_000);
  const why = lostBidReason(lost, st.teams[lost.teamId].abbr);
  if (lost.apy < lost.userBid.apy) assert.doesNotMatch(why, /outbid/, "a lower bid did not outbid you");
  else assert.match(why, /^outbid/);
  ok(`wave: ${p.firstName} ${p.lastName} ${why}`);
}

// ---- Bid dialog note -----------------------------------------------------------------
{
  const { st, p, jax } = market(42);
  const empty = bidPullNote(st, p.id, 5, 37_000_000);
  assert.match(empty, /^Money is not all he weighs\./);
  assert.match(empty, /last-season record/);
  assert.match(empty, /each win is worth about 0\.9% of salary/);
  assert.match(empty, /your club: 5 wins/);
  st.fa!.bids.push({ ...previewUserBid(st, p, 5, 35_600_000), teamId: jax });
  const behind = bidPullNote(st, p.id, 5, 37_000_000);
  assert.match(behind, new RegExp(`${st.teams[jax].abbr}'s \\$35\\.6M/yr \\(13 wins\\) still beats this`));
  assert.match(behind, /you need about \$\d+\.\d+M\/yr/);
  ok("bid dialog says team quality and guarantees count, and who leads");
}


// CPU clubs face the user's floor: no CPU bid, and so no CPU signing, below
// 92% of the player's asking price.
{
  const st = newGame({ seed: 2026 });
  runFreeAgencyOpen(st);
  openFaBidding(st);
  const floor = (p: Player) => askingPrice(st, { ...p, teamId: null }) * 0.92;
  let raised = 0;
  const check = () => {
    for (const b of st.fa!.bids) {
      if (b.teamId === st.userTeamId) continue;
      const p = st.players.find((x) => x.id === b.playerId)!;
      assert.ok(b.apy >= floor(p), `${st.teams[b.teamId].abbr} bid ${b.apy} on ${p.lastName}, below ${Math.round(floor(p))}`);
      if (b.apy === Math.ceil(floor(p))) raised++;
    }
  };
  check();
  let signed = 0;
  for (let r = 1; r <= FA_ROUNDS && !st.fa!.complete; r++) {
    const out = runFaWave(st, r);
    for (const s of out.signings) {
      signed++;
      assert.ok(s.apy >= floor(s.player), `${s.player.lastName} signed at ${s.apy}, below ${Math.round(floor(s.player))}`);
    }
    check();
  }
  assert.ok(signed > 50, `the market still clears (${signed} CPU signings)`);
  assert.ok(raised > 0, "a bid under the floor is raised to it, not dropped");
  ok("CPU free-agent bids are raised to the user's 92%-of-asking floor");
}

{
  const { st, p, jax } = market(42);
  const rival = { ...previewUserBid(st, p, 4, 34_000_000), teamId: jax };
  st.fa!.bids = [rival];
  const snapshot = JSON.stringify(st);
  const guide = bidGuide(st, p, 3, true)!;
  assert.equal(guide.rivals, 1);
  assert(guide.high >= guide.low);
  assert(offerAppeal(st, p, previewUserBid(st, p, 3, guide.low)).appeal > offerAppeal(st, p, rival).appeal);
  assert.equal(JSON.stringify(st), snapshot);
  st.fa!.bids.push(previewUserBid(st, p, 3, guide.low));
  assert.equal(bidGuide(st, p, 3, true)!.room, guide.room);
  st.fa!.complete = true;
  assert.equal(bidGuide(st, p, 3, true), null);
  ok("bid estimate beats visible rival appeal, never double counts revisions, and leaves the save untouched");
}


// Identical fields must survive a revision, withdrawal, and save round-trip.
{
  const st = newGame({seed:42, economyVersion:2});
  st.phase = "offseason-fa";
  st.teams[st.userTeamId].capCarryover = 90e6;
  runFreeAgencyOpen(st);
  openFaBidding(st);
  const board = liveBids(st);
  const fields = new Map<number,Set<number>>();
  for (const b of board) {
    const clubs = fields.get(b.playerId) ?? new Set<number>();
    assert.ok(!clubs.has(b.teamId));
    clubs.add(b.teamId);
    fields.set(b.playerId,clubs);
  }
  const targets = faPool(st).filter(p => fields.has(p.id) && presentedOvr(p.pos,p.ovr) < 85);
  assert.ok(targets.some(p => fields.get(p.id)!.size > 1));
  const chosen = targets.filter(p => askingPrice(st,p) < 10e6).slice(0,3);
  assert.equal(chosen.length,3);
  for (const p of chosen) assert.ok(placeUserBid(st,p.id,2,askingPrice(st,p)).ok);
  const copy:GameState = JSON.parse(JSON.stringify(st));
  const first = chosen[0];
  withdrawUserBid(copy,first.id);
  assert.ok(placeUserBid(copy,first.id,2,askingPrice(st,first)).ok);
  copy.fa!.bids.reverse();
  const a = runFaWave(st,1);
  runFaWave(copy,1);
  assert.deepEqual(copy.fa,st.fa);
  assert.equal(copy.rngState,st.rngState);
  assert.equal(a.won.length+a.lost.length,3);
  for (const x of a.lost) assert.ok(fields.get(x.player.id)!.has(x.teamId));
  ok("published rivals only, stable results and next board across bid permutations");
}

{
  const {st,p} = market(42);
  st.economyVersion = 2;
  st.fa!.round = st.fa!.maxRounds;
  p.yearsPro = 10;
  const minimum = freeAgentMinimum(st,p);
  assert.ok(minimum >= 1_210_000);
  assert.equal(placeUserBid(st,p.id,2,800000).ok,false);
  const deal = contractForBid(st,previewUserBid(st,p,3,minimum+1000));
  assert.ok(deal.baseSalary.every(s => s >= minimum));
  assert.equal(deal.baseSalary.reduce((a,b)=>a+b,deal.signingBonus),3*(minimum+1000));
  const rate = Math.max(minimum,askingPrice(st,p));
  assert.equal(signPlayer(st,p.id,st.userTeamId,1,rate,new Rng(1)).ok,false);
  assert.equal(placeUserBid(st,p.id,7,rate).ok,false);
  assert.ok(placeUserBid(st,p.id,1,rate).ok);
  const stale = structuredClone(st);
  const tooLow = minimumAcceptableApy(st,p) - 1;
  assert.ok(tooLow >= minimum);
  stale.fa!.bids = [previewUserBid(st,p,1,tooLow)];
  assert.equal(liveBids(stale).length,0);
  assert.equal(runFaWave(stale,stale.fa!.round).won.length,0);
  for (const prospect of [true,false]) {
    const copy:GameState = JSON.parse(JSON.stringify(st));
    const target = copy.players.find(x => x.id === p.id)!;
    if (prospect) target.prospect = true;
    else copy.waivers = [{playerId:p.id,originalTeamId:1}];
    assert.equal(placeUserBid(copy,p.id,1,rate).ok,false);
    assert.equal(liveBids(copy).length,0);
    runFaWave(copy,copy.fa!.round);
    assert.equal(target.teamId,null);
    assert.equal(signPlayer(copy,p.id,copy.userTeamId,1,rate,new Rng(1)).ok,false);
  }
  ok("service minimum survives bonus allocation and ineligible bids cannot settle");
}

console.log("faMarket: all ok");

{
  const {st,p} = market(42);
  st.economyVersion = 2;
  const rng = st.rngState;
  const priority = marketPriority(st,p);
  assert.equal(marketPriority(structuredClone(st),p),priority);
  const bid = previewUserBid(st,p,1,24e6);
  const one = offerAppeal(st,p,bid);
  const three = offerAppeal(st,p,previewUserBid(st,p,3,24e6));
  assert.equal(one.security,1);
  assert.ok(three.security! > 1 && three.appeal > one.appeal);
  const room = st.players.filter(x=>x.teamId===st.userTeamId && x.pos===p.pos);
  for(const x of room) x.status="ir";
  const open = offerAppeal(st,p,bid);
  for(const x of room) {delete x.status; x.ovr=99;}
  const blocked = offerAppeal(st,p,bid);
  assert.ok(open.role! > blocked.role!);
  assert.ok(open.appeal > blocked.appeal);
  assert.match(lostBidReason({apy:bid.apy,userBid:bid,userAppeal:blocked,winnerAppeal:open},"LV"),/playing time/);
  assert.match(lostBidReason({apy:bid.apy,userBid:bid,userAppeal:one,winnerAppeal:three},"LV"),/guaranteed pay beyond year one/);
  assert.match(bidPullNote(st,p.id,1,bid.apy),new RegExp(priority));
  assert.equal(st.rngState,rng);
  ok("same player values guaranteed years and starting opportunities without consuming league randomness");
}
