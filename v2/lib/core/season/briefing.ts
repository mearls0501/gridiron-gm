import { contractYearSummary } from "../contractYear";
import {
  Game, GameState, IR_MIN_GAMES, Player, Position, STARTERS, Team, TRADE_DEADLINE_WEEK,
  weatherLabel, isHarsh,
} from "../types";
import { computeRecords, formatMoney, isActiveRoster, recordString, rosterIssues, ordinal } from "../select";
import { userNextGame, isOnBye } from "./engine";
import { divisionStandings, seasonHasResults } from "./standings";
import { divisionName } from "../names";
import { passerRating } from "./stats";
import { POSITION_VALUE, playerName, presentedOvr } from "../ratings";
import { PRIVATE_VISIT_CAP, manualFilmLeft, MANUAL_FILM_LIMIT, calendarView, userVeteranView, visibleOvr } from "../scouting";
import { gamedayInactiveView, isSat } from "../inactives";
import { healthyIndex, positionOrders } from "../depthChart";
import { depthList } from "../generate";
import { qbRoom, thinQbDetail } from "../qbRoom";
import {
  demandNearDeadline, holdoutDetail, holdoutElapsedWeeks, HOLDOUT_AUTO_REPORT_WEEKS,
  isHoldoutInactive, psychologyView, tradeRequestDetail,
} from "../psychology";
import { lastOfferWeek, tradeDeadlineText } from "../tradeTiming";
import { incomingOffersOnTheTable, tradeWindowOpen } from "../trades";
import { staffReviewYear, COACH_ROLES, staffSlot, roleLabel, staffChairFlags, staffVacancyItem } from "../coaches";
import { canDesignateIr, irActivationBlock } from "../rosterStatus";
import { userGameOutlook } from "../franchiseContext";
import { expiringPlayers, isFranchiseTagged, projectedRoomAfterRookies } from "../offseason/contracts";
// View read on the owner model (`ownerCardPace` / `ownerCardVerdict`); it
// imports core only, so there is no cycle back into this module.
import { jobSecurityRead } from "../../view/jobSecurity";

/**
 * The weekly briefing: one deterministic digest of what just happened and
 * what needs doing, built entirely from state that already exists. No RNG,
 * no mutation — the same save renders the same briefing forever, which is
 * exactly the property an eventual LLM narrator would sit on top of.
 */

export interface StatLineNote {
  playerId: number;
  name: string;
  pos: Position;
  teamAbbr: string;
  line: string;      // "24/31, 312 yds, 3 TD"
  tone: "star" | "dud";
}

export interface GameStory {
  gameId: number;
  won: boolean;
  final: string;             // "Riverboats 27, Bighorns 20"
  turningPoint: string | null;
  stars: StatLineNote[];
  duds: StatLineNote[];
}

/**
 * What kind of decision an inbox row is. `demand` is a player's holdout or
 * trade request; `gameday` is preparation for the next kickoff; `job` is the
 * owner's read on the GM's chair.
 */
export type ActionCategory = "demand" | "trade" | "staff" | "roster" | "gameday" | "cap" | "scouting" | "job";

export interface ActionItem {
  label: string;
  detail: string;
  href: string;
  urgent: boolean;
  category: ActionCategory;
  /**
   * Play Week handles this itself if left alone (remaining gameday scratches).
   * The inbox folds these under automatic game preparation.
   */
  automatic?: boolean;
}

export interface OpponentPreview {
  teamId: number;
  name: string;              // "Denver Bighorns"
  record: string;
  standing: string;          // "2nd in Frontier West"
  form: string;              // "W-L-W last three"
  home: boolean;
  weather: string | null;
  stars: { name: string; pos: Position; ovr: string }[];
  out: { name: string; pos: Position; weeks: number; reason: string }[];
  edges: string[];           // matchup notes, both directions
}

export interface InjuryNote {
  name: string;
  pos: Position;
  desc: string;
  weeks: number;
  starter: boolean;
}

export interface Briefing {
  yourGame: GameStory | null;
  headlines: string[];
  actionItems: ActionItem[];
  reviewItems: string[];
  opponent: OpponentPreview | null;
  onBye: boolean;
  injuries: InjuryNote[];
}

