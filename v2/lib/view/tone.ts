/**
 * Semantic tone rules shared by every screen, so one colour means one thing
 * (tokens in app/globals.css). Numbers that are neither good nor bad, such as
 * a zero differential, stay neutral.
 */
export type SemanticTone = "success" | "warning" | "danger" | "neutral";

/** Below this much room a signing can fail on the cap: worth a warning, not a green light. */
export const CAP_TIGHT = 2_000_000;

/** Cap space: over the cap is danger, a sliver of room is a warning, real room is success. */
export function capSpaceTone(space: number): SemanticTone {
  if (space < 0) return "danger";
  if (space < CAP_TIGHT) return "warning";
  return "success";
}

/** A signed margin (point differential, cap change): sign decides, zero is neutral. */
export function signTone(n: number): SemanticTone {
  return n > 0 ? "success" : n < 0 ? "danger" : "neutral";
}

/** Roster count against a limit: over is danger, full is a warning (no room to sign), under is neutral. */
export function rosterRoomTone(count: number, limit: number): SemanticTone {
  if (count > limit) return "danger";
  if (count === limit) return "warning";
  return "neutral";
}
