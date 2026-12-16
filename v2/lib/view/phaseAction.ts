import { OFFSEASON_STEPS } from "../core/offseason";
import { isOnBye } from "../core/season/engine";
import { roundLabel } from "../core/season/playoffs";
import type { GameState } from "../core/types";
import { postseasonView } from "./postseason";
import { preseasonView } from "./preseasonView";
import { simRoundLabel } from "./simMenu";

/**
 * The one primary action that moves the franchise to its next phase. The
 * hub, This Week and Season Review all render it through `PhaseAction`, so
 * the three screens never offer different buttons for the same step.
 */
export interface PhaseActionPlan {
  label: string;
  /** Offseason steps and Start the Season ask for a Confirm first. */
  confirm: boolean;
  /** Start the Season from a finished camp: plan the cutdown before the confirm. */
  startsSeason: boolean;
  /** Regular season and playoffs also offer the Sim ahead menu. */
  simMenu: boolean;
}

export function pendingFinal(state: GameState): string | null {
  const seal = state.sealedLive;
  if (!seal || (state.phase !== "regular" && state.phase !== "playoffs")) return null;
  const game = state.games.find(g => g.id === seal.gameId && !g.played && g.season === state.season && g.week === state.week);
  if (!game || (game.homeId !== state.userTeamId && game.awayId !== state.userTeamId)) return null;
  return state.teams[game.awayId].abbr + " " + seal.awayScore + " · " + state.teams[game.homeId].abbr + " " + seal.homeScore;
}

export function phaseActionPlan(state: GameState): PhaseActionPlan {
  const phase = state.phase;
  const camp = preseasonView(state);
  const step = OFFSEASON_STEPS[phase];
  const isOffseason = phase.startsWith("offseason");
  const label = (() => {
    if (pendingFinal(state)) return phase === "playoffs" ? "Record result and finish round" : "Record result and advance week";
    if (phase === "preseason") return "Start the Season";
    if (phase === "offseason-final" && camp?.nextWeek) return `Play Preseason Week ${camp.nextWeek}`;
    if (phase === "offseason-draft" && state.draft?.complete) return "Enter Training Camp";
    if (phase === "regular") {
      return isOnBye(state, state.userTeamId) ? `Advance Week ${state.week} (Bye)` : `Play Week ${state.week}`;
    }
    if (phase === "playoffs") {
      const post = postseasonView(state);
      if (state.playoffs?.complete) return "Continue to the Offseason";
      if (post?.status === "eliminated" || post?.status === "missed") {
        return `Continue league: ${roundLabel(state.playoffs!.round)}`;
      }
      if (post?.status === "bye") return "Sim Wild Card (your bye)";
      return state.playoffs ? simRoundLabel(state.playoffs.round) : "Sim Round";
    }
    return step?.action ?? "Continue";
  })();
  return {
    label,
    confirm: isOffseason || phase === "preseason",
    startsSeason: phase === "offseason-final" && !camp?.nextWeek,
    simMenu: !pendingFinal(state) && (phase === "regular" || phase === "playoffs"),
  };
}

/**
 * Where the postseason result card goes. During the season and the playoffs
 * it is news and sits in full; at Season Review it shrinks to one line under
 * the phase action; from the Franchise Tag on it has nothing left to say.
 */
export function postseasonCardMode(phase: GameState["phase"]): "full" | "compact" | "none" {
  if (phase === "regular" || phase === "playoffs") return "full";
  if (phase === "offseason-recap") return "compact";
  return "none";
}

/** Season Review joins the nav while it is the live phase. */
export function seasonReviewInNav(phase: GameState["phase"]): boolean {
  return phase === "offseason-recap";
}
