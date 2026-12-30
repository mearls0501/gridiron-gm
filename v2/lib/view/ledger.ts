import { byClub } from "../core/season/stats";
import { campaignOf, LEDGER_PHASES, LEDGER_PER_SEASON, LEDGER_SEASONS } from "../core/ledger";
import { draftYearLabel } from "./draftYear";
import { outcomeReports } from "../core/developmentOutcomes";
import { playerName, presentedOvr } from "../core/ratings";
import { formatMoney } from "../core/select";
import { SCHEMES } from "../core/staff";
import { GameState, LedgerEntry, LedgerKind, Player } from "../core/types";

/**
 * Decision ledger, rendered. Pure: reads `state.ledger` and the save; no RNG,
 * no writes. Rows store ids and numbers; every sentence is built here.
 */

export type LedgerGroup = "roster" | "contract" | "trade" | "market" | "staff" | "demand" | "gameday" | "chair";

export const LEDGER_GROUP: Record<LedgerKind, LedgerGroup> = {
  sign: "roster", draft: "roster", claim: "roster", cut: "roster", retire: "roster", expire: "roster",
  ir: "roster", activate: "roster", ps: "roster", promote: "roster",
  resign: "contract", extend: "contract", restructure: "contract", void: "contract",
  tag: "contract", option: "contract", tagYear: "contract",
  trade: "trade",
  bid: "market", withdraw: "market", bidWon: "market", bidLost: "market",
  coach: "staff", budget: "staff", scheme: "staff", focus: "staff",
  holdout: "demand", request: "demand", holdoutEnd: "demand", requestEnd: "demand",
  inactives: "gameday", depth: "gameday",
  hired: "chair", fired: "chair",
};

export const LEDGER_GROUP_LABEL: Record<LedgerGroup, string> = {
  roster: "Roster moves",
  contract: "Contracts",
  trade: "Trades",
  market: "Free-agent bids",
  staff: "Staff and budget",
  demand: "Holdouts and trade requests",
  gameday: "Depth and gameday",
  chair: "GM chair",
};

const PHASE_LABEL: Record<string, string> = {
  preseason: "Preseason",
  regular: "Week",
  playoffs: "Postseason",
  "offseason-recap": "Season Review",
  "offseason-tag": "Franchise Tag",
  "offseason-fa": "Free Agency",
  "offseason-draft": "Draft",
  "offseason-final": "Camp and Cutdown",
};

const ROLE_LABEL: Record<string, string> = { hc: "head coach", oc: "offensive coordinator", dc: "defensive coordinator", stc: "special teams coordinator" };

const CAUSE_LABEL: Record<string, string> = {
  cutdown: "Cutdown to 53",
  cap: "Cap compliance after carryover",
  expiry: "Contract expiry",
  waivers: "Waivers",
  draft: "Simmed draft",
  fa: "Free agency",
  retire: "Retirement",
  staff: "Coaching carousel",
  gameday: "Gameday inactives",
  autofix: "Auto-fix you applied",
  autofill: "Auto-fill you applied",
  cutdownplan: "Cutdown plan you applied",
};

const k$ = (n: number | undefined) => formatMoney((n ?? 0) * 1000);

/**
 * "2029 · Offseason · Free Agency": the row's year by the league-year rule
 * (`campaignOf`, the same rule as `leagueYear` in leagueYear.ts), then
 * `ledgerWhen`. A tag-window-to-cutdown row stored in 2028 builds 2029 and
 * reads 2029, the year the club header showed when it happened.
 */
export function ledgerStamp(e: LedgerEntry): string {
  return `${campaignOf(e)} · ${ledgerWhen(e)}`;
}

/** When a row happened, within its season. */
export function ledgerWhen(e: LedgerEntry): string {
  const phase = LEDGER_PHASES[e.ph] ?? "regular";
  if (phase === "regular") return `Week ${e.w}`;
  const label = PHASE_LABEL[phase];
  if (phase.startsWith("offseason-") && phase !== "offseason-recap") return `Offseason · ${label}`;
  return label;
}

