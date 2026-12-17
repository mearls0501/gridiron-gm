import { isUserOnClock } from "../core/offseason/draft";
import { playerById } from "../core/rosterIndex";
import type { GameState, Player } from "../core/types";

export interface PickReview {
  saveId: string;
  season: number;
  teamId: number;
  pick: number;
  playerId: number;
}

// A paced sim publishes its last selection and its completion separately.
// Validate the transaction itself, both on display and inside the write.
export function reviewedProspect(state: GameState, review: PickReview): Player | null {
  const draft = state.draft;
  if (!draft || state.phase !== "offseason-draft" || state.id !== review.saveId ||
      state.userTeamId !== review.teamId || state.season !== review.season ||
      draft.season !== review.season || !isUserOnClock(state)) return null;
  const slot = draft.picks[draft.onClock];
  if (slot.pick !== review.pick || slot.playerId !== null) return null;
  const p = playerById(state, review.playerId);
  return p?.prospect && p.draftClassSeason === draft.season && !p.retired && p.teamId === null ? p : null;
}
