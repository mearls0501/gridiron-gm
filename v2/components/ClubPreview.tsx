import type { GameState } from "@/lib/core/types";
import { extensionResponse, isOfficeExtensionEligible } from "@/lib/core/offseason/contracts";
import { clubPreview } from "@/lib/view/clubPlan";
import { formatMoney } from "@/lib/view/format";
import { presentedOvr } from "@/lib/core/ratings";
import { MatchHelmet, stadium } from "./ClubArt";

export function ClubPreview({ league, id }: { league: GameState; id: number }) {
  const club = league.teams[id];
  const { posture, wins, qb, old, expiring, finalYear, space } = clubPreview(league, id);
  const labels = { rebuild: "Rebuild", retool: "Retool", contend: "Contend" };
  const qbYears = qb?.contract?.yearsRemaining ?? 0;
  const testing = qb && isOfficeExtensionEligible(league,qb) && extensionResponse(league,id,qb) === "market";
  return <section className="club-preview" aria-live="polite"
    style={{ backgroundImage: `linear-gradient(95deg,#071120 5%,#071120ed 45%,#07112055),${stadium(club)}` }}>
    <div className="preview-helmet" aria-hidden><MatchHelmet club={club}/></div>
    <small>{labels[posture]} · Owner target {wins} wins</small>
    <h2>{club.city} {club.name}</h2>
    <p>{qb ? `QB · ${qb.firstName} ${qb.lastName} · ${presentedOvr(qb.pos,qb.ovr)} OVR · Age ${qb.age} · ${qbYears} yr left` : "No starting quarterback"}</p>
    <div className="preview-facts">
      <span><b>{formatMoney(space)}</b> Cap room</span>
      <span><b>{finalYear}</b> Expiring · {expiring} starters</span>
      <span><b>{old}</b> Starters 30+</span>
    </div>
    <p>{!qb ? "Find a starting quarterback."
      : testing ? "Your quarterback plans to test free agency. Check tag eligibility this offseason and scout a replacement."
      : qbYears <= 1 ? "Decide on your quarterback before his contract expires."
      : space < 0 ? "Clear cap room before the opener."
      : posture === "contend" ? "Protect the starting lineup and find low-cost depth."
      : posture === "rebuild" ? "Keep young starters and build through the draft."
      : "Prioritize extensions and replace aging starters."}</p>
  </section>;
}
