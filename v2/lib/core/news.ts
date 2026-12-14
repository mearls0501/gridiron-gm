import { LEDGER_PHASES } from "./ledger";
import type { GameState, LogEntry } from "./types";

/**
 * Add a news-feed row. Every core write goes through here so a row written
 * in the offseason records its step (`LogEntry.ph`) and its date can follow
 * the league-year rule (`newsWhen`, lib/view/leagueYear.ts). In-season rows
 * carry no stamp: their season and week already name them. No draw.
 */
export function pushLog(state: GameState, entry: LogEntry): void {
  const ph = LEDGER_PHASES.indexOf(state.phase);
  if (ph >= LEDGER_PHASES.indexOf("offseason-recap")) entry.ph = ph;
  state.log.push(entry);
}
