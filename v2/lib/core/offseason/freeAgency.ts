import { cashStatus } from "../cash";
import { factor } from "../difficulty";
import { kUsd, recordLedger } from "../ledger";
import { Rng, clamp } from "../rng";
import { defaultGuaranteedYears, leagueContract, signingBonusFor } from "../generate";
import { assignJerseyOnJoin } from "../jersey";
import { POSITION_VALUE, presentedOvr } from "../ratings";
import {
  FaBid, FaState, FaWaveResult, GameState, LEAGUE_MINIMUM, Player, POSITION_TARGET, Position, ROSTER_LIMIT, STARTERS,
} from "../types";
import { capHit, isActiveRoster, isOnWaivers, positionCount, rosterCount, teamCap } from "../select";
import {
  FA_ASKING_FLOOR, askingPrice, cutPlayer, formatFloor, minimumAcceptableApy, negotiatedApy, rookieBillsByTeam, marketTerm, suggestedYears,
} from "./contracts";
import {
  FrontOffice, Posture, SPEND_FLOOR, evaluate, frontOffice, spendBudget, teamOutlook,
} from "../frontOffice";
import { cpuVeteranView, userVeteranView, visibleOvr } from "../scouting";
import { playerById, rosterMoved, teamPool } from "../rosterIndex";
import { cpuQbPlan } from "../qbPlan";
import { pushLog } from "../news";

/**
 * Free agency.
 *
 * CPU teams bid against the user in waves. Bids sit on `state.fa` so the user
 * can see them and sign a target before the wave lands. Every signing is
 * validated against the same cap and roster rules the user faces — the old
 * build let the CPU sign 40 players with no cap check while the user could
 * grab any star for the league minimum through an unguarded endpoint.
 *
 * The user's club is never auto-bid for (same convention as `cpuResign`).
 */

export const FA_ROUNDS = 4;

function teamNeed(state: GameState, teamId: number, pos: Position): number {
  const have = positionCount(state, teamId, pos);
  const want = POSITION_TARGET[pos];
  return clamp((want - have) / Math.max(1, want), -0.4, 1);
}

/** Overall of the last man in the starting group here, 0 if the group is short. */
function lastStarterOvr(state: GameState, teamId: number, pos: Position): number {
  const ovrs = teamPool(state, teamId)
    .filter((x) => x.teamId === teamId && x.pos === pos && !x.retired && !x.prospect && isActiveRoster(x))
    .map((x) => x.ovr)
    .sort((a, b) => b - a);
  return ovrs[STARTERS[pos] - 1] ?? 0;
}

// During one wave, plan as though every pending offer lands. Rebuild the
// board from the actual roster next wave so losing a bid opens the role again.
function marketDepth(state: GameState, id: number) {
  const grades = new Map<Position,number[]>();
  const add = (pos:Position, grade:number) => {
    const room = grades.get(pos) ?? [];
    room.push(grade);
    grades.set(pos,room.sort((a,b)=>b-a));
  };
  for (const p of teamPool(state,id)) {
    if (p.teamId === id && isActiveRoster(p) && !p.retired && !p.prospect) add(p.pos,p.ovr);
  }
  const starterOffers = new Map<Position,number>();
  const cap = teamCap(state,id).cap;
  const offer = (p:Player, apy:number) => {
    add(p.pos,cpuVeteranView(state,id,p).ovr);
    if (apy > cap * 0.025) starterOffers.set(p.pos,(starterOffers.get(p.pos) ?? 0)+1);
  };
  for (const b of state.fa?.bids ?? []) {
    if (b.teamId !== id) continue;
    const p = playerById(state,b.playerId);
    if (p && p.teamId === null) offer(p,b.apy);
  }
  return {grades,offer,cap,starterOffers};
}

/**
 * Does this club want this player, and how badly.
 *
 * The old version was `(ovr - agePenalty) * positionValue * need` — identical
 * for all 32 teams, so every club ranked the market the same way and the only
 * thing that decided who got whom was the order the shuffle happened to put
 * them in. Now the club's own philosophy and its point in the cycle both apply,
 * so a rebuilding analytics desk and an all-in ground-game team genuinely want
 * different players.
 */
function interest(
  state: GameState, teamId: number, p: Player, posture: Posture, _rng: Rng,
  depth?: ReturnType<typeof marketDepth>
): number {
  const room = depth?.grades.get(p.pos) ?? [];
  const need = depth ? clamp(1-room.length/POSITION_TARGET[p.pos],-0.4,1) : teamNeed(state, teamId, p.pos);
  const view = cpuVeteranView(state, teamId, p);
  const believed: Player = { ...p, ovr: view.ovr, pot: view.pot };

  // A contender will take a clear upgrade at a position it already has covered;
  // a rebuilding club will not sign a 31-year-old to sit behind someone.
  let fit = 1;
  if (state.economyVersion === 2) {
    const starter = depth ? room[STARTERS[p.pos]-1] ?? 0 : lastStarterOvr(state,teamId,p.pos);
    const gain = view.ovr - (starter || 65);
    // Price a weak starting spot even when every depth slot is filled.
    // A stocked room only needs a clear upgrade, not another paid reserve.
    if (need <= 0 && gain < 3) return 0;
    if ((depth?.starterOffers.get(p.pos) ?? 0) >= STARTERS[p.pos]) return 0;
    if (gain <= 0 && askingPrice(state,p,teamId) > (depth?.cap ?? teamCap(state,teamId).cap) * 0.025) return 0;
    fit = gain > 0 ? 1 + Math.min(1.5,gain / 10) : 0.5;
    if (starter < 65 && view.ovr >= 65) fit *= 1.35;
  }
  const starBar = posture === "contend" ? 76 : posture === "retool" ? 79 : 84;
  if (state.economyVersion !== 2 && need <= 0 && view.ovr < starBar) return 0;
  // Covered means covered: with the room full he has to beat a man who plays.
  // A good quarterback signed to sit fourth is waived at the cutdown with his
  // bonus and guarantee still owed.
  if (state.economyVersion !== 2 && need <= 0 && view.ovr <= lastStarterOvr(state, teamId, p.pos)) return 0;
  if (posture === "rebuild" && p.age >= 30 && view.ovr < 82) return 0;
  // A quarterback who will not start here is a backup, and is bid as one
  // (`cpuQbPlan`). If his floor is over backup money, the club passes.
  if (askingFloor(state, p) > cpuQbPlan(state, teamId, p, view.ovr).ceiling) return 0;

  const value = evaluate(state, teamId, believed, posture, POSITION_VALUE[p.pos]);
  return value * (1 + need * 0.6) * fit;
}

