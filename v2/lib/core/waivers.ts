import { postCharge } from "./accounting";
import { capCredit } from "./difficulty";
import { watchUserClub } from "./ledger";
import { GameState, Player, ROSTER_LIMIT, PRESEASON_WEEKS, POSITION_ACTIVE_MAX, POSITION_MIN, PRACTICE_SQUAD_LIMIT, rosterLimit, salaryCap, WaiverClaim } from "./types";
import { releaseRoom, capHit, deadMoney, getPlayer, isActiveRoster, remainingBonusProration, rosterCount, startSeason, teamCap } from "./select";
import { assignJerseyOnJoin, hasFreeJersey } from "./jersey";
import { placeOnPs, clearRosterSlot, practiceSquadContract, practiceSquadEligible, signPracticeSquadContract } from "./rosterStatus";
import { compareTeamsCore, leagueStandings } from "./season/standings";
import { evaluate, REPLACEMENT_OVR, teamOutlook, TeamOutlook } from "./frontOffice";
import { POSITION_VALUE } from "./ratings";
import { projectedRookieBill, pendingOffers, justBoughtAtCutdown, cutFreesNothing, cutPlayer, draftCapitalHold, enforceCap } from "./offseason/contracts";
import { rosterMoved } from "./rosterIndex";
import { cpuQbPlan } from "./qbPlan";
import { cpuVeteranView } from "./scouting";
import { contractApy } from "./contractApy";
import { pushLog } from "./news";

const TIME = typeof process !== "undefined" && process.env.WAIVER_TIME === "1";
let resolvePass = 0;

/**
 * Waiver wire.
 *
 * Design doc Part 5: everyone cut passes through waivers before you can stash
 * him. No cash bid — inverse standings is the cost. Play Week is one
 * window. Start the Season and the preseason→season advance close the
 * current window and keep resolving claim-cut windows in that same
 * advance until the chain settles. See docs/nfl-reference.md §4.
 */

export function waiverStandingSeason(state: GameState): number {
  return state.phase === "preseason" ? state.season - 1 : state.season;
}

/** Worst record claims first. Existing standings sort, inverted. Ungated. */
export function waiverPriority(state: GameState): number[] {
  const season = waiverStandingSeason(state);
  return leagueStandings(state, season)
    .slice()
    .sort(
      (a, b) =>
        compareTeamsCore(state, b, a, season, false) || (b.teamId - a.teamId)
    )
    .map((r) => r.teamId);
}

export function waiverWindowLabel(state: GameState): string {
  if (state.phase === "offseason-final") return "Resolves when you Start the Season.";
  if (state.phase === "preseason") return "Resolve pending claims here before you set your 53, or they resolve when the season starts.";
  if (state.phase === "regular" || state.phase === "playoffs") {
    return "Resolves at the next Play Week.";
  }
  return "Resolves at the next calendar advance.";
}

export function waiverWire(state: GameState): { entry: WaiverClaim; player: Player }[] {
  const out: { entry: WaiverClaim; player: Player }[] = [];
  for (const w of state.waivers ?? []) {
    const player = getPlayer(state, w.playerId);
    if (player) out.push({ entry: w, player });
  }
  return out;
}

export function userHasClaim(entry: WaiverClaim, userTeamId: number): boolean {
  return !!entry.claims?.includes(userTeamId);
}

