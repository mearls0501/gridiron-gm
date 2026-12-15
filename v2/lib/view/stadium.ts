import type { Team } from "../core/types";
import venues from "./stadiums.json";

export type StadiumClub = Pick<Team, "abbr" | "venue">;
export type View = "wall" | "bowl" | "corner" | "hero";
type Venue = typeof venues[keyof typeof venues];

export function homeGround(club: StadiumClub): Venue | undefined {
  // Older Cleveland saves and the outdoor option retain their original field.
  if (club.abbr === "CLE" && club.venue !== "foundry") return;
  return (venues as Record<string, Venue>)[club.abbr];
}

export function stadiumImage(club: StadiumClub, view: View) {
  const file = !homeGround(club) || (view === "hero" && club.abbr !== "CLE") ? "stadium" : view;
  return `/teams/${club.abbr.toLowerCase()}-${file}.webp`;
}

const roofs: Record<string, string> = {
  open: "Open air", harbor: "Single canopy", wings: "Twin canopies",
  sails: "Shade sails", rim: "Open center", vault: "Translucent vault",
  tracks: "Sliding roof · closed", halo: "Ring dome", iris: "Iris roof · closed",
  shed: "Sawtooth roof", ridge: "Folded roof", dome: "Ribbed dome",
};

export function stadiumViews(v: Venue) {
  const stand = v.end === "wall" || v.end === "split"
    ? `The north stand rises at ${v.rake} degrees for ${v.rows} uninterrupted rows.`
    : `${v.end === "twin" ? "Two" : "Three"} decks carry ${v.rows} rows of seats behind the north goalposts.`;
  const sideDecks = ["open", "harbor", "dome", "shed"].includes(v.roof) ? "Two" : "Three";
  return [
    ["wall", "End zone", stand],
    ["bowl", "Club level", `${sideDecks} seating decks line the sidelines, with suites overlooking the field.`],
    ["corner", "Sideline", v.detail],
    ["hero", "Midfield", `${roofs[v.roof]} · ${({ day: "Afternoon", cloud: "Overcast afternoon", dusk: "Dusk", night: "Night" } as Record<string, string>)[v.light]} at ${v.name}`],
  ] as const;
}
