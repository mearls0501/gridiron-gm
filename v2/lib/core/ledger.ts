import { capHit } from "./select";
import { contractApy } from "./contractApy";
import { CoachingStaff, Contract, GameState, LedgerEntry, LedgerKind, Phase, Player, POSITIONS, STARTERS } from "./types";

/**
 * Decision ledger (Port D6).
 *
 * Three sources write here:
 *   1. the user's own moves, diffed around the store's `apply`
 *      (`snapshotClub` before, `recordUserChanges` after);
 *   2. moves the game makes for the user's club without an explicit user
 *      action, recorded where they happen (`watchUserClub`, `recordLedger`);
 *   3. holdout and trade-request lifecycles (`psychology.ts`).
 *
 * Rows are small typed records (ids and numbers, money in $ thousands); the
 * text lives in `lib/view/ledger.ts`. The one exception is `gone`: a row
 * keeps the name of a player it names once housekeeping prunes him
 * (`keepLedgerNames`).
 *
 * Purity: recording reads state and appends to `state.ledger`. It draws no
 * RNG, writes no other field, and no sim decision reads the ledger, so a run
 * with recording off ends in the same state apart from this one field
 * (`ledger.test.ts`).
 *
 * Bounds: at most `LEDGER_PER_SEASON` rows per season and the last
 * `LEDGER_SEASONS` seasons. Over the cap, the oldest low-value row (a depth
 * shuffle, a gameday fill, a bid) goes first. A season here is the campaign
 * a row shaped: offseason rows from the tag window on belong to the season
 * they build (`campaignOf`).
 */

/** Phase order; a row stores the index. Append only. */
export const LEDGER_PHASES: readonly Phase[] = [
  "preseason", "regular", "playoffs", "offseason-recap",
  "offseason-tag", "offseason-fa", "offseason-draft", "offseason-final",
];

/**
 * Seasons kept. Ten matches `developmentHistory` and `availabilityHistory`,
 * so every season the Season Review can still show has its decisions.
 */
export const LEDGER_SEASONS = 10;

/**
 * Rows kept per season. Measured on saves written through the store: a
 * scripted 20-season career with a busy user (cuts, signings, IR, depth,
 * budget, extensions, bids, claims every season) peaked at 81 rows a season,
 * ~73 bytes a row, so the ledger plateaued at 52 KB once ten seasons were
 * kept (0.4% of a 13.9 MB save; +0.003 MB a season of growth). 250 is three
 * times that peak, a backstop for a user who reorders the depth chart every
 * week; the worst case is ~18 KB a season and ~180 KB for the ledger.
 */
export const LEDGER_PER_SEASON = 250;

/** Dropped first when a season is over its cap. */
const LOW_VALUE: ReadonlySet<LedgerKind> = new Set(["depth", "inactives", "bid", "withdraw", "focus"]);

/** Rows that change who is on the roster or what he is paid. */
export const ROSTER_KINDS: ReadonlySet<LedgerKind> = new Set([
  "sign", "draft", "claim", "trade", "cut", "retire", "expire",
  "resign", "extend", "restructure", "void", "tag", "option", "tagYear",
  "ir", "activate", "ps", "promote", "bidWon",
]);

const OFFSEASON_BUILD = new Set([4, 5, 6, 7]);

/** The season a row shaped: tag window through cutdown build the next one. */
export function campaignOf(e: Pick<LedgerEntry, "s" | "ph">): number {
  return OFFSEASON_BUILD.has(e.ph) ? e.s + 1 : e.s;
}

/** $ thousands. */
export const kUsd = (n: number): number => Math.round(n / 1000);

let recording = true;
/** Tests only: run the same league with the ledger off. */
export function setLedgerRecording(on: boolean): void {
  recording = on;
}

/**
 * Player ids an on-behalf roster row already explained, one set per open
 * watch. The store's diff and each `watchUserClub` skip these players so a
 * move is recorded once, with the game's cause.
 */
const covering: Set<number>[] = [];

export type LedgerRow = Omit<LedgerEntry, "s" | "w" | "ph">;

