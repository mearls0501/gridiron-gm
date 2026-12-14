"use client";

import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import { SeasonSplit } from "@/components/GameRead";
import Link from "next/link";
import { useGame } from "@/lib/store/game";
import { PostseasonStatus } from "@/components/PostseasonStatus";
import { PhaseAction } from "@/components/PhaseAction";
import { postseasonCardMode } from "@/lib/view/phaseAction";
import { SeasonReviewPanels } from "@/components/SeasonReview";
import { hasSeasonReview, presentSeasonReview } from "@/lib/view/seasonReview";
import { Button, Card, Empty } from "@/components/ui";

/**
 * Dedicated Season Review. Linked from the hub phase card. Reads recorded
 * development outcomes, awards, retirements, and year-over-year production
 * from the save — nothing is invented, and the writer is not called.
 */
export default function RecapPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);

  if (!state) return null;
  void rev;

  if (!hasSeasonReview(state)) {
    return (
      <TeamScreen team={state.teams[state.userTeamId]} title="Season Review"
        links={<>
          <DeskLink href="/history">History</DeskLink>
          <DeskLink href="/stats">Stats</DeskLink>
        </>}>
        <div>

          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            Awards, retirements, and year-over-year production.
          </p>
        </div>
        <Card>
          <Empty
            title="No season is in the books yet."
            hint="Finish the playoffs to open the review. Awards are scored from that year's lines."
            action={
              <Link href="/">
                <Button size="sm" variant="ghost">Back to Hub</Button>
              </Link>
            }
          />
        </Card>
      </TeamScreen>
    );
  }

  const view = presentSeasonReview(state);
  const postseasonMode = postseasonCardMode(state.phase);

  return (
    <TeamScreen team={state.teams[state.userTeamId]} title={`${view.season} Season Review`}
      links={<>
        <DeskLink href="/history">History</DeskLink>
        <DeskLink href="/stats">Stats</DeskLink>
      </>}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">

          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            {view.userRecord}
            {view.userFinish ? ` · ${view.userFinish}` : ""}
            {view.pendingWrite
              ? " · Awards scored from this year's lines. Retirements and rating changes write when you continue."
              : " · From the season archive."}
          </p>
        </div>
        {/* Same phase action as the hub: Continue to the Franchise Tag at Season Review. */}
        <PhaseAction state={state} />
      </div>
      {postseasonMode !== "none" && <PostseasonStatus state={state} compact={postseasonMode === "compact"} />}
      <SeasonSplit state={state} season={view.season} />
      <SeasonReviewPanels state={state} view={view} />
    </TeamScreen>
  );
}
