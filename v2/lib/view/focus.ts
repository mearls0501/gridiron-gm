import { focusBonus } from "../core/staff";
import type { Team } from "../core/types";

export function growthBonusLabel(team: Team, count: number): string {
  return `+${Number((focusBonus(team, count) * 100).toFixed(2))}%`;
}
