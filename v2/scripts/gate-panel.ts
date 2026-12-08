export type PanelOwner = "gate" | "internal";

/**
 * A harness with its own statistically-sized deterministic panel runs once.
 * All other harnesses continue to use the gate's requested seed panel.
 */
export function seedsForStep(owner: PanelOwner, gateSeeds: readonly number[]): number[] {
  return owner === "internal" ? [0] : [...gateSeeds];
}

/** Fast mode may exercise a smoke path without judging full-panel metrics. */
export function baselineApplies(mode: string, fullOnly = false): boolean {
  return mode === "full" || !fullOnly;
}
