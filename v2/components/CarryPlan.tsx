"use client";

import { useMemo, useState } from "react";
import type { GameState } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import { visibleOvr } from "@/lib/core/scouting";
import { useGame } from "@/lib/store/game";
import { marketPriority, previewUserBid } from "@/lib/core/offseason/freeAgency";
import { compareTerms, lowRoomWarning, plannedBids, roomReport, termGuidance, termQuote } from "@/lib/view/marketReview";
import { BidTerms } from "./BidTerms";
import { bidStanding, carryPlan, surplusStreak, trailing } from "@/lib/view/carryPlan";
import { formatMoney } from "@/lib/view/format";
import { askingPrice } from "@/lib/core/offseason/contracts";
import { bidGuaranteed } from "@/lib/view/contractProposal";
import { Button } from "./ui";
import { capOutlook } from "@/lib/view/capOutlook";
import { spendingPace } from "@/lib/view/rosterHorizon";
import { SpendingPreview } from "./CapOutlook";

export function CarryPlan({state, onPlaced}: {state: GameState; onPlaced: () => void}) {
  const rev = useGame(s => s.rev);
  const apply = useGame(s => s.apply);
  const [open,setOpen] = useState(false);
  const [skip,setSkip] = useState<number[]>([]);
  const [swaps,setSwaps] = useState<number[]>([]);
  const [short,setShort] = useState(false);
  const [carryOnly,setCarryOnly] = useState(false);
  const [competitive,setCompetitive] = useState(true);
  const [lengths,setLengths] = useState<Record<number,number>>({});
  function reset() { setLengths({}); setSwaps([]); setSkip([]); }
  const terms = short ? "oneYear" : "flexible";
  const full = useMemo(() => open ? carryPlan(state,terms,"available",competitive) : null, [open,state,terms,competitive]);
  const plan = useMemo(() => full && carryOnly ? carryPlan(state,terms,"carry",competitive) : full,
    [full,state,terms,carryOnly,competitive]);
  const choices = useMemo(() => plan?.offers.map(o => {
    const pick = swaps.includes(o.player.id) && o.alternative ? o.alternative : o;
    const years = lengths[pick.player.id];
    if (!years) return pick;
    const {hit} = termQuote(state,pick.player,years,pick.apy);
    return {...pick,years,hit};
  }) ?? [],[plan,swaps,lengths,state]);
  const selected = useMemo(() => choices.filter((_,i) => !skip.includes(plan!.offers[i].player.id)),[choices,plan,skip]);
  const total = selected.reduce((sum,o) => sum + o.hit,0);
  const preview = useMemo(() => plan && plannedBids(state,selected,plan.budget,plan.cushion),[state,selected,plan]);
  const warning = useMemo(() => preview && selected.length ? lowRoomWarning(preview) : null,[preview,selected.length]);
  const behind = selected.filter(o=>trailing(bidStanding(state,o.player,o.years,o.apy)));

  const guidance = useMemo(() => {
    const hints = new Map<number, NonNullable<ReturnType<typeof termGuidance>>>();
    if (plan && preview) for (const o of selected) {
      const hint = termGuidance(state,o,selected,plan.budget,plan.cushion);
      if (hint) hints.set(o.player.id,hint);
    }
    return hints;
  }, [plan,preview,selected,state]);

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
      <h2>Free agency spending plan</h2>
      <p>{formatMoney(state.teams[state.userTeamId].capCarryover ?? 0)} carried in. Review starter upgrades, contract lengths and fallback options.</p>
    </div>
    <Button size="sm" onClick={() => setOpen(!open)}>{open ? "Close plan" : "Review spending plan"}</Button></div>
    {open && <RoomBreakdown state={state}/>}
    {open && <SurplusReview state={preview || state} checked={!!preview && selected.length>0}/>}
    {open && full && <div className="my-3 space-y-2 text-sm">
      <p>Available after reserves <strong>{formatMoney(full.available)}</strong> · Carryover only <strong>{formatMoney(full.carryBudget)}</strong></p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={short} onChange={e => {setShort(e.target.checked); reset();}}/> One-year offers only</label>
      {!carryOnly && <label className="flex items-center gap-2"><input type="checkbox" checked={competitive} onChange={e=>{setCompetitive(e.target.checked); reset();}}/> Favor competitive bids for comparable starters</label>}
      {!carryOnly && competitive && <p className="text-xs text-[var(--color-muted)]">For the same starting job, favor a current leader within 3 scouted points at equal or lower annual pay. Your QB target stays first.</p>}
      <Button size="sm" variant="ghost" onClick={() => {setCarryOnly(!carryOnly); reset();}}>
        {carryOnly ? "Use available room" : "Limit to carryover"}
      </Button>
      <p>{carryOnly ? "Carryover only" : "Available room"} · Draft costs, open roster spots and {formatMoney(full.cushion)} for in-season moves are reserved. Pending bids count against both budgets.</p>
    </div>}
    {open && (!plan ? <p>{full ? "No carryover left for new bids. Compare available room above." : "No room after current bids, draft costs, roster reserves and future commitments."}</p>
      : !plan.offers.length ? <p>No affordable starter upgrades this wave. Your bids are unchanged.</p>
      : <div className="space-y-3 mt-3 text-sm">
        {plan.wide && <p className="text-sm" data-expanded-market>
          Starter upgrades come first. {plan.offers.some(o=>o.rotation) && "Extra room supports one-year rotation help at asking price."}
          {short && plan.persistent && " One-year contracts expire next offseason. You can extend individual bids."}
        </p>}
        <p>Budget {formatMoney(plan.budget)} · {formatMoney(plan.budget-total)} left after checked bids. Unopposed offers match asking. For contested jobs, the plan adds up to 20% based on need and the number of rivals. Other clubs can counter.</p>
        {behind.length>0 && <p role="status" className="text-[var(--color-warn)]" data-trailing>
          {behind.length} of {selected.length} checked offers currently trail · {formatMoney(behind.reduce((sum,o)=>sum+o.hit,0))} in first-year charges. Compare terms or review alternatives before submitting.
        </p>}
        {!short && <p>Longer offers must fit future base room. Compare guaranteed pay before choosing a term.</p>}
        {plan.offers.map((primary,i) => {
          const {player,apy,vacancy,rivals,years,hit,slot,incumbent,rotation} = choices[i];
          const pos = player.pos;
          const key = primary.player.id;
          const choose = (n:number) => setLengths({...lengths,[player.id]:n});
          const hint = guidance.get(player.id);
          const other = swaps.includes(key) ? primary : primary.alternative;
          const bid = previewUserBid(state,player,years,apy);

          return <div key={key} className="border-t border-[var(--color-line)] pt-3 space-y-2">
          {player.id === plan.priorityId && <p className="font-semibold">QB priority · {plan.starter ? `Best roster QB ${Math.round(plan.starter)} OVR` : "Vacant starting job"}</p>}
          {primary.missed && <p className="text-xs text-[var(--color-muted)]">After missing {primary.missed} · {pos} fallback</p>}
          <label className="flex flex-wrap items-center gap-2">
          <input type="checkbox" checked={!skip.includes(key)} onChange={e => setSkip(e.target.checked ? skip.filter(p => p !== key) : [...skip,key])}/>
          <span>{player.pos} · {playerName(player)}<small className="block">{visibleOvr(state,player)} OVR · {pos}{slot} · {rotation ? "One-year rotation help" : vacancy || !incumbent ? "Open starting job" : `Upgrade over ${playerName(incumbent)} (${visibleOvr(state,incumbent)} OVR)`}</small>
            <small className="block">{rivals} rival{rivals === 1 ? "" : "s"} · Priority · {marketPriority(state,player)}</small>
          </span>
          <span className="ml-auto tnum"><strong>{years} yr × {formatMoney(apy)}</strong> · asks {formatMoney(askingPrice(state,player))}/yr
            <small className="block">{formatMoney(hit)} this year · {formatMoney(bid.totalValue)} total</small>
            <small className="block">{formatMoney(bidGuaranteed(bid,state))} guaranteed</small></span>
          </label>
          {primary.preferredOver && !swaps.includes(key) && <p className="text-xs">Preferred over {playerName(primary.preferredOver)} ({visibleOvr(state,primary.preferredOver)} OVR) for a stronger bid at this job.</p>}
          {hint && <div data-term-hint className="rounded-lg bg-[var(--color-accent-dim)] p-3 text-xs leading-relaxed tnum">
            <strong>{hint.years} years would take the current lead</strong> at the same annual pay.
            {" "}{formatMoney(Math.abs(hint.extra))} {hint.extra<0 ? "less" : "more"} guaranteed · {formatMoney(hint.room)} in {hint.season} base room if all checked and pending bids win.
            {" "}Rivals can counter.
            <div className="mt-2"><Button size="sm" onClick={()=>choose(hint.years)}>Use {hint.years} years for this bid</Button></div>
          </div>}
          {short && years>1 && <div className="flex flex-wrap items-center gap-2 text-xs">
            <strong>{years}-year override · Other bids default to 1 year</strong>
            <Button size="sm" variant="ghost" onClick={()=>choose(1)}>Revert to 1 year</Button>
          </div>}
          <BidTerms key={player.id} state={state} player={player} years={years} apy={apy} choose={choose}
            note={short ? "A longer term overrides one-year mode for this bid only." : undefined}
            quotes={()=>compareTerms(state,choices[i],selected,plan.budget,plan.cushion)}/>
          {other && <Button size="sm" variant="ghost" onClick={() => setSwaps(swaps.includes(key)
            ? swaps.filter(p=>p!==key) : [...swaps,key])}>
            <span className="whitespace-normal">{swaps.includes(key) ? "Restore" : "Swap to"} {playerName(other.player)} · {visibleOvr(state,other.player)} OVR · {lengths[other.player.id] ?? other.years} yr × {formatMoney(other.apy)} · {bidStanding(state,other.player,lengths[other.player.id] ?? other.years,other.apy)}</span>
          </Button>}
          </div>; })}
        {selected.length > 0 && preview && <SpendingPreview before={state} state={preview}/>}
        {warning && <p data-low-room-warning role="status" className="text-[var(--color-warn)] tnum">
          <strong>Low room · {warning.room.toLocaleString("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0})} left
          {" "}({warning.pct >= 4.995 ? "<5" : warning.pct.toFixed(2)}% of base cap)</strong> if all bids win and open spots cost the minimum. Uncheck a bid or review shorter terms before submitting.
        </p>}
        <p>Only checked players get bids. If a rival wins, reopen the plan next wave for replacements. Existing bids stay in place.</p>
        {!preview && <p role="alert">These offers exceed plan limits. Shorten a deal or uncheck a player.</p>}
        <Button writes disabled={!selected.length || !preview} onClick={submit}>Place {selected.length} {selected.length === 1 ? "bid" : "bids"} · {formatMoney(total)} this year</Button>
      </div>)}
  </section>;
}


export function RoomBreakdown({state}:{state:GameState}) {
  const report = useMemo(()=>roomReport(state),[state]);
  return <div data-room-report className="my-3 text-sm p-3 space-y-2 rounded-lg border border-[var(--color-line)]">
      <h3 className="font-semibold">Where your cap room comes from</h3>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tnum">
        <span>Base after bids<b className="block">{formatMoney(report.base)}</b></span>
        <span>Carryover<b className="block">{formatMoney(report.bank)}</b></span>
        <span>Pending bids<b className="block">{formatMoney(report.pending)}</b></span>
        <span>Room after bids<b className="block">{formatMoney(report.afterBids)}</b></span>
      </div>
      {report.credit>0 && <p>Room includes {formatMoney(report.credit)} in cap assistance. The planner reserves roster costs without relying on that credit.</p>}
      <p className="text-xs text-[var(--color-muted)]">Base room already deducts pending bids. Carryover is a one-time balance. These figures precede draft and roster reserves.</p>
      <p>{report.won} signed · {report.missed} missed{report.missed>0 && <> ({report.positions.join(", ")}). Lost offers no longer hold cap room</>}.</p>
      <p>{report.eligible ? `${report.eligible} of ${report.pool} free agents fit a starting job before the budget check.` :
        "No remaining starter fits the age, scouting and depth requirements. Keeping room protects future flexibility."}</p>
    </div>;
}

function SurplusReview({state,checked}:{state:GameState;checked:boolean}) {
  const streak = surplusStreak(state);
  if (streak < 2) return null;
  const outlook = capOutlook(state);
  const {base,draw} = spendingPace(outlook);
  return <div data-surplus-review className="rounded-lg border border-[var(--color-line)] p-3 text-sm space-y-1">
    <strong>{draw>0 ? "Drawing down carryover" : base>0 ? "Base room remaining" : "Base cap committed"}</strong>
    <p>Closing room exceeded 20% of the base cap for {streak} straight seasons, including prior carryover.</p>
    <p>{draw>0 ? `This plan uses ${formatMoney(draw)} of your carryover. Review future commitments before spending more.`
      : base>0 ? `${formatMoney(base)} remains from this year’s cap alone. Review open jobs before committing it.`
      : "There is no unused base room in this plan."}</p>
    <p className="text-xs text-[var(--color-muted)]">Assumes {checked ? "checked and pending" : "pending"} bids win and remaining spots cost the minimum. Draft premiums and the in-season reserve still reduce spending power.</p>
  </div>;
}
