import { normalizeDifficulty, type Difficulty } from "./difficulty";
import { extensionResponse } from "./offseason/contracts";
import { defaultSettings, type GameState, type Phase } from "./types";

export interface DifficultyEntry {
  season: number;
  phase: Phase;
  week: number;
  teamId: number;
  source: "start" | "existing" | "change";
  difficulty: Difficulty | null;
  firingEnabled: boolean;
}

export function difficultyEntry(s: GameState, source: DifficultyEntry["source"]): DifficultyEntry {
  const { season, phase, week, userTeamId: teamId } = s;
  return { season, phase, week, teamId, source,
    difficulty: s.settings?.difficulty ? normalizeDifficulty(s.settings.difficulty) : null,
    firingEnabled: s.settings?.firingEnabled ?? true };
}

export function changeCareerRules(s: GameState, patch: { difficulty?: Difficulty; firingEnabled?: boolean }) {
  const before = difficultyEntry(s, "existing");
  const next = patch.difficulty ? normalizeDifficulty(patch.difficulty) : before.difficulty;
  const firingEnabled = patch.firingEnabled ?? before.firingEnabled;
  if (JSON.stringify(before.difficulty) === JSON.stringify(next) && firingEnabled === before.firingEnabled) return;

  // Before season review there is no stored refusal yet. Preserve the current
  // stance on expiring deals before a change can make that decision disappear.
  if (before.difficulty && next && !before.difficulty.commissioner &&
      (next.contract < before.difficulty.contract || next.commissioner)) {
    for (const p of s.players) {
      if (p.teamId !== s.userTeamId || p.retired || p.prospect || p.contract?.yearsRemaining !== 1) continue;
      if (extensionResponse(s, p.teamId, p) === "market") {
        p.contract.marketRefusal = { season: s.season, teamId: p.teamId };
      }
    }
  }
  if (!s.difficultyHistory?.length) s.difficultyHistory = [before];
  s.settings = { ...(s.settings ?? defaultSettings()), firingEnabled, ...(next && { difficulty: next }) };
  s.difficultyHistory.push(difficultyEntry(s, "change"));
}