function stamp(state: GameState, row: LedgerRow): LedgerEntry {
  const ph = LEDGER_PHASES.indexOf(state.phase);
  const e: LedgerEntry = {
    s: state.season,
    club: state.userTeamId,
    w: state.phase === "regular" || state.phase === "playoffs" ? state.week : 0,
    ph: ph < 0 ? 0 : ph,
    k: row.k,
  };
  if (row.a) e.a = 1;
  if (row.c) e.c = row.c;
  if (row.p?.length) e.p = row.p;
  if (row.q?.length) e.q = row.q;
  if (row.t !== undefined) e.t = row.t;
  if (row.n?.length) e.n = row.n;
  if (row.nm?.length) e.nm = row.nm;
  return e;
}

const same = (a: LedgerEntry, b: LedgerEntry) => a.club === b.club && a.s === b.s && a.ph === b.ph && a.w === b.w;

/** Fold a row into the one it amends. True when nothing new is appended. */
function coalesce(list: LedgerEntry[], e: LedgerEntry): boolean {
  if (e.a) return false;
  if (e.k === "depth") {
    const last = list.at(-1);
    if (!last || last.k !== "depth" || last.a || !same(last, e)) return false;
    const net = new Map<number, number>();
    for (const id of [...(last.p ?? []), ...(e.p ?? [])]) net.set(id, (net.get(id) ?? 0) + 1);
    for (const id of [...(last.q ?? []), ...(e.q ?? [])]) net.set(id, (net.get(id) ?? 0) - 1);
    const up = [...net].filter(([, v]) => v > 0).map(([id]) => id);
    const down = [...net].filter(([, v]) => v < 0).map(([id]) => id);
    if (up.length === 0 && down.length === 0) list.pop();
    else {
      if (up.length) last.p = up; else delete last.p;
      if (down.length) last.q = down; else delete last.q;
    }
    return true;
  }
  if (e.k === "bid" || (e.k === "withdraw" && !e.c)) {
    const id = e.p?.[0];
    for (let i = list.length - 1; i >= 0 && i >= list.length - 60; i--) {
      const r = list[i];
      if (r.s !== e.s || r.ph !== e.ph) break;
      if (r.k !== "bid" || r.a || r.p?.[0] !== id) continue;
      if (e.k === "bid") r.n = e.n;
      else list.splice(i, 1); // a bid withdrawn in the same window never happened
      return true;
    }
  }
  return false;
}

function trim(list: LedgerEntry[]): void {
  const newest = list.at(-1);
  if (!newest) return;
  const current = campaignOf(newest);
  let old = 0;
  while (old < list.length && campaignOf(list[old]) <= current - LEDGER_SEASONS) old++;
  if (old > 0) list.splice(0, old);
  let start = list.length;
  while (start > 0 && campaignOf(list[start - 1]) === current) start--;
  while (list.length - start > LEDGER_PER_SEASON) {
    let drop = -1;
    for (let i = start; i < list.length - 1; i++) {
      if (LOW_VALUE.has(list[i].k)) { drop = i; break; }
    }
    list.splice(drop < 0 ? start : drop, 1);
  }
}

/** Append one row (stamped with the current season, week and phase). */
export function recordLedger(state: GameState, row: LedgerRow): void {
  if (!recording) return;
  const e = stamp(state, row);
  const list = (state.ledger ??= []);
  if (!coalesce(list, e)) list.push(e);
  if (e.a && ROSTER_KINDS.has(e.k)) {
    for (const set of covering) for (const id of [...(e.p ?? []), ...(e.q ?? [])]) set.add(id);
  }
  trim(list);
}

/**
 * Keep the names of players about to leave `state.players` on the rows that
 * name them (playtest 3, m3). Rows store ids; `pruneNeverPlayed` drops
 * retirees who never played, so without this a row read "player #215 (no
 * longer on file)". Called with exactly the players being pruned, so the
 * common row carries nothing extra and the snapshot ages out with its row.
 *
 * Writes only to `state.ledger`, draws no RNG, and no sim decision reads it.
 */
