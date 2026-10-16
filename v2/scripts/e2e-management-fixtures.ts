import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { newGame } from "../lib/core/newGame";
import { makeContract } from "../lib/core/generate";
import { cutPlayer } from "../lib/core/offseason/contracts";
import { Rng } from "../lib/core/rng";
import { encodeSave } from "../lib/store/codec";
import { LEAGUE_MINIMUM } from "../lib/core/types";
import { submitWaiverClaim } from "../lib/core/waivers";

const dir = process.argv[2];
const coaching = newGame({ seed: 161026, name: "Management coaching regression" });
delete coaching.teams[coaching.userTeamId].coaches!.oc;
coaching.coachMarket = coaching.coachMarket!.filter((c) => c.role !== "oc");
writeFileSync(join(dir, "coaching.json"), JSON.stringify(encodeSave(coaching)));

const waivers = newGame({ seed: 161026, name: "Management waiver regression" });
const user = waivers.players.filter((p) => p.teamId === waivers.userTeamId && p.pos === "WR");
user.slice(0, 2).forEach((p) => { p.status = "ir"; p.injuryWeeks = 6; });
const incoming = waivers.players.filter((p) => p.teamId === 1 && p.pos === "WR").slice(0, 2);
for (const p of incoming) {
  p.ovr = p.pot = p.ceiling = 20;
  p.age = 29;
  p.draftedRound = null;
  p.contract = makeContract(new Rng(p.id), LEAGUE_MINIMUM, 1, waivers.season, 0);
  cutPlayer(waivers, p.id);
  submitWaiverClaim(waivers, p.id);
}
writeFileSync(join(dir, "waivers.json"), JSON.stringify(encodeSave(waivers)));

const roster = newGame({ seed: 161026, name: "Management roster regression" });
const team = roster.teams[roster.userTeamId];
team.depthChartManual = true;
const guard = roster.players.find((p) => p.teamId === roster.userTeamId && p.pos === "OG")!;
team.depthChart.OG = team.depthChart.OG.filter((id) => id !== guard.id).concat(guard.id);
const recovered = roster.players.find((p) => p.teamId === null && !p.retired && !p.prospect)!;
recovered.teamId = roster.userTeamId;
recovered.status = "ir";
recovered.irSeason = roster.season - 1;
recovered.irGames = 0;
recovered.injuryWeeks = 0;
recovered.contract = makeContract(new Rng(recovered.id), LEAGUE_MINIMUM, 1, roster.season, 0);
writeFileSync(join(dir, "roster.json"), JSON.stringify(encodeSave(roster)));
writeFileSync(join(dir, "ids.json"), JSON.stringify({ guard: guard.id, recovered: recovered.id }));
