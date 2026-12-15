import { Rng } from "./rng";

export { makeName } from "./playerNames";

const LAST = [
  "Smith","Johnson","Williams","Brown","Jones","Garcia","Miller","Davis","Rodriguez","Martinez",
  "Hernandez","Lopez","Gonzalez","Wilson","Anderson","Thomas","Taylor","Moore","Jackson","Martin",
  "Lee","Perez","Thompson","White","Harris","Sanchez","Clark","Ramirez","Lewis","Robinson",
  "Walker","Young","Allen","King","Wright","Scott","Torres","Nguyen","Hill","Flores",
  "Green","Adams","Nelson","Baker","Hall","Rivera","Campbell","Mitchell","Carter","Roberts",
  "Boseman","Caldwell","Dabney","Ellington","Fairchild","Gatlin","Holloway","Ivey","Jennings","Kirkland",
  "Lambert","Mayfield","Northcutt","Osgood","Pemberton","Quarles","Rutledge","Stallworth","Thigpen","Underwood",
  "Vandross","Wetzel","Yarborough","Zamora","Ashcroft","Beauchamp","Cortland","Delacroix","Everhart","Fitzgibbon",
  "Grimaldi","Hawthorne","Ingersoll","Jacoby","Kendrick","Lockhart","Montoya","Nakamura","Okafor","Prescott",
  "Radcliffe","Sinclair","Tillman","Ulrich","Voss","Whitlock","Xiong","Yeager","Zeller","Abernathy",
];

const COACH_FIRST = [
  "Bill","Andy","Mike","Sean","John","Kyle","Matt","Nick","Doug","Pete",
  "Frank","Gary","Hank","Ivan","Joel","Ken","Lou","Marv","Ned","Otto",
];

export function makeCoachName(rng: Rng): string {
  return `${rng.pick(COACH_FIRST)} ${rng.pick(LAST)}`;
}

/**
 * 32 fictional franchises, 4 per division, laid out AFC/NFC x E/N/S/W.
 *
 * `conference` and `division` are internal keys ("AFC", "AFC East"): they are
 * stored on every save and drive the schedule and seeding. They are never
 * shown. Players see `conferenceName` / `divisionName` below.
 */
