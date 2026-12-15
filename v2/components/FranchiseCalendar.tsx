import Link from "next/link";
import type { GameState } from "@/lib/core/types";
import { franchiseCalendar, milestones } from "@/lib/view/franchiseCalendar";

export function FranchiseCalendar({ state }: { state: GameState }) {
  const c = franchiseCalendar(state);
  return <aside aria-label="Franchise calendar" className="max-w-[1400px] mx-auto px-4 pt-3 text-xs">
    <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1 items-center">
        <strong>{c.now} <span className="text-[var(--color-muted)]"> → {c.next}</span></strong>
        <span className="text-[var(--color-muted)] flex-auto">{c.detail}</span>
        <Link className="text-link font-semibold" href={c.href}>{c.action} →</Link>
      </div>
      <details className="mt-1">
        <summary className="cursor-pointer text-[var(--color-muted)]">Season calendar</summary>
        <ol className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2 mt-3">
          {milestones.map((name,i) => <li key={name} aria-current={i===c.index ? "step" : undefined}
            className={`p-2 rounded border ${i===c.index ? "border-[var(--color-accent)]" : "border-[var(--color-line)]"}`}>
            <small className="block uppercase tracking-wide text-[var(--color-muted)]">{i<c.index ? "Past" : i===c.index ? "Now" : "Upcoming"}</small>{name}
          </li>)}
        </ol>
        <p className="my-2">Free agency runs alongside the combine, pro days and visits. Close scouting events on the draft board. Advancing to the draft ends bidding and skips any remaining public events.</p>
        <div className="flex flex-wrap gap-4 text-link"><Link href="/">Hub</Link><Link href="/finances">Contracts</Link><Link href="/free-agency">Free agents</Link><Link href="/draft">Scouting & draft</Link><Link href="/roster">Roster</Link></div>
      </details>
    </div>
  </aside>;
}
