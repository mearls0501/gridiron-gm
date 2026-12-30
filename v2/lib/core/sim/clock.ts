/** The longest existing scrimmage runoff (a sack), including between-play time. */
export const MAX_SCRIMMAGE_SECONDS = 45;

/** No timeout/hurry-up model exists: bank the kick before another snap can expire the clock. */
export function takeLastKick(quarter: number, clock: number, margin: number): boolean {
  if (clock <= 0 || clock > MAX_SCRIMMAGE_SECONDS) return false;
  return quarter === 2 || (quarter >= 4 && margin >= -3 && margin <= 0);
}

/** In the last two minutes, a kick that leaves a one-score deficit
 * requires another possession. Keep the opportunity to score a TD. */
export function lateFourthDown(quarter: number, clock: number, margin: number, inRange: boolean) {
  if (quarter !== 4 || clock <= 0 || clock > 120) return null;
  if (margin <= -4 && margin >= -8) return "go";
  if (margin >= -3 && margin <= 0 && inRange && clock <= 60) return "kick";
  return null;
}