type Lookup = ReturnType<typeof lookup>;

/**
 * Name and club lookups for rendering rows. Builds a map over every player in
 * the save, so a caller rendering many rows builds it once and passes it in:
 * a long career holds ~10,000 players and the ledger up to 2,500 rows.
 */
function lookup(state: GameState) {
  const byId = new Map(state.players.map((p) => [p.id, p]));
  // Names kept on the rows when housekeeping pruned the player (m3).
  const gone = new Map<number, string>();
  for (const e of state.ledger ?? []) for (const [id, nm, pos] of e.gone ?? []) gone.set(id, `${nm} (${pos})`);
  const name = (id: number) => {
    const p = byId.get(id);
    if (p) return `${playerName(p)} (${p.pos})`;
    // A save from before the names were kept: the player was pruned and
    // nothing recorded his name.
    return gone.get(id) ?? "a player no longer on file";
  };
  const names = (ids: number[] | undefined, max = 6) => {
    const list = (ids ?? []).map(name);
    if (list.length <= max) return list.join(", ");
    return `${list.slice(0, max).join(", ")} and ${list.length - max} more`;
  };
  const club = (id: number | undefined) => (id === undefined ? "another club" : state.teams[id]?.abbr ?? `club ${id}`);
  return { byId, name, names, club };
}

/**
 * A traded pick, labelled as the trade desk labels it (m4). The code stores
 * the pick's class season; `draftYearLabel` is the one place that turns it
 * into the draft it is used in ("2027 Draft").
 */
export function pickText(state: GameState, code: number): string {
  const c = Math.abs(code);
  const season = Math.floor(c / 10000), round = Math.floor((c % 10000) / 100), orig = c % 100;
  return `${draftYearLabel(season)} R${round} (${state.teams[orig]?.abbr ?? orig})`;
}

function schemeName(id: string | undefined): string {
  return SCHEMES.find((s) => s.id === id)?.name ?? id ?? "unspecified";
}

