/**
 * Free-agent offer guard rails (playtest 3, M3).
 *
 * A 5yr/$28.5M bid on a $795K CB scouted 52–56 (36× asking) was accepted
 * with no warning; a TE of the same name was two rows up. Asserts:
 * - no warning at asking, near asking, at a strong overpay, or at exactly
 *   `OVERBID_MULTIPLE` × asking; a warning just past it;
 * - the warning names the multiple, his ask, the total and the market range
 *   for his position and scouted band, and the confirm label repeats the
 *   multiple;
 * - the threshold sits above anything a CPU club bids;
 * - identity reads position, scouted OVR, age and "FA"; duplicate names in
 *   one list are found and described;
 * - the roster-fill warning fires only when the room left cannot pay the
 *   league minimum for every open spot;
 * - the guard is view only: planning an over-asking offer still works and
 *   leaves the live franchise untouched.
 *
 * Run: npx tsx lib/view/bidCheck.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { askingPrice } from "../core/offseason/contracts";
import { faPool } from "../core/offseason/freeAgency";
import { openFaBidding, runFreeAgencyOpen } from "../core/offseason";
import { visibleOvr } from "../core/scouting";
import { GameState, LEAGUE_MINIMUM, Player, ROSTER_LIMIT } from "../core/types";
import { rosterCount } from "../core/select";
import {
  OVERBID_MULTIPLE, duplicateNameIds, formatMultiple, identityLine, marketRange, nameDisambiguator,
  namesakeNote, overbidWarning, playerIdentity, rosterAfterOffer, rosterFillWarning,
} from "./bidCheck";
import { planFreeAgentOffer } from "./contractProposal";

function ok(label: string) { console.log("ok   ", label); }

function market(seed: number): GameState {
  const st = newGame({ seed });
  runFreeAgencyOpen(st);
  st.phase = "offseason-fa";
  openFaBidding(st);
  return st;
}

const st = market(1344531619);
const pool = faPool(st).filter((p) => !p.retired && !p.prospect && p.teamId === null);
const cheap: Player = pool
  .filter((p) => askingPrice(st, p) === LEAGUE_MINIMUM)
  .sort((a, b) => a.id - b.id)[0];
const star: Player = pool.slice().sort((a, b) => askingPrice(st, b) - askingPrice(st, a) || a.id - b.id)[0];
assert.ok(cheap, "a league-minimum free agent exists");
assert.ok(askingPrice(st, star) > 10_000_000, "a priced free agent exists");

// ---- threshold -------------------------------------------------------------
{
  const ask = askingPrice(st, star);
  for (const m of [0.92, 1, 1.1, 1.5, 2, 2.5, 2.99]) {
    assert.equal(overbidWarning(st, star, 5, Math.round(ask * m)), null, `no warning at ${m}× asking`);
  }
  assert.equal(overbidWarning(st, star, 5, ask * OVERBID_MULTIPLE), null, "no warning at exactly 3× asking");
  assert.ok(overbidWarning(st, star, 5, ask * OVERBID_MULTIPLE + 50_000), "warning just past 3× asking");
  const cheapAsk = askingPrice(st, cheap);
  assert.equal(overbidWarning(st, cheap, 1, cheapAsk), null, "no warning at a minimum player's ask");
  assert.equal(overbidWarning(st, cheap, 1, cheapAsk * 3), null, "no warning at 3× a minimum ask");
  assert.ok(overbidWarning(st, cheap, 1, 2_400_000), "warning at $2.40M for a $795K ask");
  ok("no warning at or near asking; a warning past 3×");
}

// ---- rival bids almost never pass the threshold ------------------------------
{
  // CPU clubs bid on their own read, so a few pass 2× the user's ask; past
  // 3× is rare (see OVERBID_MULTIPLE).
  let n = 0, past = 0;
  for (const b of st.fa?.bids ?? []) {
    if (b.teamId === st.userTeamId) continue;
    const p = st.players.find((x) => x.id === b.playerId)!;
    n++;
    if (overbidWarning(st, p, b.years, b.apy)) past++;
  }
  assert.ok(n > 30, "the market has CPU bids");
  assert.ok(past / n < 0.03, `${past} of ${n} CPU bids would warn (under 3%)`);
  ok(`the threshold sits above ${n - past} of ${n} CPU bids`);
}

// ---- the playtest's 36× bid --------------------------------------------------
{
  const w = overbidWarning(st, cheap, 5, 28_500_000)!;
  assert.ok(w, "36× asking warns");
  assert.equal(formatMultiple(w.multiple), "36×");
  assert.match(w.message, /He is asking \$795K a year/);
  assert.match(w.message, /you are offering \$28\.5M, 36× asking/);
  assert.match(w.message, /\$142\.5M over 5 years/);
  assert.match(w.message, new RegExp(`The market for a ${cheap.pos} scouted ${visibleOvr(st, cheap)} at ${cheap.age}`));
  assert.match(w.message, /\$795K a year/);
  assert.equal(w.confirmLabel, "Yes, pay 36× asking ($28.5M a year)");
  const r = marketRange(st, cheap);
  assert.ok(r.low <= askingPrice(st, cheap) && askingPrice(st, cheap) <= r.high, "the market range brackets his ask");
  assert.ok(w.marketHigh < 28_500_000 / 10, "the market range is nowhere near the bid");

  const s = overbidWarning(st, star, 4, Math.round(askingPrice(st, star) * 4.5))!;
  assert.match(s.confirmLabel, /^Yes, pay 4\.5× asking/);
  assert.match(s.message, /\d\.\d+M|–/, "a priced player names a dollar range");
  assert.equal(formatMultiple(3), "3×");
  ok("the warning names the multiple, his ask, the total and the market range");
}

// ---- identity and namesakes --------------------------------------------------
{
  const id = playerIdentity(st, cheap);
  assert.deepEqual(id, { pos: cheap.pos, age: cheap.age, ovr: visibleOvr(st, cheap), club: "FA" });
  assert.equal(identityLine(st, cheap), `${cheap.pos} · age ${cheap.age} · OVR ${visibleOvr(st, cheap)} · FA`);
  const rostered = st.players.find((p) => p.teamId === st.userTeamId && !p.prospect)!;
  assert.equal(playerIdentity(st, rostered).club, st.teams[st.userTeamId].abbr);

  const copy = structuredClone(st);
  const a = copy.players.find((p) => p.id === star.id)!;
  const b = copy.players.find((p) => p.id === cheap.id)!;
  b.firstName = a.firstName;
  b.lastName = a.lastName;
  const list = faPool(copy);
  const dupes = duplicateNameIds(list);
  assert.ok(dupes.has(a.id) && dupes.has(b.id), "both namesakes are flagged");
  assert.equal(duplicateNameIds([a]).size, 0, "a single name is not a duplicate");
  const note = namesakeNote(copy, b, list)!;
  assert.match(note, new RegExp(`Another free agent is also named ${a.firstName} ${a.lastName}`));
  assert.ok(note.includes(nameDisambiguator(copy, a)), "the note describes the other one");
  assert.ok(note.includes(`This offer is for the ${nameDisambiguator(copy, b)}`), "and says which this is");
  assert.equal(nameDisambiguator(copy, b), `${b.pos} · ${b.age} · ${visibleOvr(copy, b)}`);
  const unique = list.find((p) => !dupes.has(p.id))!;
  assert.equal(namesakeNote(copy, unique, list), null);
  ok("identity, duplicate names and the namesake note");
}

// ---- roster fill -------------------------------------------------------------
{
  const after = rosterAfterOffer(st, cheap.id, true);
  assert.equal(after, rosterCount(st, st.userTeamId) + 1);
  const open = ROSTER_LIMIT - after;
  assert.ok(open > 1, "the fixture has open spots");
  assert.equal(rosterFillWarning(st, after, 500_000_000), null, "plenty of room: no warning");
  assert.equal(rosterFillWarning(st, ROSTER_LIMIT, 0), null, "a full roster: no warning");
  const w = rosterFillWarning(st, ROSTER_LIMIT - 3, 1_000_000);
  if (w) {
    assert.match(w, /3 open roster spots/);
    assert.match(w, /\$795K each/);
    assert.match(w, /You need 53 to start the season/);
  }
  // No draft class left: three spots at the minimum need $2.385M.
  const noDraft = structuredClone(st);
  noDraft.phase = "offseason-final";
  const nd = rosterFillWarning(noDraft, ROSTER_LIMIT - 3, 1_000_000)!;
  assert.ok(nd, "short of three minimum salaries warns");
  assert.match(nd, /Leaves \$1\.00M for 3 open roster spots\. Filling them at the league minimum \(\$795K each\) needs \$2\.38M/);
  assert.equal(rosterFillWarning(noDraft, ROSTER_LIMIT - 3, 3 * LEAGUE_MINIMUM), null, "exactly enough: no warning");
  ok("roster-fill warning only when the room cannot pay the minimum");
}

// ---- view only ---------------------------------------------------------------
{
  const before = JSON.stringify(st);
  const plan = planFreeAgentOffer(st, cheap.id, 5, 28_500_000);
  assert.ok(plan.ok, `an over-asking bid is still allowed: ${plan.message}`);
  overbidWarning(st, cheap, 5, 28_500_000);
  namesakeNote(st, cheap, pool);
  assert.equal(JSON.stringify(st), before, "nothing here writes to the franchise");
  ok("view only: the writer still accepts it, the live franchise is untouched");
}

console.log("\nbidCheck: all passed");
