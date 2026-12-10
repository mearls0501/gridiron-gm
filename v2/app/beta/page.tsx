import type { Metadata } from "next";
import Link from "next/link";
import { Card, Pill } from "@/components/ui";
import { buildLabel } from "@/lib/view/bugReport";
import {
  BUG_REPORT_URL, FEEDBACK_URL, HOW_TO_REPORT, KNOWN_ISSUES, PRIVACY_PAGE, WHATS_NEW,
} from "@/lib/view/betaNotes";

export const metadata: Metadata = { title: "Beta notes · Gridiron GM" };

/**
 * Closed-beta notes: what's new, known issues, how to report a problem.
 * Content lives in `lib/view/betaNotes.ts`; edit it there each release.
 */
export default function BetaPage() {
  const fixing = KNOWN_ISSUES.filter((i) => i.status === "fixing");
  const known = KNOWN_ISSUES.filter((i) => i.status === "known");
  const linkCls = "text-[var(--color-accent)] hover:underline";
  return (
    <div className="space-y-4 max-w-3xl">
      <div>
        <h1 className="text-lg font-semibold">Beta notes</h1>
        <p className="text-xs text-[var(--color-muted)] mt-1">
          Thanks for testing. This is a small invited beta, so expect rough edges.{" "}
          <span className="whitespace-nowrap">
            Game version <span className="tnum" data-build>{buildLabel()}</span>
          </span>
        </p>
      </div>

      <Card title="What's new in this beta">
        <ul className="space-y-2.5 text-sm">
          {WHATS_NEW.map((item) => (
            <li key={item.title}>
              <span className="font-medium">{item.title}.</span>{" "}
              <span className="text-[var(--color-muted)]">{item.detail}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Known issues">
        {fixing.length > 0 && (
          <>
            <h3 className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">Being worked on</h3>
            <ul className="space-y-2 text-sm mb-4">
              {fixing.map((i) => (
                <li key={i.text} className="flex items-start gap-2">
                  <span className="shrink-0 mt-0.5"><Pill>Fixing</Pill></span>
                  <span>{i.text}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <h3 className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">Also known</h3>
        <ul className="space-y-2 text-sm list-disc pl-5 marker:text-[var(--color-faint)]">
          {known.map((i) => (
            <li key={i.text}>{i.text}</li>
          ))}
        </ul>
      </Card>

      <Card title="How to report a problem">
        <ol className="space-y-2 text-sm list-decimal pl-5 marker:text-[var(--color-faint)]">
          {HOW_TO_REPORT.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <Link href="/settings" className={linkCls}>Settings → Report a Problem</Link>
          <a href={BUG_REPORT_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            Open a bug report on GitHub ↗
          </a>
          <a href={FEEDBACK_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
            Send general feedback ↗
          </a>
          <Link href={PRIVACY_PAGE} className={linkCls}>Privacy</Link>
          <Link href="/glossary" className={linkCls}>Glossary</Link>
        </div>
      </Card>
    </div>
  );
}
