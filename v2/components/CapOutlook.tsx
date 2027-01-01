import { RosterHorizon } from "./RosterHorizon";
import styles from "./CapOutlook.module.css";
import Link from "next/link";
import type { GameState } from "@/lib/core/types";
import { capOutlook } from "@/lib/view/capOutlook";
import { formatMoney as money } from "@/lib/view/format";

type Outlook = ReturnType<typeof capOutlook>;

function RoomSources({outlook}: {outlook: Outlook}) {
  const {current,year,credit,recurring,pending,bidCount} = outlook;
  return <div className="space-y-1 text-sm tnum">
    <div className="flex flex-wrap justify-between gap-x-3"><strong>{year} recurring room</strong><b>{money(recurring)}</b></div>
    <p className="text-xs text-[var(--color-muted)]">{money(current.cap)} base cap − {money(current.committed)} charged</p>
    <div className="flex justify-between gap-2"><span>One-time carryover</span><span>+{money(current.carryover)}</span></div>
    {credit > 0 && <div className="flex justify-between gap-2"><span>Annual assistance</span><span>+{money(credit)}</span></div>}
    {bidCount > 0 && <div className="flex justify-between gap-2"><span>Pending bids ({bidCount})</span><span>−{money(pending)}</span></div>}
    <div className="flex justify-between gap-2 border-t border-[var(--color-line)] pt-1"><b>{bidCount ? "If all bids win" : "Available now"}</b><b>{money(current.space-pending)}</b></div>
    {outlook.fill > 0 && !outlook.locked && <p className="text-xs text-[var(--color-muted)]">Next year’s carryover estimate also reserves {money(outlook.fill)} to reach 53 players.</p>}
  </div>;
}

function Risk({outlook}: {outlook: Outlook}) {
  const {projections,recurring,pending,year,current,credit,bidCount} = outlook;
  const gap = projections.find(r => r.available < 0);
  const worst = projections.reduce((a,b) => a.available <= b.available ? a : b);
  const reliance = projections.find(r => r.baseRoom < 0);
  const now = recurring - pending;
  if (!gap && !reliance && now >= 0) return null;
  return <div role="status" className="rounded-lg border border-[var(--color-line)] p-3 text-sm space-y-1">
    {gap && <p className="text-[var(--color-bad)]"><strong>{gap.season} projected shortfall · {money(-gap.available)}</strong> after estimated carryover and minimum roster costs.</p>}
    {gap && worst !== gap && <p>Largest projected shortfall · {money(-worst.available)} in {worst.season}.</p>}
    {now < 0 && <p className="text-[var(--color-warning)]">{bidCount > 0 && "If all bids win, "}{year} charges exceed the base cap by {money(-now)}.</p>}
    {reliance && <p>{reliance.season} needs {money(-reliance.baseRoom)} beyond the base cap before any new deals.</p>}
    <p className="text-xs">{current.carryover > 0 || reliance ? "Spent carryover won’t return next year. " : ""}{credit > 0 && "Unused assistance expires. "}Review future charges before committing more salary.</p>
  </div>;
}

function Forecast({outlook, count}: {outlook: Outlook; count: number}) {
  return <div className="text-xs tnum">
    <div className={styles.forecast}>
      <div className={styles.head}><span>Year</span><span>Base room</span><span>Carryover</span><span>Projected room</span></div>
      {outlook.projections.slice(0,count).map(r => <div key={r.season} className={styles.year}>
        <strong>{r.season}</strong>
        <span className={r.baseRoom < 0 ? "text-[var(--color-warning)]" : ""}><small>Base room </small>{money(r.baseRoom)}</span>
        <span><small>Carryover </small>{money(r.carryIn)}</span>
        <strong className={r.available < 0 ? "text-[var(--color-bad)]" : ""}><small>Projected room </small>{money(r.available)}</strong>
      </div>)}
    </div>
    <p className="mt-2 text-[var(--color-muted)]">Estimates include current deals, dead money and minimum salaries to fill 53 spots. Draft picks, renewals and higher-priced additions at cutdown can reduce this room.{outlook.bidCount > 0 && " Assumes all your bids win."} {outlook.credit > 0 && <>Includes {money(outlook.credit)} annual assistance at current settings. </>}Unused room {outlook.locked ? "is locked for next year" : "is estimated for next year"}. Later years draw down that balance without assuming new savings.</p>
  </div>;
}

export function SpendingPreview({state, before}: {state: GameState; before: GameState}) {
  const outlook = capOutlook(state);
  const original = capOutlook(before);
  const index = outlook.projections.findIndex((r,i) => r.baseRoom !== original.projections[i].baseRoom);
  const next = outlook.projections[index];
  const from = next ? original.projections[index].baseRoom : original.recurring-original.pending;
  const to = next ? next.baseRoom : outlook.recurring-outlook.pending;
  return <section className="space-y-2 my-3">
    <p className="text-sm tnum"><strong>{next?.season ?? outlook.year} base room</strong> · {money(from) === money(to) ? money(to) : <>{money(from)} → {money(to)}</>} before carryover and assistance</p>
    <Risk outlook={outlook} />
    <RosterHorizon outlook={outlook} before={original}/>
    <details className="rounded-lg border border-[var(--color-line)] p-3">
      <summary className="cursor-pointer text-sm font-semibold">Team cap after this move</summary>
      <div className="space-y-4 mt-3"><RoomSources outlook={outlook} /><Forecast outlook={outlook} count={6} /></div>
    </details>
  </section>;
}

export function CapOutlook({state, compact=false}: {state: GameState; compact?: boolean}) {
  const outlook = capOutlook(state);
  const {projections} = outlook;
  return <div className="text-sm space-y-3">
    <RoomSources outlook={outlook} />
    <Risk outlook={outlook} />
    <Forecast outlook={outlook} count={compact ? 2 : 6} />
    {!compact && <RosterHorizon outlook={outlook}/>}
    {!compact && projections.map(r => {
      const cost = r.starters.reduce((sum,x) => sum+x.cost,0);
      return <details key={r.season} className="border-t border-[var(--color-line)] pt-2">
        <summary className="cursor-pointer">{r.season} · {r.vacancies} open spots · {r.starters.length} expiring starters</summary>
        <p className="mt-2 text-xs">{money(r.baseCap)} cap − {money(r.salaries)} contracts − {money(r.dead)} dead money − {money(r.rosterCost)} minimum fill{r.bidCost > 0 && <> − {money(r.bidCost)} bid charges</>} = {money(r.baseRoom)} base room</p>
        {r.starters.length > 0 && <p className="my-2">Replacing these starters at market rates could cost {money(cost)}/yr. These estimates are separate from minimum fill.</p>}
        {r.starters.map(({p,cost}) => <div key={p.id} className="flex justify-between gap-2 py-1">
          <Link href={`/player/${p.id}`} className="text-link">{p.pos} · {p.firstName} {p.lastName}</Link><span>{money(cost)}/yr</span>
        </div>)}
      </details>;
    })}
    <Link className="text-link" href={compact ? "/finances#future" : "/finances#contracts"}>{compact ? "Six-year outlook" : "Review contracts"} →</Link>
  </div>;
}