export function submitWaiverClaim(state: GameState, playerId: number): { ok: boolean; reason?: string } {
  const w = state.waivers?.find((x) => x.playerId === playerId);
  if (!w) return { ok: false, reason: "That player is not on waivers." };
  if (w.originalTeamId === state.userTeamId) {
    return { ok: false, reason: "You cannot claim a player you just waived." };
  }
  if (rosterCount(state, state.userTeamId) >= rosterLimit(state.phase)) {
    return { ok: false, reason: "No open roster slot — release someone first." };
  }
  if (!w.claims) w.claims = [];
  if (!w.claims.includes(state.userTeamId)) w.claims.push(state.userTeamId);
  const p = getPlayer(state, playerId);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[state.userTeamId].abbr} submitted a waiver claim on ${p ? `${p.firstName} ${p.lastName}` : "a player"}`,
  });
  return { ok: true };
}

export function withdrawWaiverClaim(state: GameState, playerId: number): { ok: boolean; reason?: string } {
  const w = state.waivers?.find((x) => x.playerId === playerId);
  if (!w) return { ok: false, reason: "That player is not on waivers." };
  if (!w.claims?.includes(state.userTeamId)) {
    return { ok: false, reason: "No claim to withdraw." };
  }
  w.claims = w.claims.filter((id) => id !== state.userTeamId);
  if (w.claims.length === 0) delete w.claims;
  return { ok: true };
}

type TeamBag = {
  members: Player[];
  outlook: TeamOutlook | null;
};

type WaiverIdx = {
  byId: Map<number, Player>;
  order: Map<number, number>;
  bags: TeamBag[];
};

/** One pass over `state.players` per window. Bags stay in players-array order. */
function buildWaiverIndex(state: GameState): WaiverIdx {
  const byId = new Map<number, Player>();
  const order = new Map<number, number>();
  const bags: TeamBag[] = state.teams.map(() => ({ members: [], outlook: null }));
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    byId.set(p.id, p);
    order.set(p.id, i);
    if (p.teamId === null || p.retired || p.prospect) continue;
    bags[p.teamId].members.push(p);
  }
  return { byId, order, bags };
}

function insertMember(idx: WaiverIdx, teamId: number, p: Player): void {
  const bag = idx.bags[teamId];
  const pi = idx.order.get(p.id) ?? 1e9;
  let i = 0;
  while (i < bag.members.length && (idx.order.get(bag.members[i].id) ?? 0) < pi) i++;
  bag.members.splice(i, 0, p);
  bag.outlook = null;
}

function removeMember(idx: WaiverIdx, teamId: number, playerId: number): void {
  const bag = idx.bags[teamId];
  const i = bag.members.findIndex((x) => x.id === playerId);
  if (i >= 0) bag.members.splice(i, 1);
  bag.outlook = null;
}

function rosterN(bag: TeamBag): number {
  let n = 0;
  for (const p of bag.members) if (isActiveRoster(p)) n++;
  return n;
}

function posN(bag: TeamBag, pos: Player["pos"]): number {
  let n = 0;
  for (const p of bag.members) if (p.pos === pos && isActiveRoster(p)) n++;
  return n;
}

function psN(bag: TeamBag): number {
  let n = 0;
  for (const p of bag.members) if (p.status === "ps") n++;
  return n;
}

function spaceOf(state: GameState, bag: TeamBag, teamId: number): number {
  const cap = salaryCap(state.season, startSeason(state));
  let committed = 0;
  for (const p of bag.members) committed += capHit(p.contract);
  const t = state.teams[teamId];
  return cap + (state.economyVersion ? t?.capCarryover ?? 0 : 0) + capCredit(state, teamId) - committed - (t?.deadCap ?? 0) - (t?.salaryPaidOut ?? 0);
}

function bagOutlook(state: GameState, teamId: number, bag: TeamBag): TeamOutlook {
  if (!bag.outlook) bag.outlook = teamOutlook(state, teamId);
  return bag.outlook;
}

function bodyWorth(state: GameState, teamId: number, p: Player, outlook: TeamOutlook): number {
  return evaluate(state, teamId, p, outlook.posture, POSITION_VALUE[p.pos]) + draftCapitalHold(p, state.season, state.economyVersion);
}

/** Same-position surplus worse than `incoming`, or null. Cross-position dumps are not need. */
function worseSurplus(state: GameState, idx: WaiverIdx, teamId: number, incoming: Player): Player | null {
  const bag = idx.bags[teamId];
  const outlook = bagOutlook(state, teamId, bag);
  const incomingWorth = bodyWorth(state, teamId, incoming, outlook);
  const roster = bag.members.filter((p) => p.pos === incoming.pos && isActiveRoster(p));
  // At final cutdown a CPU club has only one healthy kicker. A one-for-one
  // claim keeps that minimum intact. Require a clear, healthy upgrade and
  // leave the ordinary cap and dead-money tests in awardClaim in force.
  if (state.economyVersion === 2 && state.phase === "preseason" &&
      teamId !== state.userTeamId && incoming.pos === "K" && roster.length === 1) {
    const incumbent = roster[0];
    if (incoming.injuryWeeks || incumbent.injuryWeeks || justBoughtAtCutdown(state, incumbent) || cutFreesNothing(incumbent) ||
        remainingBonusProration(incumbent.contract) > 0) return null;
    const grade = cpuVeteranView(state, teamId, incoming).ovr;
    return grade >= incumbent.ovr + 4 && incoming.attrs.kac > incumbent.attrs.kac ? incumbent : null;
  }
  if (roster.length <= POSITION_MIN[incoming.pos]) return null;
  // A claim is a choice. The man it replaces is one whose cut frees room
  // and pulls no signing bonus forward: a club does not eat a bonus to swap
  // one body for another off the wire. He can still go at the cutdown.
  const worst = roster.filter(p => !justBoughtAtCutdown(state, p) &&
    !cutFreesNothing(p) && remainingBonusProration(p.contract) <= 0)
    .sort((a, b) => bodyWorth(state, teamId, a, outlook) - bodyWorth(state, teamId, b, outlook))[0];
  if (!worst) return null;
  if (bodyWorth(state, teamId, worst, outlook) < incomingWorth) return worst;
  return null;
}

function cpuWants(state: GameState, idx: WaiverIdx, teamId: number, p: Player): boolean {
  // A claim takes on his base. Behind a paid starter a quarterback is a
  // backup, and a backup's claim is backup money (`cpuQbPlan`).
  if (p.pos === "QB") {
    const plan = cpuQbPlan(state, teamId, p, cpuVeteranView(state, teamId, p).ovr);
    if (plan.moveOn || contractApy(p.contract) > plan.ceiling) return false;
  }
  const hold = rosterLimit(state.phase);
  const bag = idx.bags[teamId];
  const active = rosterN(bag);
  const count = posN(bag, p.pos);
  // Once exhibitions end, a spare camp slot expires at the cut to 53.
  // With minimum depth covered the player must improve that position.
  const cutdown = state.phase === "offseason-final" && state.preseason?.season === state.season + 1
    && state.preseason.week >= PRESEASON_WEEKS;
  if (cutdown && active >= ROSTER_LIMIT && count >= POSITION_MIN[p.pos]) {
    const grade = cpuVeteranView(state, teamId, p).ovr;
    if (grade <= REPLACEMENT_OVR) return false;
    const room = bag.members.filter(q => q.pos === p.pos && isActiveRoster(q))
      .sort((a,b) => b.ovr - a.ovr);
    if (grade <= room[POSITION_MIN[p.pos] - 1].ovr) return false;
  }
  if (active < hold) {
    if (count >= POSITION_ACTIVE_MAX[p.pos]) return false;
    if (count < POSITION_MIN[p.pos]) return true;
    return bodyWorth(state, teamId, p, bagOutlook(state, teamId, bag)) > 0;
  }
  return worseSurplus(state, idx, teamId, p) !== null;
}

function wantsClaim(state: GameState, idx: WaiverIdx, teamId: number, p: Player, entry: WaiverClaim): boolean {
  if (teamId === entry.originalTeamId) return false;
  if (teamId === state.userTeamId) return userHasClaim(entry, teamId);
  return cpuWants(state, idx, teamId, p);
}

function awardClaim(state: GameState, idx: WaiverIdx, teamId: number, p: Player): boolean {
  const hold = rosterLimit(state.phase);
  const reserve = state.economyVersion === 2 && (state.phase === "offseason-fa" || state.phase === "offseason-draft")
    ? projectedRookieBill(state,teamId).bill + pendingOffers(state,teamId) : 0;
  const incoming = capHit(p.contract) + reserve;
  const bag = idx.bags[teamId];
  // A claim that adds a body needs a number for him; a swap at the ceiling
  // frees the cut man's number first.
  if (rosterN(bag) < hold && !hasFreeJersey(state, teamId)) return false;
  if (rosterN(bag) >= hold) {
    if (teamId === state.userTeamId) return false;
    const worse = worseSurplus(state, idx, teamId, p);
    if (!worse) return false;
    // Cut first, then the incoming hit must still fit once the cut's dead
    // money (bonus now, guarantee if he clears) is on the books.
    // Paid weeks stay on the releasing club's books. At playoff time
    // even a completely unguaranteed salary has already been earned.
    const savings = state.economyVersion === 2 && (state.phase === "regular" || state.phase === "playoffs")
      ? releaseRoom(state,worse) : capHit(worse.contract) - deadMoney(worse.contract);
    if (spaceOf(state, bag, teamId) + savings < incoming) return false;
    cutPlayer(state, worse.id);
    removeMember(idx, teamId, worse.id);
  } else if (
    // The user's room is the cap summary he sees, carryover included. A
    // claim is a signing: it cannot take him over the cap any more than a
    // free-agent offer can.
    (teamId === state.userTeamId ? teamCap(state, teamId).space : spaceOf(state, bag, teamId)) < incoming
  ) {
    return false;
  }
  if (rosterN(idx.bags[teamId]) >= hold) return false;
  p.teamId = teamId;
  rosterMoved(state);
  clearRosterSlot(p);
  assignJerseyOnJoin(state, p);
  insertMember(idx, teamId, p);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${state.teams[teamId].abbr} claimed ${p.firstName} ${p.lastName} (${p.pos}) off waivers`,
  });
  return true;
}

