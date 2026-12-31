"use client";

import { useMemo, useState } from "react";
import type { GameState, Position } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import { visibleOvr } from "@/lib/core/scouting";
import { useGame } from "@/lib/store/game";
import { leadingOfferByAppeal, marketPriority, previewUserBid } from "@/lib/core/offseason/freeAgency";
import { carryPlan, previewCarryBids } from "@/lib/view/carryPlan";
import { formatMoney } from "@/lib/view/format";
import { askingPrice } from "@/lib/core/offseason/contracts";
import { bidGuaranteed } from "@/lib/view/contractProposal";
import { Button } from "./ui";
import { SpendingPreview } from "./CapOutlook";

export function CarryPlan({state, onPlaced}: {state: GameState; onPlaced: () => void}) {
  const rev = useGame(s => s.rev);
  const apply = useGame(s => s.apply);
  const [open,setOpen] = useState(false);
  const [skip,setSkip] = useState<Position[]>([]);
  const [swaps,setSwaps] = useState<Position[]>([]);
  const [short,setShort] = useState(false);
  const plan = useMemo(() => open ? carryPlan(state,short ? "oneYear" : "flexible") : null, [open,state,short]);
  const choices = useMemo(() => plan?.offers.map(o =>
    swaps.includes(o.player.pos) && o.alternative ? o.alternative : o) ?? [],[plan,swaps]);
  const selected = useMemo(() => choices.filter(o => !skip.includes(o.player.pos)),[choices,skip]);
  const total = selected.reduce((sum,o) => sum + o.hit,0);
  const preview = useMemo(() => previewCarryBids(state,selected),[state,selected]);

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
      <p>{formatMoney(state.teams[state.userTeamId].capCarryover ?? 0)} carried in. Review starter upgrades, contract lengths and fallback options.</p>
    </div>
    <Button size="sm" onClick={() => setOpen(!open)}>{open ? "Close plan" : "Review spending plan"}</Button></div>
    {open && (!plan ? <p>No spare carryover after current bids, draft costs, roster reserves and future commitments.</p>
      : !plan.offers.length ? <p>No affordable starter upgrades this wave. Your bids are unchanged.</p>
      : <div className="space-y-3 mt-3 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={short} onChange={e => {setShort(e.target.checked); setSwaps([]);}}/> One-year offers only</label>
        <p>Budget {formatMoney(plan.budget)} after reserves, including {formatMoney(plan.cushion)} for in-season moves. Unopposed offers match asking. For contested jobs, the plan adds up to 20% based on need and the number of rivals. Other clubs can counter.</p>
        {!short && <p>Two- and three-year offers are for younger starters when future base room covers their pay. Extra guaranteed money can help win a contested bid.</p>}
        {plan.offers.map((primary,i) => {
          const {player,apy,vacancy,rivals,years,hit} = choices[i];
          const pos = player.pos;
          const other = swaps.includes(pos) ? primary : primary.alternative;
          const bid = previewUserBid(state,player,years,apy);
          const board = previewCarryBids(state,[choices[i]]);
          const leading = board && leadingOfferByAppeal(board,player.id);
          const behind = leading && leading.bid.teamId !== state.userTeamId;
          return <div key={pos} className="border-t border-[var(--color-line)] pt-3 space-y-2">
          {primary.missed && <p className="text-xs text-[var(--color-muted)]">After missing {primary.missed} · {pos} fallback</p>}
          <label className="flex flex-wrap items-center gap-2">
          <input type="checkbox" checked={!skip.includes(pos)} onChange={e => setSkip(e.target.checked ? skip.filter(p => p !== pos) : [...skip,pos])}/>
          <span>{player.pos} · {playerName(player)}<small className="block">{visibleOvr(state,player)} OVR · {vacancy ? "Open spot" : "Starter upgrade"}</small>
            <small className="block">{rivals} rival{rivals === 1 ? "" : "s"} · Priority · {marketPriority(state,player)}</small>
            <small className={behind ? "block text-[var(--color-warn)]" : "block"}>{behind
              ? `Trails ${state.teams[leading.bid.teamId].abbr} on current terms`
              : rivals ? "Would lead for now" : "Unopposed"}</small></span>
          <span className="ml-auto tnum"><strong>{years} yr × {formatMoney(apy)}</strong> · asks {formatMoney(askingPrice(state,player))}/yr
            <small className="block">{formatMoney(hit)} this year · {formatMoney(bid.totalValue)} total</small>
            <small className="block">{formatMoney(bidGuaranteed(bid,state))} guaranteed</small></span>
          </label>
          {other && <Button size="sm" variant="ghost" onClick={() => setSwaps(swaps.includes(pos)
            ? swaps.filter(p=>p!==pos) : [...swaps,pos])}>
            <span className="whitespace-normal">{swaps.includes(pos) ? "Restore" : "Swap to"} {playerName(other.player)} · {visibleOvr(state,other.player)} OVR · {other.years} yr × {formatMoney(other.apy)}</span>
          </Button>}
          </div>; })}
        {selected.length > 0 && preview && <SpendingPreview before={state} state={preview}/>}
        <p>Only checked players get bids. If a rival wins, reopen the plan next wave for replacements. Existing bids stay in place.</p>
        {!preview && <p role="alert">These offers no longer fit. Review your bids again.</p>}
        <Button writes disabled={!selected.length || !preview} onClick={submit}>Place {selected.length} {selected.length === 1 ? "bid" : "bids"} · {formatMoney(total)} this year</Button>
      </div>)}
  </section>;
}
