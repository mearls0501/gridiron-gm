"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BETA_BANNER_KEY, BETA_PAGE } from "@/lib/view/betaNotes";

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(BETA_BANNER_KEY) === "1";
  } catch {
    // Storage blocked (private mode, policy): show the banner; it is harmless.
    return false;
  }
}

function writeDismissed(): void {
  try {
    window.localStorage.setItem(BETA_BANNER_KEY, "1");
  } catch {
    // Nothing to do: it simply shows again next visit.
  }
}

/**
 * One-time welcome on the Hub pointing at /beta. Hidden until mounted so the
 * server render and the first client render agree; closing it, or following
 * the link, stores the dismissal in localStorage.
 */
export function BetaBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(!readDismissed());
  }, []);
  if (!show) return null;
  const dismiss = () => {
    writeDismissed();
    setShow(false);
  };
  return (
    <div
      data-beta-banner
      className="flex items-start gap-3 bg-[var(--color-surface)] border border-[var(--color-line)] rounded-xl px-4 py-3 text-sm"
    >
      <p className="flex-1 min-w-0">
        Welcome to the closed beta.{" "}
        <Link href={BETA_PAGE} onClick={writeDismissed} className="text-[var(--color-accent)] hover:underline">
          See what&apos;s new, known issues and how to report a problem
        </Link>
        .
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss beta notice"
        className="tap shrink-0 text-[var(--color-muted)] hover:text-[var(--color-text)] cursor-pointer"
      >
        ✕
      </button>
    </div>
  );
}
