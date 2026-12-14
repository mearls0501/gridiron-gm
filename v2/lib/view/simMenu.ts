import type { PlayoffRound } from "../core/types";

/**
 * Hub Sim ▾ menu dismiss. The control had no outside-click or Escape
 * listener, so it stayed open after click-away and Esc. Choosing an
 * option still closes via runSim — this only answers whether a
 * document listener should close the menu.
 */
export function shouldDismissSimMenu(event: {
  type: string;
  key?: string;
  insideControl: boolean;
}): boolean {
  if (event.type === "keydown") return event.key === "Escape";
  if (event.type === "pointerdown" || event.type === "mousedown") {
    return !event.insideControl;
  }
  return false;
}

/**
 * The hub's playoff advance button, in full round names ("Sim WC Round" read
 * like shorthand). The conference and league finals are games, not rounds.
 */
export function simRoundLabel(round: PlayoffRound): string {
  switch (round) {
    case "WC": return "Sim Wild Card Round";
    case "DIV": return "Sim Divisional Round";
    case "CONF": return "Sim Conference Championship";
    case "SB": return "Sim Championship";
  }
}
