/**
 * Original names: no player-facing text uses a real pro-sports mark.
 *
 *   1. Team data: no club is named after a major-league or well-known
 *      historical pro franchise; abbreviations are unique, 2–4 letters.
 *   2. Label helpers: playoff rounds, the hub sim button, rating tiers,
 *      conference and division labels.
 *   3. Source: no UI string literal in app/, components/ or lib/view/ (and no
 *      lib/core string outside comments) names a banned league term.
 *   4. Rendered text of key views on real old saves from the corpus, after
 *      the 2→3 migration: news, standings labels, history, Hall of Fame,
 *      awards (Season Review), the ledger and the postseason card, including
 *      a postseason played on this build from an old save.
 *
 * Run: npx tsx lib/view/originalNames.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CONFERENCES, DIVISIONS, FRANCHISES, RETIRED_TEAM_NAMES, conferenceName, divisionName, rebrandText,
} from "../core/names";
import { roundLabel } from "../core/season/playoffs";
import { divisionPlaceLabel, divisionRankLabel } from "../core/season/standings";
import { advance } from "../core/season/engine";
import { buildBriefing } from "../core/season/briefing";
import { ovrTier } from "../core/ratings";
import { presentFranchiseHistory, presentLeagueHall } from "../core/hallOfFame";
import { GameState, PlayoffRound } from "../core/types";
import { decodeSave } from "../store/codec";
import { migrate } from "../store/save";
import { simRoundLabel } from "./simMenu";
import { presentSeasonReview } from "./seasonReview";
import { postseasonView } from "./postseason";
import { presentLedger } from "./ledger";
import { presentNewsText } from "./draftYear";
import { PostseasonStatus } from "../../components/PostseasonStatus";
import { SeasonReviewPanels, SeasonReviewSummary } from "../../components/SeasonReview";

// tsconfig keeps JSX as `preserve`; tsx then compiles it to classic
// `React.createElement`, which reads a global `React` at render time.
(globalThis as { React?: typeof React }).React = React;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "../..");

function ok(label: string) { console.log("ok   ", label); }

// ---------------------------------------------------------------------------
// Banned lists
// ---------------------------------------------------------------------------

/** League terms that are real marks. Never in player-facing text. */
export const BANNED_TERMS = ["Super Bowl", "Pro Bowl", "AFC", "NFC", "NFL"] as const;

/**
 * Club nicknames of current major-league teams (NFL, NBA, WNBA, NHL, MLB, MLS,
 * NWSL) and well-known historical pro franchises (NFL/AFL, USFL, XFL, ABA,
 * NHL). No franchise may use one, in any city.
 */
const PRO_NICKNAMES = [
  // NFL
  "Bills", "Dolphins", "Patriots", "Jets", "Ravens", "Bengals", "Browns", "Steelers", "Texans", "Colts",
  "Jaguars", "Titans", "Broncos", "Chiefs", "Raiders", "Chargers", "Cowboys", "Giants", "Eagles",
  "Commanders", "Redskins", "Bears", "Lions", "Packers", "Vikings", "Falcons", "Panthers", "Saints",
  "Buccaneers", "Cardinals", "Rams", "49ers", "Seahawks", "Oilers",
  // NBA
  "Celtics", "Nets", "Knicks", "76ers", "Sixers", "Raptors", "Bulls", "Cavaliers", "Pistons", "Pacers",
  "Bucks", "Hawks", "Hornets", "Heat", "Magic", "Wizards", "Bullets", "Nuggets", "Timberwolves",
  "Thunder", "Trail Blazers", "Jazz", "Warriors", "Clippers", "Lakers", "Suns", "Kings", "Mavericks",
  "Rockets", "Grizzlies", "Pelicans", "Spurs", "SuperSonics", "Sonics",
  // WNBA
  "Dream", "Sky", "Sun", "Fever", "Liberty", "Mystics", "Wings", "Aces", "Sparks", "Lynx", "Mercury",
  "Storm", "Valkyries", "Tempo", "Fire",
  // NHL (current and historical)
  "Bruins", "Sabres", "Red Wings", "Canadiens", "Senators", "Lightning", "Maple Leafs", "Hurricanes",
  "Blue Jackets", "Devils", "Islanders", "Rangers", "Flyers", "Penguins", "Capitals", "Blackhawks",
  "Avalanche", "Stars", "Wild", "Predators", "Blues", "Ducks", "Flames", "Sharks", "Kraken",
  "Canucks", "Golden Knights", "Coyotes", "Mammoth", "Whalers", "North Stars", "Nordiques", "Thrashers",
  // MLB
  "Orioles", "Red Sox", "Yankees", "Rays", "Blue Jays", "White Sox", "Guardians", "Indians", "Tigers",
  "Royals", "Twins", "Astros", "Angels", "Athletics", "Mariners", "Braves", "Marlins", "Mets",
  "Phillies", "Nationals", "Expos", "Cubs", "Reds", "Brewers", "Pirates", "Diamondbacks", "Rockies",
  "Dodgers", "Padres",
  // MLS / NWSL
  "Crew", "Revolution", "Union", "Galaxy", "Sounders", "Timbers", "Whitecaps", "Earthquakes", "Rapids",
  "Dynamo", "Red Bulls", "Loons", "Current", "Spirit", "Thorns", "Reign", "Pride", "Courage",
  "Red Stars", "Gotham", "Wave", "Dash", "Summit",
  // Historical pro football (USFL, XFL, WFL, AAFC, arena)
  "Generals", "Federals", "Bandits", "Express", "Gamblers", "Showboats", "Breakers", "Outlaws",
  "Invaders", "Maulers", "Wranglers", "Renegades", "Roughnecks", "Battlehawks", "Vipers", "Defenders",
  "Sea Dragons", "Brahmas", "Stallions", "Soul", "Bells", "Pharaohs",
];

