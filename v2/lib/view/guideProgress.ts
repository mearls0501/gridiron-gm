import type { GuideStepId } from "./firstHub";

/**
 * Which first-season guide steps a player has done, kept per save in this
 * browser's localStorage and never in the save itself. Storage can be
 * missing or blocked (private windows, embedded previews), so every read
 * and write is wrapped: the worst case is a step that does not tick.
 */
const KEY = (saveId: string) => `gg-guide:${saveId}`;
export const GUIDE_EVENT = "gg-guide";
const IDS: readonly GuideStepId[] = ["depth", "cap", "sim", "inbox", "backup"];

/** Parse a stored list, ignoring anything that is not a known step id. */
export function parseGuideSeen(raw: string | null | undefined): Set<GuideStepId> {
  if (!raw) return new Set();
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return new Set();
    return new Set(v.filter((x): x is GuideStepId => typeof x === "string" && (IDS as readonly string[]).includes(x)));
  } catch {
    return new Set();
  }
}

export function readGuideSeen(saveId: string | undefined): Set<GuideStepId> {
  if (!saveId) return new Set();
  try {
    return parseGuideSeen(window.localStorage.getItem(KEY(saveId)));
  } catch {
    return new Set();
  }
}

export function markGuideStep(saveId: string | undefined, id: GuideStepId): void {
  if (!saveId) return;
  try {
    const seen = readGuideSeen(saveId);
    if (seen.has(id)) return;
    seen.add(id);
    window.localStorage.setItem(KEY(saveId), JSON.stringify([...seen]));
    window.dispatchEvent(new Event(GUIDE_EVENT));
  } catch { /* storage blocked: the step just stays unticked */ }
}