const fullName = (t: Team) => `${t.city} ${t.name}`;

function statLine(l: { passAtt: number; passCmp: number; passYds: number; passTd: number; passInt: number; rushAtt: number; rushYds: number; rushTd: number; rec: number; recYds: number; recTd: number; sacks: number; ints: number; fgm: number; fga: number }): string {
  const parts: string[] = [];
  if (l.passAtt > 0) parts.push(`${l.passCmp}/${l.passAtt}, ${l.passYds} yds, ${l.passTd} TD${l.passInt ? `, ${l.passInt} INT` : ""}`);
  if (l.rushAtt > 2) parts.push(`${l.rushAtt} car, ${l.rushYds} yds${l.rushTd ? `, ${l.rushTd} TD` : ""}`);
  if (l.rec > 0) parts.push(`${l.rec} rec, ${l.recYds} yds${l.recTd ? `, ${l.recTd} TD` : ""}`);
  if (l.sacks >= 1.5) parts.push(`${l.sacks} sacks`);
  if (l.ints > 0) parts.push(`${l.ints} INT`);
  if (l.fga > 0) parts.push(`${l.fgm}/${l.fga} FG`);
  return parts.join(" · ");
}

/** The last lead change in the second half, told from the box score. */
function findTurningPoint(state: GameState, g: Game): string | null {
  if (!g.boxScore) return null;
  let lastChange: { desc: string; teamId: number; q: number } | null = null;
  let leader: number | null = null;
  for (const p of g.boxScore.scoringPlays) {
    const now = p.homeScore > p.awayScore ? g.homeId : p.awayScore > p.homeScore ? g.awayId : null;
    if (now !== null && now !== leader) {
      leader = now;
      if (p.q >= 3) lastChange = { desc: p.desc, teamId: p.teamId, q: p.q };
    }
  }
  if (!lastChange) return null;
  const t = state.teams[lastChange.teamId];
  const when = lastChange.q === 3 ? "in the third" : lastChange.q === 4 ? "in the fourth" : "in overtime";
  return `The game turned ${when}: ${t.abbr} — ${lastChange.desc}.`;
}

function buildGameStory(state: GameState, week: number): GameStory | null {
  const g = state.games.find(
    (x) => x.season === state.season && x.week === week && x.played &&
      (x.homeId === state.userTeamId || x.awayId === state.userTeamId)
  );
  if (!g || !g.boxScore) return null;

  const home = state.teams[g.homeId];
  const away = state.teams[g.awayId];
  const won = (g.homeId === state.userTeamId) === (g.homeScore > g.awayScore) && g.homeScore !== g.awayScore;
  const winner = g.homeScore >= g.awayScore ? home : away;
  const loser = winner === home ? away : home;
  const final = `${winner.name} ${Math.max(g.homeScore, g.awayScore)}, ${loser.name} ${Math.min(g.homeScore, g.awayScore)}`;

  const byId = new Map(state.players.map((p) => [p.id, p]));
  const stars: StatLineNote[] = [];
  const duds: StatLineNote[] = [];

  for (const row of g.boxScore.players) {
    const p = byId.get(row.playerId);
    if (!p) continue;
    const abbr = state.teams[row.teamId].abbr;
    const impact =
      row.passYds * 0.04 + (row.passTd + row.rushTd + row.recTd) * 4 + row.rushYds * 0.1 +
      row.recYds * 0.1 + row.sacks * 3 + row.ints * 5 - row.passInt * 4 - row.fumblesLost * 4;
    if (impact >= 10) {
      stars.push({ playerId: p.id, name: playerName(p), pos: p.pos, teamAbbr: abbr, line: statLine(row), tone: "star" });
    }
    // Duds: only the user's own players, and only real negatives.
    if (row.teamId === state.userTeamId) {
      const badQb = row.passInt >= 2 && passerRating({ ...row, season: 0, teamId: null, games: 1, gamesStarted: 1 }) < 65;
      const badK = row.fga - row.fgm >= 2;
      const fumbler = row.fumblesLost >= 2;
      if (badQb || badK || fumbler) {
        duds.push({ playerId: p.id, name: playerName(p), pos: p.pos, teamAbbr: abbr, line: statLine(row), tone: "dud" });
      }
    }
  }
  stars.sort((a, b) => (a.teamAbbr === b.teamAbbr ? 0 : a.teamAbbr === state.teams[state.userTeamId].abbr ? -1 : 1));

  return { gameId: g.id, won, final, turningPoint: findTurningPoint(state, g), stars: stars.slice(0, 5), duds: duds.slice(0, 3) };
}

