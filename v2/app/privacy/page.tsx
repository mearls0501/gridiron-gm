import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { BETA_PAGE, PRIVACY_DETAILS, PRIVACY_NOTE } from "@/lib/view/betaNotes";

export const metadata: Metadata = { title: "Privacy · Gridiron GM" };

/** The privacy note in full. Copy lives in `lib/view/betaNotes.ts`. */
export default function PrivacyPage() {
  return (
    <div className="space-y-4 max-w-3xl">
      <h1 className="text-lg font-semibold">Privacy</h1>
      <Card>
        <p className="text-sm font-medium">{PRIVACY_NOTE}</p>
        <div className="mt-3 space-y-2.5 text-sm text-[var(--color-muted)]">
          {PRIVACY_DETAILS.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
        <p className="mt-4 text-sm">
          <Link href={BETA_PAGE} className="text-[var(--color-accent)] hover:underline">Beta notes and how to report a problem</Link>
        </p>
      </Card>
    </div>
  );
}
