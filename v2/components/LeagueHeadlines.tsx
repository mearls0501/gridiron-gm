import Link from "next/link";
import { GameState } from "@/lib/core/types";
import { headlines } from "@/lib/view/headlines";

export function LeagueHeadlines({ state }: { state: GameState }) {
  const stories = headlines(state);
  if (!stories.length) return <p className="px-4 py-3 text-sm">Scores and division standings appear after the first game.</p>;
  return <div className="divide-y divide-[var(--color-line-soft)]">
    {stories.map(story => (
      <Link key={story.href + story.label} href={story.href} className="block px-4 py-2.5 hover:bg-[var(--color-surface-2)]">
        <span className="block text-[11px] uppercase tracking-wide text-[var(--color-accent)]">{story.label}</span>
        <span className="text-sm font-semibold tnum">{story.text} ↗</span>
      </Link>
    ))}
  </div>;
}
