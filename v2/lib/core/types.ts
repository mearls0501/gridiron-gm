/**
 * Domain model.
 *
 * Two rules that the old build broke and this one holds:
 *
 *  1. There is exactly ONE array of people (`players`). A draft prospect is a
 *     Player with `prospect: true`. Drafting flips a flag and sets teamId.
 *     No second namespace, no id that might live in one of two tables.
 *
 *  2. GameState is a single serializable object. A save is one JSON document,
 *     so there is no such thing as a partially-written save, and no query can
 *     leak across saves.
 */

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

export const POSITIONS = [
  "QB", "RB", "WR", "TE", "OT", "OG", "C",
  "EDGE", "DT", "LB", "CB", "S", "K", "P",
] as const;

export type Position = (typeof POSITIONS)[number];

export const OFFENSE: Position[] = ["QB", "RB", "WR", "TE", "OT", "OG", "C"];
export const DEFENSE: Position[] = ["EDGE", "DT", "LB", "CB", "S"];
export const SPECIALISTS: Position[] = ["K", "P"];

export const POSITION_GROUP: Record<Position, string> = {
  QB: "QB", RB: "RB", WR: "WR", TE: "TE",
  OT: "OL", OG: "OL", C: "OL",
  EDGE: "DL", DT: "DL", LB: "LB",
  CB: "DB", S: "DB", K: "ST", P: "ST",
};

/** Minimum live bodies per position for a legal 53. Sums to 45; 8 flex. */
export const POSITION_MIN: Record<Position, number> = {
  QB: 2, RB: 3, WR: 5, TE: 2, OT: 4, OG: 3, C: 2,
  EDGE: 4, DT: 4, LB: 4, CB: 5, S: 3, K: 1, P: 1,
};

/** Target counts used when generating and when the CPU fills a roster. */
export const POSITION_TARGET: Record<Position, number> = {
  QB: 3, RB: 4, WR: 6, TE: 3, OT: 4, OG: 4, C: 2,
  EDGE: 5, DT: 4, LB: 5, CB: 6, S: 4, K: 1, P: 2,
};

/**
 * Active-roster sanity ceiling. Above the generation target, under a pile.
 * The any-position filler used to spend open 53 spots on cheap high-overall
 * specialists; this stops that. It is not a generation dial and it does not
 * change who wins a camp cut.
 */
export const POSITION_ACTIVE_MAX: Record<Position, number> = {
  QB: 3, RB: 6, WR: 8, TE: 5, OT: 7, OG: 6, C: 4,
  EDGE: 7, DT: 6, LB: 7, CB: 8, S: 6, K: 2, P: 2,
};

/** How many of each position are on the field for a normal snap. */
export const STARTERS: Record<Position, number> = {
  QB: 1, RB: 1, WR: 3, TE: 1, OT: 2, OG: 2, C: 1,
  // Nickel is the modern base defence: three corners means two linebackers,
  // not three. At LB 3 the defence fielded twelve men, which ran defensive
  // snap counts ~9% hot and quietly advantaged defenders in progression.
  EDGE: 2, DT: 2, LB: 2, CB: 3, S: 2, K: 1, P: 1,
};

/**
 * How many players at each position the engine actually loads for a game.
 *
 * Wider than STARTERS on purpose. Loading a single running back handed him
 * 100% of carries — one back finished a season with 546 attempts against a
 * real-world record of 416 — because there was literally nobody else to give
 * the ball to. Backfields and receiver rooms rotate; the trenches don't.
 */
export const ROTATION: Record<Position, number> = {
  QB: 2, RB: 3, WR: 4, TE: 2, OT: 2, OG: 2, C: 1,
  EDGE: 4, DT: 4, LB: 4, CB: 4, S: 3, K: 1, P: 1,
};

/** Share of carries by depth-chart position. Roughly an NFL committee split. */
export const CARRY_SHARE = [0.60, 0.27, 0.13];

// ---------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------

export interface Attributes {
  // Athletic
  spd: number; // speed
  acc: number; // acceleration / burst
  agi: number; // agility / change of direction
  str: number; // strength
  jmp: number; // jumping / contested catch
  sta: number; // stamina

  // Technical — offense
  thp: number; // throw power
  tha: number; // throw accuracy
  rte: number; // route running
  cth: number; // catching / hands
  elu: number; // elusiveness / broken tackles
  car: number; // ball security
  rbk: number; // run blocking
  pbk: number; // pass blocking

  // Technical — defense
  tkl: number; // tackling
  prs: number; // pass rush
  cov: number; // coverage
  pur: number; // pursuit / run defense

  // Special teams
  kpw: number; // kick power
  kac: number; // kick accuracy

  // Mental
  awr: number; // awareness / play recognition
  dec: number; // decision making
  dsc: number; // discipline (penalties)
}

export type AttrKey = keyof Attributes;

export const ATTR_KEYS: AttrKey[] = [
  "spd", "acc", "agi", "str", "jmp", "sta",
  "thp", "tha", "rte", "cth", "elu", "car", "rbk", "pbk",
  "tkl", "prs", "cov", "pur",
  "kpw", "kac",
  "awr", "dec", "dsc",
];

export const ATTR_LABEL: Record<AttrKey, string> = {
  spd: "Speed", acc: "Acceleration", agi: "Agility", str: "Strength",
  jmp: "Jumping", sta: "Stamina", thp: "Throw Power", tha: "Throw Accuracy",
  rte: "Route Running", cth: "Catching", elu: "Elusiveness", car: "Ball Security",
  rbk: "Run Block", pbk: "Pass Block", tkl: "Tackling", prs: "Pass Rush",
  cov: "Coverage", pur: "Pursuit", kpw: "Kick Power", kac: "Kick Accuracy",
  awr: "Awareness", dec: "Decision Making", dsc: "Discipline",
};

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

/**
 * Cap hit for a year = base salary that year + annual proration of the signing
 * bonus. Cutting accelerates all remaining proration into dead money — which is
 * what makes roster building an actual constraint.
 */
export interface Contract {
  /** Additional bonuses, indexed from the original contract's first playing year. */
  conversions?: { start: number; amount: number; years: number; teamId: number; season: number; earned: number }[];
  earningsSettled?: boolean;
  cashYear?: number;
  exactAllocation?: boolean;
  rookieOrigin?: "draft" | "udfa";
  years: number;          // total length
  yearsRemaining: number;
  baseSalary: number[];   // per remaining year, index 0 = this season
  signingBonus: number;   // total, prorated over min(years, 5)
  bonusProrationYears: number;
  signedSeason: number;
  /** Newly extended players stay through this negotiation window. */
  marketRefusal?: { season: number; teamId: number };
  extensionWindow?: { season: number; week: number; offseason: boolean; leagueYear?: number };
  /** Protected annual salary in the first year after the fully guaranteed prefix. */
  partialGuarantee?: number;
  guaranteedYears: number; // leading years that cannot be cut without full cost
  /**
   * Average per year as signed: new money over the real years of the deal,
   * the figure Over The Cap calls APY. Fixed for the life of the deal: a
   * restructure, void years, a trade or a cut does not change it, and the
   * year roll does not either. `contractApy` reads it. Save migration 4→5
   * fills it on older deals (`estimateSigningApy`). See
   * `docs/nfl-reference.md` §4 "Per-year cap charge and APY".
   */
  apy?: number;
  /**
   * Dummy years after the real term over which leftover bonus is prorated.
   * Missing = 0 so older saves and generated deals load unchanged.
   * Cap is MAX_VOID_YEARS (4). See `docs/nfl-reference.md` §4.
   */
  voidYears?: number;
  /**
   * Regular-season weeks of the current league year that belong to earlier
   * holders, or passed before he signed. Base salary is paid in 18 weekly
   * installments, so this holder carries `(18 - weeksBefore) / 18` of
   * `baseSalary[0]`. Reset when the contract year rolls. Missing = 0.
   * See `docs/pro-rata-salary-design-2026-10-20.md`.
   */
  weeksBefore?: number;
  /**
   * Signed during the playoffs: the deal starts next league year, so it
   * carries no charge now and the year roll does not consume a year of it.
   * Missing = false.
   */
  startsNextLeagueYear?: boolean;
}

