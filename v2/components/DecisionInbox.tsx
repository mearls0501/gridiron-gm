import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { buildActionItems, type ActionItem } from "@/lib/core/season/briefing";
import { Card, Empty, cx } from "@/components/ui";

export function DecisionInbox({ state, items }: { state: GameState; items?: ActionItem[] }) {
  const action = items ?? buildActionItems(state).action;
  return <Card title="Needs Your Decision" subtitle="Current requirements and available actions" padded={false}>
    {action.length === 0 ? <Empty title="Nothing needs action" /> : <div className="divide-y divide-[var(--color-line-soft)]">
      {action.map((a) => <Link key={`${a.href}:${a.label}`} href={a.href} className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--color-surface-2)]">
        <span className={cx("mt-1.5 w-2 h-2 rounded-full shrink-0", a.urgent ? "bg-[var(--color-bad)]" : "bg-[var(--color-warn)]")} />
        <span className="min-w-0"><span className="block text-sm font-medium">{a.label}</span><span className="block text-xs text-[var(--color-muted)]">{a.detail}</span></span>
        <span className="ml-auto" aria-hidden>→</span>
      </Link>)}
    </div>}
  </Card>;
}
