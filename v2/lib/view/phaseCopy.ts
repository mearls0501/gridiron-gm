/**
 * The hub's offseason phase card, derived from the save. The step text in
 * `OFFSEASON_STEPS` is written for the start of a phase, so once the GM had
 * tagged his man or cleared the camp desk the card still read as if he had
 * not ("Tag him, or let the window close…", "Fifth-year option and
 * tagged-player extension on the desk"). Display only; pure.
 */
import {
  clubFranchiseTaggedPlayer, fifthYearOptionPlayers, tagExtensionPlayers,
} from "../core/offseason/contracts";
import { playerName } from "../core/ratings";
import { teamCap } from "../core/select";
import { GameState } from "../core/types";

export interface PhaseCopy {
  /** Card body. */
  description: string;
  /** Short line beside the card's controls, or null for none. */
  hint: string | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function offseasonPhaseCopy(state: GameState, fallback: string): PhaseCopy {
  const uid = state.userTeamId;
  if (state.phase === "offseason-tag") {
    const tagged = clubFranchiseTaggedPlayer(state, uid);
    if (!tagged) {
      return { description: fallback, hint: "Tag one name below, or Continue to let the window close." };
    }
    return {
      description: `You tagged ${playerName(tagged)} (${tagged.pos}); the club's one tag is used this year. `
        + "Re-sign anyone else below before the window closes, or they hit free agency.",
      hint: "Re-sign below, or Continue to let the window close.",
    };
  }
  if (state.phase === "offseason-final") {
    const options = fifthYearOptionPlayers(state, uid).length;
    const extensions = tagExtensionPlayers(state, uid).length;
    const desk: string[] = [];
    if (options > 0) desk.push(plural(options, "fifth-year option", "fifth-year options"));
    if (extensions > 0) desk.push(plural(extensions, "tag extension", "tag extensions"));
    const overCap = teamCap(state, uid).space < 0;
    const lead = desk.length > 0 ? `${desk.join(" and ")} to decide on the desk.` : "Nothing left on the camp desk.";
    return {
      description: `${lead} Camp may hold 90 and plays three preseason games; then Start the Season cuts to 53.`
        + (overCap ? " It stays disabled while the club is over the cap." : ""),
      hint: desk.length > 0 ? `Decide the ${desk.join(" and ")} below, or Continue.` : null,
    };
  }
  return { description: fallback, hint: null };
}