/** One sentence for a row. */
export function describeLedgerEntry(state: GameState, e: LedgerEntry, lk: Lookup = lookup(state)): string {
  const { names, name, club } = lk;
  const one = e.p?.[0] !== undefined ? name(e.p[0]) : "a player";
  const n = e.n ?? [];
  const game = !!e.a;
  switch (e.k) {
    case "sign":
      if (game) return `Signed ${names(e.p)}`;
      return `Signed ${e.c === "udfa" ? "undrafted " : ""}${one} · ${n[0]} yr · ${k$(n[1])}/yr`;
    case "draft":
      return `${game ? "Auto-picked" : "Drafted"} ${one} · round ${n[0]}, pick ${n[1]}`;
    case "claim":
      if (e.c === "submit") return `Put in a waiver claim on ${one}`;
      return `Waiver claim awarded: ${names(e.p)}`;
    case "trade": {
      const sent = [names(e.p), ...n.filter((c) => c < 0).map((c) => pickText(state, c))].filter(Boolean);
      const got = [names(e.q), ...n.filter((c) => c > 0).map((c) => pickText(state, c))].filter(Boolean);
      const lead = e.c === "offer" ? `Accepted ${club(e.t)}'s offer:` : `Traded with ${club(e.t)}:`;
      return `${lead} sent ${sent.join(", ") || "nothing"}; received ${got.join(", ") || "nothing"}`;
    }
    case "cut":
      return `Released ${names(e.p)}${n[0] ? ` · ${k$(n[0])} dead money booked` : ""}`;
    case "expire":
      return `Contracts expired; to free agency: ${names(e.p)}`;
    case "retire":
      return `Retired: ${names(e.p)}`;
    case "resign":
      return `Re-signed ${one} · ${n[0]} yr · ${k$(n[1])}/yr`;
    case "extend":
      return `Extended ${e.c === "tag" ? "tagged " : ""}${one} · ${n[0]} yr left · ${k$(n[1])}/yr`;
    case "restructure":
      return `Restructured ${one} · cap hit ${k$(n[0])} → ${k$(n[1])}`;
    case "void":
      return `Added void years to ${one} · cap hit ${k$(n[0])} → ${k$(n[1])}`;
    case "tag":
      return `Franchise-tagged ${one} · ${k$(n[0])}`;
    case "option":
      return `${n[0] ? "Picked up" : "Declined"} ${one}'s fifth-year option`;
    case "tagYear":
      return `${one} plays the tag year (no extension)`;
    case "ir":
      return `Placed on IR: ${names(e.p)}`;
    case "activate":
      return `Activated from IR: ${names(e.p)}`;
    case "ps":
      return e.c === "waivers"
        ? `Cleared waivers and stashed on your practice squad: ${names(e.p)}`
        : `Moved to the practice squad: ${names(e.p)}`;
    case "promote":
      return `Promoted to the 53: ${names(e.p)}`;
    case "inactives":
      return `Gameday scratches set for you: ${names(e.p, 8)}`;
    case "depth": {
      const parts = [];
      if (e.p?.length) parts.push(`into the starting lineup: ${names(e.p)}`);
      if (e.q?.length) parts.push(`out of it: ${names(e.q)}`);
      return `Depth chart · ${parts.join("; ")}`;
    }
    case "coach": {
      const role = ROLE_LABEL[(e.c ?? "").split(":").pop() ?? ""] ?? "coach";
      const [hired, left] = e.nm ?? [];
      if (game) {
        if (hired && left) return `${left} left as ${role}; ${hired} took the chair`;
        if (left) return `${left} left as ${role} (contract ended or hired away)`;
        return `${hired} joined as ${role}`;
      }
      if (hired && left) return `Hired ${hired} as ${role}, replacing ${left}`;
      if (hired) return `Hired ${hired} as ${role}`;
      return `Fired ${left} as ${role}`;
    }
    case "budget":
      return `Staff budget: development ${n[0]} · scouting ${n[1]} · medical ${n[2]} · scheme ${n[3]}`;
    case "scheme":
      return `Identities: ${schemeName(e.nm?.[0])} / ${schemeName(e.nm?.[1])}`;
    case "focus":
      return e.p?.length ? `Development priorities: ${names(e.p)}` : "Cleared development priorities";
    case "bid":
      return `Bid on ${one} · ${n[0]} yr · ${k$(n[1])}/yr`;
    case "withdraw":
      return e.c === "claim" ? `Withdrew the waiver claim on ${one}` : `Withdrew the bid for ${one}`;
    case "bidWon":
      return `Won ${one} in free agency · ${n[0]} yr · ${k$(n[1])}/yr`;
    case "bidLost": {
      const why = bidLostReason(state, e, club);
      return `Lost ${one} to ${club(e.t)}${n.length ? ` (${n[0]} yr · ${k$(n[1])}/yr)` : ""}${why ? ` · ${why}` : ""}`;
    }
    case "holdout":
      return `${one} began a holdout · ${reasonText(e.c)}`;
    case "request":
      return `${one} asked for a trade · ${reasonText(e.c)}`;
    case "holdoutEnd":
      return `${one}'s holdout ended · ${endText(e, club)}`;
    case "requestEnd":
      return `${one}'s trade request ended · ${endText(e, club)}`;
    case "hired":
      return `Took the GM chair in ${club(e.t)}${n[0] !== undefined ? ` (left ${club(n[0])})` : ""}`;
    case "fired":
      return `The owner fired you as ${club(e.t)} general manager`;
  }
}

/**
 * Why a free-agent bid was lost, from what the ledger holds: the winner's
 * terms on this row and your last bid row for him before it. The wave's
 * appeal figures are not stored, so a loss to less money is named, not
 * re-scored.
 */