export interface FaSigning {
  player: Player;
  teamId: number;
  years: number;
  apy: number;
}

export function ensureFaState(state: GameState): FaState {
  if (!state.fa) {
    state.fa = { round: 0, maxRounds: FA_ROUNDS, bids: [], complete: false };
  }
  return state.fa;
}

/** Outstanding bids on players who are still free agents. */
export function liveBids(state: GameState): FaBid[] {
  if (!state.fa) return [];
  const free = new Set<number>();
  for (const p of teamPool(state, null)) {
    if (p.teamId === null && !p.retired && !p.prospect && !isOnWaivers(state, p.id)) free.add(p.id);
  }
  return state.fa.bids.filter((b) => free.has(b.playerId));
}

/** Highest live bid on this player, if any. */
export function leadingBid(state: GameState, playerId: number): FaBid | undefined {
  let best: FaBid | undefined;
  for (const b of liveBids(state)) {
    if (b.playerId !== playerId) continue;
    if (!best || b.apy > best.apy || (b.apy === best.apy && b.teamId < best.teamId)) {
      best = b;
    }
  }
  return best;
}

function pruneDeadBids(state: GameState): void {
  const fa = state.fa;
  if (!fa) return;
  fa.bids = liveBids(state);
}

function contractForBid(state: GameState, bid: FaBid, rng: Rng) {
  return leagueContract(state,
    rng, bid.apy, bid.years, state.season, defaultGuaranteedYears(bid.apy, bid.years)
  );
}

function pendingLoad(state: GameState, teamId: number, rng: Rng): { spots: number; hit: number } {
  let spots = 0;
  let hit = 0;
  for (const b of liveBids(state)) {
    if (b.teamId !== teamId) continue;
    spots++;
    hit += capHit(contractForBid(state, b, rng));
  }
  return { spots, hit };
}

function claimedIds(state: GameState): Set<number> {
  const ids = new Set<number>();
  for (const b of liveBids(state)) ids.add(b.playerId);
  return ids;
}

/** Keep looking past expensive targets until the club has real choices. */
export function affordableBids(ranked: {p: Player}[], quote: (p: Player) => FaBid | null) {
  const options: FaBid[] = [];
  for (const {p} of ranked) {
    const bid = quote(p);
    if (bid) options.push(bid);
    if (options.length === 12) break;
  }
  return options;
}

/**
 * CPU clubs write bids for this wave. Players stay unsigned until the wave
 * resolves, so the user can still take a target off the board.
 */
