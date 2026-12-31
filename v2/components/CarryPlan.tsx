"use client";

import { useMemo, useState } from "react";
import type { GameState } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import { visibleOvr } from "@/lib/core/scouting";
import { useGame } from "@/lib/store/game";
import { leadingOfferByAppeal, marketPriority } from "@/lib/core/offseason/freeAgency";
import { carryPlan } from "@/lib/view/carryPlan";
import { formatMoney } from "@/lib/view/format";
import { askingPrice } from "@/lib/core/offseason/contracts";
import { bidGuaranteed } from "@/lib/view/contractProposal";
import { Button } from "./ui";
import { SpendingPreview } from "./CapOutlook";

export function CarryPlan({state, onPlaced}: {state: GameState; onPlaced: () => void}) {
  const rev = useGame(s => s.rev);
  const apply = useGame(s => s.apply);
  const [open,setOpen] = useState(false);
  const [skip,setSkip] = useState<number[]>([]);
  const plan = useMemo(() => open ? carryPlan(state) : null, [open,state]);
  const selected = plan?.offers.filter(o => !skip.includes(o.player.id)) ?? [];
  const total = selected.reduce((sum,o) => sum + o.apy,0);
  const preview = useMemo(() => {
    if (!plan?.state.fa || !skip.length) return plan?.state;
    const fa = plan.state.fa;
    return {...plan.state,fa:{...fa,bids:fa.bids.filter(b => b.teamId !== state.userTeamId || !skip.includes(b.playerId))}};
  },[plan,skip,state.userTeamId]);

  function submit() {
    if (!preview?.fa || !selected.length) return;
    let placed = false;
    apply(s => {
      if (useGame.getState().rev !== rev || !s.fa || s.fa.complete || s.phase !== "offseason-fa")
        return "The market changed. Review the bids again.";
      s.fa.bids = structuredClone(preview.fa!.bids);
      placed = true;
      return "Bids placed. Review or withdraw them before advancing the wave.";
    });
    if (placed) onPlaced();
  }

  return <section id="carry-plan" className="season-plan my-3">
    <div className="plan-head"><div>
      <h2>Put carryover to work</h2>
      <p>{formatMoney(state.teams[state.userTeamId].capCarryover ?? 0)} carried in. Target open starting jobs and upgrades with one-year offers.</p>
    </div>
    <Button size="sm" onClick={() => setOpen(!open)}>{open ? "Close plan" : "Review spending plan"}</Button></div>
    {open && (!plan ? <p>No spare carryover after current bids, draft costs, roster reserves and future commitments.</p>
      : !plan.offers.length ? <p>No affordable starter upgrades this wave. Your bids are unchanged.</p>
      : <div className="space-y-3 mt-3 text-sm">
        <p>Budget {formatMoney(plan.budget)} after reserves, including {formatMoney(plan.cushion)} for in-season moves. Unopposed offers match asking. For contested jobs, the plan adds up to 20% based on need and the number of rivals. Other clubs can counter.</p>
        {plan.offers.map(({player,apy,vacancy,rivals}) => {
          const bid = plan.state.fa!.bids.find(b => b.teamId === state.userTeamId && b.playerId === player.id)!;
          const leading = leadingOfferByAppeal(plan.state,player.id);
          const behind = leading && leading.bid.teamId !== state.userTeamId;
          return <label key={player.id} className="flex flex-wrap items-center gap-2 border-t border-[var(--color-line)] py-2">
          <input type="checkbox" checked={!skip.includes(player.id)} onChange={e => setSkip(e.target.checked ? skip.filter(id => id !== player.id) : [...skip,player.id])}/>
          <span>{player.pos} · {playerName(player)}<small className="block">{visibleOvr(state,player)} OVR · {vacancy ? "Open spot" : "Starter upgrade"}</small>
            <small className="block">{rivals} rival{rivals === 1 ? "" : "s"} · Priority · {marketPriority(state,player)}</small>
            <small className={behind ? "block text-[var(--color-warn)]" : "block"}>{behind
              ? `Trails ${state.teams[leading.bid.teamId].abbr} on current terms`
              : rivals ? "Would lead for now" : "Unopposed"}</small></span>
          <span className="ml-auto tnum"><strong>{formatMoney(apy)}</strong> · asks {formatMoney(askingPrice(state,player))}
            <small className="block">{formatMoney(bidGuaranteed(bid,state))} guaranteed</small></span>
        </label>; })}
        {selected.length > 0 && preview && <SpendingPreview before={state} state={preview}/>}
        <p>These are one-year bids. A trailing bid may leave room unused. Revise pay or offer more years in My bids before advancing the wave. Existing bids stay in place.</p>
        <Button writes disabled={!selected.length} onClick={submit}>Place {selected.length} {selected.length === 1 ? "bid" : "bids"} · {formatMoney(total)}</Button>
      </div>)}
  </section>;
}
