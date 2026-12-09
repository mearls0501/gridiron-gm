/**
 * News lines are stored with the grade the writer saw: "Terrence Taylor
 * (WR, 77)" or "(WR, 77 OVR)". The trade desk and every roster table print
 * what the user's scouts believe (`visibleOvr`), so the feed printing the
 * stored grade leaked the answer key and disagreed with the desk.
 *
 * Display only. The stored text is untouched; each rating in a line is
 * rewritten as the user would see that player today:
 * - his own roster: the stored number, presented (specialists shifted);
 * - anyone else: the scouted read `visibleOvr` prints (a band or a number).
 * A name that matches no one, or more than one player at that position, is
 * printed without the number rather than guessed.
 */
import { playerName, presentedOvr } from "../core/ratings";
import { knowsTrueRatings, visibleOvr } from "../core/scouting";
import { GameState, POSITIONS, Player, Position } from "../core/types";

const RATING = new RegExp(`\\((${POSITIONS.join("|")}), (\\d+)( OVR)?\\)`, "g");

const indexCache = new WeakMap<Player[], { size: number; byName: Map<string, Player[]> }>();

function nameIndex(players: Player[]): Map<string, Player[]> {
  const hit = indexCache.get(players);
  if (hit && hit.size === players.length) return hit.byName;
  const byName = new Map<string, Player[]>();
  for (const p of players) {
    if (p.prospect) continue;
    const key = `${playerName(p)}|${p.pos}`;
    const list = byName.get(key);
    if (list) list.push(p);
    else byName.set(key, [p]);
  }
  indexCache.set(players, { size: players.length, byName });
  return byName;
}

/** Up to four words before `end`, longest first: "Robinson Jr.", "Tanner Robinson Jr.", … */
function nameCandidates(text: string, end: number): string[] {
  const words = text.slice(0, end).trimEnd().split(/\s+/).slice(-4);
  const out: string[] = [];
  for (let n = Math.min(4, words.length); n >= 2; n--) out.push(words.slice(-n).join(" "));
  return out;
}

export function presentNewsRatings(state: GameState, text: string): string {
  if (!RATING.test(text)) return text;
  RATING.lastIndex = 0;
  const byName = nameIndex(state.players);
  return text.replace(RATING, (whole, pos: Position, num: string, ovrWord: string | undefined, at: number) => {
    let match: Player[] | undefined;
    for (const name of nameCandidates(text, at)) {
      match = byName.get(`${name}|${pos}`);
      if (match) break;
    }
    const suffix = ovrWord ?? "";
    if (!match || match.length !== 1) return `(${pos})`;
    const p = match[0];
    const shown = knowsTrueRatings(state, p) ? String(presentedOvr(pos, Number(num))) : visibleOvr(state, p);
    return `(${pos}, ${shown}${suffix})`;
  });
}
