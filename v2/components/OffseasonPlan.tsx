import Link from "next/link";
import { fifthYearOptionPlayers, tagExtensionPlayers } from "@/lib/core/offseason/contracts";
import { preseasonWeeksLeft } from "@/lib/core/preseason";
import type { GameState } from "@/lib/core/types";
import { offseasonPlan } from "@/lib/view/clubPlan";
import { formatMoney } from "@/lib/view/format";
import { ContractProposalButton } from "./ContractProposalButton";
import { PlayerIdentity } from "./TeamScreen";

export function OffseasonPlan({ state, compact = false }: { state: GameState; compact?: boolean }) {
  const tag = state.phase === "offseason-tag";
  const market = state.phase === "offseason-fa";
  const draft = state.phase === "offseason-draft";
  if (state.phase === "offseason-final" && compact && preseasonWeeksLeft(state) > 0)
    return <div className="advance-risk">This plays one exhibition. Injuries carry over. {fifthYearOptionPlayers(state,state.userTeamId).length > 0 && "Unresolved spring options lapse. "}{tagExtensionPlayers(state,state.userTeamId).length > 0 && "Unextended tags keep their one-year tenders. "} <Link href="/#preseason">Review starter workloads →</Link></div>;
  if (state.phase === "offseason-recap" && compact) return <div className="advance-risk">Next up are tags and extensions. {Object.values(state.teams[state.userTeamId].coaches ?? {}).some(c => c?.yearsRemaining === 1) && <Link href="/staff">Renew final-year coaches before continuing →</Link>} <Link href="/draft">Interview prospects through the tag window →</Link></div>;
  if (!tag && !market && !draft && state.phase !== "offseason-final") return null;
  const { atRisk, recommendations, budget, walk, gaps, rookie, room, bids, bidCost } = offseasonPlan(state);
  const needs = gaps.map(g => g.pos + " × " + g.need).join(" · ");
  const destination = tag ? "/#retain" : market ? "/free-agency#market" : draft ? "/draft" : "/roster";
  const copy = tag ? `${walk.length} unsigned players will enter free agency, including ${atRisk.length} listed starters.`
    : market && state.fa?.complete ? "Bidding is closed. Sign remaining players directly or finish scouting before the draft."
    : market ? `${bids.length} open bids. Continuing settles bids and closes remaining combine and pro day work. Private visits stay open through the draft.`
    : draft && state.draft?.complete ? "Entering camp ends priority signings. The league can sign the remaining undrafted players."
    : draft && !rookie.picks ? "Continuing ends workouts and skips priority signings. Sim in the draft room to stop after the last pick."
    : draft ? `Your staff will make your ${rookie.picks} remaining picks. This also skips priority signings. Sim in the draft room to stop after the last pick.`
    : preseasonWeeksLeft(state) === 0 ? "Start the Season previews any cuts or signings needed for 53. Review the plan before it takes effect."
    : preseasonWeeksLeft(state) === 3 ? "Decide spring options and July tag extensions before the first exhibition."
    : "Check injuries and specialist coverage before the next game.";
  if (compact) return <div className="advance-risk" role="status">
    {copy} {atRisk.length > 0 && atRisk.slice(0,3).map(r => r.player.lastName).join(", ") + (atRisk.length > 3 ? " and others." : ".")}
    {gaps.length > 0 && <div>Short of opening-day minimums · {needs}</div>}
    {market && <Link href="/draft">Check scouting events → </Link>}
    <Link href={destination}>Review before advancing →</Link>
  </div>;
  return <section className="season-plan" id="retain">
    <div className="plan-head"><div><h2>{tag ? "Keep your starters" : market ? "Build the roster" : draft ? "Draft priorities" : "Camp decisions"}</h2>
      <p>{copy}</p>
      {market && state.settings?.difficulty && <p>Rookie costs include provisional compensatory picks. Signings and trades can change the estimate.</p>}</div><Link href={tag ? "#re-sign" : destination}>{tag ? "All expiring deals" : market ? "Find free agents" : draft ? "Open draft room" : "Review roster"} →</Link></div>
    <div className="plan-metrics">
      <div><small>Cap room</small><b>{formatMoney(rookie.room)}</b></div>
      {rookie.picks > 0 && <div><small>Rookie estimate · {rookie.picks} picks</small><b>{formatMoney(rookie.bill)}</b></div>}
      {market && !state.fa?.complete && <div><small>If all bids win</small><b>{formatMoney(bidCost)}</b></div>}
      <div><small>Projected room</small><b className={room < 0 ? "text-[var(--color-bad)]" : ""}>{formatMoney(room)}</b></div>
    </div>
    <p><strong>{tag ? "After unsigned players leave" : "Opening-day depth"}</strong> · {needs || "All position minimums covered"}{gaps.length > 0 && " needed before pending additions"}</p>
    {room < 0 && <Link href="/finances#contracts">Review contracts to clear {formatMoney(-room)} →</Link>}
    {tag && atRisk.length > 0 && <details>
      <summary>Review {atRisk.length} departing starters individually</summary>
      <p>Suggested offers cover position shortages in rating order. If you accept all {recommendations.filter(r => r.recommend).length} suggested club offers, you’ll have about {formatMoney(budget)} after rookies, before filling other vacancies.</p>
      {recommendations.map(({player:p,offerable,hit,recommend}) => <div key={p.id} className="retain-row">
        <PlayerIdentity player={p}><small>{p.pos} · Age {p.age}</small></PlayerIdentity>
        <span>{recommend ? "Suggested" : "Optional"} · {formatMoney(hit)} year one</span>
        <ContractProposalButton kind="offer" playerId={p.id} label="Review offer" disabled={!offerable}/>
      </div>)}
    </details>}
    {market && bids.length > 0 && <details><summary>Review outstanding bids</summary>
      {bids.map(b => { const p = state.players.find(p => p.id === b.playerId); return p && <div className="retain-row" key={p.id}>
        <PlayerIdentity player={p}/><span>{b.years} yr · {formatMoney(b.apy)} / yr</span></div>; })}
    </details>}
  </section>;
}