/**
 * Unclaimed after one window: a CPU club may park him on its practice
 * squad; otherwise he is a free agent, always (NFL waiver overview), and the
 * guarantee left on his deal lands on that club. An entry from before the
 * bonus was booked at the cut clears with no charge, once.
 * docs/waiver-clearing-design-2026-10-23.md
 *
 * The user's club stashes only the men he waived with Place on PS
 * (`entry.stash`). A plain Release is never stashed back on his practice
 * squad (playtest 3, 2026-12-10, m2; playtest 1 polish 5): that stash was a
 * signing he did not make, re-signing the man he had just cut onto his cap
 * at full salary. A player you release clears to free agency like any
 * other; you can sign him back yourself.
 */
export function stashesOwnCut(state: GameState, entry: WaiverClaim): boolean {
  return entry.originalTeamId !== state.userTeamId || entry.stash === true;
}

/**
 * The user's Place on PS: waive him, and if he clears, keep him on the
 * practice squad. Same cut (and the same cap rules) as Release.
 */
export function waiveToPracticeSquad(state: GameState, playerId: number): ReturnType<typeof cutPlayer> {
  const res = cutPlayer(state, playerId);
  if (res.ok) {
    const entry = state.waivers?.find((w) => w.playerId === playerId);
    if (entry) entry.stash = true;
  }
  return res;
}

