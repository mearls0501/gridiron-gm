import type { BackupSummary } from "@/lib/store/save";
import { phaseHeading } from "@/lib/view/leagueYear";

/** "2027 Regular Season, week 5, saved 3:41 PM" from a backup summary. */
export function describeBackup(b: BackupSummary): string {
  const parts: string[] = [];
  if (b.season != null) parts.push(b.phase ? phaseHeading(b.season, b.phase) : String(b.season));
  if (b.phase === "regular" && b.week != null) parts.push(`week ${b.week}`);
  if (b.updatedAt != null) parts.push(`saved ${new Date(b.updatedAt).toLocaleString()}`);
  return parts.join(", ") || "before your last move";
}
