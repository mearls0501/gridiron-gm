/**
 * /new is the new-franchise screen even when a save is already loaded.
 * Shell's chrome is the loaded franchise; nesting the picker under it
 * leaves Start Franchise below the fold and the click looks dead.
 */
export function showNewGameScreen(pathname: string, hasFranchise: boolean): boolean {
  return !hasFranchise || pathname === "/new";
}

/** Routes a fired or retired GM may open without being sent back to the desk. */
const FORCED_MOVE_OPEN = new Set(["/forced-move", "/saves", "/settings", "/new", "/beta", "/privacy"]);

export function forcedMoveKeepsRoute(pathname: string): boolean {
  return FORCED_MOVE_OPEN.has(pathname);
}

/**
 * Info pages that need no franchise. With no save loaded the Shell renders
 * these bare instead of swapping in the new-game screen, so the privacy link
 * on that screen goes somewhere.
 */
const STANDALONE = new Set(["/beta", "/privacy"]);

export function isStandaloneRoute(pathname: string): boolean {
  return STANDALONE.has(pathname);
}