export function bidLostReason(
  state: GameState, e: LedgerEntry, club: (id: number | undefined) => string,
): string | null {
  if (e.k !== "bidLost") return null;
  const abbr = club(e.t);
  // No terms: a CPU club signed him in its own round before your bid was answered.
  if (!e.n?.length) return `${abbr} signed him before your bid was answered`;
  const list = state.ledger ?? [];
  const id = e.p?.[0];
  let at = list.indexOf(e);
  if (at < 0) at = list.length;
  let yours: LedgerEntry | undefined;
  for (let j = at - 1; j >= 0; j--) {
    const r = list[j];
    if (r.s !== e.s) break;
    if (r.k === "bid" && !r.a && r.p?.[0] === id) { yours = r; break; }
  }
  if (!yours?.n || yours.n.length < 2) return null;
  const mine = yours.n[1], theirs = e.n[1];
  if (theirs > mine) return `outbid: ${abbr} offered ${k$(theirs)}/yr to your ${k$(mine)}/yr`;
  const more = mine > theirs ? `your ${k$(mine - theirs)}/yr more` : "the same money";
  return `he chose ${abbr} over ${more} (he weighs money up front and the club's last-season record, not salary alone)`;
}

/** Ledger rows that name this player; the player page links to them. */
export function ledgerCountFor(state: GameState, playerId: number): number {
  let n = 0;
  for (const e of state.ledger ?? []) if (e.p?.includes(playerId) || e.q?.includes(playerId)) n++;
  return n;
}

function reasonText(c: string | undefined): string {
  if (c === "money") return "wants to be paid with the market";
  if (c === "role") return "wants a starting role";
  return "wants snaps and a new deal";
}

function endText(e: LedgerEntry, club: (id: number | undefined) => string): string {
  switch (e.c) {
    case "paid": return "his pay now meets the market";
    case "extended": return "your extension paid him";
    case "role": return "the depth chart showed a starting slot at evaluation";
    case "both": return "the depth chart showed a starting slot and his pay was near market at evaluation";
    case "report": return "he reported after the four-week clock without a new deal";
    case "traded": return `traded to ${club(e.t)}`;
    case "released": return "he was released";
    case "expired": return "his contract expired and he left as a free agent";
    case "left": return `he left and signed with ${club(e.t)}`;
    case "retired": return "he retired";
    default: return "closed";
  }
}

const PAY: LedgerKind[] = ["resign", "extend", "restructure", "void", "tag", "option"];
const SETTLING: Record<string, ReadonlySet<LedgerKind>> = {
  paid: new Set(PAY),
  extended: new Set(PAY),
  role: new Set<LedgerKind>(["depth", "trade", "cut"]),
  both: new Set<LedgerKind>([...PAY, "depth", "trade", "cut"]),
  traded: new Set<LedgerKind>(["trade"]),
  released: new Set<LedgerKind>(["cut"]),
};

/** Your recorded action on the player between the filing and the end, if any. */
export function settledBy(state: GameState, end: LedgerEntry): LedgerEntry | null {
  const list = state.ledger ?? [];
  const i = list.indexOf(end);
  const id = end.p?.[0];
  if (i < 0 || id === undefined) return null;
  // Only moves that could have settled this ending count: a clock-driven
  // report is never "after your move".
  const fits = SETTLING[end.c ?? ""];
  if (!fits) return null;
  const open = end.k === "holdoutEnd" ? "holdout" : "request";
  for (let j = i - 1; j >= 0; j--) {
    const r = list[j];
    if (r.k === open && r.p?.[0] === id) return null;
    if (r.a || !(r.p?.includes(id) || r.q?.includes(id))) continue;
    if (fits.has(r.k)) return r;
  }
  return null;
}

/** Why a game row happened ("Auto-fix you applied", "Cutdown to 53", …). Null for your own moves. */
export function ledgerCause(e: LedgerEntry): string | null {
  if (!e.a) return null;
  return CAUSE_LABEL[(e.c ?? "").split(":")[0]]
    ?? (e.k === "fired" ? "Owner" : e.k.startsWith("hold") || e.k.startsWith("request") ? "Locker room" : "Game");
}