function placeCpuBids(state: GameState, rng: Rng, round: number): void {
  const fa = ensureFaState(state);
  if (fa.complete) return;

  const pool = teamPool(state, null)
    .filter((p) => p.teamId === null && !p.retired && !p.prospect && !isOnWaivers(state, p.id))
    .sort((a, b) => a.id - b.id);

  if (pool.length === 0) return;

  // Later rounds are bargain hunting; prices soften.
  const priceMult = [1.12, 1.0, 0.9, 0.8][clamp(round - 1, 0, 3)];

  // Teams act in a random order each wave so the same club doesn't always win —
  // except that clubs under the spending floor go first. They have the money
  // and the holes, and if they wait their turn there is nothing left to buy.
  // Floor status is read once per club, not inside the comparator: nothing
  // moves while the order is sorted, so the order is the same.
  const shuffled = rng.shuffle(state.teams.map((t) => t.id))
    .filter((id) => id !== state.userTeamId);
  const floorRank = new Map<number, number>();
  for (const id of shuffled) {
    const c = teamCap(state, id);
    floorRank.set(id, (state.economyVersion === 2 ? cashStatus(state,id).shortfall > 0 : c.committed < c.cap * SPEND_FLOOR) ? 0 : 1);
  }
  const teamOrder = shuffled.sort((a, b) => floorRank.get(a)! - floorRank.get(b)!);

  // Rank the clubs by available payroll before the best players are taken.
  // More room can win a contested bid, subject to the positional ceiling.
  const roomShare = new Map<number,number>();
  if (state.economyVersion === 2) {
    for (const id of teamOrder) {
      const cap = teamCap(state,id);
      roomShare.set(id,Math.max(0,cap.space/cap.cap));
    }
    teamOrder.sort((a,b)=>roomShare.get(b)!-roomShare.get(a)!);
  }
  // Bid earlier for real openings when a club has ample budget. The
  // veteran ask, positional ceiling and room for later signings still bind.
  const roomPremium = (id:number) => Math.min(0.35, Math.max(0,(roomShare.get(id) ?? 0)-0.15));
  const boards = new Map<number,ReturnType<typeof marketDepth>>();
  if (state.economyVersion === 2) {
    for (const id of teamOrder) boards.set(id,marketDepth(state,id));
  }
  const claimed = claimedIds(state);
  const rookies = cpuRookieHold(state);

  // Price elite upgrades before clubs reserve their money for depth.
  if (state.settings?.difficulty) for (const p of pool.slice().sort((a,b) => b.ovr - a.ovr)) {
    if (presentedOvr(p.pos,p.ovr) < 85) continue;
    const bidders = new Set(fa.bids.filter(b => b.playerId === p.id).map(b => b.teamId));
    const candidates = teamOrder.filter(id => !bidders.has(id))
      .map(id => ({id, value:interest(state,id,p,teamOutlook(state,id).posture,rng,boards.get(id))*(1+roomPremium(id))}))
      .filter(x => x.value > 0).sort((a,b) => b.value - a.value);
    for (const {id} of candidates) {
      if (bidders.size >= 3) break;
      const load = pendingLoad(state,id,rng);
      if (rosterCount(state,id) + load.spots >= ROSTER_LIMIT) continue;
      const {posture} = teamOutlook(state,id);
      const fo = frontOffice(state,id);
      const cap = teamCap(state,id);
      const plan = cpuQbPlan(state,id,p,cpuVeteranView(state,id,p).ovr);
      const premium = (round === 1 ? 1.12 : 1.04) + 0.16 * fo.capAggression + roomPremium(id);
      const apy = Math.min(plan.ceiling, negotiatedApy(state,id,p,premium * factor(state,"market")));
      if (!meetsAskingFloor(state,p,apy)) continue;
      const bid = bidFor(id,p,marketTerm(state,id,p,apy,contractYears(p,fo,posture)),apy);
      const budget = spendBudget(state,id,posture) - cap.committed;
      if (bidCapHit(state,bid) + load.hit > Math.min(budget,cap.space - rookies(id))) continue;
      fa.bids.push(bid);
      boards.get(id)?.offer(p,apy);
      bidders.add(id);
      claimed.add(p.id);
    }
  }

  for (const teamId of teamOrder) {
    const pending = pendingLoad(state, teamId, rng);
    if (rosterCount(state, teamId) + pending.spots >= ROSTER_LIMIT) continue;

    const { posture } = teamOutlook(state, teamId);
    const fo = frontOffice(state, teamId);
    const capInfo = teamCap(state, teamId);
    const committed = capInfo.committed + pending.hit;
    const target = spendBudget(state, teamId, posture);

    // How active a club is depends on what it is trying to do and how much
    // room it has, not on a coin flip. An all-in team with $80M works the
    // market hard; a rebuilding cap hawk signs one bridge veteran and leaves.
    const roomPct = clamp((target - committed) / Math.max(1, capInfo.cap), 0, 1);
    // A club under the league spending floor has to be in the market whatever
    // its philosophy says — this is the mechanism that stops a stripped roster
    // from sitting at a third of the cap forever.
    const belowFloor = state.economyVersion === 2 ? cashStatus(state,teamId).shortfall > pending.hit
      : committed < capInfo.cap * SPEND_FLOOR;
    const appetite =
      (posture === "contend" ? 3.2 : posture === "retool" ? 2.2 : 1.2) *
      (0.5 + fo.capAggression) * (0.35 + roomPct * 4) * (belowFloor ? 2.2 : 1);
    const moves = clamp(Math.round(rng.normal(appetite, 0.8)), 0, belowFloor ? 10 : 6);

    for (let m = 0; m < moves; m++) {
      const cap = teamCap(state, teamId);
      const load = pendingLoad(state, teamId, rng);
      const headroom = target - (cap.committed + load.hit);
      if (headroom <= 1_000_000) break;
      if (rosterCount(state, teamId) + load.spots >= ROSTER_LIMIT) break;

      const available = pool.filter(
        (p) => p.teamId === null && !p.retired && !claimed.has(p.id)
      );
      if (available.length === 0) break;

      const ranked = available
        .map((p) => ({ p, v: interest(state, teamId, p, posture, rng, boards.get(teamId)) }))
        .filter((x) => x.v > 0)
        .sort((a, b) => b.v - a.v);
      if (ranked.length === 0) break;

      const space = cap.space - load.hit - rookies(teamId);
      const eagerness =
        1 + (fo.capAggression - 0.5) * 0.14 + (posture === "contend" ? 0.05 : -0.03) +
        (belowFloor && state.economyVersion !== 2 ? 0.30 : 0) + roomPremium(teamId);
      // Use the same quote for the shortlist and the binding offer. Neither
      // the contract builder nor a scout's saved opinion advances the RNG.
      const quote = (player: Player): FaBid | null => {
        const grade = cpuVeteranView(state, teamId, player).ovr;
        const plan = cpuQbPlan(state, teamId, player, grade);
        const apy = atLeastAskingFloor(
          state, player, Math.min(negotiatedApy(state, teamId, player, priceMult * eagerness * factor(state, "market")), plan.ceiling),
        );
        if (apy > plan.ceiling) return null;
        const years = marketTerm(state,teamId,player,apy,contractYears(player, fo, posture));
        const probe = leagueContract(state, rng, apy, years, state.season, defaultGuaranteedYears(apy, years));
        const hit = capHit(probe);
        if (hit > space || (!belowFloor && hit > headroom)) return null;
        if (!belowFloor && grade < 80 && hit > space * 0.5) return null;
        return { teamId, playerId: player.id, years, totalValue: apy * years, apy, signingBonus: probe.signingBonus };
      };
      const weight = (_: unknown, i: number) => Math.max(0.05, 1 - i * 0.1);
      let bid: FaBid | null;
      if (state.economyVersion === 2) {
        const options = affordableBids(ranked, quote);
        if (!options.length) break;
        bid = rng.weighted(options, weight);
      } else {
        bid = quote(rng.weighted(ranked.slice(0,12), weight).p);
      }
      if (!bid) continue;
      const player = playerById(state, bid.playerId)!;
      const apy = bid.apy;
      fa.bids.push(bid);
      boards.get(teamId)?.offer(player,apy);
      claimed.add(player.id);
    }
  }
}

