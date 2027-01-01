"use client";

import { useState } from "react";
import type { GameState, Player } from "@/lib/core/types";
import { playerName } from "@/lib/core/ratings";
import { bidStanding, trailing } from "@/lib/view/carryPlan";
import { manualTerms } from "@/lib/view/marketReview";
import { formatMoney } from "@/lib/view/format";

type Props = {
  state: GameState;
  player: Player;
  years: number;
  apy: number;
  quotes?: () => ReturnType<typeof manualTerms>;
  locked?: boolean;
  choose: (years: number) => void;
};

export function BidTerms({state,player,years,apy,quotes,locked,choose}:Props) {
  const [open,setOpen] = useState(false);
  const standing = bidStanding(state,player,years,apy);
  const name = playerName(player);
  return <div className="space-y-2 text-sm" data-bid-terms>
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <strong className={trailing(standing) ? "text-[var(--color-warn)]" : ""}>{standing} · Before counters</strong>
      <button type="button" className="text-xs underline underline-offset-4 py-2 cursor-pointer text-[var(--color-accent)]"
        aria-expanded={open} aria-label={`${open ? "Hide" : "Compare"} terms for ${name}`} onClick={()=>setOpen(!open)}>
        {open ? "Hide terms" : "Compare 1–3 years"}
      </button>
    </div>
    {open && <div className="space-y-2" data-term-options>
      <p className="text-xs text-[var(--color-muted)]">Same annual pay of {formatMoney(apy)}. Longer deals can improve security and increase exit costs. Other clubs can counter.</p>
      {locked && <p className="text-xs">Turn off One-year offers only to select a longer deal.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {(quotes ? quotes() : manualTerms(state,player,apy)).map(q=>
          <button key={q.years} type="button" onClick={()=>choose(q.years)}
            aria-pressed={years===q.years} disabled={!!q.reason || (locked && q.years>1)}
            className={`text-left p-3 rounded-lg border text-xs tnum leading-relaxed enabled:cursor-pointer disabled:opacity-60 ${years===q.years ? "border-[var(--color-accent)] bg-[var(--color-accent-dim)]" : "border-[var(--color-line)]"}`}>
            <b>{q.years} {q.years===1?"year":"years"} · {q.standing}</b>
            <span className="block">{formatMoney(q.hit)} first-year cap</span>
            <span className="block">{formatMoney(q.guaranteed)} guaranteed</span>
            <span className="block">{formatMoney(q.total)} total</span>
            {q.reason && <span className="block text-[var(--color-warn)]">{q.reason}</span>}
          </button>)}
      </div>
    </div>}
  </div>;
}