export type PsychReason = "role" | "money" | "roleAndMoney";

  /** Discrete locker-room demand. Optional on Player so older saves load. */
export interface PlayerPsychology {
  holdout?: boolean;
  tradeRequest?: boolean;
  reason?: PsychReason;
  /** Role component still open at the latest weekly demand evaluation. */
  rolePending?: boolean;
  filedSeason?: number;
  filedWeek?: number;
  /** Club he filed against. A trade clears the demand. */
  teamId?: number;
  /** Season the 4-week auto-report landed. Blocks a same-season re-file. */
  autoReportedSeason?: number;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

export interface SeasonStatLine {
  season: number;
  teamId: number | null;
  games: number;
  gamesStarted: number;

  // Passing
  passAtt: number; passCmp: number; passYds: number; passTd: number; passInt: number;
  sacked: number; sackYds: number; passLong: number;

  // Rushing — quarterbacks scramble, so this is not just running backs
  rushAtt: number; rushYds: number; rushTd: number; rushLong: number;
  fumbles: number; fumblesLost: number;

  // Receiving
  targets: number; rec: number; recYds: number; recTd: number; recLong: number;

  // Defense
  tackles: number; tfl: number; sacks: number; ints: number; intYds: number;
  passDef: number; ff: number; fr: number; defTd: number; safeties: number;
  /** Blocked field goals, extra points, and punts. */
  blk: number;

  // Kicking
  fgm: number; fga: number; xpm: number; xpa: number; longFg: number;

  // Punting
  punts: number; puntYds: number; puntLong: number; puntsInside20: number;

  // Returns
  kr: number; krYds: number; krTd: number; krLong: number;
  pr: number; prYds: number; prTd: number; prLong: number;

  // Two-point conversions
  twoPtAtt: number; twoPtMade: number;

  snaps: number;
}

export interface Player {
  id: number;
  /** Presentation only. Assigned on publish and retained across roster moves. */
  portrait?: number;
  firstName: string;
  lastName: string;
  pos: Position;
  age: number;
  teamId: number | null;   // null = free agent (or undrafted prospect)

  attrs: Attributes;
  ovr: number;             // derived from attrs via position weights
  pot: number;             // ceiling, hidden from the user

  // Development
  devSpeed: number;        // 0.5 slow .. 1.5 fast
  peakAge: number;
  /** Generated with a shorter development window. Absent on existing players. */
  earlyGrowth?: true;
  /**
   * The rating he will ACTUALLY top out at, as opposed to `pot`, which is the
   * ceiling he projects to. Most players never come close to their projection.
   *
   * Splitting the two is what makes a bust a bust. With growth aimed straight
   * at `pot`, every player reached his ceiling — a standard deviation of 0.9
   * against a mean of about 4 meant potential was destiny, so nothing ever
   * washed out, rosters never turned over, and a seventh-round pick became a
   * multi-year starter 15.8% of the time against a real 5.9%.
   *
   * Never shown, and deliberately not scoutable: this is genuine developmental
   * variance rather than something a club could have known.
   */
  ceiling: number;
  durability: number;      // 0..100, higher = fewer injuries

  contract: Contract | null;
  /** Clearing price for immediate resale. Older saves have no recent quote. */
  lastTrade?: { season: number; week: number; teamId: number; price: number; cutdown?: boolean };
  /** Simulated before takeover. Never folded into franchise records. */
  priorSeason?: SeasonStatLine & { injuryAbsences?: number };
  yearsPro: number;
  retired: boolean;

  // Draft prospect fields
  prospect: boolean;
  draftClassSeason: number | null;
  scouted: number;         // 0..100 scouting effort invested
  scoutedOvrLow: number | null;   // legacy shared band — superseded by state.scouting
  scoutedOvrHigh: number | null;
  draftedRound: number | null;
  draftedPick: number | null;
  /**
   * Who this man is off the rating sheet: school, measurements, testing
   * numbers, and the risk grades a club only learns by doing the work.
   * Optional so every save written before 2026-07-30 still loads.
   */
  profile?: ProspectProfile;
  /**
   * College pipeline. Missing = no public event yet, so older saves load.
   * The current scouting class does not grow one of these until something
   * happened while the class was still in the future.
   */
  pipeline?: ProspectPipeline;

  // Health
  injuryWeeks: number;     // 0 = healthy
  injuryDesc: string | null;

  /**
   * Roster slot. Missing = active, so saves written before IR/PS still load.
   * IR and practice-squad stay on `state.players` (invariant 4) and do not
   * count against 53 or the camp 90.
   */
  // Reserve/future players join the expanded roster when the draft opens.
  status?: "ir" | "ps" | "future";
  /** Games spent on the current IR stint. Missing = 0. */
  irGames?: number;
  /**
   * League year the current IR stint began. Missing on stints written before
   * this field: those are treated as last year's and may return in the
   * offseason without a new-season designation.
   */
  irSeason?: number;
  /** Practice-squad elevations used this season (max 3). Missing = 0. */
  psElevations?: number;

  stats: SeasonStatLine[];
  /** Only multi-club years need a second set of totals. */
  clubStats?: Record<number, SeasonStatLine[]>;
  /** Last regular-season appearance for each club, including jersey zero. */
  worn?: Record<number, [season: number, number: number]>;
  /** Playing time and last club, kept separately from regular-season production. */
  postseasonUsage?: { season: number; teamId: number; snaps: number }[];
  careerAwards: string[];

  /**
   * Locker-room demand. Missing = none, so saves written before the
   * psychology layer still load. No morale slider — a holdout or trade
   * request is a discrete flag from role / rating / money.
   */
  psychology?: PlayerPsychology;

  /**
   * Season this player was last waived. Missing = never, so saves written
   * before the cut flag still load. Comp-pick UFA math reads this instead
   * of scraping log prose.
   */
  waivedSeason?: number;

  /**
   * Recap year he retired. Missing = infer from the last played season,
   * so older saves still load.
   */
  retiredSeason?: number;
  /**
   * Outcomes-label star seasons (Pro Bowl stand-in). Ticked in recap.
   * Missing = 0, so older saves load.
   */
  starSeasons?: number;
  /**
   * Outcomes-label elite seasons (All-Pro stand-in). Ticked in recap.
   * Missing = 0, so older saves load.
   */
  eliteSeasons?: number;

  /**
   * One second draw on `ceiling` after a change of scene. Missing = never
   * fired, so saves written before the Darnold path still load.
   */
  secondScene?: { season: number; teamId: number; lift: number };

  /**
   * Jersey number. Missing = older save; migrate assigns from a child
   * stream keyed (seed, "jersey", playerId) so the parent RNG does not move.
   */
  number?: number;
}

/** One retired jersey on a club wall. */
export interface RetiredNumber {
  number: number;
  playerId: number;
  firstName: string;
  lastName: string;
  pos: Position;
  season: number;
  reason: "hof" | "user";
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export type Conference = "AFC" | "NFC";

/**
 * A club's front-office philosophy, as numbers.
 *
 * Written once at league creation and stored on the save, so the CPU's
 * personality replays from a seed and costs nothing at runtime. The archetypes
 * themselves live in `lib/core/frontOffice.ts`.
 */
export interface FrontOffice {
  name: string;
  blurb: string;
  /** 0 = build patiently through the draft, 1 = mortgage the future. */
  winNow: number;
  /** Appetite for upside, injury history and unproven youth. */
  risk: number;
  /** How close to the cap they are willing to operate. */
  capAggression: number;
  /** Premium paid to retain their own expiring players. */
  loyalty: number;
  /** How steeply they discount players on the wrong side of thirty. */
  youthPreference: number;
  /** 0 = draft for need, 1 = draft the best player on the board. */
  bpaBias: number;
  /** Multipliers on the league-consensus value of a position. */
  posBias: Partial<Record<Position, number>>;
}

export interface Team {
  cashPeriod?: import("./cash").CashPeriod;
  lastCashSettlement?: import("./cash").CashPeriod;
  departedBonuses?: number;
  guaranteesPaid?: number;
  juneHolds?: { exempt?:number; playerId:number; hit:number; bonus:number; deferred:number }[];
  book?: import("./accounting").ClubBook;
  coachSeverance?: { coachId?: number; name: string; annual: number; through: number }[];
  venue?: "foundry";
  id: number;
  city: string;
  name: string;
  abbr: string;
  conference: Conference;
  division: string;        // "AFC East" etc.
  primary: string;         // hex
  secondary: string;