/**
 * A CPU club's own projected rookie bill (`rookieBillsByTeam`, the figure
 * #293 holds back for the user), withheld at each CPU free-agency cap check
 * so the class it drafts next still fits. Zero for the user's club, whose
 * hold is `userFaCampHold`. Read once per call, on first use; no draw.
 */
function cpuRookieHold(state: GameState): (teamId: number) => number {
  let bills: Map<number, number> | null = null;
  return (teamId) => {
    if (teamId === state.userTeamId && state.economyVersion !== 2) return 0;
    bills ??= rookieBillsByTeam(state);
    return bills.get(teamId) ?? 0;
  };
}

/** Land the highest live bid on each still-available player. */
function resolveFaBids(state: GameState, rng: Rng): FaSigning[] {
  const fa = ensureFaState(state);
  const signings: FaSigning[] = [];
  const byPlayer = new Map<number, FaBid[]>();
  for (const b of liveBids(state)) {
    const arr = byPlayer.get(b.playerId) ?? [];
    arr.push(b);
    byPlayer.set(b.playerId, arr);
  }

  const winners: FaBid[] = [];
  for (const bids of byPlayer.values()) {
    if (state.economyVersion === 2 && bids.length > 1) {
      const player = playerById(state,bids[0].playerId)!;
      // Equally priced offers compete on guarantees, team outlook and
      // a stable player preference, independent of the club numbering.
      const tie = (b: FaBid) => offerAppeal(state,player,b).appeal +
        new Rng(state.seed ^ Math.imul(player.id,0x85ebca6b) ^
          Math.imul(b.teamId+1,0xc2b2ae35) ^ state.season).next() * CHOICE_NOISE_SD;
      const scores = new Map(bids.map(b=>[b,tie(b)]));
      bids.sort((a,b)=>b.apy-a.apy || scores.get(b)!-scores.get(a)!);
    } else bids.sort((a, b) => b.apy - a.apy || a.teamId - b.teamId);
    winners.push(bids[0]);
  }
  winners.sort((a, b) => a.teamId - b.teamId || a.playerId - b.playerId);
  const rookies = cpuRookieHold(state);

  for (const bid of winners) {
    const player = playerById(state, bid.playerId);
    if (!player || player.teamId !== null || player.retired || player.prospect) continue;
    if (rosterCount(state, bid.teamId) >= ROSTER_LIMIT) continue;

    const probe = contractForBid(state, bid, rng);
    const hit = capHit(probe);
    const cap = teamCap(state, bid.teamId);
    if (hit > cap.space - rookies(bid.teamId)) continue;

    // Read again before he joins: a club that already landed a starter in
    // this wave does not land a second one, and a club that bought a new
    // starter releases the paid one he replaces rather than carry both.
    const plan = bid.teamId === state.userTeamId
      ? null
      : cpuQbPlan(state, bid.teamId, player, cpuVeteranView(state, bid.teamId, player).ovr);
    if (plan && bid.apy > plan.ceiling) continue;
    if (state.economyVersion === 2 && bid.teamId !== state.userTeamId &&
        player.pos !== "QB" && bid.apy > cap.cap * 0.025 &&
        cpuVeteranView(state, bid.teamId, player).ovr <= lastStarterOvr(state, bid.teamId, player.pos)) continue;
    const moveOn = plan?.moveOn ?? null;
    player.teamId = bid.teamId;
    rosterMoved(state);
    player.contract = probe;
    assignJerseyOnJoin(state, player);
    signings.push({ player, teamId: bid.teamId, years: bid.years, apy: bid.apy });
    if (moveOn) cutPlayer(state, moveOn.id);
    pushLog(state, {
      season: state.season, week: state.week, kind: "transaction",
      text: `${state.teams[bid.teamId].abbr} signed ${player.firstName} ${player.lastName} (${player.pos}) — ${bid.years}yr / $${(bid.apy / 1e6).toFixed(1)}M per year`,
    });
  }

  fa.bids = [];
  return signings;
}

/**
 * Open the market: CPU clubs place the first wave of bids without signing.
 * The user's club is left off the actor list.
 */
export function openCpuBidding(state: GameState, rng: Rng): void {
  const fa = ensureFaState(state);
  if (fa.complete) return;
  pruneDeadBids(state);
  if (fa.bids.length > 0) return;
  const round = fa.round < 1 ? 1 : fa.round;
  placeCpuBids(state, rng, round);
  fa.round = round;
}

/**
 * Run one wave of CPU free agency. Pending bids land, then the next wave is
 * written so the market is never an empty stub while rounds remain.
 */