export function keepLedgerNames(state: GameState, leaving: readonly Player[]): void {
  const list = state.ledger;
  if (!list?.length || !leaving.length) return;
  const byId = new Map(leaving.map((p) => [p.id, p]));
  for (const e of list) {
    for (const id of [...(e.p ?? []), ...(e.q ?? [])]) {
      const p = byId.get(id);
      if (!p || e.gone?.some((g) => g[0] === id)) continue;
      (e.gone ??= []).push([id, `${p.firstName} ${p.lastName}`, p.pos]);
    }
  }
}

// ---------------------------------------------------------------------------
// Club snapshot and diff
// ---------------------------------------------------------------------------

interface Held {
  status: string;
  sig: string;
  years: number;
  voids: number;
  hit: number;
  apy: number;
}

type Roles = Partial<Record<keyof CoachingStaff, { id: number; name: string }>>;

export interface ClubSnapshot {
  teamId: number;
  season: number;
  phase: Phase;
  week: number;
  held: Map<number, Held>;
  waived: Set<number>;
  deadCap: number;
  coaches: Roles;
  /** Store diff only: everything a user action can touch besides the roster. */
  full?: {
    clubOf: Map<number, number | null>;
    starters: Record<string, number[]>;
    budget: string;
    schemes: [string, string];
    focus: string;
    bids: Map<number, [number, number]>;
    claims: Set<number>;
    picks: Map<string, number>;
    tags: Set<number>;
    options: Set<number>;
    tagExt: Set<number>;
    offers: Set<number>;
  };
}

/**
 * The terms of a deal. Leaves out who carries which weeks (`weeksBefore`)
 * and the playoff-signing flag the year roll clears: neither is a decision.
 */
function dealSig(c: Contract): string {
  return JSON.stringify([c.years, c.yearsRemaining, c.baseSalary, c.signingBonus, c.bonusProrationYears,
    c.signedSeason, c.guaranteedYears, ...(c.partialGuarantee ? [c.partialGuarantee] : []), c.voidYears ?? 0, c.conversions]);
}

function roles(staff: CoachingStaff | undefined): Roles {
  const out: Roles = {};
  for (const role of ["hc", "oc", "dc", "stc"] as const) {
    const c = staff?.[role];
    if (c) out[role] = { id: c.id, name: c.name };
  }
  return out;
}

const pickKey = (season: number, round: number, orig: number, comp?: boolean) =>
  `${season}:${round}:${orig}${comp ? "c" : ""}`;

/** Pure read of the user's club. No RNG, no writes. */
export function snapshotClub(state: GameState, full = false): ClubSnapshot {
  const teamId = state.userTeamId;
  const team = state.teams[teamId];
  const held = new Map<number, Held>();
  const clubOf = full ? new Map<number, number | null>() : null;
  for (const p of state.players) {
    if (p.retired || p.prospect) continue;
    if (clubOf) clubOf.set(p.id, p.teamId);
    if (p.teamId !== teamId) continue;
    const c = p.contract;
    held.set(p.id, {
      status: p.status ?? "",
      sig: c ? dealSig(c) : "",
      years: c?.yearsRemaining ?? 0,
      voids: c?.voidYears ?? 0,
      hit: capHit(c),
      apy: contractApy(c),
    });
  }
  const snap: ClubSnapshot = {
    teamId,
    season: state.season,
    phase: state.phase,
    week: state.week,
    held,
    waived: new Set((state.waivers ?? []).map((w) => w.playerId)),
    deadCap: team?.deadCap ?? 0,
    coaches: roles(team?.coaches),
  };
  if (!full || !team) return snap;
  const starters: Record<string, number[]> = {};
  for (const pos of POSITIONS) starters[pos] = (team.depthChart[pos] ?? []).slice(0, STARTERS[pos]);
  const picks = new Map<string, number>();
  for (const r of state.pickOwners ?? []) {
    const key = pickKey(r.season, r.round, r.originalTeamId, r.compensatory);
    // Duplicate comp rows: suffix keeps each one distinct.
    let k = key, i = 0;
    while (picks.has(k)) k = `${key}#${++i}`;
    picks.set(k, r.teamId);
  }
  const mine = (rows: { season: number; teamId: number; playerId: number }[] | undefined) =>
    new Set((rows ?? []).filter((r) => r.teamId === teamId).map((r) => r.playerId));
  const offers = new Set<number>();
  for (const o of state.tradeOffers ?? []) offers.add(o.fromTeamId === teamId ? o.toTeamId : o.fromTeamId);
  for (const o of state.draft?.clockOffers ?? []) offers.add(o.fromTeamId === teamId ? o.toTeamId : o.fromTeamId);
  snap.full = {
    clubOf: clubOf!,
    starters,
    budget: JSON.stringify(team.staff ?? null),
    schemes: [team.offScheme ?? "", team.defScheme ?? ""],
    focus: JSON.stringify(team.devFocus ?? []),
    bids: new Map((state.fa?.bids ?? []).filter((b) => b.teamId === teamId).map((b) => [b.playerId, [b.years, b.apy]])),
    claims: new Set((state.waivers ?? []).filter((w) => w.claims?.includes(teamId)).map((w) => w.playerId)),
    picks,
    tags: mine(state.franchiseTags),
    options: mine(state.fifthYearOptions),
    tagExt: mine(state.tagExtensions),
    offers,
  };
  return snap;
}