  /** Ordered player ids per position; index 0 is the starter. */
  depthChart: Record<Position, number[]>;
  /** True when the user has hand-edited at least one position. */
  depthChartManual: boolean;
  /**
   * Positions whose relative order the user set. Missing on older saves:
   * a manual chart with no list keeps that order and slots newcomers by
   * rating instead of freezing every position.
   */
  depthChartManualAt?: Position[];

  coach: Coach;
  /** Optional so saves written before front offices existed still load. */
  frontOffice?: FrontOffice;
  /**
   * Leftover from the retired point-pool spend. New saves omit it. Old saves
   * may still carry a number; `ensureScouting` discards it and starts the
   * calendar honestly (30 visits, window from the current phase).
   */
  scoutingPoints?: number;

  /**
   * How this club splits its staff points across development, scouting,
   * training and scheme. See `lib/core/staff.ts` — every effect there is a
   * deviation from an even split, so an absent budget behaves exactly as the
   * game did before the system existed.
   */
  staff?: StaffBudget;
  /** Up to three players the development staff is built around. */
  devFocus?: number[];
  /** Offensive and defensive identity ids, from `SCHEMES`. */
  offScheme?: string;
  defScheme?: string;
  /** Dead money charged to this season from cuts. Reset at the season rollover. */
  deadCap: number;
  /**
   * Unused cap space carried into this league year. Missing = 0 so older
   * saves and year-0 generation load unchanged. The snapshot banks at most
   * 8% of the cap (`CAP_CARRYOVER_MAX_SHARE`). See `docs/nfl-reference.md` §4.
   */
  capCarryover?: number;
  /**
   * Retirement acceleration already posted to `deadCap` this offseason.
   * `clearDeadCap` wipes the closing book; this amount is re-posted so the
   * same dollars count on the new league year. Missing = 0.
   */
  retirementDeadPending?: number;
  /**
   * Void-year bonus from an expiring deal the user replaced in the tag
   * window (re-sign or tag). The roll would have accelerated it onto the
   * new league year; it is posted there after the FA-open wipe. Missing = 0.
   */
  rolloverDeadPending?: number;
  /**
   * Base salary already paid this league year to players who have since been
   * traded or cut: their earned weeks stay on this club's books. Not dead
   * money. Wiped with `deadCap` at FA open. Missing = 0.
   */
  salaryPaidOut?: number;
  /**
   * IR return designations used this season (max 8). Missing = 0 so older
   * saves start the season with a full allotment.
   */
  irReturnsUsed?: number;
  /**
   * Week-scoped gameday sits (player ids). Missing = nobody sat, so older
   * saves load. Still on the 53; cleared after the game.
   */
  inactives?: number[];
  /** Last CPU performance benching. Valid only for the immediately preceding club game. */
  qbTrial?: { season: number; week: number; incumbent: number; replacement: number };
  /**
   * This-week play-calling sheet. Missing = coach passBias / aggression, so
   * older saves load. Cleared after the week. CPU clubs never write one.
   */
  callSheet?: CallSheet;
  /**
   * Named HC / OC / DC / STC. Missing = older save; `ensureCoaches` fills it.
   * The head coach copies `coach`. Coordinators draw their own ratings.
   * A vacant coordinator is an on-field cost, not a silent fallback.
   */
  coaches?: CoachingStaff;
  /** Club owner. Missing = older save; backfilled on load. */
  owner?: Owner;
  /** First season this GM coaches. Missing = franchise start. */
  gmHiredSeason?: number;
  /**
   * Win target locked for the season about to be played. Stamped at
   * preseason from `teamOutlook`, copied onto the archived standings row.
   * Missing = not stamped yet (older save, or before the first preseason).
   */
  seasonExpectedWins?: number;
  /** Force rebuild posture through this season (inclusive). */
  forcedRebuildUntil?: number;
  /**
   * Retired jersey numbers. Missing = none, so older saves load.
   * A number on this list is not issued again.
   */
  retiredNumbers?: RetiredNumber[];
}

/**
 * The four things a front office can spend its staff points on.
 *
 * Declared here rather than in `staff.ts` because `Team` carries it and
 * `staff.ts` needs `Team` — the type has to live on the side of that
 * dependency that does not create a cycle. The model itself is in `staff.ts`.
 */
export interface StaffBudget {
  development: number;
  scouting: number;
  training: number;
  scheme: number;
}

/** One Play-the-Game snap for the user club. `"auto"` uses choosePass. */
export type SnapCall = "run" | "pass" | "auto";

/**
 * GM this-game overrides. Same units as Coach.passBias / Coach.aggression —
 * not a measured NFL rate. Missing fields leave the coach dials in place.
 */
export interface CallSheet {
  /** -1 run-heavy … +1 pass-heavy. Missing = coach.passBias. */
  passLean?: number;
  /** 0–100. Missing = coach.aggression. */
  aggression?: number;
  /**
   * Optional Play-the-Game list for the user club's offensive snaps.
   * Consumed in order; leftover snaps use choosePass. Missing = Auto.
   */
  snaps?: SnapCall[];
  /**
   * Kickoff key for `snaps` (`liveKey`): what the called game reads, taken
   * when the session opened. A reload whose key differs restarts at kickoff.
   * Missing (an older save) replays as before.
   */
  snapsKey?: string;
}

export interface Coach {
  name: string;
  offense: number;     // 0..100 — play-calling edge on offense
  defense: number;
  development: number; // affects player progression
  aggression: number;  // 4th down / 2pt tendency
  passBias: number;    // -1 run heavy .. +1 pass heavy
  /**
   * How often this defence travels its best cornerback with the opponent's best
   * receiver, rather than playing sides. 0 = always sides, 1 = always shadow.
   * A shadow coach can erase a number one receiver; a sides coach lets the
   * matchup fall where the formation puts it.
   */
  shadowTendency: number;
}

export type CoachRole = "hc" | "oc" | "dc" | "stc";

/**
 * A coach as a person — contract, scheme, and the same dials `Coach` already
 * carries. Generated onto `Team.coaches`; `Team.coach` is unchanged.
 */
export interface CoachPerson {
  id: number;
  name: string;
  role: CoachRole;
  /** Club they work for. null = unemployed (on `coachMarket`). */
  teamId: number | null;
  offense: number;
  defense: number;
  development: number;
  aggression: number;
  passBias: number;
  shadowTendency: number;
  /** Scheme id from `SCHEMES`. Display / hire-fit; does not write `offScheme`. */
  scheme: string;
  years: number;
  yearsRemaining: number;
  /** Annual cash. Not a cap charge. */
  salary: number;
  hiredSeason: number;
  /** No immediate return to a club that dismissed this coach. */
  dismissedBy?: { teamId: number; season: number };
  /** A coordinator renewal covers the hiring cycle at this season's review. */
  protectedReview?: number;
}

export interface CoachingStaff {
  hc?: CoachPerson;
  oc?: CoachPerson;
  dc?: CoachPerson;
  stc?: CoachPerson;
}

/**
 * Owner of a club. Patience is generated once. `firingEnabled` gates
 * whether the two-season rule can cost the GM the chair.
 */
export interface Owner {
  name: string;
  /** 0 = short fuse, 1 = very patient. Generated in ~0.35–0.80. */
  patience: number;
}

/**
 * User-GM firing is a forced move, not game over. Pending until the GM
 * takes an open CPU chair or retires the save.
 */
export interface ForcedMove {
  fromTeamId: number;
  season: number;
  openChairs: number[];
  resolved?: boolean;
  retired?: boolean;
  toTeamId?: number;
}

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------

export interface ScoringPlay {
  q: number;
  clock: number;        // seconds remaining in quarter
  teamId: number;
  desc: string;
  homeScore: number;
  awayScore: number;
}

/** One snap or special-teams act. Display only — never feeds the engine. */
export type PlayKind =
  | "kickoff"
  | "punt"
  | "fg"
  | "xp"
  | "two"
  | "run"
  | "pass"
  | "sack"
  | "kneel"
  | "penalty"
  | "safety"
  | "downs";

export type PlayResult =
  | "touchback"
  | "return"
  | "td"
  | "good"
  | "miss"
  | "blocked"
  | "fair_catch"
  | "fail"
  | "gain"
  | "loss"
  | "complete"
  | "incomplete"
  | "sack"
  | "int"
  | "fumble"
  | "accepted"
  | "safety"
  | "downs";

export interface PlayEvent {
  q: number;
  clock: number;
  down: number;
  toGo: number;
  yardLine: number;
  offenseId: number;
  kind: PlayKind;
  result: PlayResult;
  yards: number;
  playerId?: number;
  targetId?: number;
  /** Dead-ball spot from the receiving goal on a non-scoring punt in play. */
  puntSpot?: number;
  /** Punt return short of a score. The punter keeps the original playerId. */
  puntReturnerId?: number;
  /** Kickoff: the kicking club's kicker. Display only. */
  kickerId?: number;
  /** Interception or fumble returned for a touchdown on this snap: the returner. */
  returnerId?: number;
  /** The length of that return. Absent on a box saved before the field existed. */
  returnYards?: number;
  homeScore: number;
  awayScore: number;
}

export type DriveResult =
  | "touchdown"
  | "field_goal"
  | "missed_fg"
  | "punt"
  | "turnover"
  | "downs"
  | "safety"
  | "end_half"
  | "end_game"
  | "return_td";

export interface DriveSummary {
  n: number;
  offenseId: number;
  q: number;
  clock: number;
  startYl: number;
  endYl: number;
  plays: number;
  yards: number;
  result: DriveResult;
  /** Inclusive start / exclusive end in `box.plays` (or the in-memory log). */
  from: number;
  to: number;
}

export interface TeamGameStats {
  points: number;
  totalYards: number;
  passYards: number;
  rushYards: number;
  firstDowns: number;
  passFirstDowns: number;
  rushFirstDowns: number;
  penaltyFirstDowns: number;
  turnovers: number;
  giveaways: number;
  takeaways: number;
  plays: number;
  possessions: number;
  thirdDownAtt: number;
  thirdDownConv: number;
  fourthDownAtt: number;
  fourthDownConv: number;
  redZoneAtt: number;
  redZoneTd: number;
  sacksAllowed: number;
  sackYardsAllowed: number;
  penalties: number;
  penaltyYards: number;
  /** Seconds of possession. The two sides sum to the length of the game. */
  timeOfPossession: number;
}

export interface PlayerGameStat extends Omit<SeasonStatLine, "season" | "teamId" | "games" | "gamesStarted"> {
  playerId: number;
  teamId: number;
  started: boolean;
}

export interface Game {
  id: number;
  season: number;
  week: number;
  homeId: number;
  awayId: number;
  played: boolean;
  homeScore: number;
  awayScore: number;
  /** Postseason round, null for regular season. */
  playoffRound: PlayoffRound | null;
  boxScore: BoxScore | null;
  /** Generated when the schedule is built. Older saves may not have it. */
  conditions?: GameConditions;
}

export interface BoxScore {
  home: TeamGameStats;
  away: TeamGameStats;
  quarters: { home: number[]; away: number[] };
  scoringPlays: ScoringPlay[];
  players: PlayerGameStat[];
  /** Declared inactives this game. Missing on older boxes. Not season-stat rows. */
  inactives?: number[];
  /** Snap-by-snap log. User games on this build; missing on older boxes and CPU games. */
  plays?: PlayEvent[];
  /** Drive summaries derived from the play log. Missing on older boxes. */
  drives?: DriveSummary[];
}

export type PlayoffRound = "WC" | "DIV" | "CONF" | "SB";

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

/** Climate profile of a home venue, used to generate game-day conditions. */
export type Climate = "dome" | "cold" | "temperate" | "warm";

export interface Weather {
  /** Fahrenheit. */
  temp: number;
  /** Miles per hour. */
  wind: number;
  precip: "none" | "rain" | "snow";
  dome: boolean;
}

export interface GameConditions {
  weather: Weather;
  /** Days of rest for each side; a bye is worth more than a normal week. */
  homeRest: number;
  awayRest: number;
}

export function weatherLabel(w: Weather): string {
  if (w.dome) return "Indoors";
  const bits: string[] = [`${Math.round(w.temp)}°F`];
  if (w.wind >= 12) bits.push(`${Math.round(w.wind)} mph wind`);
  if (w.precip === "rain") bits.push("rain");
  if (w.precip === "snow") bits.push("snow");
  return bits.join(", ");
}

/** True when conditions are bad enough that the game plan should change. */
export function isHarsh(w: Weather): boolean {
  return !w.dome && (w.temp <= 25 || w.wind >= 18 || w.precip !== "none");
}

// ---------------------------------------------------------------------------
// Season phases
// ---------------------------------------------------------------------------

export type Phase =
  | "preseason"
  | "regular"
  | "playoffs"
  | "offseason-recap"   // retirements, progression, awards
  | "offseason-tag"     // exclusive franchise tag, one per club
  | "offseason-fa"      // free agency
  | "offseason-draft"   // scouting + draft
  | "offseason-final";  // roster cleanup before rollover

// ---------------------------------------------------------------------------
// Game settings
// ---------------------------------------------------------------------------

/**
 * Player-chosen gameplay options. None of these may alter the simulation
 * itself — a paused-and-resumed sim must produce the identical league to an
 * uninterrupted one, and a franchise with firing off simulates exactly like
 * one with it on. Settings gate what the game DOES ABOUT events, never
 * whether they happen.
 */
export interface GameSettings {
  balanceTravel?: boolean;
  difficulty?: import("./difficulty").Difficulty;
  /** The owner can fire you. Heat is always computed; this flag is the bite. */
  firingEnabled: boolean;
  /**
   * Hub sim runs to the stop on the menu. This is the one early stop, on
   * by default: the user's QB1 suffers an injury of 8 or more weeks.
   * The user's club is not auto-IR'd during a sim, so the absence stays
   * on that quarterback. Missing on a save written before the field means on.
   */
  pauseOnStartingQb: boolean;
  /**
   * Opt-in, off by default: a Hub sim also stops when one of the user's
   * starters newly begins a holdout. A holdout already running when the
   * click started does not stop it. Missing on an older save means off.
   */
  pauseOnStarterHoldout: boolean;
}

export function defaultSettings(): GameSettings {
  return {
    firingEnabled: true,
    pauseOnStartingQb: true,
    pauseOnStarterHoldout: false,
  };
}

export interface PlayoffSeed {
  teamId: number;
  seed: number;
  conference: Conference;
}

export interface PlayoffState {
  seeds: PlayoffSeed[];
  round: PlayoffRound;
  complete: boolean;
  championId: number | null;
}

export interface DraftPick {
  round: number;
  pick: number;          // overall
  teamId: number;        // current owner
  originalTeamId: number;
  playerId: number | null;
  /** Set on compensatory slots. Missing = regular, so older saves load. */
  compensatory?: boolean;
  /**
   * Observational. Set when a CPU club acquired this live slot via
   * `tryCpuClockTrade` (move-up). Missing = not a clock-trade acquisition.
   * Never read by the engine — the +2 probe (Wave 4.0 Packet 6) is the
   * only consumer. Not a tune.
   */
  acquiredByClockTrade?: boolean;
}

/**
 * Ownership of a future draft pick.
 *
 * Picks used to exist only inside `DraftState`, built from the draft order the
 * moment the draft opened and thrown away afterwards. Nothing owned a pick
 * before it was made, so nothing could trade one. These rows persist on the
 * save for the next few classes, and the draft reads ownership from here — the
 * ORDER still comes from the standings, but who is holding each slot does not.
 */
export interface PickOwnership {
  season: number;
  round: number;
  /** Whose slot this is — decides where in the round it falls. */
  originalTeamId: number;
  /** Who actually gets to make the pick. */
  teamId: number;
  /** Compensatory award. Missing = regular 32×7 row. */
  compensatory?: boolean;
}

/** How many draft classes ahead are tradeable. */
export const PICK_HORIZON = 3;

// ---------------------------------------------------------------------------
// Trades
// ---------------------------------------------------------------------------

export type TradeAsset =
  | { kind: "player"; playerId: number }
  | { kind: "pick"; season: number; round: number; originalTeamId: number };

export interface TradeOffer {
  id: number;
  /** The club making the offer. */
  fromTeamId: number;
  toTeamId: number;
  /** Assets leaving `fromTeamId`. */
  give: TradeAsset[];
  /** Assets leaving `toTeamId`. */
  get: TradeAsset[];
  season: number;
  week: number;
  /** Why the proposing club wants this, in its own words. */
  rationale: string;
}

/**
 * The in-season deadline. After this week clubs may only trade in the
 * offseason, which is what makes a deadline a decision rather than a date.
 */
export const TRADE_DEADLINE_WEEK = 9;

/**
 * Preseason games per club, played in camp before the cut to 53. Three since
 * 2021, when the regular season went to 17 games. See
 * `docs/preseason-games-design-2026-10-20.md`.
 */
export const PRESEASON_WEEKS = 3;

/**
 * How long a club's starters play in a preseason game: not at all, one
 * series, or the first quarter. The second unit plays to halftime and the
 * third unit plays the second half.
 */
export type PreseasonPlan = "sit" | "series" | "quarter";

/** A preseason result. Kept apart from `state.games`: it never reaches stats, standings or records. */
export interface PreseasonGame {
  week: number;
  homeId: number;
  awayId: number;
  homeScore: number;
  awayScore: number;
}

/** One player's preseason production, summed over the camp's games. Zero fields are omitted. */
export interface CampLine {
  snaps?: number;
  passAtt?: number; passCmp?: number; passYds?: number; passTd?: number; passInt?: number;
  rushAtt?: number; rushYds?: number; rushTd?: number;
  rec?: number; recYds?: number; recTd?: number;
  tackles?: number; sacks?: number; ints?: number; passDef?: number;
  fgm?: number; fga?: number;
}

/** Camp's preseason: three weeks before the cut. Wiped when the regular season starts. */
export interface PreseasonState {
  /** Older saves already in camp get one review before their next advance. */
  contractWindow?: "review" | "closed";
  /** The league year the games belong to (the one about to start). */
  season: number;
  /** Preseason weeks played, 0..PRESEASON_WEEKS. */
  week: number;
  games: PreseasonGame[];
  camp: Record<number, CampLine>;
  /** How long the user's starters play in the next preseason game. */
  userPlan: PreseasonPlan;
  firstReserveId?: number;
  rotateQbs?: boolean;
}

export interface DraftState {
  /** Freeze board rules through save migrations and intermediate renders. */
  continuityBoard?: boolean;
  season: number;
  picks: DraftPick[];
  onClock: number;       // index into picks
  complete: boolean;
  /** Set once the post-draft priority-UDFA chase has been resolved. */
  udfaDone?: boolean;
  /** Trades struck ON the clock this draft, for the room's ticker and the cap. */
  clockTrades?: number;
  /** Live trade-down offers for the user's current slot. Cleared on advance. */
  clockOffers?: TradeOffer[];
  /**
   * Child-stream state for compensatory-slot clock trades / CPU picks.
   * Regular slots keep the parent stream. Missing = not started.
   */
  compRngState?: number;
}

// ---------------------------------------------------------------------------
// Scouting — the fog of war over a draft class
// ---------------------------------------------------------------------------

/**
 * Testing numbers. Real scales: forty in seconds, bench in reps, vertical in
 * inches, broad in inches, cones in seconds.
 */
export type CombineMetric =
  | "forty" | "tenSplit" | "bench" | "vertical" | "broad" | "threeCone" | "shortShuttle";

export type RiskGrade = "clean" | "minor" | "moderate" | "major";

/**
 * The public identity of a draft prospect. Measurements and testing numbers
 * are public — every club and the user read the same sheet. The risk grades
 * and coachability are PRIVATE truth: a club learns them only by spending
 * scouting work (medical checks, interviews), and the user's revealed copy
 * lives in `state.scouting`, never here.
 */
export interface ProspectProfile {
  college: string;
  /** Projected draft-year standing. SO is a redshirt sophomore. */
  classYear: "SO" | "JR" | "SR" | "RS_SR";
  heightIn: number;
  weightLb: number;
  /** Public testing sheet. Sparse — not every man runs every drill. */
  combine: Partial<Record<CombineMetric, number>>;
  /** Hidden truth, revealed per-club by scouting work. */
  medicalRisk: RiskGrade;
  characterRisk: RiskGrade;
  /** 0..100. How well he takes coaching; visible through interviews. */
  coachability: number;
}

/**
 * Scars on a prospect before his class is the one being scouted.
 * Missing = nothing has happened. Notes are public. `camp` marks a
 * body added when the class becomes current, not a name on the
 * future board. Ceiling is never written here.
 */
export interface ProspectPipeline {
  notes: string[];
  /** League year of the last public college injury. */
  injurySeason?: number;
  /** League year of the last class move (early declare or stay in school). */
  moveSeason?: number;
  /** Eligibility must survive pruning the six visible news items. */
  classMove?: "return" | "declare";
  camp?: boolean;
}

export type ScoutingMethod =
  | "film" | "proDay" | "privateWorkout" | "medical" | "interview";

/**
 * Ordered scouting calendar. Miss a window and that intel kind does not
 * exist this cycle. The scarce currency is 30 private visits, not a point
 * pool.
 */
export const SCOUTING_WINDOWS = [
  "filmFocus",
  "allStar",
  "combine",
  "proDays",
  "privateVisits",
  "udfaPrep",
] as const;

export type ScoutingWindow = (typeof SCOUTING_WINDOWS)[number];

/**
 * What the USER'S department believes about one prospect. Both bands are
 * centred on genuinely wrong estimates that tighten as work is done — the
 * midpoint being unknowably off is the entire game.
 */
export interface UserIntel {
  effort: number;                                  // 0..100 total work invested
  methods: Partial<Record<ScoutingMethod, number>>; // times each method was run
  ovrLow: number;
  ovrHigh: number;
  potLow: number;
  potHigh: number;
  medical: RiskGrade | null;    // null = not yet examined
  character: RiskGrade | null;
}

/** The user's war-room board entry for one prospect. All fields optional. */
export interface BoardNote {
  tier?: 1 | 2 | 3 | 4 | 5;
  watch?: boolean;
  avoid?: boolean;
  note?: string;
}

/**
 * Everything the user's scouting department knows about the CURRENT class.
 * Pruned at the rollover — intel on a spent class is dead weight. CPU clubs
 * hold no rows here: their beliefs are derived deterministically from a stable
 * hash (see `lib/core/scouting.ts`), which gives every club a durable, different
 * opinion at zero save cost.
 */
export interface ScoutingState {
  manualFilm?: { period: string; used: number };
  season: number;
  intel: Record<number, UserIntel>;
  board: Record<number, BoardNote>;
  /** Personal order for this class, independent of staff grades and focus film. */
  rankedIds?: number[];
  /** Active window on this save. Availability follows this, not a point pool. */
  window: ScoutingWindow;
  /** Official visits left this cycle. Cap 30; resets at the season rollover. */
  visitsRemaining: number;
  /** Windows that have opened this cycle (including the current one). */
  opened: ScoutingWindow[];
  /** Windows that have closed. A closed window cannot be reopened. */
  closed: ScoutingWindow[];
  /**
   * Prospects the user's desk is watching this cycle. Cap 12.
   * Missing = empty, so older saves load. Does not expire when a
   * window closes. Removing a name does not delete his intel.
   */
  focus?: number[];
  /**
   * Last weekly focus-film pass. News for the Hub. Missing = none yet.
   * Idempotent per (season, week).
   */
  focusFilm?: {
    season: number;
    week: number;
    lines: { playerId: number; scoutId: string }[];
  };
}

/** Area, national, or the college director. Not a quality tier. */
export type ScoutRole = "area" | "national" | "director";

/** Which way a scout misses. Not a grade. */
export type ScoutLean = "high" | "low";

/**
 * One person in the user's college department. CPU clubs do not have
 * these. Identity is a hash of the franchise, so a reload cannot
 * reshuffle the room. Quality is not stored here.
 */
export interface NamedScout {
  id: string;
  name: string;
  role: ScoutRole;
  /** Area scouts: their slice of the college map. Empty otherwise. */
  regions: string[];
  /** National and the director: the positions their lens names. */
  positions: Position[];
  /** Short label for the position lens. Empty for an area scout. */
  lensLabel: string;
  lean: ScoutLean;
}

/**
 * A user draft pick credited to named scouts. The record is derived
 * later from `outcomes.ts`. No rating is stored.
 */
export interface ScoutCredit {
  playerId: number;
  season: number;
  round: number;
  scoutIds: string[];
}

export interface FaBid {
  teamId: number;
  playerId: number;
  years: number;
  totalValue: number;
  apy: number;
  signingBonus: number;
}

export interface FaResultRow {
  key: number;
  name: string;
  pos: Position;
  ovr: string;
  team: string;
  years: number;
  apy: number;
}

export interface FaWaveResult {
  round: number;
  signings: FaResultRow[];
  won: FaResultRow[];
  lost: (FaResultRow & { bid?: Pick<import("./offseason/freeAgency").LostBid, "apy" | "userBid" | "userAppeal" | "winnerAppeal"> })[];
}

export interface FaState {
  results?: FaWaveResult[];
  round: number;         // bidding rounds within free agency
  maxRounds: number;
  bids: FaBid[];
  complete: boolean;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export interface TeamRecord {
  teamId: number;
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
  divW: number; divL: number; divT: number;
  confW: number; confL: number; confT: number;
  /**
   * Owner win target locked before this season (`OWNER_WIN_TARGET` of the
   * preseason outlook). Missing on older rows; the two-season rule then
   * uses the current outlook for that row only.
   */
  expectedWins?: number;
  /**
   * Final division place, 1–4. Stamped when the season is archived, from
   * the full tiebreak chain (head-to-head included) while that season's
   * games are still on the save. Missing on older rows; History and
   * Season Review recompute those.
   */
  divisionPlace?: number;
}

export interface SeasonHistory {
  season: number;
  championId: number;
  runnerUpId: number;
  standings: TeamRecord[];
  awards: { mvp: number | null; opoy: number | null; dpoy: number | null; roy: number | null };
  leaders: { passYds: number | null; rushYds: number | null; recYds: number | null; sacks: number | null };
  /**
   * Club the user ran this season. Stamped in `recordSeasonHistory` while
   * that club is still `userTeamId`, including the year a firing is about
   * to open. Missing on rows written before the field existed. Do not infer
   * it from `gmHiredSeason`.
   */
  gmTeamId?: number;
  /** Unused room banked at this year's close, divided by that year's base cap. */
  gmUnusedShare?: number;
}

export interface LogEntry {
  season: number;
  week: number;
  kind: "transaction" | "injury" | "result" | "milestone" | "draft" | "system";
  text: string;
  /** True when this row is a cut/waiver. Missing = not a cut. */
  cut?: boolean;
  playerId?: number;
  /**
   * The offseason step it was written in, as an index into `LEDGER_PHASES`
   * (3 Season Review through 7 Roster Cutdown), so its date follows
   * `leagueYear`: the tag window through cutdown belong to season + 1.
   * `LOG_PHASE_OFFSEASON_BUILD` (8) marks a row from a save before the field
   * that was written somewhere from the tag window to cutdown, step unknown
   * (migration 5 to 6). Missing = written in season (preseason, regular season
   * or playoffs), or a row that migration could not place.
   */
  ph?: number;
}

/** `LogEntry.ph` for an older save's row from the tag window through cutdown. */
export const LOG_PHASE_OFFSEASON_BUILD = 8;

/** One player whose injury fields changed during a finished /play game. */
export interface SealedLiveInjury {
  playerId: number;
  injuryWeeks: number;
  injuryDesc: string | null;
}

/**
 * A finished /play game waiting to become the official result.
 * Play Week copies this box instead of simulating the user game again.
 * Missing = no finished live game, so the week sims as before.
 */
export interface SealedLiveGame {
  gameId: number;
  homeScore: number;
  awayScore: number;
  box: BoxScore;
  injuries: SealedLiveInjury[];
  log: LogEntry[];
}

/**
 * One league Hall of Fame induction. Player bodies stay on `state.players`
 * (invariant 4). Missing `state.hallOfFame` = none, so older saves load.
 */
export interface HofEntry {
  playerId: number;
  inductedSeason: number;
  teamId: number | null;
  seasons: number;
  firstSeason: number | null;
  lastSeason: number | null;
  championships: number;
}

// ---------------------------------------------------------------------------
// Root state
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Record book
// ---------------------------------------------------------------------------

/**
 * Single-game records have to be captured as games finish: box scores only
 * live for the current season, so a leaderboard derived at display time would
 * silently forget every previous year. Season and career records ARE derived
 * on demand from each player's own stat lines, which can never drift.
 */
export interface RecordEntry {
  playerId: number;
  playerName: string;
  pos: Position;
  teamId: number;
  season: number;
  week: number;
  value: number;
  detail: string;
}

export type GameRecordKey =
  | "passYds" | "passTd" | "rushYds" | "rushTd" | "recYds" | "recTd"
  | "rec" | "tackles" | "sacks" | "ints" | "fgm" | "longFg";

export interface TeamRecordEntry {
  teamId: number;
  season: number;
  week: number;
  value: number;
  detail: string;
}

export interface RecordBook {
  /** Top 5 single-game performances per category, best first. */
  game: Record<GameRecordKey, RecordEntry[]>;
  team: {
    mostPoints: TeamRecordEntry[];
    mostYards: TeamRecordEntry[];
    biggestMargin: TeamRecordEntry[];
  };
}

export const GAME_RECORD_KEYS: GameRecordKey[] = [
  "passYds", "passTd", "rushYds", "rushTd", "recYds", "recTd",
  "rec", "tackles", "sacks", "ints", "fgm", "longFg",
];

export const GAME_RECORD_LABEL: Record<GameRecordKey, string> = {
  passYds: "Passing yards", passTd: "Passing touchdowns",
  rushYds: "Rushing yards", rushTd: "Rushing touchdowns",
  recYds: "Receiving yards", recTd: "Receiving touchdowns",
  rec: "Receptions", tackles: "Tackles", sacks: "Sacks",
  ints: "Interceptions", fgm: "Field goals made", longFg: "Longest field goal",
};

/**
 * One waived player awaiting the next claim window. Still on `state.players`
 * with `teamId` null; not a free agent until the window closes unclaimed
 * and the original club does not stash him on its practice squad.
 */
export interface WaiverClaim {
  /** This GM release belongs in the same window as the league cut to 53. */
  reviewedCutdown?: true;
  playerId: number;
  originalTeamId: number;
  /** Clubs that have submitted a claim. Missing = none. */
  claims?: number[];
  /**
   * The waiving club booked the signing bonus when it cut him, so it owes the
   * guarantee if he clears. Missing = an entry from before that rule
   * (`docs/waiver-clearing-design-2026-10-23.md`): it clears with no charge.
   */
  bookedAtCut?: boolean;
  /**
   * The user waived him to keep him: Place on PS on /roster. If he clears,
   * he goes to the user's practice squad. A plain Release never sets it, so
   * a player the user cut is not stashed back on his squad (playtest 3 m2).
   * CPU clubs stash without it. Missing = false.
   */
  stash?: boolean;
}

/**
 * Exclusive franchise tag applied this league year. Missing list = nobody
 * tagged, so older saves load. One per club per `season`.
 */
export interface FranchiseTag {
  season: number;
  teamId: number;
  playerId: number;
  /**
   * This club's consecutive tag count on this player (1–3).
   * Missing / 0 = pre-field save; treated as a first tag.
   */
  consecutiveTags?: number;
  /** A tag cannot reopen talks after a refusal, even if camp changes his rating. */
  testingMarket?: boolean;
}

/**
 * Top-five cap-hit averages frozen when the tag window opens.
 * A tag in this window cannot raise the average that prices the next one.
 */
export interface FranchiseTagSnapshot {
  season: number;
  averages: Partial<Record<Position, number>>;
}

/**
 * Fifth-year option decision this league year. Missing list = nobody
 * decided, so older saves load. One decision per eligible R1 per window.
 */
export interface FifthYearOption {
  season: number;
  teamId: number;
  playerId: number;
  pickedUp: boolean;
}

/**
 * July 15 tag-year extension decision. Missing list = nobody decided,
 * so older saves load. One attempt per tagged player per window.
 */
export interface TagExtension {
  season: number;
  teamId: number;
  playerId: number;
  extended: boolean;
}

/**
 * Per-league-year mechanical counters. Missing = zeros so older saves load.
 * Drift volume reads these, not the `Trade:` product log.
 */
export interface SeasonCounters {
  /**
   * Deals closed by `executeTrade` this league year (in-season plus the
   * offseason that follows). Incremented in executeTrade. Reset to 0 at
   * rollover. `Trade:` log rows stay permanent for the GM history page.
   */
  tradesExecuted?: number;
  /**
   * `tradesExecuted` as it stood when the calendar rolled. Drift snapshots
   * after finalizeOffseason, so the live counter is already 0; this is the
   * year that just closed.
   */
  tradesExecutedLast?: number;
  /** CPU head-coach fires this league year. Incremented in fireCpuHeadCoaches. */
  hcFires?: number;
  hcFiresLast?: number;
  /**
   * CPU head-coach contracts that actually expired this league year.
   * A renew-or-fire decision is an `hcFires` increment, not an expiry.
   */
  hcExpiries?: number;
  hcExpiriesLast?: number;
  /**
   * Wins and seasons on the tenure of CPU head coaches fired this year.
   * Drift pools these into a tenure win average. Not a rate dial.
   */
  hcFireTenureWins?: number;
  hcFireTenureWinsLast?: number;
  hcFireTenureSeasons?: number;
  hcFireTenureSeasonsLast?: number;
  /**
   * Sum of the fired coach's last-season wins (the newer year, not the
   * 60/40 blend). Drift divides by `hcFires` for the mean. Report-only.
   */
  hcFiredLastSeasonWins?: number;
  hcFiredLastSeasonWinsLast?: number;
  /** CPU head-coach fires whose tenure was a single season. */
  hcOneAndDone?: number;
  hcOneAndDoneLast?: number;
  /** Holdout declarations this league year. Incremented in fileDemand. */
  holdouts?: number;
  holdoutsLast?: number;
  /** Trade-request declarations this league year. Incremented in fileDemand. */
  tradeRequests?: number;
  tradeRequestsLast?: number;
  /** Gamedays a holdout sat. Incremented in sitHoldouts when a holdout sits. */
  holdoutGamesMissed?: number;
  holdoutGamesMissedLast?: number;
}

export const STATE_VERSION = 1;

/**
 * User kickoffs observed in one season, counted once per game id. Counts may
 * overlap (an injured player can also be on IR). Observation only: no RNG.
 */
export interface AvailabilityObservation {
  season: number;
  teamId: number;
  gameIds: number[];
  players: { playerId: number; observedGames: number; injuryGames: number; irGames: number; holdoutGames: number }[];
}

/** One user-roster player at annual progression. `before`/`after` are true OVR. */
export interface DevelopmentReviewRow {
  playerId: number;
  before: number;
  after: number;
  focus: boolean;
  /** Injury weeks remaining at season close. */
  injuryWeeks: number;
  capHit: number;
  /** contract.yearsRemaining at season close. */
  contractYears: number;
  regular?: { games: number; starts: number; snaps: number };
  postseason?: { games: number; starts: number; snaps: number };
  availability?: AvailabilityObservation["players"][number];
}

/** Annual before/after OVR snapshot of the user's roster, written in runRecap. */
export interface DevelopmentReview {
  season: number;
  teamId: number;
  budget?: StaffBudget;
  players: DevelopmentReviewRow[];
}

/**
 * What a decision-ledger row records. User actions come from the store's
 * `apply`; rows with `a: 1` are moves the game made for the user's club.
 * See `lib/core/ledger.ts` for the meaning of each kind's numbers.
 */
export type LedgerKind =
  | "sign" | "draft" | "claim" | "trade" | "cut" | "retire" | "expire"
  | "resign" | "extend" | "restructure" | "void" | "tag" | "option" | "tagYear"
  | "ir" | "activate" | "ps" | "promote"
  | "inactives" | "depth"
  | "coach" | "budget" | "scheme" | "focus"
  | "bid" | "withdraw" | "bidWon" | "bidLost"
  | "holdout" | "request" | "holdoutEnd" | "requestEnd"
  | "hired" | "fired";

/**
 * One decision-ledger row. Compact on purpose: ids and numbers only; the
 * text is rendered by `lib/view/ledger.ts`. Money is in $ thousands.
 */
export interface LedgerEntry {
  club?: number; // Originating GM chair, independent of any trade partner.
  /** `state.season` when recorded (offseason rows carry the closing season). */
  s: number;
  /** Week in the regular season / playoffs; 0 otherwise. */
  w: number;
  /** Index into `LEDGER_PHASES`. */
  ph: number;
  k: LedgerKind;
  /** 1 = the game acted on the user club's behalf. Missing = the user. */
  a?: 1;
  /** Cause (game rows), demand reason, coach role, or another qualifier. */
  c?: string;
  /** Players: the subject, or the players sent in a trade. */
  p?: number[];
  /** Players received in a trade, or demoted in a depth change. */
  q?: number[];
  /** The other club. */
  t?: number;
  /** Key numbers; meaning per kind. */
  n?: number[];
  /** Short names that cannot be looked up later (coaches, schemes). */
  nm?: string[];
  /**
   * Players this row names who have since left `state.players`:
   * `[id, "First Last", position]`. Written by `keepLedgerNames` when the
   * yearly housekeeping prunes a retiree who never played, so the row still
   * reads "Released Quinn Delacroix (QB)". Missing = everyone it names is
   * still on file (or the row predates this field).
   */
  gone?: [number, string, string][];
}

export interface GameState {
  /** Independent of the selected preset once a franchise is opened. */
  economyVersion?: 1 | 2;
  /** Fixed at kickoff so later roster moves cannot reprice unrelated matchups. */
  seasonSkills?: {
    season: number;
    adjustments: Partial<Record<Position, Partial<Record<keyof Player["attrs"], number>>>>;
  };
  veteranPremium?: number;
  closingRoom?: { season: number; amounts: number[] };
  /** Imported Boston pilot saves only. Consumed on first portrait assignment. */
  bostonPortraits?: [number, number][];
  version: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;

