import type { GameState } from "../core/types";

/**
 * "Start here" on a brand-new franchise's hub: a short, skippable checklist
 * for the first season. Each step links to the page that does it and ticks
 * off on its own: "Play a week" from the save, the rest from a small
 * per-save browser flag (`lib/view/guideProgress.ts`) set when the player
 * opens that page, the inbox, or exports a backup. Nothing is written to
 * the save, nothing is required, and it never blocks Start the Season.
 */
export type GuideStepId = "depth" | "cap" | "sim" | "inbox" | "backup";

export interface StartStep {
  id: GuideStepId;
  href: string;
  label: string;
  detail: string;
  done: boolean;
}

/** Steps a page visit completes. "sim" comes from the save; "inbox" and "backup" from a click. */
const VISIT_STEPS: Readonly<Record<string, GuideStepId>> = {
  "/depth-chart": "depth",
  "/finances": "cap",
};

export function guideStepForPath(pathname: string): GuideStepId | null {
  return VISIT_STEPS[pathname] ?? null;
}

/** The first season: no season archived yet, before the playoffs. */
export function inFirstSeason(state: GameState): boolean {
  if ((state.history?.length ?? 0) > 0) return false;
  return state.phase === "preseason" || state.phase === "regular";
}

/** At least one regular-season week has been played (or simmed). */
export function hasPlayedAWeek(state: GameState): boolean {
  return state.phase === "regular" && state.week > 1;
}

export function firstHubSteps(state: GameState, seen: ReadonlySet<string> = new Set()): StartStep[] | null {
  if (!inFirstSeason(state)) return null;
  const steps: Omit<StartStep, "done">[] = [
    {
      id: "depth", href: "/depth-chart", label: "Set your depth chart",
      detail: "The order here is who plays on Sundays. Check your starters and backups at every position.",
    },
    {
      id: "cap", href: "/finances", label: "Check your cap and contracts",
      detail: "Cap space, dead money and every deal. Extensions are offered here; expiring players are re-signed at the Franchise Tag step after the season.",
    },
    {
      id: "sim", href: "/", label: "Start the season and play a week",
      detail: "The button at the top of the hub moves the calendar on: Start the Season, then Play Week. Sim ▾ runs ahead.",
    },
    {
      id: "inbox", href: "/#inbox", label: "Read the decision inbox",
      detail: "Holdouts, trade offers, roster and cap problems, staff vacancies and gameday calls all land in Needs Your Decision, on the hub and on This Week.",
    },
    {
      id: "backup", href: "/settings#save-data", label: "Back up your save",
      detail: "The game saves itself in this browser after every action. Export a file now and then to keep a copy.",
    },
  ];
  return steps.map((s) => ({
    ...s,
    done: s.id === "sim" ? hasPlayedAWeek(state) : seen.has(s.id),
  }));
}

/**
 * Whether the checklist card shows: the first season, not hidden, and in
 * the regular season only while a step is still open (once everything is
 * ticked it gets out of the way).
 */
export function showStartHere(state: GameState, steps: StartStep[] | null, hidden: boolean): boolean {
  if (!steps || hidden) return false;
  if (state.phase === "preseason") return true;
  return steps.some((s) => !s.done);
}

/**
 * Plain words for the scouting calendar note ("In-season film · 30 visits
 * left"), shown beside it in the decision inbox.
 */
export const SCOUTING_CALENDAR_HELP: readonly string[] = [
  "Scouting next year's draft class happens in windows through the year: in-season film, all-star week, the combine, pro days, then private visits. After the draft you can still use remaining film and interview looks on unsigned rookies.",
  "You get 30 private visits a cycle. Film counts against a two-study limit per prospect (pro day, interview and medical are one each), and players you pin to the focus list get filmed during the season.",
  "Scouting is optional. A report marked not urgent can still have a deadline. Closing a window ends its scheduled events.",
];
