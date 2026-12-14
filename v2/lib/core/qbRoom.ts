import { playerName } from "./ratings";
import { Player } from "./types";

/**
 * Thin quarterback room (playtest 2026-12-06, M7): trading the QB2 left a
 * 50-OVR backup with no warning, and he started two games.
 *
 * The floor is the league's own backup distribution, not a feel number.
 * Healthy QB2 overall at generation, seeds 1–20 (640 clubs, `newGame`,
 * nominal depth order, active and healthy): min 48, 5th percentile 55,
 * 10th 58, median 65, 75th 69. A backup under 55 is in the bottom 5% of
 * league backups and 10+ points under the median one; that is "far below
 * a reasonable floor". Playtest saves (seed 20261206) agree: league QB2
 * median 65; the user's 50 was last of 32.
 *
 * True overall: this is the user's own room, which every desk already
 * shows on true overall (`briefingGroupOvr`). An incoming player in a
 * trade is the desk's belief (`userVeteranView`), passed in by the caller.
 */
export const THIN_QB2_OVR = 55;

export interface QbRoomRead {
  starter: { name: string; ovr: number } | null;
  backup: { name: string; ovr: number } | null;
  thin: boolean;
}

/**
 * `qbs` are the healthy, available quarterbacks in the order they would
 * play. Thin when there is a starter and the next man is missing or under
 * {@link THIN_QB2_OVR}. No quarterbacks at all is the depth chart's own
 * "short of available starters" problem, not this one.
 */
export function qbRoom(
  qbs: readonly Player[],
  ovrOf: (p: Player) => number = (p) => p.ovr,
): QbRoomRead {
  const [s, b] = qbs;
  const starter = s ? { name: playerName(s), ovr: ovrOf(s) } : null;
  const backup = b ? { name: playerName(b), ovr: ovrOf(b) } : null;
  return { starter, backup, thin: !!starter && (!backup || backup.ovr < THIN_QB2_OVR) };
}

export function thinQbDetail(room: QbRoomRead, after = false): string {
  const lead = after ? "After this trade, your" : "Your";
  const starter = room.starter ? room.starter.name : "the starter";
  if (!room.backup) {
    return `${lead} only healthy quarterback is ${starter}. If he misses a snap, nobody on the 53 is behind him. Sign or trade for a backup.`;
  }
  return `${lead} healthy backup behind ${starter} is ${room.backup.name} (${room.backup.ovr} OVR). Under ${THIN_QB2_OVR} is the bottom 5% of league backups (median 65); if ${starter} misses time, ${room.backup.name} starts.`;
}