export function runCpuFaRound(state: GameState, rng: Rng, round: number): FaSigning[] {
  const fa = ensureFaState(state);
  pruneDeadBids(state);
  if (fa.complete) return [];

  const current = fa.bids.length > 0 ? (fa.round < 1 ? 1 : fa.round) : clamp(round, 1, fa.maxRounds);

  let signings: FaSigning[] = [];
  if (fa.bids.length > 0) {
    signings = resolveFaBids(state, rng);
  } else {
    placeCpuBids(state, rng, current);
    signings = resolveFaBids(state, rng);
  }

  if (current >= fa.maxRounds) {
    fa.complete = true;
    fa.round = fa.maxRounds;
  } else {
    const next = current + 1;
    placeCpuBids(state, rng, next);
    fa.round = next;
  }
  return signings;
}

/** Term length, read through the club's own preference for youth and now. */
function contractYears(p: Player, fo: FrontOffice, posture: Posture): number {
  let yrs = suggestedYears(p);
  // Win-now clubs shorten deals to stay flexible; continuity shops lengthen.
  if (posture === "contend" && p.age >= 29) yrs = Math.max(1, yrs - 1);
  if (fo.loyalty > 0.7 && p.age < 28) yrs = Math.min(6, yrs + 1);
  if (fo.youthPreference > 0.75 && p.age >= 30) yrs = Math.max(1, yrs - 1);
  return clamp(yrs, 1, 6);
}

// ---------------------------------------------------------------------------
// The live market
// ---------------------------------------------------------------------------

/**
 * Free agency as a contest rather than a shopping trip.
 *
 * Before this, `signPlayer` handed the user anyone he was willing to pay asking
 * price for, instantly and unopposed — the 31 CPU clubs only ever picked over
 * what he had already declined. `FaState`/`FaBid` were declared for exactly
 * this and left null. PR #3 put CPU bids on the board; this is the
 * user-contest layer on top of that.
 *
 * Now the user places a BID. When the wave resolves, clubs that want the same
 * player bid against him, and the player picks. Everything the CPU uses here is
 * the machinery that already decided its offscreen signings — `interest()`,
 * `negotiatedApy`, the club's posture and front-office dials — so a club cannot
 * bid in a way it would not have signed.
 *
 * DESIGN DIALS, NOT MEASUREMENTS. `CONTENDER_PULL` and `GUARANTEE_PULL` below
 * are chosen to make a decision interesting, not derived from a primary source,
 * and nothing in the gate is tuned against them. They are deliberately ungated
 * for the same reason `kickExposure` is (invariant 7). If they are ever to be
 * fitted, the number to fit against is how often real free agents take less
 * than the top offer, and that computation does not exist in nfl-reference.md.
 */

/** How much a winning team is worth to a player, as a share of salary. */
const CONTENDER_PULL = 0.16;
/** How much a fully-guaranteed-looking deal is worth beyond its salary. */
const GUARANTEE_PULL = 0.25;
/** Players are not perfectly rational calculators. */
const CHOICE_NOISE_SD = 0.03;

/** Open the board. Does not wipe outstanding bids or skip CPU opening bids. */
export function openMarket(state: GameState): void {
  ensureFaState(state);
}

function bidFor(teamId: number, p: Player, years: number, apy: number): FaBid {
  const yrs = clamp(Math.round(years), 1, 6);
  const rate = Math.max(LEAGUE_MINIMUM, Math.round(apy));
  return {
    teamId, playerId: p.id, years: yrs, apy: rate,
    totalValue: rate * yrs,
    signingBonus: Math.min(signingBonusFor(rate, yrs), (rate - LEAGUE_MINIMUM) * yrs),
  };
}

/** The bid `placeUserBid` would write for these terms. Pure; for display. */
export function previewUserBid(state: GameState, p: Player, years: number, apy: number): FaBid {
  return bidFor(state.userTeamId, p, years, apy);
}

/** Cap hit of a bid. Seed is constant because `makeContract` does not consume RNG. */
export function bidCapHit(state: GameState, bid: FaBid): number {
  return capHit(leagueContract(state,
    new Rng(1), bid.apy, bid.years, state.season,
    defaultGuaranteedYears(bid.apy, bid.years)
  ));
}

export interface BidResult { ok: boolean; reason?: string }

/** Lives in contracts.ts now, beside `minimumAcceptableApy`: one floor for signings and bids. */
export { FA_ASKING_FLOOR };

/**
 * One floor for every club. The user's bid was refused below 92% of asking
 * while a CPU club's opening and wave bids had no floor at all (round 4's
 * 0.8 price multiplier took some to under 40% of asking). CPU counter-bids
 * on a user target already used this rule.
 */
export function meetsAskingFloor(state: GameState, p: Player, apy: number): boolean {
  return apy >= askingPrice(state, p) * FA_ASKING_FLOOR;
}

/**
 * A CPU wave bid under the floor is raised to it (Matt, 2026-12-10), not
 * dropped: skipping those bids cut CPU free-agency signings by about 40%.
 * Whole dollars, rounded up, so the raised bid always meets the floor.
 */
export function atLeastAskingFloor(state: GameState, p: Player, apy: number): number {
  return Math.max(apy, askingFloor(state, p));
}

/** The least he will take: the floor above, in whole dollars rounded up. */
function askingFloor(state: GameState, p: Player): number {
  return minimumAcceptableApy(state, p);
}

/**
 * Place or replace the user's bid on a free agent.
 *
 * Validated against the same rules `signPlayer` enforces, because a bid the
 * user could not honour is worse than no bid — he would plan around winning a
 * player the cap will not let him have.
 */