function buildHeadlines(state: GameState, week: number): string[] {
  const out: string[] = [];
  const recs = computeRecords(state);

  for (const g of state.games) {
    if (g.season !== state.season || g.week !== week || !g.played) continue;
    if (g.homeId === state.userTeamId || g.awayId === state.userTeamId) continue;
    const margin = Math.abs(g.homeScore - g.awayScore);
    const winner = state.teams[g.homeScore > g.awayScore ? g.homeId : g.awayId];
    const loser = state.teams[g.homeScore > g.awayScore ? g.awayId : g.homeId];
    const wr = recs.get(winner.id)!;
    const lr = recs.get(loser.id)!;
    if (margin >= 28) {
      // Deterministic variety: the verb hangs off the game id, so the same
      // save tells the same story forever but a slate of blowouts doesn't
      // read like a mail merge.
      const verbs = ["embarrassed", "dismantled", "routed", "steamrolled", "humiliated"];
      const verb = verbs[g.id % verbs.length];
      out.push(`${fullName(winner)} ${verb} ${loser.name} ${Math.max(g.homeScore, g.awayScore)}-${Math.min(g.homeScore, g.awayScore)}.`);
    } else if (lr.w - wr.w >= 3) {
      out.push(`Upset: ${winner.name} (${recordString(wr)}) took down ${fullName(loser)} (${recordString(lr)}).`);
    }
  }

  for (const e of state.log) {
    if (e.season !== state.season || e.week !== week) continue;
    if (e.kind === "milestone") out.push(e.text);
    else if (e.kind === "transaction" && e.text.startsWith("Trade:")) out.push(e.text);
  }
  return out.slice(0, 8);
}

/** Injured starters. IR is the suggestion once the absence is long enough to designate. */
export function injuredStarterDetail(hurt: Player[]): string {
  const names = hurt.map((p) => `${playerName(p)} (${p.pos})`).slice(0, 3).join(", ");
  const ir = hurt.filter((p) => p.injuryWeeks >= IR_MIN_GAMES);
  if (ir.length === 0) return `${names} — injured players are skipped automatically. Review the next healthy players in your depth chart.`;
  if (ir.length === hurt.length) {
    return `${names} — out at least ${IR_MIN_GAMES} weeks. Review IR eligibility on the roster desk; the next healthy players fill in automatically.`;
  }
  const who = ir.map((p) => playerName(p)).slice(0, 3).join(", ");
  return `${names} — ${who} can go on IR (${IR_MIN_GAMES}+ weeks). Injured players are skipped automatically.`;
}

/**
 * Injured active-roster players who hold a starting slot at healthy standing
 * (`healthyIndex`: the nominal order with injury demotion undone), most
 * important first: positional value (`POSITION_VALUE`), then depth slot,
 * then overall. Pure.
 */
export function injuredStarters(state: GameState, team: Team): Player[] {
  const orders = positionOrders(state);
  const hurt: { p: Player; slot: number }[] = [];
  for (const pos of Object.keys(STARTERS) as Position[]) {
    for (const p of orders(team, pos)) {
      if (!isActiveRoster(p) || p.injuryWeeks <= 0) continue;
      const slot = healthyIndex(orders, team, p);
      if (slot >= 0 && slot < STARTERS[pos]) hurt.push({ p, slot });
    }
  }
  return hurt
    .sort((a, b) => POSITION_VALUE[b.p.pos] - POSITION_VALUE[a.p.pos] || a.slot - b.slot
      || b.p.ovr - a.p.ovr || a.p.id - b.p.id)
    .map((h) => h.p);
}