export const FRANCHISES: {
  city: string; name: string; abbr: string;
  conference: "AFC" | "NFC"; division: string;
  primary: string; secondary: string;
  /** Drives game-day conditions. Domes never see weather. */
  climate: "dome" | "cold" | "temperate" | "warm";
}[] = [
  { city: "Boston",      name: "Minutemen",  abbr: "BOS", conference: "AFC", division: "AFC East",  primary: "#0b2265", climate: "cold", secondary: "#c60c30" },
  { city: "Brooklyn",    name: "Knights",    abbr: "BKN", conference: "AFC", division: "AFC East",  primary: "#131c32", climate: "cold", secondary: "#b9d0dc" },
  { city: "Buffalo",     name: "Stampede",   abbr: "BUF", conference: "AFC", division: "AFC East",  primary: "#143768", climate: "cold", secondary: "#ee463b" },
  { city: "Hartford",    name: "Admirals",abbr: "HAR", conference: "AFC", division: "AFC East",  primary: "#063d42", climate: "cold", secondary: "#ddbf79" },

  { city: "Cleveland",   name: "Bulldogs",  abbr: "CLE", conference: "AFC", division: "AFC North", primary: "#38201c", climate: "cold", secondary: "#ff601c" },
  { city: "Pittsburgh",  name: "Forge",      abbr: "PIT", conference: "AFC", division: "AFC North", primary: "#101820", climate: "cold", secondary: "#ffb612" },
  { city: "Cincinnati",  name: "Copperheads", abbr: "CIN", conference: "AFC", division: "AFC North", primary: "#122b32", climate: "cold", secondary: "#e78645" },
  { city: "Columbus",    name: "Cavalry",    abbr: "CMB", conference: "AFC", division: "AFC North", primary: "#7a1b1b", climate: "cold", secondary: "#d4b483" },

  { city: "Houston",     name: "Wildcatters",abbr: "HOU", conference: "AFC", division: "AFC South", primary: "#03202f", climate: "dome", secondary: "#a71930" },
  { city: "Nashville",   name: "Railmen",     abbr: "NSH", conference: "AFC", division: "AFC South", primary: "#16273b", climate: "temperate", secondary: "#f7b552" },
  { city: "Jacksonville",name: "Hammerheads",      abbr: "JAX", conference: "AFC", division: "AFC South", primary: "#053d4b", climate: "warm", secondary: "#42d7bf" },
  { city: "Memphis",     name: "Hounds",     abbr: "MEM", conference: "AFC", division: "AFC South", primary: "#37255e", climate: "temperate", secondary: "#edb83e" },

  { city: "Denver",      name: "Bighorns",   abbr: "DEN", conference: "AFC", division: "AFC West",  primary: "#fb4f14", climate: "cold", secondary: "#002244" },
  { city: "Las Vegas",   name: "Scorpions",       abbr: "LV",  conference: "AFC", division: "AFC West",  primary: "#211931", climate: "dome", secondary: "#ecb966" },
  { city: "San Diego",   name: "Riptide",     abbr: "SD",  conference: "AFC", division: "AFC West",  primary: "#07507d", climate: "warm", secondary: "#ffd36b" },
  { city: "Kansas City", name: "Drovers",   abbr: "KC",  conference: "AFC", division: "AFC West",  primary: "#801d30", climate: "cold", secondary: "#ffb342" },

  { city: "New York",    name: "Sentinels",  abbr: "NYS", conference: "NFC", division: "NFC East",  primary: "#0b2265", climate: "cold", secondary: "#a71930" },
  { city: "Philadelphia",name: "Keystones",   abbr: "PHI", conference: "NFC", division: "NFC East",  primary: "#143a54", climate: "cold", secondary: "#60c6b3" },
  { city: "Washington",  name: "Wardens",  abbr: "WAS", conference: "NFC", division: "NFC East",  primary: "#3e2032", climate: "temperate", secondary: "#ebb45a" },
  { city: "Baltimore",   name: "Corsairs", abbr: "BAL", conference: "NFC", division: "NFC East",  primary: "#271845", climate: "temperate", secondary: "#bf99f5" },

  { city: "Chicago",     name: "Ironclads",      abbr: "CHI", conference: "NFC", division: "NFC North", primary: "#152435", climate: "cold", secondary: "#e27536" },
  { city: "Green Bay",   name: "Lumberjacks",abbr: "GB",  conference: "NFC", division: "NFC North", primary: "#203731", climate: "cold", secondary: "#ffb612" },
  { city: "Detroit",     name: "Redlines",     abbr: "DET", conference: "NFC", division: "NFC North", primary: "#242b36", climate: "dome", secondary: "#ff4147" },
  { city: "Minneapolis", name: "Voyageurs",  abbr: "MIN", conference: "NFC", division: "NFC North", primary: "#4f2683", climate: "dome", secondary: "#ffc62f" },

  { city: "Atlanta",     name: "Firebirds",    abbr: "ATL", conference: "NFC", division: "NFC South", primary: "#361529", climate: "dome", secondary: "#ff572b" },
  { city: "New Orleans", name: "Krewe",      abbr: "NO",  conference: "NFC", division: "NFC South", primary: "#d3bc8d", climate: "dome", secondary: "#101820" },
  { city: "Tampa Bay",   name: "Marauders",  abbr: "TB",  conference: "NFC", division: "NFC South", primary: "#d50a0a", climate: "warm", secondary: "#34302b" },
  { city: "Carolina",   name: "Monarchs",     abbr: "CAR", conference: "NFC", division: "NFC South", primary: "#292047", climate: "temperate", secondary: "#e8c464" },

  { city: "San Francisco",name: "Prospectors",abbr: "SF",  conference: "NFC", division: "NFC West",  primary: "#aa0000", climate: "temperate", secondary: "#b3995d" },
  { city: "Seattle",     name: "Evergreens", abbr: "SEA", conference: "NFC", division: "NFC West",  primary: "#002244", climate: "temperate", secondary: "#69be28" },
  { city: "Los Angeles", name: "Condors",     abbr: "LA",  conference: "NFC", division: "NFC West",  primary: "#19284d", climate: "warm", secondary: "#ffa445" },
  { city: "Phoenix",     name: "Sidewinders",abbr: "PHX", conference: "NFC", division: "NFC West",  primary: "#97233f", climate: "dome", secondary: "#ffb612" },
];

export const DIVISIONS = [
  "AFC East", "AFC North", "AFC South", "AFC West",
  "NFC East", "NFC North", "NFC South", "NFC West",
];

// ---------------------------------------------------------------------------
// Display names for the league's structure
// ---------------------------------------------------------------------------

