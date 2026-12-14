/**
 * Beta feedback plumbing: which build is running, the last errors the page
 * logged, and the bug-report file a tester sends back.
 *
 * Nothing here touches the network. The report is a file the tester
 * downloads and attaches by hand. No clock reads here either: the caller
 * stamps `createdAt` (see `downloadBugReport` in `lib/store/save.ts`).
 */

export interface BuildInfo {
  /** Git commit the bundle was built from, or "dev" when unknown. */
  sha: string;
  /** "production", "preview", or "local". */
  env: string;
  /** Branch the build came from, when the host reports one. */
  ref: string;
}

/** Baked in at build time by `next.config.ts`. */
export const BUILD: BuildInfo = {
  sha: process.env.NEXT_PUBLIC_BUILD_SHA || "dev",
  env: process.env.NEXT_PUBLIC_BUILD_ENV || "local",
  ref: process.env.NEXT_PUBLIC_BUILD_REF || "",
};

/** Short human label, e.g. "79bf5ec · production". */
export function buildLabel(build: BuildInfo = BUILD): string {
  const sha = build.sha === "dev" ? "dev" : build.sha.slice(0, 7);
  const ref = build.ref && build.ref !== "main" ? ` (${build.ref})` : "";
  return `${sha} · ${build.env}${ref}`;
}

// ---------------------------------------------------------------------------
// Recent errors: a small ring buffer, filled from console.error and uncaught
// errors, so a report carries what went wrong without the tester opening
// devtools.
// ---------------------------------------------------------------------------

export interface LoggedError {
  /** 1-based order within this page load. */
  seq: number;
  kind: "console" | "uncaught" | "rejection" | "boundary";
  message: string;
  path: string;
}

export const ERROR_LOG_LIMIT = 50;
const MESSAGE_LIMIT = 2000;

const log: LoggedError[] = [];
let seq = 0;

function describe(value: unknown): string {
  if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function recordError(kind: LoggedError["kind"], parts: unknown[], path = ""): void {
  const message = parts.map(describe).join(" ").slice(0, MESSAGE_LIMIT);
  seq += 1;
  log.push({ seq, kind, message, path });
  if (log.length > ERROR_LOG_LIMIT) log.splice(0, log.length - ERROR_LOG_LIMIT);
}

export function recentErrors(): LoggedError[] {
  return log.slice();
}

/** Test hook. */
export function clearErrorLog(): void {
  log.length = 0;
  seq = 0;
}

let installed = false;

/**
 * Wrap console.error and listen for uncaught errors. Idempotent; a no-op
 * outside the browser. The original console.error still runs.
 */
export function installErrorCapture(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const path = () => window.location?.pathname ?? "";
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      recordError("console", args, path());
    } catch {
      // Logging must never be the thing that breaks the page.
    }
    original(...args);
  };
  window.addEventListener("error", (e) => recordError("uncaught", [e.error ?? e.message], path()));
  window.addEventListener("unhandledrejection", (e) => recordError("rejection", [e.reason], path()));
}

// ---------------------------------------------------------------------------
// The report file.
// ---------------------------------------------------------------------------

export const BUG_REPORT_KIND = "gridiron-gm-bug-report";
export const BUG_REPORT_VERSION = 1;

export interface BugReport {
  kind: typeof BUG_REPORT_KIND;
  reportVersion: number;
  createdAt: string;
  build: BuildInfo;
  note: string;
  environment: { userAgent: string; url: string; viewport: string };
  errors: LoggedError[];
  /** Where `save` came from: the loaded franchise, the stored copy, or none. */
  saveSource: "memory" | "disk" | "none";
  /** The same encoded document Export Save writes, so it re-imports as-is. */
  save: Record<string, unknown> | null;
}

export function buildBugReport(input: {
  createdAt: string;
  note?: string;
  environment: BugReport["environment"];
  errors: LoggedError[];
  save: Record<string, unknown> | null;
  saveSource: BugReport["saveSource"];
  build?: BuildInfo;
}): BugReport {
  return {
    kind: BUG_REPORT_KIND,
    reportVersion: BUG_REPORT_VERSION,
    createdAt: input.createdAt,
    build: input.build ?? BUILD,
    note: (input.note ?? "").trim().slice(0, 4000),
    environment: input.environment,
    errors: input.errors.slice(-ERROR_LOG_LIMIT),
    saveSource: input.save ? input.saveSource : "none",
    save: input.save,
  };
}

export function bugReportFileName(saveName: string | null | undefined, build: BuildInfo = BUILD): string {
  const base = (saveName ?? "no-save").replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase();
  const sha = build.sha === "dev" ? "dev" : build.sha.slice(0, 7);
  return `bug-report-${base || "franchise"}-${sha}.json`;
}
