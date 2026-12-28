/**
 * The in-game glossary: one plain definition per term, written for this
 * sim's rules (not a real league's). The /glossary page lists them all and
 * `components/Term` opens one inline. Each definition is 1-3 sentences.
 *
 * Numbers here mirror the code; `glossary.test.ts` checks the ones that
 * have a constant behind them, so a rule change that forgets this file fails
 * the gate instead of shipping a wrong definition.
 */

export const GLOSSARY_GROUPS = [
  "Cap and contracts",
  "Roster",
  "Players",
  "Markets and trades",
  "Draft and scouting",
  "Staff and owner",
] as const;
export type GlossaryGroup = (typeof GLOSSARY_GROUPS)[number];

export interface GlossaryEntry {
  term: string;
  group: GlossaryGroup;
  definition: string;
  /** Other words a search should match. */
  aliases?: readonly string[];
}

export const GLOSSARY = {
  // ---- Cap and contracts ---------------------------------------------------
  salaryCap: {
    term: "Salary cap",
    group: "Cap and contracts",
    definition:
      "The most a club may count against its books this season. It starts at $255M and rises 6% a year, and it is hard: no signing, tag, bid or waiver claim may take you over it.",
    aliases: ["cap"],
  },
  capSpace: {
    term: "Cap space",
    group: "Cap and contracts",
    definition:
      "What you can still spend: the cap plus any carryover, minus every cap hit on your club (injured reserve and the practice squad included) and your dead money. From free agency through the cutdown the top-51 rule excludes some base pay on lower-ranked contracts.",
    aliases: ["cap room", "room"],
  },
  top51: {
    term: "Top-51 rule",
    group: "Cap and contracts",
    definition:
      "From free agency through the cutdown, the 51 largest hits count in full, along with dead money. Below the cutoff, bonuses still count, as does base pay above twice the service minimum (one minimum for undrafted rookies). Once the season starts every contract counts, and no club may start it over the cap.",
    aliases: ["top 51", "top-51", "offseason cap"],
  },
  capHit: {
    term: "Cap hit",
    group: "Cap and contracts",
    definition:
      "What a contract counts against the cap this season: this year's base salary plus one year's share of the signing bonus. A player who joins mid-season counts only for the weeks left.",
  },
  signingBonus: {
    term: "Signing bonus",
    group: "Cap and contracts",
    definition:
      "Money paid up front that the cap spreads evenly over the contract, five years at most. Any of it not yet charged becomes dead money if the player is cut, traded or retires.",
    aliases: ["bonus", "proration"],
  },
  guarantees: {
    term: "Guaranteed money",
    group: "Cap and contracts",
    definition:
      "Base salary owed even if the player is released. Deals averaging over $12M a year guarantee the first two years, deals over $4M the first year, and smaller deals nothing.",
    aliases: ["guarantee", "guaranteed"],
  },
  deadMoney: {
    term: "Dead money",
    group: "Cap and contracts",
    definition:
      "Cap charges for players no longer on your club. A cut charges his unspent bonus, plus his remaining guaranteed base if nobody claims him; a trade leaves the unspent bonus behind; a retirement charges the unspent bonus and the guaranteed base of seasons he has not played. Dead money clears when free agency opens, except a retirement's, which counts on the new year.",
    aliases: ["dead cap", "dead if cut"],
  },
  carryover: {
    term: "Carryover",
    group: "Cap and contracts",
    definition:
      "All unused room at the end of the regular season carries into next year, excluding cap assistance. Earlier rules limited carryover to 8% of the cap.",
    aliases: ["rollover"],
  },
  restructure: {
    term: "Restructure",
    group: "Cap and contracts",
    definition:
      "Turns this year's unpaid base salary above the league minimum into signing bonus, spread over the years left and any void years. You save cap now and pay it later; it needs at least two years left, and a tag tender cannot be restructured.",
  },
  voidYears: {
    term: "Void years",
    group: "Cap and contracts",
    definition:
      "Up to four dummy years can spread a new salary conversion over a maximum of five years without adding playing seasons. Earlier bonuses keep their original schedules. Uncharged bonus becomes dead money when the player leaves or the deal expires.",
    aliases: ["void", "void acceleration"],
  },
  capHold: {
    term: "Cap hold",
    group: "Cap and contracts",
    definition:
      "Room the game sets aside during the tag and free-agency steps for your unsigned draft picks, priced at their rookie slots, so you cannot spend it on veterans. Expiring players carry no hold here, and a tagged player counts his full tender.",
    aliases: ["hold", "camp hold"],
  },
  rookieBill: {
    term: "Rookie bill",
    group: "Cap and contracts",
    definition:
      "What your draft class will cost against the cap once it signs. Signing reviews warn when a deal would leave too little room for it, and Finish the Draft shows the bill; if it puts you over the cap, the Roster Cutdown waits until you clear room.",
    aliases: ["draft class cost", "rookie contracts"],
  },
  franchiseTag: {
    term: "Franchise tag",
    group: "Cap and contracts",
    definition:
      "One per club each offseason, on a player whose deal is expiring: a one-year, all-salary tender that keeps him out of free agency. A first tag pays the larger of the top-five cap-hit average at his position and 120% of his last cap hit; a second in a row pays 120% of the last, a third the larger of 144% or the top-five quarterback average.",
    aliases: ["tag", "tender", "tag tender"],
  },
  tagExtension: {
    term: "Tag extension",
    group: "Cap and contracts",
    definition:
      "Once in camp, a tagged player can be offered a long-term deal. The tender stays guaranteed and new pay begins the following season. Skip closes talks for the tag year.",
  },
  fifthYearOption: {
    term: "Fifth-year option",
    group: "Cap and contracts",
    definition:
      "A first-round pick entering year four of his rookie deal. Picking it up adds a fully guaranteed fifth year priced from the cap hits of the top players at his position; declining sends him to free agency after year four.",
    aliases: ["option"],
  },
  extension: {
    term: "Extension",
    group: "Cap and contracts",
    definition:
      "A new deal signed before the current one ends. Review one from Finances or the inbox; Meet asking uses flat pay with no new signing bonus. Larger deals can guarantee multiple seasons.",
    aliases: ["extend", "meet asking"],
  },
  reSign: {
    term: "Re-sign",
    group: "Cap and contracts",
    definition:
      "At the Franchise Tag step of the offseason every expiring player is listed. Offer him a deal or meet his asking price before you continue, or he walks into free agency.",
    aliases: ["resign", "expiring", "contract year"],
  },
  rookieContract: {
    term: "Rookie contract",
    group: "Cap and contracts",
    definition:
      "Every drafted player signs a four-year deal priced by where he was picked: first-rounders earn several times the league minimum, late-rounders about the minimum.",
    aliases: ["rookie scale", "slot"],
  },

  // ---- Roster --------------------------------------------------------------
  rosterLimit: {
    term: "53 and 90",
    group: "Roster",
    definition:
      "In the season a club carries at most 53 active players; in camp, from the draft through the preseason, up to 90. Injured reserve and the practice squad count toward neither limit, but they do count on the cap.",
    aliases: ["roster limit", "53-man roster", "90-man roster", "camp roster", "active roster"],
  },
  cutdown: {
    term: "Cutdown",
    group: "Roster",
    definition:
      "At Start the Season a camp roster comes down to 53. The game proposes a cutdown for you to review, or you can set the 53 yourself on the Roster page; every cut passes through waivers first.",
    aliases: ["roster cutdown", "cuts"],
  },
  practiceSquad: {
    term: "Practice squad",
    group: "Roster",
    definition:
      "Up to 16 players, including six veterans, count against the cap but stay outside the 53. Place on PS exposes a player to waivers first. If he clears, guarantees become dead money and he can join at $225K ($302K for veterans), while eligible free agents can sign directly during preseason and the season.",
    aliases: ["PS"],
  },
  elevation: {
    term: "Elevation",
    group: "Roster",
    definition:
      "Moving a practice-squad player up to the 53. Here it is a lasting move, not a one-game call-up: it needs an open spot, each player can be elevated 3 times a season, and on the 53 he is paid at least the league minimum.",
    aliases: ["elevate"],
  },
  injuredReserve: {
    term: "Injured reserve (IR)",
    group: "Roster",
    definition:
      "IR frees a spot on the 53 for an injury lasting at least 4 weeks. A player must miss 4 games and be healthy to return, so he sits at least 4 games even if a bye helps him heal. Each club has 8 return designations per season.",
    aliases: ["IR", "designate", "return designation"],
  },
  gamedayInactives: {
    term: "Gameday inactives",
    group: "Roster",
    definition:
      "Only 47 of your 53 dress each game, or 48 if you carry 8 or more offensive linemen. Injured players and holdouts fill those inactive spots first; you choose the rest, or at kickoff the game sits the deepest names on the chart.",
    aliases: ["inactive", "inactives", "scratch", "sit"],
  },
  depthChart: {
    term: "Depth chart",
    group: "Roster",
    definition:
      "The order of players at every position, and the thing the simulation reads to decide who plays. Healthy players at the top start; an injured player is skipped and the next man up plays.",
    aliases: ["starter", "starters", "backup"],
  },
  waivers: {
    term: "Waivers",
    group: "Roster",
    definition:
      "Every cut goes on waivers first. The club with the worst record claims first, with no bids, and takes on the rest of his salary but not his bonus; if nobody claims him he becomes a free agent, unless his club waived him to keep him on its practice squad (Place on PS).",
    aliases: ["waiver wire", "claim", "waiver claim"],
  },

  // ---- Players -------------------------------------------------------------
  ovr: {
    term: "OVR",
    group: "Players",
    definition:
      "Overall rating, out of 99: how good a player is at his position today. For draft prospects it is your scouts' estimate, and it sharpens as they look harder.",
    aliases: ["overall", "rating"],
  },
  pot: {
    term: "POT",
    group: "Players",
    definition:
      "Potential: the highest overall a player can reach. Coaching, the development budget and playing time help him get there; nothing takes him past it.",
    aliases: ["potential", "ceiling"],
  },
  holdout: {
    term: "Holdout",
    group: "Players",
    definition:
      "A starter-level veteran paid well under his market value may hold out: he stays on the roster but cannot play, and counts as one of your gameday inactives. He reports on his own after 4 regular-season weeks, or sooner if you pay him close to his market, trade him or release him.",
    aliases: ["holding out"],
  },
  tradeRequest: {
    term: "Trade request",
    group: "Players",
    definition:
      "A player unhappy with his role or his pay can ask to be moved. He keeps playing; the request settles if he gets the starting role or the raise it is about, or when you trade him.",
    aliases: ["request"],
  },
  schemeFit: {
    term: "Scheme fit",
    group: "Players",
    definition:
      "How well a player's strengths match your playbook identity. A good fit is worth a little more to your club, and the scheme share of the staff budget sharpens the effect.",
    aliases: ["fit", "playbook", "identity"],
  },

  // ---- Markets and trades ----------------------------------------------------
  freeAgency: {
    term: "Free agency",
    group: "Markets and trades",
    definition:
      "After the tag step, players whose deals ran out are on the open market. Bids settle in four waves, and each player takes the offer he values most: money against his asking price, how much is up front, and the club's last record.",
    aliases: ["FA", "free agent", "bid", "wave", "market wave"],
  },
  askingPrice: {
    term: "Asking price",
    group: "Markets and trades",
    definition:
      "What a player wants a year. A free-agent bid must be at least 92% of it; meeting it is the surest way to settle a pay complaint.",
    aliases: ["asking", "market value"],
  },
  tradeDeadline: {
    term: "Trade deadline",
    group: "Markets and trades",
    definition:
      "Trades close at the end of Week 9 and reopen in the offseason.",
    aliases: ["deadline"],
  },

  // ---- Draft and scouting ----------------------------------------------------
  scoutingCalendar: {
    term: "Scouting calendar",
    group: "Draft and scouting",
    definition:
      "Scouting next year's class runs in windows: in-season film, all-star week, the combine, pro days, then private visits. Each window allows one kind of look, and a missed window is gone for that class; nothing in it is urgent.",
    aliases: ["scouting window", "window", "combine", "pro day", "all-star week"],
  },
  privateVisits: {
    term: "Private visits",
    group: "Draft and scouting",
    definition:
      "Thirty a cycle, spent in the private-visits window: the closest look you can take at a prospect before the draft.",
    aliases: ["visit", "visits", "private workout"],
  },
  focusList: {
    term: "Focus list",
    group: "Draft and scouting",
    definition:
      "Up to 12 prospects your scouts keep an eye on. Each week during the season staff can study up to three and you can assign three more studies. Both count toward each prospect's two-study limit.",
    aliases: ["focus"],
  },
  draftConsensus: {
    term: "Consensus",
    group: "Draft and scouting",
    definition:
      "Where the league as a whole ranks a prospect: talent, weighted by position. A quarterback is also discounted when few clubs drafting would start him, so a QB your scouts rate highly can sit lower on consensus and slide on draft day. Your board is your own scouts' talent read.",
    aliases: ["consensus", "consensus rank"],
  },
  compensatoryPick: {
    term: "Compensatory pick",
    group: "Draft and scouting",
    definition:
      "Extra picks at the end of rounds 3 to 7 for a club that lost more of its expiring players to other clubs than it signed in free agency, sized by the departed player's new salary. Up to 4 per club, awarded when the draft opens.",
    aliases: ["comp pick", "comp"],
  },

  // ---- Staff and owner -------------------------------------------------------
  staffBudget: {
    term: "Staff budget",
    group: "Staff and owner",
    definition:
      "100 points split across development, scouting, training and scheme. An even split changes nothing; leaning into one area helps it at the others' expense.",
    aliases: ["budget", "development", "training"],
  },
  ownerPatience: {
    term: "Owner patience",
    group: "Staff and owner",
    definition:
      "Your owner judges your last two seasons' wins against what he expects of the club. Patience sets how much slack he gives; fall far enough short and you are fired, but never right after a winning season.",
    aliases: ["patience", "hot seat", "job security", "seat"],
  },
} as const satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;

export interface GlossaryRow extends GlossaryEntry {
  key: GlossaryKey;
}

export const GLOSSARY_KEYS = Object.keys(GLOSSARY) as GlossaryKey[];

/** Every entry, alphabetical by term. */
export function glossaryRows(): GlossaryRow[] {
  return GLOSSARY_KEYS
    .map((key) => ({ key, ...(GLOSSARY[key] as GlossaryEntry) }))
    .sort((a, b) => a.term.localeCompare(b.term));
}

/**
 * Case-insensitive search over term, aliases and definition. Term and alias
 * matches come first, so "tag" leads with the franchise tag rather than
 * every definition that mentions one.
 */
export function searchGlossary(query: string): GlossaryRow[] {
  const rows = glossaryRows();
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  const named = (r: GlossaryRow) =>
    r.term.toLowerCase().includes(q) || (r.aliases ?? []).some((a) => a.toLowerCase().includes(q));
  const first = rows.filter(named);
  const rest = rows.filter((r) => !named(r) && r.definition.toLowerCase().includes(q));
  return [...first, ...rest];
}