  seed: number;
  rngState: number;

  userTeamId: number;
  season: number;
  phase: Phase;
  week: number;          // 1..18 during regular season

  /** Latest annual development snapshot. Missing on older saves. */
  developmentReview?: DevelopmentReview;
  /** Last ten annual snapshots, latest included. Missing on older saves. */
  developmentHistory?: DevelopmentReview[];
  /** Last ten seasons of user kickoff availability. Missing on older saves. */
  availabilityHistory?: AvailabilityObservation[];
  /**
   * Decision ledger: the user's moves, moves the game made for the user's
   * club, and demand lifecycles. Bounded (`lib/core/ledger.ts`). Missing on
   * older saves; nothing is reconstructed.
   */
  ledger?: LedgerEntry[];

  nextPlayerId: number;
  /**
   * Ids for future-class prospects. Missing = start at 1_000_000.
   * Kept off `nextPlayerId` so street signings stay on the old counter.
   */
  nextFuturePlayerId?: number;
  nextGameId: number;

  teams: Team[];
  players: Player[];
  games: Game[];         // current season only; past seasons summarized in history

  playoffs: PlayoffState | null;
  draft: DraftState | null;
  fa: FaState | null;
  /**
   * Players currently on waivers. Missing = nobody, so older saves load.
   * Everyone still lives on `players` (invariant 4); this list is ids +
   * the club that waived them.
   */
  waivers?: WaiverClaim[];
  /**
   * Exclusive franchise tags for a league year. Missing = none, so older
   * saves load. One per club per season; expireContracts skips these.
   */
  franchiseTags?: FranchiseTag[];
  /**
   * Top-five averages as they stood when this season's tag window
   * opened. Missing = compute on first read, then freeze.
   */
  franchiseTagSnapshot?: FranchiseTagSnapshot;
  /**
   * Fifth-year option decisions for a league year. Missing = none, so
   * older saves load. One per eligible first-rounder per season.
   */
  fifthYearOptions?: FifthYearOption[];
  /**
   * July 15 tag-year extension decisions. Missing = none, so older
   * saves load. One per tagged player per season.
   */
  tagExtensions?: TagExtension[];

