import { difficultyEntry } from "./difficultyHistory";
import { fillCpuFocus } from "./staff";
import { openingBooks } from "./openingLeague";
import { ensureCoaches } from "./coaches";
import { Rng } from "./rng";
import { createNewGame, NewGameOptions, refreshDepthCharts } from "./generate";
import { ensureJerseyNumbers } from "./jersey";
import { reconcileRoster } from "./offseason/contracts";
import { generateDraftClass, initialScoutingPass } from "./offseason/draft";
import { ensureFutureClasses } from "./futureClass";
import { ensureOwners, stampSeasonExpectedWins } from "./owner";
import { ensureScouting } from "./scouting";
import { ensureScoutStaff } from "./scoutStaff";
import { GameState } from "./types";
import { ensurePickInventory } from "./trades";

/**
 * Composition root for a new franchise.
 *
 * Kept separate from `generate.ts` so that module never has to import the
 * offseason layer — a circular import between roster generation and cap
 * enforcement would be a load-order landmine under the bundler.
 */
export function newGame(opts: NewGameOptions = {}): GameState {
  // Generate the identical opening league for a seed across all presets.
  const state = createNewGame({ ...opts, settings: { ...opts.settings, difficulty: undefined } });
  if (state.economyVersion === 2) openingBooks(state);
  const rng = new Rng(state.rngState);

  // Generated contracts can collectively exceed the cap; balance every team
  // before the franchise is handed to the player.
  for (const t of state.teams) reconcileRoster(state, t.id, rng);

  // Seed the first draft class so scouting is available from day one.
  generateDraftClass(state, rng, state.season);
  initialScoutingPass(state, state.season, rng);
  ensureScouting(state);

  ensurePickInventory(state);
  state.tradeOffers = [];
  state.nextTradeId = 1;

  fillCpuFocus(state);
  refreshDepthCharts(state, true);
  ensureJerseyNumbers(state);
  ensureCoaches(state);
  ensureOwners(state);
  state.rngState = rng.state;
  // Later classes. Child stream — parent rngState is already stored.
  ensureFutureClasses(state);
  // Named scouts. Hash only — parent rngState is already stored.
  ensureScoutStaff(state);
  // Preseason, no games yet: outlook is the roster plus a neutral record.
  // Does not draw. Parent rngState is already stored.
  stampSeasonExpectedWins(state);
  if (opts.settings?.difficulty) state.settings!.difficulty = { ...opts.settings.difficulty };
  if (opts.economyVersion || opts.settings?.difficulty) state.economyVersion = opts.economyVersion ?? 1;
  if (opts.settings?.difficulty) state.difficultyHistory = [difficultyEntry(state, "start")];
  return state;
}

export type { NewGameOptions };