export function placeUserBid(
  state: GameState, playerId: number, years: number, apy: number
): BidResult {
  if (!state.fa || state.fa.complete) return { ok: false, reason: "The market is not open." };
  const p = playerById(state, playerId);
  if (!p) return { ok: false, reason: "No such player" };
  if (p.retired) return { ok: false, reason: "Player has retired" };
  if (p.teamId !== null) return { ok: false, reason: "Player is already under contract" };

  const bid = bidFor(state.userTeamId, p, years, apy);
  // The reply quotes the floor the check uses, rounded up (`formatFloor`),
  // not his asking price: offering the quoted figure is always heard. Bids are
  // whole dollars, so this is `meetsAskingFloor`.
  const floor = askingFloor(state, p);
  if (bid.apy < floor) {
    return { ok: false, reason: `${p.lastName} will not listen below ${formatFloor(floor)} per year.` };
  }

  // Cap is checked against every bid the user already has outstanding, not just
  // this one — otherwise he could bid his whole cap on four players and win all
  // four.
  const probe = bidCapHit(state, bid);
  const others = state.fa.bids
    .filter((b) => b.teamId === state.userTeamId && b.playerId !== playerId)
    .reduce((sum, b) => sum + bidCapHit(state, b), 0);
  const cap = teamCap(state, state.userTeamId);
  if (state.economyVersion === 2) {
    const reserve = cpuRookieHold(state)(state.userTeamId);
    if (reserve && probe + others > cap.space - reserve)
      return {ok:false,reason:`Your draft class needs ${formatFloor(reserve)}. After other offers you have ${formatFloor(Math.max(0,cap.space-reserve-others))} to bid.`};
  }
  if (probe + others > cap.space) {
    return {
      ok: false,
      reason: `That would commit $${((probe + others) / 1e6).toFixed(1)}M against $${(cap.space / 1e6).toFixed(1)}M of room, counting your other outstanding bids.`,
    };
  }

  const openSpots = ROSTER_LIMIT - rosterCount(state, state.userTeamId);
  if (state.fa.bids.filter((b) => b.teamId === state.userTeamId && b.playerId !== playerId).length + 1 > openSpots) {
    return { ok: false, reason: `Only ${openSpots} roster spot${openSpots === 1 ? "" : "s"} open.` };
  }

  state.fa.bids = state.fa.bids.filter(
    (b) => !(b.teamId === state.userTeamId && b.playerId === playerId)
  );
  state.fa.bids.push(bid);
  return { ok: true };
}

export function withdrawUserBid(state: GameState, playerId: number): void {
  if (!state.fa) return;
  state.fa.bids = state.fa.bids.filter(
    (b) => !(b.teamId === state.userTeamId && b.playerId === playerId)
  );
}

export function userBids(state: GameState): FaBid[] {
  return state.fa?.bids.filter((b) => b.teamId === state.userTeamId) ?? [];
}

/**
 * The deterministic part of what an offer is worth to the player: money
 * against his asking price, a guarantee premium, and the contender pull of
 * the bidding club's last season. `offerScore` multiplies `appeal` by his
 * own noise; nothing else enters the decision.
 */
export interface OfferAppeal {
  /** `apy / asking`. */
  money: number;
  /** `1 + guaranteeShare × GUARANTEE_PULL`. */
  guarantee: number;
  /** `1 + CONTENDER_PULL × (wins / 17 − 0.5)`. */
  contender: number;
  /** Wins the contender pull reads (`teamOutlook`: last season, 8.5 before one). */
  wins: number;
  appeal: number;
}

export function offerAppeal(state: GameState, p: Player, bid: Pick<FaBid, "teamId" | "apy" | "signingBonus" | "totalValue">): OfferAppeal {
  const asking = Math.max(1, askingPrice(state, p));
  const money = bid.apy / asking;
  const guaranteeShare = clamp(bid.signingBonus / Math.max(1, bid.totalValue), 0, 0.5);
  const { wins } = teamOutlook(state, bid.teamId);
  const winShare = clamp(wins / 17, 0, 1);
  const guarantee = 1 + guaranteeShare * GUARANTEE_PULL;
  const contender = 1 + CONTENDER_PULL * (winShare - 0.5) *
    (state.settings?.difficulty && wins < 8.5 ? 1.5 : 1);
  return { money, guarantee, contender, wins, appeal: money * guarantee * contender };
}

/** Share of salary one projected win is worth to a free agent: `CONTENDER_PULL / 17`. */
export const CONTENDER_PULL_PER_WIN = CONTENDER_PULL / 17;

/**
 * What this offer is worth to the player.
 *
 * Money dominates, but not absolutely — a winning club buys a discount, and so
 * does guaranteed money. That is what gives the user a lever other than cash:
 * build a contender and the market gets cheaper.
 */
function offerScore(state: GameState, p: Player, bid: FaBid, rng: Rng): number {
  return offerAppeal(state, p, bid).appeal * (1 + rng.normal(0, CHOICE_NOISE_SD));
}

/**
 * The live bid the player would take on the board right now, by
 * `offerAppeal` (his decision without his noise). Clubs that only join when
 * the wave resolves are not on the board yet. Ties: higher APY, lower id.
 */
export function leadingOfferByAppeal(state: GameState, playerId: number): { bid: FaBid; appeal: OfferAppeal } | undefined {
  const p = playerById(state, playerId);
  if (!p) return undefined;
  let best: { bid: FaBid; appeal: OfferAppeal } | undefined;
  for (const b of liveBids(state)) {
    if (b.playerId !== playerId) continue;
    const appeal = offerAppeal(state, p, b);
    if (!best || appeal.appeal > best.appeal.appeal
      || (appeal.appeal === best.appeal.appeal && (b.apy > best.bid.apy || (b.apy === best.bid.apy && b.teamId < best.bid.teamId)))) {
      best = { bid: b, appeal };
    }
  }
  return best;
}

