import Link from "next/link";
import type { GameState } from "@/lib/core/types";
import { capOutlook } from "@/lib/view/capOutlook";
import { formatMoney as money } from "@/lib/view/format";

export function CapOutlook({state, compact=false}: {state: GameState; compact?: boolean}) {
  const {current,year,carry,credit,allCharges,projections} = capOutlook(state);
  return <div className="text-sm space-y-3">
    {!compact && <p>{year} · {money(current.cap)} cap + {money(current.carryover)} carryover
      {credit !== 0 && <> + {money(credit)} cap adjustment</>} − {money(current.committed)} charged = <b>{money(current.space)} available</b></p>}
    {state.economyVersion !== 2 && !state.settings?.difficulty && year !== state.season && <p className="text-xs">At {year} kickoff, the cap resets to {money(projections[0].cap)}. With today’s full roster and estimated carryover, that leaves {money(projections[0].cap + carry + credit - allCharges)} for {year}. Future projections exclude unbanked carryover.</p>}
    <div className={compact ? "" : "grid gap-3 md:grid-cols-2"}>
      {projections.slice(0,compact ? 1 : 2).map(({season,room,cap,salaries,dead,starters}) =>
        <section key={season} className="rounded-xl border border-[var(--color-line)] p-3 space-y-2 tnum">
          <strong>{season} · {money(room)} projected room</strong>
          <p className="text-xs">{money(cap)} cap {season === year + 1 && (state.economyVersion === 2 || state.settings?.difficulty) && <>+ {money(carry)} projected carryover </>}{credit !== 0 && <>+ {money(credit)} adjustment </>}− {money(salaries)} contracts − {money(dead)} accelerated bonus</p>
          {season === year + 1 && <p className="text-xs">{state.economyVersion === 2 ? <>All unused room rolls over at the end of the regular season. Cap assistance expires. {state.closingRoom && "Carryover locked."}</> : state.settings?.difficulty ? <>Includes {money(carry)} estimated carryover from {year} after all {money(allCharges)} in charges. It locks when Season Review closes.</> : <>{year === state.season ? <>With estimated carryover of {money(carry)}, room would be {money(room + carry)}. </> : <>Estimated {year} kickoff carryover · {money(carry)}. </>}Carryover counts all {money(allCharges)} in current charges and locks at cutdown.</>}</p>}
          <details open={compact && starters.length > 0}>
            <summary className="cursor-pointer">{starters.length} expiring starters · {money(starters.reduce((sum,r) => sum+r.cost,0))}/yr to replace</summary>
            {starters.map(({p,cost}) => <div key={p.id} className="flex justify-between gap-2 py-1">
              <span>{p.pos} · {p.firstName} {p.lastName}</span><span>{money(cost)}/yr</span>
            </div>)}
          </details>
        </section>)}
    </div>
    <p className="text-xs text-[var(--color-muted)]">Projections use the current roster and scheduled raises. Similar-age, similar-skill replacement estimates are separate. Future signings, cuts and retirements will change room.{" "}
      <Link className="text-link" href={compact ? "/finances#future" : "/finances#contracts"}>{compact ? "Two-year outlook" : "Review contracts"} →</Link></p>
  </div>;
}
