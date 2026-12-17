import type { Posture } from "../core/frontOffice";
import type { OwnerSeat } from "../core/owner";

// Only use for short labels. Names, notes and sentences retain their original casing.
export function labelCase(value: string): string {
  return value.replace(/(^|[\s-])[a-z]/g, part => part.toUpperCase());
}

export function sentenceStart(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export const securityLabel: Record<OwnerSeat | "early", string> = {
  hot: "HOT SEAT", safe: "Safe", watched: "Under Review", fired: "Fired", early: "Too Early",
};

export const clubLabel: Record<Posture, string> = {
  contend: "Contender", rebuild: "Rebuilding", retool: "Retooling",
};