function stashOrFreeAgent(state: GameState, idx: WaiverIdx, p: Player, entry: WaiverClaim): void {
  const originalTeamId = entry.originalTeamId;
  const bag = idx.bags[originalTeamId];
  const space = spaceOf(state, bag, originalTeamId);
  // A stash is a new practice-squad contract (playtest 3). His old deal is
  // released either way, so the guarantee left on it lands on this club
  // whether he is stashed or walks; the squad deal has to fit on top.
  const owed = entry.bookedAtCut ? deadMoney(p.contract) : 0;
  const psHit = capHit(practiceSquadContract(state, p));
  if (
    stashesOwnCut(state, entry) &&
    practiceSquadEligible(state, p, originalTeamId) &&
    psN(bag) < PRACTICE_SQUAD_LIMIT &&
    space - owed >= psHit &&
    // A club with every number in use (90 in camp plus a squad and IR) does
    // not stash him: he would share a number. He clears like anyone else.
    hasFreeJersey(state, originalTeamId, p)
  ) {
    p.teamId = originalTeamId;
    rosterMoved(state);
    clearRosterSlot(p);
    const parked = placeOnPs(state, p.id);
    if (parked.ok) {
      assignJerseyOnJoin(state, p);
      // The bonus was booked at the cut; an entry from before that rule
      // clears with no charge, once (as below).
      if (!entry.bookedAtCut && p.contract) {
        p.contract = { ...p.contract, guaranteedYears: 0, partialGuarantee: undefined, signingBonus: 0, bonusProrationYears: 0, conversions: undefined };
      }
      signPracticeSquadContract(state, p, originalTeamId, false);
      insertMember(idx, originalTeamId, p);
      return;
    }
    // The squad rejected him after he was marked active. Put him back on
    // the wire. Leaving teamId set counted him on the 53 and on waivers.
    p.teamId = null;
    rosterMoved(state);
    clearRosterSlot(p);
  }
  const dead = entry.bookedAtCut ? deadMoney(p.contract) : 0;
  const hold = state.teams[originalTeamId].juneHolds?.find(h=>h.playerId===p.id);
  if (hold && dead > 0) hold.hit = Math.max(hold.bonus,hold.hit-dead);
  if (dead > 0) postCharge(state,originalTeamId,"dead",dead,p.id,"waiver");
  p.contract = null;
  p.teamId = null;
  rosterMoved(state);
  clearRosterSlot(p);
  pushLog(state, {
    season: state.season,
    week: state.week,
    kind: "transaction",
    text: `${p.firstName} ${p.lastName} (${p.pos}) cleared waivers and became a free agent` +
      (dead > 0 ? ` — $${(dead / 1e6).toFixed(1)}M dead money` : ""),
  });
}