export interface LedgerRowView {
  key: string;
  campaign: number;
  when: string;
  by: "You" | "Game";
  cause: string | null;
  group: LedgerGroup;
  text: string;
  /** Demand endings: what settled it. */
  note: string | null;
  players: Player[];
  /** Weekly bookkeeping the game does for you (gameday scratches, depth bumps). */
  routine: boolean;
}

export function ledgerRowView(state: GameState, e: LedgerEntry, index: number, lk: Lookup = lookup(state)): LedgerRowView {
  const { byId } = lk;
  let note: string | null = null;
  if (e.k === "holdoutEnd" || e.k === "requestEnd") {
    const by = settledBy(state, e);
    if (by) note = `Your move on record: ${describeLedgerEntry(state, by, lk)} (${ledgerStamp(by)}).`;
    else if (e.c === "report") note = "The four-week clock ended it; no new deal was signed.";
    else if (e.c === "role" || e.c === "paid" || e.c === "both") {
      note = "No move of yours on this player is on record since the filing; the change came from the depth chart or the market.";
    }
  }
  const ids = [...(e.p ?? []), ...(e.q ?? [])];
  const cause = ledgerCause(e);
  const club = e.club ?? gmClub(state, campaignOf(e));
  return {
    key: `${index}`,
    campaign: campaignOf(e),
    when: `${club == null ? "Club unknown" : state.teams[club].abbr} · ${ledgerWhen(e)}`,
    by: e.a ? "Game" : "You",
    cause,
    group: LEDGER_GROUP[e.k],
    text: describeLedgerEntry(state, e, lk),
    note,
    players: ids.map((id) => byId.get(id)).filter((p): p is Player => !!p).slice(0, 8),
    routine: !!e.a && LEDGER_GROUP[e.k] === "gameday",
  };
}

/** A ledger line as listed: one decision, or a season's routine rows folded into one. */
export type LedgerItem =
  | { kind: "row"; row: LedgerRowView }
  | { kind: "routine"; key: string; campaign: number; label: string; span: string; rows: LedgerRowView[] };

/**
 * Fold the game's routine gameday rows into one expandable line per season,
 * placed where that season's newest routine row was. Your own moves, and
 * every other game move, stay as they are. A season with a single routine
 * row keeps it as a plain row. Rows arrive newest first and keep that order.
 */
export function groupLedgerRows(rows: readonly LedgerRowView[]): LedgerItem[] {
  const out: LedgerItem[] = [];
  const groups = new Map<number, Extract<LedgerItem, { kind: "routine" }>>();
  for (const row of rows) {
    if (!row.routine) {
      out.push({ kind: "row", row });
      continue;
    }
    let g = groups.get(row.campaign);
    if (!g) {
      g = { kind: "routine", key: `routine-${row.campaign}`, campaign: row.campaign, label: "", span: "", rows: [] };
      groups.set(row.campaign, g);
      out.push(g);
    }
    g.rows.push(row);
  }
  return out.map((item) => {
    if (item.kind !== "routine") return item;
    if (item.rows.length === 1) return { kind: "row", row: item.rows[0] };
    const n = item.rows.length;
    const newest = item.rows[0].when;
    const oldest = item.rows[n - 1].when;
    return {
      ...item,
      label: `The game handled gameday for you ${n} times`,
      span: newest === oldest ? newest : `${oldest} to ${newest}`,
    };
  });
}

export interface LedgerFilter {
  season: number | "all";
  group: LedgerGroup | "all";
  by: "all" | "You" | "Game";
  player?: number | null;
}

export interface LedgerView {
  seasons: number[];
  rows: LedgerRowView[];
  total: number;
  empty: string | null;
  bounds: string;
}