/** Encode a pick as season*10000 + round*100 + original club; negative = sent. */
export function pickCode(key: string, sent: boolean): number {
  const [season, round, orig] = key.split("#")[0].replace("c", "").split(":").map(Number);
  const code = season * 10000 + round * 100 + orig;
  return sent ? -code : code;
}

interface DiffOptions {
  /** Game rows: the cause. Missing = the user acted. */
  cause?: string;
  /** Ids an on-behalf row already recorded in this window. */
  skip?: Set<number>;
}

function diffAndRecord(state: GameState, before: ClubSnapshot, opts: DiffOptions): void {
  const after = snapshotClub(state, !!before.full);
  const teamId = before.teamId;
  const skip = opts.skip ?? new Set<number>();
  const auto = opts.cause !== undefined;
  const base = (k: LedgerKind): LedgerRow => (auto ? { k, a: 1, c: opts.cause } : { k });
  const rows: LedgerRow[] = [];
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const touched = new Set<number>();

  // Who left.
  const cuts: number[] = [];
  const retired: number[] = [];
  const toClub = new Map<number, { out: number[]; in: number[]; picks: number[] }>();
  const partner = (t: number) => {
    let r = toClub.get(t);
    if (!r) toClub.set(t, (r = { out: [], in: [], picks: [] }));
    return r;
  };
  for (const id of before.held.keys()) {
    if (after.held.has(id) || skip.has(id)) continue;
    touched.add(id);
    const p = byId.get(id);
    if (!p || p.retired) retired.push(id);
    else if (p.teamId !== null && p.teamId !== teamId && before.full) partner(p.teamId).out.push(id);
    else cuts.push(id);
  }

  // Who joined.
  const signs: number[] = [];
  const claims: number[] = [];
  const stashed: number[] = [];
  for (const id of after.held.keys()) {
    if (before.held.has(id) || skip.has(id)) continue;
    touched.add(id);
    const p = byId.get(id)!;
    const from = before.full?.clubOf.get(id);
    const slot = state.draft?.picks.find((pk) => pk.playerId === id && pk.teamId === teamId);
    if (from !== undefined && from !== null && from !== teamId) partner(from).in.push(id);
    else if (slot && p.draftedRound !== null) rows.push({ ...base("draft"), p: [id], n: [slot.round, slot.pick] });
    else if (before.waived.has(id)) (after.held.get(id)?.status === "ps" ? stashed : claims).push(id);
    else if (auto) signs.push(id);
    else {
      const h = after.held.get(id)!;
      const udfa = p.draftedRound === null && p.yearsPro === 0 && !!state.draft;
      rows.push({ ...base("sign"), ...(udfa ? { c: "udfa" } : {}), p: [id], n: [h.years, kUsd(h.apy)] });
    }
  }

  // Picks: a trade can be picks only.
  if (before.full && after.full) {
    for (const [key, owner] of before.full.picks) {
      const now = after.full.picks.get(key);
      if (owner === teamId && now !== undefined && now !== teamId) partner(now).picks.push(pickCode(key, true));
      if (owner !== teamId && now === teamId) partner(owner).picks.push(pickCode(key, false));
    }
  }
  for (const [t, r] of toClub) {
    if (!r.out.length && !r.in.length && !r.picks.length) continue;
    const offer = before.full?.offers.has(t) && !after.full?.offers.has(t);
    rows.push({ ...base("trade"), ...(offer && !auto ? { c: "offer" } : {}), p: r.out, q: r.in, t, n: r.picks });
  }
  if (cuts.length) {
    const dead = Math.max(0, after.deadCap - before.deadCap);
    rows.push({ ...base(auto && opts.cause === "expiry" ? "expire" : "cut"), p: cuts, ...(dead > 0 ? { n: [kUsd(dead)] } : {}) });
  }
  if (retired.length) rows.push({ ...base("retire"), p: retired });
  if (claims.length) rows.push({ ...base("claim"), p: claims });
  if (stashed.length) rows.push({ ...base("ps"), p: stashed });
  if (signs.length) rows.push({ ...base("sign"), p: signs });

  // Status and contract changes for players who stayed.
  const status = new Map<LedgerKind, number[]>();
  const tagged = after.full ? [...after.full.tags].filter((id) => !before.full!.tags.has(id)) : [];
  const optioned = after.full ? [...after.full.options].filter((id) => !before.full!.options.has(id)) : [];
  const extDecided = after.full ? [...after.full.tagExt].filter((id) => !before.full!.tagExt.has(id)) : [];
  for (const [id, b] of before.held) {
    const a = after.held.get(id);
    if (!a || skip.has(id)) continue;
    if (a.status !== b.status) {
      const k: LedgerKind = a.status === "ir" ? "ir" : a.status === "ps" ? "ps" : b.status === "ir" ? "activate" : "promote";
      status.set(k, [...(status.get(k) ?? []), id]);
      touched.add(id);
    }
    if (a.sig === b.sig) continue;
    const decided = tagged.includes(id) || optioned.includes(id) || extDecided.includes(id);
    if (decided) continue;
    if (a.years > b.years) {
      rows.push({ ...base(b.years <= 1 ? "resign" : "extend"), p: [id], n: [a.years, kUsd(a.apy)] });
    } else if (a.years === b.years && a.voids > b.voids) {
      rows.push({ ...base("void"), p: [id], n: [kUsd(b.hit), kUsd(a.hit)] });
    } else if (a.years === b.years && a.hit !== b.hit) {
      rows.push({ ...base("restructure"), p: [id], n: [kUsd(b.hit), kUsd(a.hit)] });
    } else continue; // the annual roll, or bookkeeping inside the same deal
    touched.add(id);
  }
  for (const [k, ids] of status) rows.push({ ...base(k), p: ids });
  const fullAfter = after.full;
  if (fullAfter) {
    for (const id of tagged) {
      rows.push({ ...base("tag"), p: [id], n: [kUsd(after.held.get(id)?.hit ?? 0)] });
      touched.add(id);
    }
    for (const id of optioned) {
      const row = (state.fifthYearOptions ?? []).find((o) => o.playerId === id && o.teamId === teamId);
      rows.push({ ...base("option"), p: [id], n: [row?.pickedUp ? 1 : 0] });
      touched.add(id);
    }
    for (const id of extDecided) {
      const row = (state.tagExtensions ?? []).find((o) => o.playerId === id && o.teamId === teamId);
      const h = after.held.get(id);
      rows.push(row?.extended
        ? { ...base("extend"), c: "tag", p: [id], n: [h?.years ?? 0, kUsd(h?.apy ?? 0)] }
        : { ...base("tagYear"), p: [id] });
      touched.add(id);
    }
  }

  // Coaching chairs.
  for (const role of ["hc", "oc", "dc", "stc"] as const) {
    const b = before.coaches[role], a = after.coaches[role];
    if (b?.id === a?.id) continue;
    rows.push({ ...base("coach"), c: auto ? `${opts.cause}:${role}` : role, nm: [a?.name ?? "", b?.name ?? ""] });
  }

  const bf = before.full;
  if (bf && fullAfter) {
    // Depth: starting slots only, and only when nobody joined or left
    // (a signing re-sorts the chart; that is the signing, not a choice).
    const rosterMoved = touched.size > 0;
    if (!rosterMoved) {
      const up: number[] = [], down: number[] = [];
      for (const pos of POSITIONS) {
        const b = new Set(bf.starters[pos]), a = new Set(fullAfter.starters[pos]);
        for (const id of a) if (!b.has(id)) up.push(id);
        for (const id of b) if (!a.has(id)) down.push(id);
      }
      if (up.length || down.length) rows.push({ ...base("depth"), p: up, q: down });
    }
    if (bf.budget !== fullAfter.budget) {
      const s = state.teams[teamId].staff;
      rows.push({ ...base("budget"), n: s ? [s.development, s.scouting, s.training, s.scheme] : [] });
    }
    if (bf.schemes[0] !== fullAfter.schemes[0] || bf.schemes[1] !== fullAfter.schemes[1]) {
      rows.push({ ...base("scheme"), nm: fullAfter.schemes });
    }
    if (bf.focus !== fullAfter.focus) rows.push({ ...base("focus"), p: state.teams[teamId].devFocus ?? [] });
    for (const [id, [years, apy]] of fullAfter.bids) {
      if (skip.has(id)) continue;
      const old = bf.bids.get(id);
      if (old && old[0] === years && old[1] === apy) continue;
      rows.push({ ...base("bid"), p: [id], n: [years, kUsd(apy)] });
    }
    for (const id of bf.bids.keys()) {
      if (fullAfter.bids.has(id) || skip.has(id) || touched.has(id)) continue;
      if (byId.get(id)?.teamId !== null) continue; // signed somewhere: the wave, not a withdrawal
      rows.push({ ...base("withdraw"), p: [id] });
    }
    for (const id of fullAfter.claims) if (!bf.claims.has(id)) rows.push({ ...base("claim"), c: "submit", p: [id] });
    for (const id of bf.claims) {
      if (!fullAfter.claims.has(id) && after.waived.has(id)) rows.push({ ...base("withdraw"), c: "claim", p: [id] });
    }
  }

  for (const r of rows) recordLedger(state, r);
}