/**
 * Close the current window. Snapshot first so a club that cuts to make a
 * claim slot puts that man on the NEXT window, not this one.
 */
export function resolveWaivers(state: GameState): boolean {
  if ((state.waivers ?? []).length === 0) return false;
  // Claims awarded to the user, and the men he waived with Place on PS
  // landing on his practice squad, are recorded on his ledger.
  return watchUserClub(state, "waivers", () => resolveWindow(state));
}

function resolveWindow(state: GameState): boolean {
  const pending = state.waivers ?? [];
  state.waivers = [];

  resolvePass++;
  const timeLabel = `resolveWaivers#${resolvePass} n=${pending.length}`;
  if (TIME) console.time(timeLabel);

  const idx = buildWaiverIndex(state);
  const order = waiverPriority(state);
  let claimed = 0;
  for (const entry of pending) {
    const p = idx.byId.get(entry.playerId);
    if (!p || p.retired || p.teamId !== null) continue;

    let taken = false;
    for (const teamId of order) {
      if (!wantsClaim(state, idx, teamId, p, entry)) continue;
      if (awardClaim(state, idx, teamId, p)) {
        taken = true;
        claimed++;
        break;
      }
    }
    if (!taken) stashOrFreeAgent(state, idx, p, entry);
  }

  // Backstop: a guarantee landing at clearing can tip a CPU club over. It
  // cuts until it is back under; those cuts go on the next window.
  for (const t of state.teams) {
    if (t.id === state.userTeamId) continue;
    if (teamCap(state, t.id).space < 0) enforceCap(state, t.id);
  }

  if ((state.waivers ?? []).length === 0) delete state.waivers;
  if (TIME) console.timeEnd(timeLabel);
  return claimed > 0;
}

/**
 * Close windows until claim-cuts stop producing a next window, or
 * the leftover set cannot move without breaking a club's cap.
 * Each call is still one snapshot; cuts made to open a claim slot
 * land on the next iteration, not this one. Bound is a chain cap,
 * not a league rate.
 */
export function settleWaivers(state: GameState): void {
  if (TIME) console.time("settleWaivers");
  resolvePass = 0;
  let prev = "";
  for (let i = 0; i < 64; i++) {
    const ids = (state.waivers ?? []).map((w) => w.playerId).sort((a, b) => a - b).join(",");
    if (!ids || ids === prev) {
      if ((state.waivers ?? []).length === 0) delete state.waivers;
      if (TIME) console.timeEnd("settleWaivers");
      return;
    }
    prev = ids;
    resolveWaivers(state);
  }
  if (TIME) console.timeEnd("settleWaivers");
}

export interface PreseasonClaimsResult {
  ok: boolean;
  reason?: string;
  /** One line per claim the user had pending, in wire order. */
  outcomes: string[];
}

/**
 * Close the preseason waiver window now, so the user sees which claims
 * landed before he sets his 53. Same settlement Start the Season runs; it
 * does not advance the calendar, fill the roster, or draw the RNG.
 */
export function resolvePreseasonClaims(state: GameState): PreseasonClaimsResult {
  const pending = (state.waivers ?? []).filter((w) => userHasClaim(w, state.userTeamId));
  if (state.phase !== "preseason" || pending.length === 0) {
    return { ok: false, reason: "No pending preseason claims to resolve.", outcomes: [] };
  }
  const claims = pending.map((w) => ({ id: w.playerId, player: getPlayer(state, w.playerId) }));
  settleWaivers(state);
  const outcomes = claims.map(({ id, player: p }) => {
    const name = p ? `${p.firstName} ${p.lastName}` : `Player ${id}`;
    if (p?.teamId === state.userTeamId) return `${name}: awarded to your active roster.`;
    if (p?.teamId != null && p.status !== "ps") return `${name}: awarded to ${state.teams[p.teamId].abbr}.`;
    if (rosterCount(state, state.userTeamId) >= rosterLimit(state.phase)) {
      return `${name}: not awarded — no open roster slot.`;
    }
    return `${name}: not awarded — the contract did not fit under your cap.`;
  });
  return { ok: true, outcomes };
}
