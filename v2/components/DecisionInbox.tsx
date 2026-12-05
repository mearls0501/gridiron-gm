import Link from "next/link";
import type { ReactNode } from "react";
import type { ActionItem } from "@/lib/core/season/briefing";
import { Card, Empty, cx } from "@/components/ui";

/**
 * The shared decision inbox. The hub and This Week render the same
 * `buildActionItems` list (urgent first), so the two desks never disagree
 * about what needs doing. Callers own the read; this only presents it.
 */
export function DecisionInbox({
  items, actions, subtitle,
}: {
  items: ActionItem[];
  /** Header controls, e.g. the hub's roster Auto-fix. */
  actions?: ReactNode;
  subtitle?: ReactNode;
}) {
  return (
    <Card
      title="Needs Your Decision"
      subtitle={items.length === 0 ? undefined : subtitle ?? "Handle these before you play the week."}
      actions={actions}
      padded={false}
    >
      {items.length === 0 ? (
        <Empty title="Nothing needs action" hint="The desk is clear — play the week when you're ready." />
      ) : (
        <div className="divide-y divide-[var(--color-line-soft)]" data-decision-inbox>
          {items.map((a) => (
            <Link
              key={`${a.category}:${a.href}:${a.label}`}
              href={a.href}
              data-category={a.category}
              className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--color-surface-2)] transition-colors"
            >
              <span
                className={cx(
                  "mt-1.5 w-2 h-2 rounded-full shrink-0",
                  a.urgent ? "bg-[var(--color-bad)]" : "bg-[var(--color-warn)]"
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{a.label}</span>
                <span className="block text-xs text-[var(--color-muted)]">{a.detail}</span>
              </span>
              <span className="text-xs text-[var(--color-faint)] shrink-0" aria-hidden>→</span>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}