/** Internal conference key, as stored on `Team.conference` and playoff seeds. */
export type ConferenceKey = "AFC" | "NFC";

/** Both conferences, in their fixed internal order. */
export const CONFERENCES: readonly ConferenceKey[] = ["AFC", "NFC"];

/**
 * What players see for each conference key. The keys stay "AFC"/"NFC" so
 * saves, the schedule and seeding are untouched; only the labels changed.
 */
export const CONFERENCE_SHORT: Record<ConferenceKey, string> = {
  AFC: "Frontier",
  NFC: "Heritage",
};

/** "Frontier Conference". */
export function conferenceName(conf: ConferenceKey): string {
  return `${CONFERENCE_SHORT[conf]} Conference`;
}

/** "AFC East" (stored key) → "Frontier East". Unknown keys pass through. */
export function divisionName(division: string): string {
  const m = /^(AFC|NFC) (.+)$/.exec(division);
  return m ? `${CONFERENCE_SHORT[m[1] as ConferenceKey]} ${m[2]}` : division;
}

// ---------------------------------------------------------------------------
// Names retired before the outside beta (saves written before then)
// ---------------------------------------------------------------------------

/**
 * Franchise nicknames that were real pro-sports marks, by city, old → new.
 * The migration to save version 3 renames these clubs on old saves and
 * rewrites old news text; new leagues get the new names from `FRANCHISES`.
 */
export const RETIRED_TEAM_NAMES: readonly { city: string; from: string; to: string }[] = [
  { city: "Hartford",     from: "Whalers",     to: "Admirals" },
  { city: "Las Vegas",    from: "Aces",        to: "Scorpions" },
  { city: "Minneapolis",  from: "North Stars", to: "Voyageurs" },
  { city: "Carolina",     from: "Cardinals",   to: "Monarchs" },
  { city: "Denver",       from: "Summit",      to: "Bighorns" },
  { city: "San Diego",    from: "Current",     to: "Riptide" },
  { city: "Philadelphia", from: "Liberty",     to: "Keystones" },
  { city: "Washington",   from: "Federals",    to: "Wardens" },
  { city: "Memphis",      from: "Kings",       to: "Hounds" },
  { city: "Los Angeles",  from: "Stars",       to: "Condors" },
  { city: "Phoenix",      from: "Heat",        to: "Sidewinders" },
];

/**
 * Old league terms in stored text, old → new. Order matters: "North Stars"
 * is replaced before "Stars", and conference keys only as whole words.
 */
const RETIRED_TERMS: readonly [RegExp, string][] = [
  [/\bSuper Bowl\b/g, "Championship"],
  [/\bPro Bowl\b/g, "All-Star"],
  [/\bAFC\b/g, CONFERENCE_SHORT.AFC],
  [/\bNFC\b/g, CONFERENCE_SHORT.NFC],
  [/\bNFL\b/g, "League"],
  ...RETIRED_TEAM_NAMES
    .slice()
    .sort((a, b) => b.from.length - a.from.length)
    .map(({ from, to }): [RegExp, string] => [new RegExp(`\\b${from}\\b`, "g"), to]),
];

const ANY_RETIRED = new RegExp(
  `\\b(?:Super Bowl|Pro Bowl|AFC|NFC|NFL|${RETIRED_TEAM_NAMES.map((r) => r.from).join("|")})\\b`,
);

/**
 * Rewrite one stored line of news text written with the retired names.
 * Only for text the game generated (the news log); never for internal keys
 * or for names the user typed. Idempotent: no new name contains an old one.
 */
export function rebrandText(text: string): string {
  if (!ANY_RETIRED.test(text)) return text;
  let out = text;
  for (const [re, to] of RETIRED_TERMS) out = out.replace(re, to);
  return out;
}

/** Match the previous club by its stable code, including the Stampede move. */
export const PRIOR_CLUBS: Record<string, string> = {
  BKN: "Bridges",
  BUF: "Blizzard",
  HAR: "Charter Oaks",
  CLE: "Ironworks",
  CIN: "Riverboats",
  NSH: "Rhythm",
  JAX: "Tides",
  MEM: "Bluffs",
  LV: "Neon",
  SD: "Swells",
  KC: "Stampede",
  PHI: "Founders",
  WAS: "Statesmen",
  BAL: "Blackbirds",
  CHI: "Gales",
  DET: "Motors",
  ATL: "Peaches",
  CAR: "Crowns",
  LA: "Moguls",
};