/** Unambiguous retired nicknames: never in news or rendered views. */
const RETIRED_WORDS = ["Aces", "Whalers", "North Stars", "Cardinals", "Federals"];

const wordRe = (w: string) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
const BANNED_IN_VIEWS: RegExp[] = [
  ...BANNED_TERMS.map(wordRe),
  ...RETIRED_TEAM_NAMES.map((r) => wordRe(`${r.city} ${r.from}`)),
  ...RETIRED_WORDS.map(wordRe),
];

function assertClean(text: string, where: string): void {
  for (const re of BANNED_IN_VIEWS) {
    const m = re.exec(text);
    if (m) {
      const at = Math.max(0, m.index - 60);
      assert.fail(`${where}: "${m[0]}" in …${text.slice(at, m.index + 60)}…`);
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Team data
// ---------------------------------------------------------------------------

function teamData(): void {
  assert.equal(FRANCHISES.length, 32);
  const banned = new Set(PRO_NICKNAMES.map((n) => n.toLowerCase()));
  for (const f of FRANCHISES) {
    assert.ok(!banned.has(f.name.toLowerCase()), `${f.city} ${f.name} uses a pro-team nickname`);
    for (const r of RETIRED_TEAM_NAMES) assert.notEqual(f.name, r.from, `${f.city} still uses retired ${r.from}`);
    assertClean(`${f.city} ${f.name}`, "team name");
    assert.match(f.abbr, /^[A-Z]{2,4}$/, `${f.city} abbreviation ${f.abbr}`);
  }
  const abbrs = FRANCHISES.map((f) => f.abbr);
  assert.equal(new Set(abbrs).size, abbrs.length, "abbreviations are unique");
  const names = FRANCHISES.map((f) => f.name);
  assert.equal(new Set(names).size, names.length, "nicknames are unique");
  // Every retired name maps to the current club in that city.
  for (const r of RETIRED_TEAM_NAMES) {
    assert.ok(FRANCHISES.some((f) => f.city === r.city && f.name === r.to), `${r.city} ${r.to} is a franchise`);
  }
  ok("team data: no pro-team nickname, unique 2–4 letter abbreviations, retired names map to current clubs");
}

// ---------------------------------------------------------------------------
// 2. Label helpers
// ---------------------------------------------------------------------------

function labels(): void {
  const rounds: PlayoffRound[] = ["WC", "DIV", "CONF", "SB"];
  assert.deepEqual(rounds.map(roundLabel), ["Wild Card", "Divisional", "Conference Championship", "Championship"]);
  for (const r of rounds) {
    assertClean(roundLabel(r), `roundLabel(${r})`);
    assertClean(simRoundLabel(r), `simRoundLabel(${r})`);
  }
  const tiers = new Set<string>();
  for (let ovr = 0; ovr <= 100; ovr++) tiers.add(ovrTier(ovr).label);
  for (const t of tiers) assertClean(t, "ovrTier");
  assert.equal(ovrTier(85).label, "All-Star");

  assert.deepEqual(CONFERENCES.map(conferenceName), ["Frontier Conference", "Heritage Conference"]);
  assert.deepEqual(DIVISIONS.map(divisionName), [
    "Frontier East", "Frontier North", "Frontier South", "Frontier West",
    "Heritage East", "Heritage North", "Heritage South", "Heritage West",
  ]);
  assert.equal(divisionPlaceLabel(2, "NFC West"), "2nd in Heritage West");
  for (const d of DIVISIONS) assertClean(`${divisionName(d)} ${divisionPlaceLabel(1, d)}`, "division label");

  // The stored-text mapping the 2→3 migration uses.
  assert.equal(rebrandText("Super Bowl: Aces beat Stars 30-20"), "Championship: Scorpions beat Condors 30-20");
  assert.equal(rebrandText("Minneapolis North Stars clinch the NFC North"), "Minneapolis Voyageurs clinch the Heritage North");
  assert.equal(rebrandText("BKN signed Kion Smith (QB) — 2yr / $3.0M per year"), "BKN signed Kion Smith (QB) — 2yr / $3.0M per year");
  ok("labels: rounds, sim button, rating tiers, conferences, divisions, stored-text mapping");
}

// ---------------------------------------------------------------------------
// 3. Source scan
// ---------------------------------------------------------------------------

/** Source without comments (block, JSX and line comments). Strings kept. */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

function sourceScan(): void {
  // UI layers: no banned term at all, including the internal conference keys.
  const ui = [...walk(path.join(ROOT, "app")), ...walk(path.join(ROOT, "components")), ...walk(path.join(ROOT, "lib/view"))];
  for (const file of ui) {
    const src = stripComments(fs.readFileSync(file, "utf8"));
    for (const t of BANNED_TERMS) {
      assert.ok(!wordRe(t).test(src), `${path.relative(ROOT, file)} has "${t}" outside comments`);
    }
  }
  // Core and store: "AFC"/"NFC" are internal keys there; the mark terms are not
  // allowed outside comments. `names.ts` holds the retired-term table itself.
  const core = [...walk(path.join(ROOT, "lib/core")), ...walk(path.join(ROOT, "lib/store"))]
    .filter((f) => !f.endsWith(path.join("lib", "core", "names.ts")));
  for (const file of core) {
    const src = stripComments(fs.readFileSync(file, "utf8"));
    for (const t of ["Super Bowl", "Pro Bowl", "NFL"]) {
      assert.ok(!wordRe(t).test(src), `${path.relative(ROOT, file)} has "${t}" outside comments`);
    }
  }
  ok(`source: ${ui.length} UI files and ${core.length} core/store files carry no banned league term`);
}

// ---------------------------------------------------------------------------
// 4. Rendered views on old saves
// ---------------------------------------------------------------------------

function loadCorpusSave(archive: string, label: string): GameState {
  const buf = zlib.brotliDecompressSync(fs.readFileSync(path.join(ROOT, "test-fixtures/saves", archive)), {
    params: { [zlib.constants.BROTLI_DECODER_PARAM_LARGE_WINDOW]: 1 },
  });
  for (const line of buf.toString("utf8").split("\n")) {
    if (!line.includes(`"label":"${label}"`)) continue;
    const head = line.slice(0, line.indexOf(',"save":'));
    if (!head.includes(`"label":"${label}"`)) continue;
    const doc = JSON.parse(line.slice(head.length + ',"save":'.length, -1));
    return migrate(decodeSave(doc));
  }
  throw new Error(`${archive}: no save ${label}`);
}

function render(el: React.ReactElement): string {
  return renderToStaticMarkup(el).replace(/<[^>]+>/g, " ");
}

function scanViews(s: GameState, where: string): void {
  for (const t of s.teams) assertClean(`${t.city} ${t.name}`, `${where} team ${t.id}`);
  for (const e of s.log) assertClean(presentNewsText(e.text), `${where} news`);
  for (const t of s.teams) {
    assertClean(divisionRankLabel(s, t.id, s.season) ?? "", `${where} standings ${t.abbr}`);
    assertClean(JSON.stringify(presentFranchiseHistory(s, t.id)), `${where} history ${t.abbr}`);
  }
  assertClean(JSON.stringify(presentLeagueHall(s)), `${where} Hall of Fame`);
  assertClean(JSON.stringify(presentLedger(s, { season: "all", group: "all", by: "all" })), `${where} ledger`);
  assertClean(JSON.stringify(buildBriefing(s)), `${where} hub briefing`);
  const review = presentSeasonReview(s);
  assertClean(JSON.stringify(review), `${where} Season Review`);
  assertClean(render(React.createElement(SeasonReviewSummary, { state: s, view: review })), `${where} Season Review summary`);
  assertClean(render(React.createElement(SeasonReviewPanels, { state: s, view: review })), `${where} Season Review panels`);
  assertClean(JSON.stringify(postseasonView(s)), `${where} postseason view`);
  assertClean(render(React.createElement(PostseasonStatus, { state: s })), `${where} postseason card`);
}

function oldSaves(): void {
  const archive = "playtest-09866cd-2026-12-06.jsonl.br";
  const review = loadCorpusSave(archive, "save-s2-season-review-playtest-cleveland-2027");
  const hadOldNews = review.log.length > 0;
  assert.ok(hadOldNews, "the old save has news");
  scanViews(review, "s2 Season Review (old save)");
  ok("old save at Season Review: news, standings, history, Hall, ledger, awards and postseason card are clean");

  // Play a postseason on this build from an old save at the end of the regular season.
  const s = loadCorpusSave(archive, "save-s3-end-regular-season-playtest-cleveland-2028");
  const seen = new Set<string>();
  for (let i = 0; i < 8 && s.phase !== "offseason-recap"; i++) {
    advance(s);
    if (s.phase === "playoffs" && s.playoffs) seen.add(s.playoffs.round);
    scanViews(s, `2028 ${s.phase} ${s.playoffs?.round ?? ""}`);
  }
  assert.ok(seen.size >= 3, `played through the playoff rounds (${[...seen].join(", ")})`);
  assert.ok(s.log.some((e) => /^Championship: /.test(e.text)), "the title game is logged as the Championship");
  ok(`old save played through the postseason on this build (${[...seen].join(", ")}): every view clean`);
}

teamData();
labels();
sourceScan();
oldSaves();