  /** The user's scouting intel + war-room board for the current class. */
  scouting?: ScoutingState;
  /**
   * The user's five college scouts. Missing = build from the franchise
   * hash on load. CPU clubs are not in this list.
   */
  scoutStaff?: NamedScout[];
  /**
   * User draft picks attributed to those scouts. Missing = none.
   * CPU picks are not written here.
   */
  scoutCredits?: ScoutCredit[];
  /** Future draft pick ownership. Optional so older saves still load. */
  pickOwners?: PickOwnership[];
  /** Offers currently sitting in front of the user. */
  tradeOffers?: TradeOffer[];
  /** Camp's preseason games and camp lines. Present only from camp to week 1. */
  campTryoutYear?: number;
  preseason?: PreseasonState;
  nextTradeId?: number;
  /**
   * Unemployed coaches. Missing = none, so older saves load.
   * Filled when the people layer is backfilled.
   */
  coachMarket?: CoachPerson[];
  /** Next `CoachPerson.id`. Missing = start at 1000 on backfill. */
  nextCoachId?: number;
  /**
   * STC chairs have been introduced. Missing = backfill once on load.
   * A vacancy after that stays empty.
   */
  stcSeeded?: boolean;
  /**
   * Last psychology evaluation. Missing = never run, so older saves
   * evaluate once on migrate. Idempotent per (season, week).
   */
  psychTick?: { season: number; week: number };
  /**
   * Last regular-season week the future-class pipeline resolved.
   * Missing = not run yet. Idempotent per (season, week).
   */
  futureClassTick?: { season: number; week: number };
  /**
   * User-GM forced move. Missing = none, so older saves load.
   * Pending while `resolved` is missing/false.
   */
  forcedMove?: ForcedMove;