/** Newest first. Seasons are campaigns: the offseason that built a season files under it. */
export function presentLedger(state: GameState, filter: LedgerFilter): LedgerView {
  const list = state.ledger ?? [];
  const seasons = [...new Set(list.map(campaignOf))].sort((a, b) => b - a);
  const rows: LedgerRowView[] = [];
  const lk = lookup(state);
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if (filter.season !== "all" && campaignOf(e) !== filter.season) continue;
    if (filter.group !== "all" && LEDGER_GROUP[e.k] !== filter.group) continue;
    if (filter.by === "You" && e.a) continue;
    if (filter.by === "Game" && !e.a) continue;
    if (filter.player != null && !(e.p?.includes(filter.player) || e.q?.includes(filter.player))) continue;
    rows.push(ledgerRowView(state, e, i, lk));
  }
  return {
    seasons,
    rows,
    total: list.length,
    empty: list.length === 0
      ? "Nothing recorded yet. Moves you make, and moves the game makes for your club, appear here from now on. Earlier seasons are not reconstructed."
      : rows.length === 0 ? "No recorded decisions match these filters." : null,
    bounds: `Keeps the last ${LEDGER_SEASONS} seasons, up to ${LEDGER_PER_SEASON} entries each. An offseason files under the season it built.`,
  };
}

// ---------------------------------------------------------------------------
// Season Review: decisions beside outcomes
// ---------------------------------------------------------------------------

/** Kinds that read as a decision at season's end. */
const KEY: ReadonlySet<LedgerKind> = new Set([
  "sign", "draft", "claim", "trade", "cut", "resign", "extend", "restructure", "void", "tag", "option",
  "tagYear", "ir", "activate", "coach", "budget", "scheme", "bidWon", "hired",
]);
/** Game rows worth showing beside the user's. */
const KEY_GAME: ReadonlySet<LedgerKind> = new Set(["sign", "cut", "expire", "draft", "claim", "ps", "bidLost", "holdoutEnd", "requestEnd", "holdout", "request", "fired"]);

export interface DecisionOutcomeView {
  key: string;
  when: string;
  by: "You" | "Game";
  /** The ledger's cause label for a game row, e.g. "Auto-fix you applied". */
  cause: string | null;
  decision: string;
  outcome: string;
  players: Player[];
}

export function gmClub(state: GameState, season: number) {
  const row = state.history.find(h => h.season === season);
  return row ? row.gmTeamId : season >= state.season ? state.userTeamId : undefined;
}

function usage(p: Player, season: number, teamId: number | undefined, mine: boolean): string {
  if (teamId == null) return "Original club unknown";
  const lines = p.stats.flatMap(l => byClub(p,l)).filter((l) => l.season === season && (mine ? l.teamId === teamId : l.teamId !== teamId));
  if (!lines.length) return mine ? "did not play for you" : "did not play elsewhere";
  const gp = lines.reduce((a, l) => a + l.games, 0);
  const gs = lines.reduce((a, l) => a + l.gamesStarted, 0);
  const where = mine ? "" : ` for ${[...new Set(lines.map((l) => l.teamId))].length > 1 ? "other clubs" : "another club"}`;
  return `${gp} GP · ${gs} GS${where}`;
}

/**
 * The season's key decisions (yours, and what the game did for your club),
 * each with what the save recorded afterwards: usage that season and the
 * annual rating change. Evidence beside the move, not causation.
 */
