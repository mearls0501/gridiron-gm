import type { GameState } from "@/lib/core/types";
import { extensionResponse, isOfficeExtensionEligible } from "@/lib/core/offseason/contracts";
import { clubPreview, openingLineup } from "@/lib/view/clubPlan";
import { formatMoney } from "@/lib/view/format";
import { presentedOvr } from "@/lib/core/ratings";
import { MatchHelmet, stadium } from "./ClubArt";

export function ClubPreview({ league, id }: { league: GameState; id: number }) {
  const club = league.teams[id];
  const { posture, wins, qb, old, expiring, finalYear, space } = clubPreview(league, id);
  const lineup = openingLineup(league,id);
  const picks = league.players.filter(p => p.teamId === id && !p.yearsPro && p.draftedPick)
    .map(p => p.draftedPick!).sort((a,b) => a-b);
  const labels = { rebuild: "Rebuild", retool: "Retool", contend: "Contend" };
  const qbYears = qb?.contract?.yearsRemaining ?? 0;
  const testing = qb && isOfficeExtensionEligible(league,qb) && extensionResponse(league,id,qb) === "market";
  return <section className="club-preview" aria-live="polite"
    style={{ backgroundImage: `linear-gradient(95deg,#071120 5%,#071120ed 45%,#07112055),${stadium(club)}` }}>
    <div className="preview-helmet" aria-hidden><MatchHelmet club={club}/></div>
    <small>Front office · {labels[posture]} · Owner target {wins} wins</small>
    <h2>{club.city} {club.name}</h2>
    <p>{qb ? `QB · ${qb.firstName} ${qb.lastName} · ${presentedOvr(qb.pos,qb.ovr)} OVR · Age ${qb.age} · ${qbYears} yr left` : "No starting quarterback"}</p>
    <div className="preview-facts">
      <span><b>{formatMoney(space)}</b> Cap room</span>
      <span><b>{finalYear}</b> Expiring · {expiring} starters</span>
      <span><b>{old}</b> Starters 30+</span>
    </div>
    <small>Starter counts include K and P. Ratings below cover offense and defense.</small>
    <p><b>Starting 22 · #{lineup.rank} of {league.teams.length}</b> · {lineup.average.toFixed(1)} average OVR · {lineup.rookies} {lineup.rookies === 1 ? "rookie" : "rookies"}</p>
    {league.economyVersion === 2 && <p>Rookie class · {picks.length
      ? picks.map(n => "#" + n).join(", ")
      : "No drafted rookies on the roster"}</p>}
    <p>Position groups vs. league average · {[lineup.strongest,lineup.weakest].map(({pos,delta}) =>
      `${pos} ${delta > 0 ? "+" : ""}${delta.toFixed(1)}`).join(" · ")} OVR</p>
    <p>{!qb ? "Find a starting quarterback."
      : testing ? "Your quarterback plans to test free agency. Check tag eligibility this offseason and scout a replacement."
      : qbYears <= 1 ? "Decide on your quarterback before his contract expires."
      : space < 0 ? "Clear cap room before the opener."
      : lineup.weakest.delta <= -5 ? `Check the ${lineup.weakest.pos} depth chart and compare available starters before committing cap room.`
      : posture === "contend" ? "Protect the starting lineup and find low-cost depth."
      : posture === "rebuild" ? "Keep young starters and build through the draft."
      : "Prioritize extensions and replace aging starters."}</p>
  </section>;
}