  history: SeasonHistory[];
  records: RecordBook;
  log: LogEntry[];
  /**
   * League Hall of Fame, one class per recap. Missing = none, so older
   * saves load. The franchise ring is still derived at render time.
   */
  hallOfFame?: HofEntry[];

  /**
   * Finished /play game for the current week. Play Week commits this
   * result. Missing = the week sims the user game. Cleared when the
   * week is committed. Older saves load without it.
   */
  sealedLive?: SealedLiveGame;

  /** Player-chosen gameplay options. Older saves are backfilled by migrate(). */
  settings?: GameSettings;
  difficultyHistory?: import("./difficultyHistory").DifficultyEntry[];
  /**
   * Per-league-year counters. Missing = zeros so older saves load.
   * Each live field is incremented at its event site and reset at rollover.
   */
  seasonCounters?: SeasonCounters;
  /**
   * Season the user last retired a jersey from /history. Missing = never.
   * One user retirement per league year.
   */
  jerseyRetireSeason?: number;
}

/**
 * The most any one contract may average against the cap.
 *
 * Lives here rather than in `offseason/contracts.ts` because LEAGUE GENERATION
 * has to honour it too, and that module cannot import from the offseason
 * without a cycle. It didn't honour it: the generator scales every opening
 * contract by up to 3.0x to hit a club's target payroll, which handed one 89
 * OVR quarterback a deal averaging 29% of the cap in the league's first season
 * and tripped the cap guard forever after.
 *
 * 0.22 (was 0.25). OTC record single-season hit is ≈25% of that year's
 * cap; the hard negotiation backstop sits under it. Tag tenders are not
 * subject to this share. See `docs/nfl-reference.md` §4.
 */
export const MAX_CONTRACT_SHARE = 0.22;

export const SALARY_CAP_BASE = 255_000_000;
export const CAP_GROWTH = 0.06;
export const LEAGUE_MINIMUM = 795_000;
/** A drafted man's first four seasons: the rookie deal (`rookieContract`, 4 years). */
export const ROOKIE_WINDOW_SEASONS = 4;
export const ROSTER_LIMIT = 53;
/**
 * Training-camp holding cap. Published NFL camp roster is 90 before the
 * single cut to 53 (`docs/front-office-design-2026-07-28.md`). Not computed
 * from a dataset in `docs/nfl-reference.md` — see §4 and HANDOFF.
 */
export const CAMP_ROSTER_LIMIT = 90;
/**
 * Practice-squad size, IR return designations, IR minimum, and elevations.
 * Published NFL rules from `docs/front-office-design-2026-07-28.md` Part 5,
 * not computed from T/D/S/P. See `docs/nfl-reference.md` §4.
 */
export const PRACTICE_SQUAD_LIMIT = 16;
/**
 * A practice-squad contract's pay for one league year: the 2020 CBA
 * Article 33 minimum for 2024, $12,500 a week, over 18 paid weeks. The sim's
 * money is on the 2024 scale (`LEAGUE_MINIMUM` is the 2024 rookie minimum,
 * $795,000), so this is 0.283 of that minimum. No bonus and no guarantee
 * (Article 33). The veteran tier ($16,800–$21,300 a week in 2024) needs
 * accrued seasons, which this sim does not keep (`yearsPro` counts seasons
 * elapsed), so every stash is paid the standard rate.
 * `docs/nfl-reference.md` §4 "Practice-squad pay".
 */
export const PRACTICE_SQUAD_SALARY = 225_000;

/**
 * The veteran tier (in practice 3+ accrued seasons): negotiated between
 * $16,800 and $21,300 a week in 2024 (Article 33). The sim pays the floor,
 * $16,800 × 18 = $302,400. `docs/nfl-reference.md` §4 "Practice-squad pay".
 */
export const PRACTICE_SQUAD_VETERAN_SALARY = 302_400;

/**
 * Practice-squad players with 3+ accrued seasons a club may carry: 6 (the
 * current rule, ESPN 2025; the 2020 CBA text had 2, then 4). Everyone else on
 * a squad must have 2 or fewer. `docs/nfl-reference.md` §4.
 */
export const PRACTICE_SQUAD_VETERAN_SLOTS = 6;

/**
 * Regular-season games that make an accrued season: full-pay status for six
 * or more (2020 CBA Article 8). The sim reads games played, a lower bound.
 */
export const ACCRUED_SEASON_GAMES = 6;
export const IR_RETURN_DESIGNATIONS = 8;
export const IR_MIN_GAMES = 4;
export const PS_ELEVATIONS_PER_PLAYER = 3;
/**
 * Gameday active cap. Published rule from
 * `docs/front-office-design-2026-07-28.md` Part 5: 47, or 48 with 8 OL
 * (OT/OG/C) on the 53. Not in T/D/S/P — see `docs/nfl-reference.md` §4.
 */
export const GAMEDAY_ACTIVE_LIMIT = 47;
export const GAMEDAY_ACTIVE_LIMIT_EIGHT_OL = 48;
export const GAMEDAY_OL_FOR_EXTRA = 8;
export const REGULAR_SEASON_WEEKS = 18;
export const GAMES_PER_TEAM = 17;

/** Draft weekend through cutdown: clubs may hold a camp roster. */
export function isCampPhase(phase: Phase): boolean {
  return phase === "offseason-draft" || phase === "offseason-final";
}

/** Phase ceiling: 90 in camp, 53 once the season roster is locked. */
export function rosterLimit(phase: Phase): number {
  return isCampPhase(phase) ? CAMP_ROSTER_LIMIT : ROSTER_LIMIT;
}

export function salaryCap(season: number, startSeason: number): number {
  return Math.round(SALARY_CAP_BASE * Math.pow(1 + CAP_GROWTH, season - startSeason));
}
