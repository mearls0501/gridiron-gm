"use client";

import "./globals.css";
import { CrashScreen } from "@/components/CrashScreen";

/**
 * The shell itself threw (header, nav, or loading the franchise). This
 * replaces the root layout, so it brings its own <html> and <body>.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <CrashScreen error={error} reset={reset} />
      </body>
    </html>
  );
}
