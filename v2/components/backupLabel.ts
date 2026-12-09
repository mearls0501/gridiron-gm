import type { BackupSummary } from "@/lib/store/save";
import { PHASE_LABEL } from "./Shell";

/** "2027 Regular Season, week 5, saved 3:41 PM" from a backup summary. */
export function describeBackup(b: BackupSummary): string {
  const parts: string[] = [];
  const phase = b.phase ? PHASE_LABEL[b.phase as keyof typeof PHASE_LABEL] ?? b.phase : null;
  if (b.season != null) parts.push(phase ? `${b.season} ${phase}` : String(b.season));
  if (b.phase === "regular" && b.week != null) parts.push(`week ${b.week}`);
  if (b.updatedAt != null) parts.push(`saved ${new Date(b.updatedAt).toLocaleString()}`);
  return parts.join(", ") || "before your last move";
}