/**
 * Store side: call before a user action. Opens a coverage window so moves
 * the game makes inside the action (a wave resolving a bid, a claim being
 * awarded) are recorded once, with the game's cause.
 */
export function beginUserAction(state: GameState): ClubSnapshot | null {
  if (!recording || !state.teams[state.userTeamId]) return null;
  covering.push(new Set());
  return snapshotClub(state, true);
}

/**
 * Store side: call after the user action. Records the diff as the user's
 * moves, or as the game's when `cause` is given (Auto-fix / Auto-fill: the
 * user asked, the game chose). Nothing is recorded when the action failed,
 * changed nothing, or advanced the calendar (the sim records its own moves).
 */
export function endUserAction(state: GameState, before: ClubSnapshot | null, ok: boolean, cause?: string): void {
  if (!before) return;
  const skip = covering.pop() ?? new Set<number>();
  if (!ok || !recording) return;
  if (state.userTeamId !== before.teamId) {
    recordLedger(state, { k: "hired", t: state.userTeamId, n: [before.teamId] });
    return;
  }
  if (state.season !== before.season || state.phase !== before.phase || state.week !== before.week) return;
  diffAndRecord(state, before, { cause, skip });
}

/**
 * Run `fn` and record what it did to the user's roster, contracts and
 * coaching chairs as the game's move, with `cause`. Read-only around `fn`.
 */
export function watchUserClub<T>(state: GameState, cause: string, fn: () => T): T {
  if (!recording || !state.teams[state.userTeamId]) return fn();
  const before = snapshotClub(state, false);
  const skip = new Set<number>();
  covering.push(skip);
  let out: T;
  try {
    out = fn();
  } finally {
    covering.pop();
  }
  if (state.userTeamId === before.teamId) diffAndRecord(state, before, { cause, skip });
  return out;
}
