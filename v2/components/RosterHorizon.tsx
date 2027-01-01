import Link from "next/link";
import { playerName } from "@/lib/core/ratings";
import { STARTERS } from "@/lib/core/types";
import type { capOutlook } from "@/lib/view/capOutlook";
import { formatMoney as money } from "@/lib/view/format";
import { retentionTest } from "@/lib/view/rosterHorizon";

type Outlook = ReturnType<typeof capOutlook>;

export function RosterHorizon({outlook,before}: {outlook:Outlook;before?:Outlook}) {
  const rows = retentionTest(outlook);
  const original = before && retentionTest(before);
  const tight = rows.find(r=>r.left<0);
  return <div className="space-y-2 text-sm my-3">
    <details data-retention className="rounded-lg border border-[var(--color-line)] p-3">
      <summary className="cursor-pointer font-semibold">Three-year starter cost test</summary>
      <p className="my-2 text-xs text-[var(--color-muted)]">Assume each current starter gets market pay when his contract ends and keeps that annual salary through {rows[2].season}. Each salary replaces a minimum roster hold where possible. Carryover can only be spent once. Pending bids all win. Future draft classes and new hires are excluded.</p>
      {rows.map((r,i)=><div key={r.season} className="border-t border-[var(--color-line)] py-2 tnum">
        <div className="flex flex-wrap justify-between gap-1">
          <strong>{r.season} room after retention</strong>
          <b className={r.left<0?"text-[var(--color-bad)]":""}>{original && <>{money(original[i].left)} → </>}{money(r.left)}</b>
        </div>
        <p className="text-xs">{money(r.premium)} above minimum fill · {money(r.base)} left before carryover and assistance</p>
        {r.excess>0 && <p>Would require {r.excess} additional roster cuts. No cut savings assumed.</p>}
      </div>)}
      {original && <p className="text-xs">Before → after this proposal. Current depth chart starters only. New bids expire as offered.</p>}
    </details>
    {tight && <p role="status" className="text-[var(--color-warn)]">Keeping all current starters at market pay would leave a {money(-tight.left)} gap in {tight.season}. Review lower-cost successors.</p>}
    <details data-coverage className="rounded-lg border border-[var(--color-line)] p-3">
      <summary className="cursor-pointer font-semibold">Two-year roster planner</summary>
      <p className="my-2 text-xs text-[var(--color-muted)]">Open jobs compare signed active players with starting slots, including backups and winning all pending bids. Check player quality before relying on a backup. Listed starters expire entering that season. Estimates show annual market pay.</p>
      {outlook.projections.slice(0,2).map(r=><div key={r.season} className="mt-3">
        <h4 className="font-semibold">{r.season} · {r.positions.reduce((n,p)=>n+p.open,0)} open jobs · {r.starters.length} expiring starters</h4>
        {r.positions.filter(p=>p.open || p.expiring.length).map(p=><div key={p.pos} className="border-t border-[var(--color-line)] py-2 text-xs">
          <div className="flex justify-between gap-1"><b>{p.pos} · {p.signed} signed for {STARTERS[p.pos]} starting {STARTERS[p.pos]===1?"job":"jobs"}</b>
            <span className={p.open?"text-[var(--color-warn)]":""}>{p.open ? p.open+" open" : "Covered"}</span></div>
          {p.expiring.map(({p:player,cost})=><div key={player.id} className="flex justify-between gap-2 mt-1">
            <Link href={`/player/${player.id}`} className="text-link">{playerName(player)}</Link><span className="tnum">{money(cost)}/yr</span>
          </div>)}
        </div>)}
      </div>)}
    </details>
  </div>;
}