/**
 * Healthy, available quarterbacks in nominal depth order: active roster,
 * not injured, not a live holdout. Gameday scratches are a weekly choice
 * and do not empty the room.
 */
export function briefingQbs(state: GameState, teamId: number): Player[] {
  const team = state.teams[teamId];
  // The order the next weekly refresh writes (`depthList`), read on current
  // health. The stored chart keeps a hurt QB1 below his backups until that
  // refresh, so after he healed this row still named the backup as the
  // starter for a week (playtest 2, 2026-12-08, minor 5). A hand-ordered
  // room reads as ordered.
  return depthList(state, team, "QB")
    .filter((p) => !p.prospect && isActiveRoster(p) && p.injuryWeeks <= 0 && !isHoldoutInactive(state, p));
}

function namesWithRest(players: Player[], shown = 3): string {
  const names = players.slice(0, shown).map((p) => playerName(p));
  const rest = players.length - names.length;
  return rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ");
}

/**
 * The decision inbox: what the user should act on, urgent first. Pure — the
 * hub, This Week and the briefing all read the same list.
 */
export function buildActionItems(state: GameState): { action: ActionItem[]; review: string[] } {
  const action: ActionItem[] = [];
  const review: string[] = [];
  const team = state.teams[state.userTeamId];
  const outlook = userGameOutlook(state);
  const windowOpen = tradeWindowOpen(state);

  const psych = psychologyView(state, state.userTeamId);
  // A live holdout sits on gameday. Before kickoff it is only a demand: the
  // inactive status is decided when the regular season starts.
  const inactiveHoldouts = psych.holdouts.filter((p) => isHoldoutInactive(state, p));
  if (outlook.alive && inactiveHoldouts.length > 0) {
    const shown = inactiveHoldouts.slice(0, 3)
      .map((p) => `${playerName(p)} (week ${holdoutElapsedWeeks(state, p)} of ${HOLDOUT_AUTO_REPORT_WEEKS})`);
    const rest = inactiveHoldouts.length - shown.length;
    const names = rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
    action.push({
      label: `${inactiveHoldouts.length} holdout${inactiveHoldouts.length > 1 ? "s" : ""} — inactive`,
      detail: `${names} — inactive until extended${windowOpen ? ", traded" : ""}, or the automatic report after ${HOLDOUT_AUTO_REPORT_WEEKS} holdout weeks. ${inactiveHoldouts.length === 1 ? holdoutDetail(state, inactiveHoldouts[0]) : ""}`.trim(),
      href: "/finances",
      urgent: true,
      category: "demand",
    });
  }
  const pendingHoldouts = psych.holdouts.filter((p) => !isHoldoutInactive(state, p));
  if (state.phase === "preseason" && pendingHoldouts.length > 0) {
    action.push({
      label: `${pendingHoldouts.length} holdout demand${pendingHoldouts.length > 1 ? "s" : ""} to review`,
      detail: `${namesWithRest(pendingHoldouts)} — review ${pendingHoldouts.length > 1 ? "these contracts" : "this contract"} before the season. Inactive status is decided at regular-season kickoff. ${pendingHoldouts.length === 1 ? holdoutDetail(state, pendingHoldouts[0]) : ""}`.trim(),
      href: "/finances",
      urgent: false,
      category: "demand",
    });
  }
  if (psych.tradeRequests.length > 0) {
    const names = psych.tradeRequests.slice(0, 3).map((p) => `${p.firstName} ${p.lastName} (${p.pos})`);
    action.push({
      label: `${psych.tradeRequests.length} trade request${psych.tradeRequests.length > 1 ? "s" : ""}`,
      detail: `${names.join(", ")} — ${psych.tradeRequests.length === 1 ? tradeRequestDetail(state, psych.tradeRequests[0]) : "the locker room wants a change of scene."}`,
      // With the window shut, pay and role are the only levers left.
      href: windowOpen ? "/trades" : "/finances",
      urgent: windowOpen && demandNearDeadline(state),
      category: "demand",
    });
  }
  const deals = contractYearSummary(state, team.id);
  if (deals.final.length) {
    const names = namesWithRest(deals.expiring, 4);
    review.push(`Contract-year players · ${deals.final.length} total · ${deals.expiring.length} starters${names ? " · " + names : ""}`);
  }

  const expiringStaff = COACH_ROLES.filter(role => staffSlot(team, role)?.yearsRemaining === 1);
  const vacancy = staffVacancyItem(staffChairFlags(team));
  if (vacancy || expiringStaff.length) {
    const roles = expiringStaff.map(roleLabel).join(", ");
    const renewal = expiringStaff.length ? "Extend " + roles + " on Staff before leaving the " + staffReviewYear(state) + " Season Review to avoid vacancies." : "";
    action.push({
      label: vacancy?.label ?? "Coach contracts ending · " + roles,
      detail: [vacancy?.detail, renewal].filter(Boolean).join(" "),
      href: "/staff", urgent: !!vacancy || state.phase === "offseason-recap", category: "staff",
    });
  }

  const offers = incomingOffersOnTheTable(state);
  if (offers.length > 0) {
    const nearDeadline = state.phase === "regular" && state.week >= TRADE_DEADLINE_WEEK - 1;
    const expiring = state.phase === "regular" && offers.some(o => lastOfferWeek(o) === state.week);
    const detail = nearDeadline ? tradeDeadlineText(state.week) : "A club is waiting on your answer.";
    action.push({
      label: `${offers.length} trade offer${offers.length > 1 ? "s" : ""} on the table`,
      detail: expiring && state.week < TRADE_DEADLINE_WEEK
        ? `An offer expires after Week ${state.week}.` + (nearDeadline ? " " + detail : "")
        : detail,
      href: "/trades",
      urgent: nearDeadline,
      category: "trade",
    });
  }

  // Injured players in starting depth slots (#276 nominal order, active roster
  // only — IR and practice-squad players hold no slot), read at healthy
  // standing: the weekly refresh sorts a hurt player below every healthy
  // teammate, so the nominal slot alone named a WR6 and missed the injured
  // QB1 (playtest 2026-12-06, M7).
  if (outlook.playsThisWeek) {
    const hurtStarters = injuredStarters(state, team);
    if (hurtStarters.length > 0) {
      action.push({
        label: `${hurtStarters.length} injured player${hurtStarters.length > 1 ? "s" : ""} in starting depth slots`,
        detail: injuredStarterDetail(hurtStarters),
        href: hurtStarters.some(canDesignateIr) ? "/roster" : "/depth-chart",
        urgent: false,
        category: "gameday",
      });
    }
  }

  // Thin quarterback room: the healthy backup behind the starter.
  if (outlook.alive || state.phase === "offseason-final") {
    const room = qbRoom(briefingQbs(state, team.id));
    if (room.thin) {
      action.push({
        label: room.backup ? "Thin quarterback room" : "No healthy backup quarterback",
        detail: thinQbDetail(room),
        href: "/depth-chart",
        urgent: false,
        category: "roster",
      });
    }
  }

  // Job security: the owner model's own bar, pace and verdict.
  const job = jobSecurityRead(state);
  if (job) {
    action.push({ label: job.label, detail: job.detail, href: "/staff", urgent: job.urgent, category: "job" });
  }

  // While the season is alive, and in every phase outside it: user IR is
  // never auto-activated, and a healed player who went into the offseason
  // on IR sat there into the next season with nothing in the inbox
  // (playtest 1 minor 14; playtest 2 still saw it). An eliminated club in
  // the playoffs has no game to prepare, and the offseason row follows.
  // The detail is the real block, if any.
  if (outlook.alive || (state.phase !== "regular" && state.phase !== "playoffs")) {
    const healed = state.players.filter((p) =>
      p.teamId === team.id && !p.retired && !p.prospect && p.status === "ir" && p.injuryWeeks <= 0);
    for (const p of healed) {
      const block = irActivationBlock(state, p);
      action.push({
        label: `${playerName(p)} (${p.pos}) healthy on IR`,
        detail: block ?? "Eligible to activate. Review the roster slot and return designation before your next game.",
        href: "/roster",
        urgent: false,
        category: "roster",
      });
    }
  }

  for (const issue of rosterIssues(state, state.userTeamId)) {
    if (issue.kind === "underLimit" && state.phase.startsWith("offseason")) {
      review.push(`${issue.message}. ${issue.detail}`);
      continue;
    }
    action.push({
      label: issue.message,
      detail: issue.detail ?? "Fix before the next game.",
      href: issue.kind === "overCap" ? "/finances" : "/roster",
      urgent: issue.kind !== "underLimit",
      category: issue.kind === "overCap" ? "cap" : "roster",
    });
  }

  // Tag window: the expiring contracts are the decision of the phase. The
  // Re-sign card lists them; the inbox names them so it is not empty.
  if (state.phase === "offseason-tag") {
    const expiring = expiringPlayers(state, state.userTeamId)
      .filter((p) => !isFranchiseTagged(state, p.id))
      .sort((a, b) => presentedOvr(b.pos, b.ovr) - presentedOvr(a.pos, a.ovr) || a.id - b.id);
    if (expiring.length > 0) {
      const shown = expiring.slice(0, 4).map((p) => `${playerName(p)} (${p.pos})`);
      const rest = expiring.length - shown.length;
      action.push({
        label: `${expiring.length} expiring contract${expiring.length === 1 ? "" : "s"}: re-sign or let them walk`,
        detail: `${shown.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}. Offer or Meet asking on the Re-sign list; Continue sends the rest to free agency.`,
        href: "/#resign",
        urgent: false,
        category: "roster",
      });
    }
  }

  // Draft class against cap room. Nothing fixes the user's book at camp
  // (#288), so rookie deals that do not fit block Roster Cutdown.
  if (state.phase === "offseason-fa" || state.phase === "offseason-draft") {
    const rookies = projectedRoomAfterRookies(state, state.userTeamId);
    if (rookies.bill > 0 && rookies.roomAfter < 0) {
      // Compensatory picks are awarded when the draft opens; the FA figure is before them.
      const picks = `${rookies.picks} pick${rookies.picks === 1 ? "" : "s"}`
        + (state.phase === "offseason-fa" ? " (before any compensatory picks)" : "");
      action.push({
        label: `Draft class puts you ${formatMoney(-rookies.roomAfter)} over the cap`,
        detail: `Your ${picks} will sign rookie deals worth about ${formatMoney(rookies.bill)} this season; `
          + `you have ${formatMoney(rookies.room)} of room. That leaves you ${formatMoney(-rookies.roomAfter)} over at `
          + "Roster Cutdown, which blocks the preseason. Restructure or release on /finances, or trade picks on /trades.",
        href: "/finances",
        urgent: state.phase === "offseason-draft",
        category: "cap",
      });
    }
  }

  if ((state.phase === "regular" || state.phase === "playoffs") && outlook.playsThisWeek) {
    const gameday = gamedayInactiveView(state, state.userTeamId);
    if (gameday.stillNeed > 0) {
      action.push({
        label: `Declare ${gameday.stillNeed} more gameday inactive${gameday.stillNeed > 1 ? "s" : ""}`,
        detail: `${gameday.cap} actives this week${gameday.eightOl ? " (8 OL)" : ""}. Injured on the 53 already count. Play Week fills any remaining declarations automatically.`,
        href: "/week",
        urgent: false,
        category: "gameday",
        automatic: true,
      });
    }
  }

  const waves = state.fa?.results;
  if (waves?.length && state.phase.startsWith("offseason")) {
    const won = waves.reduce((n,w) => n + w.won.length, 0);
    const lost = waves.reduce((n,w) => n + w.lost.length, 0);
    action.push({ label: "Free agency results · Wave " + waves[waves.length-1].round,
      detail: won + " won · " + lost + " lost across all waves. Review contracts and bidding decisions.",
      href: "/free-agency#results", urgent: false, category: "roster" });
  }

  if (state.phase !== "offseason-final") {
    const cal = calendarView(state);
    const detail = {
      filmFocus: `${manualFilmLeft(state)} of ${MANUAL_FILM_LIMIT} manual film studies left. Two studies per player including staff work. Interviews open at season review.`,
      allStar: "Interview each player once before free agency opens.",
      combine: "Review public drills and request medicals before closing the combine.",
      proDays: "Check campus results and use individual looks before advancing to visits.",
      privateVisits: `${cal.visitsRemaining} of ${PRIVATE_VISIT_CAP} workouts left. Visits close after the last pick.`,
      udfaPrep: `${manualFilmLeft(state)} manual film studies left. Finish interviews before signing priority rookies.`
    }[cal.window];
    review.push(`${cal.label} · ${detail}`);
    if (cal.window !== "filmFocus" || manualFilmLeft(state) > 0) {
      action.push({ label: cal.label, detail, href: "/draft", urgent: false, category: "scouting" });
    }
  }

  if (state.phase === "regular" && state.week <= TRADE_DEADLINE_WEEK && TRADE_DEADLINE_WEEK - state.week <= 1) {
    review.push(tradeDeadlineText(state.week));
  }
  // Stable within each group: urgent first, otherwise the order above.
  return { action: [...action.filter((a) => a.urgent), ...action.filter((a) => !a.urgent)], review };
}