export function presentDecisionOutcomes(state: GameState, season: number): DecisionOutcomeView[] {
  const list = state.ledger ?? [];
  const lk = lookup(state);
  const { byId } = lk;
  const origin = gmClub(state, season);
  const report = origin == null ? undefined : outcomeReports(state, origin).find((r) => r.season === season);
  const dev = new Map((report?.players ?? []).map((r) => [r.playerId, r]));
  const out: DecisionOutcomeView[] = [];
  list.forEach((e, i) => {
    if (campaignOf(e) !== season) return;
    const user = e.club ?? origin;
    if (e.a ? !KEY_GAME.has(e.k) : !KEY.has(e.k)) return;
    const stayed = ["sign", "draft", "claim", "resign", "extend", "restructure", "void", "tag", "option", "tagYear", "ir", "activate", "bidWon", "ps"].includes(e.k);
    const left = ["cut", "expire", "bidLost"].includes(e.k);
    const players = [...(e.p ?? []), ...(e.q ?? [])].map((id) => byId.get(id)).filter((p): p is Player => !!p);
    const parts: string[] = [];
    if (e.k === "trade") {
      for (const id of (e.q ?? []).slice(0, 3)) { const p = byId.get(id); if (p) parts.push(`${playerName(p)}: ${usage(p, season, user, true)}${devText(p, dev)}`); }
      for (const id of (e.p ?? []).slice(0, 3)) { const p = byId.get(id); if (p) parts.push(`${playerName(p)}: ${usage(p, season, user, false)}`); }
    } else if (stayed || left) {
      for (const id of (e.p ?? []).slice(0, 3)) {
        const p = byId.get(id);
        if (p) parts.push(`${playerName(p)}: ${usage(p, season, user, stayed)}${stayed ? devText(p, dev) : ""}`);
      }
      if ((e.p?.length ?? 0) > 3) parts.push(`+${(e.p!.length - 3)} more`);
    } else if (e.k === "holdout" || e.k === "request") {
      const end = list.slice(i + 1).find((r) => (r.k === "holdoutEnd" || r.k === "requestEnd") && r.p?.[0] === e.p?.[0]);
      parts.push(end ? `Ended ${ledgerStamp(end)}: ${endText(end, (t) => state.teams[t!]?.abbr ?? "another club")}` : "Still open on record");
    } else if (e.k === "holdoutEnd" || e.k === "requestEnd") {
      const by = settledBy(state, e);
      parts.push(by ? `After your move: ${describeLedgerEntry(state, by, lk)}` : "No move of yours on record since the filing");
    }
    out.push({
      key: `${i}`,
      when: `${user == null ? "Club unknown" : state.teams[user].abbr} · ${ledgerWhen(e)}`,
      by: e.a ? "Game" : "You",
      cause: ledgerCause(e),
      decision: describeLedgerEntry(state, e, lk),
      outcome: parts.join(" · ") || "—",
      players,
    });
  });
  return out;
}

function devText(p: Player, dev: Map<number, { before: number; after: number }>): string {
  const r = dev.get(p.id);
  if (!r) return "";
  return ` · OVR ${presentedOvr(p.pos, r.before)} → ${presentedOvr(p.pos, r.after)}`;
}

/** Counts for a one-line summary (postseason card). */
export function ledgerSeasonCounts(state: GameState, season: number): { yours: number; game: number } {
  let yours = 0, game = 0;
  for (const e of state.ledger ?? []) {
    if (campaignOf(e) !== season) continue;
    if (e.k === "inactives" || e.k === "depth" || e.k === "bid" || e.k === "withdraw") continue;
    if (e.a) game++; else yours++;
  }
  return { yours, game };
}

/** Latest demand ending for a player, for "why did this end?" links. */
export function latestDemandEnd(state: GameState, playerId: number): LedgerEntry | null {
  const list = state.ledger ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    if ((e.k === "holdoutEnd" || e.k === "requestEnd") && e.p?.[0] === playerId) return e;
  }
  return null;
}

/** How an undrafted player joined the club, from the ledger; null if not on record. */
export function acquisitionText(state: GameState, playerId: number): string | null {
  const list = state.ledger ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    const at = ledgerStamp(e);
    if (e.k === "trade" && e.q?.includes(playerId)) return `Acquired by trade from ${state.teams[e.t!]?.abbr ?? "another club"} (${at})`;
    if (!e.p?.includes(playerId)) continue;
    if (e.k === "sign" || e.k === "bidWon") return `${e.c === "udfa" ? "Signed undrafted" : "Signed as a free agent"}${e.a && e.c !== "fa" ? " by the game" : ""} (${at})`;
    if (e.k === "claim" && e.c !== "submit") return `Claimed off waivers (${at})`;
    if (e.k === "draft") return `Drafted R${e.n?.[0]} · #${e.n?.[1]} (${at})`;
  }
  return null;
}
