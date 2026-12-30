import { tradeDeadlineText } from "../core/tradeTiming";
import { calendarView } from "../core/scouting";
import { GameState, TRADE_DEADLINE_WEEK, REGULAR_SEASON_WEEKS, PRESEASON_WEEKS } from "../core/types";
import { UDFA_SIGNINGS_MAX, udfaSignedCount } from "../core/offseason/draft";
import { preseasonWeeksLeft } from "../core/preseason";

export const milestones = [
  "Season preparation", "Regular season", "Playoffs", "Season review", "Tags & extensions",
  "Combine", "Pro days", "Private visits", "Draft", "Priority signings", "Training camp", "Cutdown",
];

export function franchiseCalendar(s: GameState) {
  const cal = calendarView(s);
  const stage = (index: number, detail: string, href: string, action: string, now = milestones[index], next = milestones[index+1] ?? "Week 1") =>
    ({ index, now, next, detail, href, action });
  switch (s.phase) {
    case "preseason": return stage(0, "Set your starters and check roster requirements before kickoff.", "/depth-chart", "Set depth");
    case "regular": return stage(1, s.week === TRADE_DEADLINE_WEEK ? tradeDeadlineText(s.week) :
      s.week > TRADE_DEADLINE_WEEK ? `${tradeDeadlineText(s.week)} Finish film study before the playoffs end.` :
      `Set your lineup and study film. ${tradeDeadlineText(s.week)}`,
      s.week === TRADE_DEADLINE_WEEK ? "/trades" : "/week", s.week === TRADE_DEADLINE_WEEK ? "Trade desk" : "Game prep",
      `Week ${s.week}`, s.week < REGULAR_SEASON_WEEKS ? `Week ${s.week+1}` : "Playoffs");
    case "playoffs": return stage(2, "Finish film study before season review. Interviews and trades open then.", "/draft", "Study film");
    case "offseason-recap": return stage(3, "Review the season and interview prospects. Interviews stay open through tags.", "/recap", "Season review");
    case "offseason-tag": return stage(4, "Retain expiring players and finish interviews before free agency.", "/#retain", "Review deals");
    case "offseason-fa": {
      const wave = s.fa?.complete ? "Bidding closed" : `Free agency · Wave ${Math.max(1, s.fa?.round ?? 1)}`;
      if (cal.window === "combine") return stage(5, "Review drills and medicals. Going straight to the draft skips pro days.", "/draft", "Open combine", wave + " · Combine", "Pro days (optional)");
      if (cal.window === "proDays") return stage(6, "Collect campus results and scout players before going to the draft.", "/draft", "Open pro days", wave + " · Pro days", "Visits (optional)");
      return stage(7, "Workouts stay open through the draft. Advancing to the draft settles any open bids.", "/draft", "Book workouts", wave + " · Visits");
    }
    case "offseason-draft": return s.draft?.complete
      ? stage(9, `${udfaSignedCount(s,s.userTeamId)} of ${UDFA_SIGNINGS_MAX} signed. Entering camp releases the rest to the league.`, "/draft#big-board", "Sign rookies")
      : stage(8, `${cal.visitsRemaining} visits left. Complete workouts before the last pick.`, "/draft", "Draft room", "Draft", "Priority signings (draft room only)");
    case "offseason-final": {
      const left = preseasonWeeksLeft(s);
      return left ? stage(10, left === PRESEASON_WEEKS ? "Decide options and tag extensions before playing Game 1." : "Invite tryouts and set starter workloads. Preseason injuries count.", "/roster#battles", "Position battles",
        `Camp · Game ${PRESEASON_WEEKS-left+1}`, left === 1 ? "Cutdown" : `Game ${PRESEASON_WEEKS-left+2}`)
        : stage(11, "Review any signings or cuts needed to reach 53 before kickoff.", "/roster#battles", "Compare players");
    }
  }
}