/**
 * Who would line up this week: nominal depth order (stored order, departed and
 * stale ids dropped, newcomers slotted as the refresh does), skipping injured,
 * IR, practice-squad, declared-inactive and live-holdout players before the
 * STARTERS slots fill. A read-only projection; it never edits the chart.
 */
export function briefingStarters(state: GameState, teamId: number, group: readonly Position[]): Player[] {
  const team = state.teams[teamId];
  const order = positionOrders(state);
  return group.flatMap((pos) => order(team, pos)
    .filter((p) => isActiveRoster(p) && p.injuryWeeks <= 0 && !isSat(team, p.id) && !isHoldoutInactive(state, p))
    .slice(0, STARTERS[pos]));
}

/**
 * Available-starter average for the week preview.
 * The user's club stays on true overall. A rival is this desk's veteran belief.
 */
export function briefingGroupOvr(state: GameState, teamId: number, group: readonly Position[]): number {
  const players = briefingStarters(state, teamId, group);
  const own = teamId === state.userTeamId;
  return players.length ? players.reduce((sum, p) => sum + (own ? p.ovr : userVeteranView(state, p).ovr), 0) / players.length : 0;
}

const GROUPS: { name: string; positions: Position[] }[] = [
  { name: "quarterback play", positions: ["QB"] },
  { name: "skill positions", positions: ["RB", "WR", "TE"] },
  { name: "offensive line", positions: ["OT", "OG", "C"] },
  { name: "defensive front", positions: ["EDGE", "DT", "LB"] },
  { name: "secondary", positions: ["CB", "S"] },
];