/** A user bid that lost, with both offers as the player read them. */
export interface LostBid {
  player: Player;
  teamId: number;
  years: number;
  apy: number;
  userBid: FaBid;
  userAppeal: OfferAppeal;
  winnerAppeal: OfferAppeal;
}

export interface WaveOutcome {
  /** Offscreen CPU signings, as before. */
  signings: FaSigning[];
  /** Players the user bid on and got. */
  won: FaSigning[];
  /** Players the user bid on and lost, with who took them, for how much, and why. */
  lost: LostBid[];
}

/**
 * Resolve one wave: contested bids first, then the rest of the market.
 *
 * Contested players are settled BEFORE `runCpuFaRound` so a club that loses the
 * auction still has its money and can go spend it, which is what stops the
 * user's bids from quietly suppressing CPU activity. With no user bids this
 * is exactly `runCpuFaRound` — headless `verify` / `drift` / `sweep` are
 * unchanged, including the PR #3 bid-on-board path.
 */
export function resolveFaWave(state: GameState, rng: Rng, round: number): WaveOutcome {
  const out: WaveOutcome = { signings: [], won: [], lost: [] };
  const fa = ensureFaState(state);
  if (fa.complete) return out;
  const current = clamp(fa.round || round, 1, fa.maxRounds);

  const pending = fa ? fa.bids.filter((b) => b.teamId === state.userTeamId) : [];
  const rookies = cpuRookieHold(state);
  for (const userBid of pending) {
    const p = playerById(state, userBid.playerId);
    if (!p || p.teamId !== null || p.retired) continue;

    const rivals: FaBid[] = [];
    const already = new Set<number>([state.userTeamId]);

    // CPU bids already on the board for this player are in the auction.
    if (fa) {
      for (const b of fa.bids) {
        if (b.playerId !== p.id || b.teamId === state.userTeamId) continue;
        let offer = b;
        // A returning bidder can improve its offer, up to its own
        // valuation. Keep the rest of its board and rookie class funded.
        if (state.settings?.difficulty && presentedOvr(p.pos,p.ovr) >= 85 &&
            offerAppeal(state,p,b).appeal < offerAppeal(state,p,userBid).appeal) {
          const id = b.teamId;
          const cap = teamCap(state,id);
          const other = fa.bids.filter(x => x.teamId === id && x.playerId !== p.id)
            .reduce((sum,x) => sum + bidCapHit(state,x),0);
          const limit = Math.min(cap.space - rookies(id),spendBudget(state,id,teamOutlook(state,id).posture) - cap.committed);
          // Each club has its own stable walk-away price. No matching the
          // user's dollars, no new roll when the bid is edited or reloaded.
          const appetite = new Rng(state.seed ^ Math.imul(state.season,0x9e3779b9) ^
            Math.imul(p.id,0x85ebca6b) ^ Math.imul(id+1,0xc2b2ae35)).next();
          const stretch = 1.12 + appetite * 0.22
            + 0.16 * frontOffice(state,id).capAggression;
          const apy = Math.min(cpuQbPlan(state,id,p,cpuVeteranView(state,id,p).ovr).ceiling,
            negotiatedApy(state,id,p,stretch * factor(state,"market")));
          const counter = bidFor(id,p,b.years,apy);
          if (apy > b.apy && other + bidCapHit(state,counter) <= limit) offer = counter;
        }
        rivals.push(offer);
        already.add(b.teamId);
      }
    }

    // Which other clubs would counter, ranked by how badly they want him.
    // Capped so a single free agent does not pull all 31 clubs into one auction.
    const keen = state.teams
      .map((t) => t.id)
      .filter((id) => !already.has(id))
      .filter((id) => rosterCount(state, id) + (state.economyVersion === 2 ?
        fa.bids.filter(b=>b.teamId===id).length : 0) < ROSTER_LIMIT)
      .map((id) => ({ id, v: interest(state, id, p, teamOutlook(state, id).posture, rng,
        state.economyVersion === 2 ? marketDepth(state,id) : undefined) }))
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v)
      .slice(0, state.settings?.difficulty && presentedOvr(p.pos,p.ovr) >= 85 ? Math.max(0,3 - rivals.length) : 4);

    for (const { id } of keen) {
      const posture = teamOutlook(state, id).posture;
      const fo = frontOffice(state, id);
      // A club that wants him will stretch past its usual discipline to match a
      // rival's number, but only within the ceiling `negotiatedApy` enforces.
      const eagerness = 1 + (fo.capAggression - 0.5) * 0.14 + (posture === "contend" ? 0.08 : -0.03);
      const plan = cpuQbPlan(state, id, p, cpuVeteranView(state, id, p).ovr);
      const level = state.settings?.difficulty?.market ?? 0;
      const elite = state.settings?.difficulty && presentedOvr(p.pos,p.ovr) >= 85;
      const premium = elite ? [0,0.05,0.12,0.15,0.17][level] : p.pos !== "K" && p.pos !== "P" && cpuVeteranView(state, id, p).ovr >= 88
        ? [0, 0.01, 0.05, 0.08, 0.10][level] : 0;
      const apy = Math.min(negotiatedApy(state, id, p, eagerness * (1.05 + premium) * factor(state, "market")), plan.ceiling);
      const years = marketTerm(state,id,p,apy,contractYears(p, fo, posture));
      const rival = bidFor(id, p, years, apy);
      const cap = teamCap(state,id);
      const limit = state.economyVersion === 2
        ? Math.min(cap.space-rookies(id),spendBudget(state,id,posture)-cap.committed)
          - fa.bids.reduce((sum,b)=>sum+(b.teamId===id ? bidCapHit(state,b) : 0),0)
        : cap.space-rookies(id);
      if (bidCapHit(state, rival) > limit) continue;
      if (!meetsAskingFloor(state, p, rival.apy)) continue;
      rivals.push(rival);
    }

    const field = [userBid, ...rivals];
    // Read before the signing moves anyone; `teamOutlook` draws nothing.
    const appeals = new Map(field.map((b) => [b, offerAppeal(state, p, b)]));
    const scored = field.map((b) => ({ b, s: offerScore(state, p, b, rng) }));
    scored.sort((a, b) => b.s - a.s);
    const winner = scored[0].b;

    const contract = leagueContract(state, rng, winner.apy, winner.years, state.season,
      defaultGuaranteedYears(winner.apy, winner.years));
    if (capHit(contract) > teamCap(state, winner.teamId).space - rookies(winner.teamId)) continue;

    const moveOn = winner.teamId === state.userTeamId
      ? null
      : cpuQbPlan(state, winner.teamId, p, cpuVeteranView(state, winner.teamId, p).ovr).moveOn;
    p.teamId = winner.teamId;
    rosterMoved(state);
    p.contract = contract;
    assignJerseyOnJoin(state, p);
    if (moveOn) cutPlayer(state, moveOn.id);
    const rec = { player: p, teamId: winner.teamId, years: winner.years, apy: winner.apy };
    if (winner.teamId === state.userTeamId) out.won.push(rec);
    else out.lost.push({ ...rec, userBid, userAppeal: appeals.get(userBid)!, winnerAppeal: appeals.get(winner)! });
    recordLedger(state, winner.teamId === state.userTeamId
      ? { k: "bidWon", a: 1, c: "fa", p: [p.id], n: [winner.years, kUsd(winner.apy)] }
      : { k: "bidLost", a: 1, c: "fa", p: [p.id], t: winner.teamId, n: [winner.years, kUsd(winner.apy)] });

    pushLog(state, {
      season: state.season, week: state.week, kind: "transaction",
      text: `${state.teams[winner.teamId].abbr} signed ${p.firstName} ${p.lastName} (${p.pos}) — ${winner.years}yr / $${(winner.apy / 1e6).toFixed(1)}M per year${field.length > 1 ? ` (${field.length} clubs bid)` : ""}`,
    });
  }

  // User bids must not go through `resolveFaBids` (highest APY, no offerScore).
  // Hold any still-live user bids aside, let PR #3 resolve/place CPU bids,
  // then put them back on players who are still free.
  const held = fa ? fa.bids.filter((b) => b.teamId === state.userTeamId) : [];
  if (fa) {
    fa.bids = fa.bids.filter((b) => {
      if (b.teamId === state.userTeamId) return false;
      const p = playerById(state, b.playerId);
      return p != null && p.teamId === null && !p.retired;
    });
  }

  out.signings = runCpuFaRound(state, rng, current);

  if (fa) {
    for (const b of held) {
      const p = playerById(state, b.playerId);
      if (p && p.teamId === null && !p.retired) fa.bids.push(b);
      // Signed elsewhere in the CPU round: the user's bid is gone.
      else if (p && p.teamId !== null && p.teamId !== state.userTeamId && !out.lost.some((r) => r.player.id === p.id)) {
        recordLedger(state, { k: "bidLost", a: 1, c: "fa", p: [p.id], t: p.teamId });
      }
    }
  }
  // Keep the terms and scouting read as seen on signing day. Never embed
  // live player objects (contracts, ratings and clubs change after the wave).
  const row = (sg: FaSigning, key: number) => ({
    key, name: sg.player.firstName + " " + sg.player.lastName, pos: sg.player.pos,
    ovr: visibleOvr(state, sg.player), team: state.teams[sg.teamId].abbr,
    years: sg.years, apy: sg.apy,
  });
  const result: FaWaveResult = {
    round: current, signings: out.signings.map(row), won: out.won.map(row),
    lost: out.lost.map((sg,key) => ({ ...row(sg,key), bid: {
      apy: sg.apy, userBid: { ...sg.userBid }, userAppeal: sg.userAppeal, winnerAppeal: sg.winnerAppeal,
    } })),
  };
  for (const sg of out.signings) {
    if (sg.teamId !== state.userTeamId && held.some(b => b.playerId === sg.player.id)
      && !out.lost.some(l => l.player.id === sg.player.id)) result.lost.push(row(sg,result.lost.length));
  }
  fa.results = [...(fa.results ?? []).filter(r => r.round < current), result];
  return out;
}

export function faPool(state: GameState): Player[] {
  return teamPool(state, null)
    .filter((p) => p.teamId === null && !p.retired && !p.prospect && !isOnWaivers(state, p.id))
    .sort((a, b) => {
      const va = userVeteranView(state, a).ovr;
      const vb = userVeteranView(state, b).ovr;
      return vb - va || a.id - b.id;
    });
}

export function faPoolFor(state: GameState, pos: Position | "ALL"): Player[] {
  const pool = faPool(state);
  return pos === "ALL" ? pool : pool.filter((p) => p.pos === pos);
}
