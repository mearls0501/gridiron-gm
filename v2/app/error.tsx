"use client";

import { CrashScreen } from "@/components/CrashScreen";

/** A screen threw while rendering. The shell and nav stay up around this. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CrashScreen error={error} reset={reset} />;
}