function buildOpponent(state: GameState): OpponentPreview | null {
  const g = userNextGame(state);
  if (!g) return null;
  const oppId = g.homeId === state.userTeamId ? g.awayId : g.homeId;
  const opp = state.teams[oppId];
  const recs = computeRecords(state);

  const div = divisionStandings(state, opp.division);
  const rank = div.findIndex((t) => t.teamId === oppId) + 1;

  const last3 = state.games
    .filter((x) => x.season === state.season && x.played && (x.homeId === oppId || x.awayId === oppId))
    .slice(-3)
    .map((x) => ((x.homeId === oppId) === (x.homeScore > x.awayScore) && x.homeScore !== x.awayScore ? "W" : x.homeScore === x.awayScore ? "T" : "L"));

  const roster = state.players.filter((p) => p.teamId === oppId && !p.prospect && !p.retired);
  const positions = Object.keys(STARTERS) as Position[];
  const stars = briefingStarters(state, oppId, positions)
    .sort((a, b) =>
      presentedOvr(b.pos, userVeteranView(state, b).ovr)
      - presentedOvr(a.pos, userVeteranView(state, a).ovr)
      || a.id - b.id)
    .slice(0, 3)
    .map((p) => ({ name: playerName(p), pos: p.pos, ovr: visibleOvr(state, p) }));
  const order = positionOrders(state);
  const nominal = new Set(positions.flatMap((pos) => order(opp, pos).slice(0, STARTERS[pos]).map((p) => p.id)));
  const out = roster
    .filter((p) => p.injuryWeeks > 0 || p.status === "ir" || isHoldoutInactive(state, p) || isSat(opp, p.id)
      || (p.status === "ps" && nominal.has(p.id)))
    .sort((a, b) => b.ovr - a.ovr).slice(0, 4)
    .map((p) => ({
      name: playerName(p), pos: p.pos, weeks: p.injuryWeeks,
      reason: p.injuryWeeks > 0 ? `out ${p.injuryWeeks} wk${p.injuryWeeks === 1 ? "" : "s"}${p.status === "ir" ? " · IR" : ""}`
        : p.status === "ir" ? "on IR" : p.status === "ps" ? "practice squad"
          : isHoldoutInactive(state, p) ? "holding out" : "gameday inactive",
    }));

  const edges: string[] = [];
  const diffs = GROUPS.filter((grp) => {
    const need = grp.positions.reduce((n, pos) => n + STARTERS[pos], 0);
    const own = briefingStarters(state, state.userTeamId, grp.positions).length;
    const rival = briefingStarters(state, oppId, grp.positions).length;
    if (own < need || rival < need) {
      edges.push(`${own < need ? "Your" : "Their"} ${grp.name} is short of available starters — review the depth chart.`);
      return false;
    }
    return true;
  }).map((grp) => ({
    grp,
    diff: briefingGroupOvr(state, state.userTeamId, grp.positions) - briefingGroupOvr(state, oppId, grp.positions),
  })).sort((a, b) => b.diff - a.diff);
  const best = diffs[0], worst = diffs[diffs.length - 1];
  if (best && best.diff >= 2) edges.push(`You hold the edge in ${best.grp.name} (+${best.diff.toFixed(1)} OVR across available starters).`);
  if (worst && worst.diff <= -2) edges.push(`They are stronger in ${worst.grp.name} (${worst.diff.toFixed(1)} OVR) — game-plan around it.`);
  if (edges.length === 0) edges.push("Evenly matched across every position group — this one comes down to execution.");

  return {
    teamId: oppId,
    name: fullName(opp),
    record: recordString(recs.get(oppId)!),
    standing: seasonHasResults(state) ? `${ordinal(rank)} in ${divisionName(opp.division)}` : divisionName(opp.division),
    form: last3.length ? last3.join("-") : "no games yet",
    home: g.homeId === state.userTeamId,
    weather: g.conditions
      ? `${weatherLabel(g.conditions.weather)}${isHarsh(g.conditions.weather) ? " — harsh conditions, expect a ground game" : ""}`
      : null,
    stars,
    out,
    edges,
  };
}

export function buildBriefing(state: GameState): Briefing {
  const lastWeek = state.phase === "regular" ? state.week - 1 : state.phase === "playoffs" ? state.week - 1 : 0;
  const { action, review } = buildActionItems(state);
  const team = state.teams[state.userTeamId];
  const starterIds = new Set(injuredStarters(state, team).map((p) => p.id));
  const injuries = state.players
    .filter((p) => p.teamId === state.userTeamId && !p.prospect && p.injuryWeeks > 0)
    .sort((a, b) => b.ovr - a.ovr)
    .map((p) => ({
      name: playerName(p), pos: p.pos, desc: p.injuryDesc ?? "injured", weeks: p.injuryWeeks,
      starter: starterIds.has(p.id),
    }));

  return {
    yourGame: lastWeek >= 1 ? buildGameStory(state, lastWeek) : null,
    headlines: lastWeek >= 1 ? buildHeadlines(state, lastWeek) : [],
    actionItems: action,
    reviewItems: review,
    opponent: state.phase === "regular" || state.phase === "preseason" || state.phase === "playoffs"
      ? buildOpponent(state) : null,
    onBye: state.phase === "regular" && isOnBye(state, state.userTeamId),
    injuries,
  };
}
