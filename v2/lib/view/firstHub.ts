import type { GameState } from "../core/types";

/**
 * "Start here" on a brand-new franchise's hub: a short, non-urgent list of
 * where to look before Start the Season. Shown only in the first preseason
 * (no season archived yet); it is not a tutorial and nothing is required.
 */
export interface StartStep {
  href: string;
  label: string;
  detail: string;
}

export function firstHubSteps(state: GameState): StartStep[] | null {
  if (state.phase !== "preseason") return null;
  if ((state.history?.length ?? 0) > 0) return null;
  return [
    { href: "/roster", label: "Look over your roster", detail: "53 players, their cap hits, and who is hurt." },
    { href: "/depth-chart", label: "Set the depth chart", detail: "The order here is who plays on Sundays." },
    { href: "/front-office", label: "Split the staff budget", detail: "Development, scouting, training and scheme, plus your playbook identity." },
    { href: "/draft", label: "Glance at next year's class", detail: "Scouting runs all season in windows; nothing is due today." },
  ];
}

/**
 * Plain words for the scouting calendar note ("In-season film · 30 visits
 * left"), shown beside it in the decision inbox.
 */
export const SCOUTING_CALENDAR_HELP: readonly string[] = [
  "Scouting next year's draft class happens in windows through the year: in-season film, all-star week, the combine, pro days, then private visits. Each window allows one kind of look, and once it closes that look is gone for this class.",
  "You get 30 private visits a cycle. Film counts against a two-study limit per prospect (pro day, interview and medical are one each), and players you pin to the focus list get filmed during the season.",
  "None of it is urgent: a skipped window just means a less certain board on draft day.",
];
