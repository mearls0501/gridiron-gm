"use client";

import Link from "next/link";
import { buildLabel } from "@/lib/view/bugReport";
import { leagueYear } from "@/lib/view/leagueYear";
import { franchiseCalendar } from "@/lib/view/franchiseCalendar";
import { FranchiseCalendar } from "./FranchiseCalendar";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { toastDismissApplies } from "@/lib/store/simToast";
import { forcedMoveKeepsRoute, isStandaloneRoute, showNewGameScreen } from "@/lib/view/newGameRoute";
import { computeRecords, recordString } from "@/lib/core/select";
import { formatMoney } from "@/lib/view/format";
import { screenCap } from "@/lib/view/resignStep";
import { isPendingForcedMove } from "@/lib/core/owner";
import type { GameState } from "@/lib/core/types";
import { seasonReviewInNav } from "@/lib/view/phaseAction";
import { installErrorCapture } from "@/lib/view/bugReport";
import { guideStepForPath } from "@/lib/view/firstHub";
import { markGuideStep } from "@/lib/view/guideProgress";
import { PHASE_LABEL, phaseHeading } from "@/lib/view/leagueYear";
import { cx, TeamMark } from "./ui";
import { NewGameScreen } from "./NewGameScreen";
import { ReadOnlyBanner, useSaveGuard } from "./SaveGuard";
import { capSpaceTone } from "@/lib/view/tone";

// Module scope, not an effect: a crash in the shell's first render happens
// before any effect runs, and the bug report should still carry it.
installErrorCapture();

/**
 * App shell: navigation, phase banner, and the guard that keeps every screen
 * from having to defend against a null franchise.
 *
 * Every route in the app is reachable from this nav. Nothing is admin-only and
 * nothing 404s — the previous build shipped 13 dead nav links and hid the
 * season-advance control on an admin page.
 */

type NavLink = { href: string; label: string };
type NavGroup = { title: string; links: NavLink[] };

const NAV_GROUPS: NavGroup[] = [
  { title: "Team", links: [
    { href: "/week", label: "This Week" },
    { href: "/roster", label: "Roster" },
    { href: "/depth-chart", label: "Depth Chart" },
    { href: "/staff", label: "Staff" },
    { href: "/schedule", label: "Schedule" },
  ] },
  { title: "Front Office", links: [
    { href: "/front-office", label: "Front Office" },
    { href: "/finances", label: "Finances" },
    { href: "/free-agency", label: "Free Agency" },
    { href: "/trades", label: "Trades" },
  ] },
  { title: "Scouting", links: [
    { href: "/draft", label: "Draft" },
    { href: "/glossary", label: "Glossary" },
  ] },
  { title: "League", links: [
    { href: "/league", label: "League" },
    { href: "/standings", label: "Standings" },
    { href: "/playoffs", label: "Playoffs" },
    { href: "/stats", label: "Stats" },
    { href: "/records", label: "Records" },
    { href: "/history", label: "History" },
  ] },
];

/** Phase names; the year comes from `phaseHeading` (lib/view/leagueYear.ts). */
export { PHASE_LABEL };

/** Play the Game exists only while there is a game to play; it joins "Team". */
function navGroups(phase: string): NavGroup[] {
  if (phase === "regular") {
    return NAV_GROUPS.map((g) =>
      g.title === "Team" ? { ...g, links: [...g.links, { href: "/play", label: "Play the Game" }] } : g
    );
  }
  // Season Review is the live phase: it joins "Team" so it is never only one hub link away.
  if (seasonReviewInNav(phase as GameState["phase"])) {
    return NAV_GROUPS.map((g) =>
      g.title === "Team" ? { ...g, links: [...g.links, { href: "/recap", label: "Season Review" }] } : g
    );
  }
  return NAV_GROUPS;
}

export function Shell({ children }: { children: ReactNode }) {
  const { state, hydrated, bootstrap, toast, error, setToast, setError, draftAlert, simming, savePending } = useGame();
  const pathname = usePathname();
  const router = useRouter();
  const [group, setGroup] = useState<string | null>(null);
  const header = useRef<HTMLElement>(null);
  const navOpen = group === "phone";
  useEffect(() => {
    if (!group) return;
    function dismiss(e: Event) {
      if (!header.current?.contains(e.target as Node)) setGroup(null);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      header.current?.querySelector<HTMLButtonElement>('button[aria-expanded="true"]')?.focus();
      setGroup(null);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [group]);
  useSaveGuard();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    setGroup(null);
  }, [pathname]);

  // First-season guide: opening the depth chart or finances ticks its step.
  const saveId = state?.id;
  const year = state && leagueYear(state);
  const [update,setUpdate] = useState("");
  useEffect(() => {
    if (!saveId || !year) return;
    try {
      const key = "ggm:versions:" + saveId;
      const history: string[] = JSON.parse(localStorage.getItem(key) ?? "[]");
      const version = buildLabel();
      const entry = year + " · " + version;
      const previous = history.at(-1);
      if (previous === entry) return;
      if (previous && !previous.endsWith(" · " + version)) setUpdate("Game updated to " + version);
      localStorage.setItem(key,JSON.stringify([...history,entry]));
    } catch { /* Browsers may disable optional version history. */ }
  },[saveId,year]);
  useEffect(() => {
    const step = guideStepForPath(pathname);
    if (step) markGuideStep(saveId, step);
  }, [pathname, saveId]);

  useEffect(() => {
    if (!state) return;
    if (!isPendingForcedMove(state) && !state.forcedMove?.retired) return;
    if (forcedMoveKeepsRoute(pathname)) return;
    router.replace("/forced-move");
  }, [state, pathname, router]);

  useEffect(() => {
    if (!toast) return;
    const shown = toast;
    const t = setTimeout(() => {
      if (toastDismissApplies(shown, useGame.getState().toast)) setToast(null);
    }, 4000);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  if (!hydrated) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-sm text-[var(--color-muted)]">Loading…</div>
      </div>
    );
  }

  if (!state && isStandaloneRoute(pathname)) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-6 animate-in">
        <Link href="/" className="tap inline-flex items-center text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] mb-4">
          ← Gridiron GM
        </Link>
        {children}
      </main>
    );
  }

  if (!state || showNewGameScreen(pathname, true)) {
    return <NewGameScreen onDone={() => router.replace("/")} />;
  }

  const team = state.teams[state.userTeamId];
  const rec = computeRecords(state).get(team.id)!;
  const cap = screenCap(state, team.id);
  const groups = navGroups(state.phase);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : href === "/play" ? pathname === "/play" : pathname.startsWith(href);

  const navLink = (n: NavLink) => (
    <Link key={n.href} href={n.href} aria-current={isActive(n.href) ? "page" : undefined}
      onClick={() => setGroup(null)} className="club-link">{n.label}</Link>
  );

  return (
    <div className="min-h-screen">
      <header ref={header} className="sticky top-0 z-40 bg-[var(--color-bg)]/95 backdrop-blur border-b border-[var(--color-line)]">
        <div className="max-w-[1400px] mx-auto px-4">
          <div className="club-bar">
            <Link href="/" aria-label="Franchise hub" onClick={() => setGroup(null)}><TeamMark team={team} size={40} /></Link>
            <div className="club-title min-w-0">
              <div className="text-sm font-semibold leading-tight truncate">
                {team.city} {team.name}
              </div>
              <div className="flex items-baseline gap-2 min-w-0 text-xs text-[var(--color-muted)] leading-tight tnum">
                <span className="truncate">
                  {state.phase === "regular"
                    ? <>{state.season} · <span className="hidden md:inline">Regular Season · </span>Week {state.week}</>
                    : state.phase === "offseason-final" || (state.phase === "offseason-draft" && state.draft?.complete)
                      ? `${state.season + 1} · ${franchiseCalendar(state).now}`
                      : phaseHeading(state.season, state.phase, " · ")}
                </span>
                <span data-record className="shrink-0 whitespace-nowrap">{recordString(rec)}</span>
              </div>
            </div>
            <nav className="hidden sm:flex club-nav" data-nav="bar" aria-label="Main"
              onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setGroup(null); }}>
              {navLink({ href: "/", label: "Hub" })}
              {groups.map((g) => (
                <div key={g.title} className="relative">
                  <button type="button" aria-label={`${g.title} menu`} aria-expanded={group === g.title}
                    aria-controls={group === g.title ? "club-links" : undefined}
                    className={cx("club-trigger", g.links.some(n => isActive(n.href)) && "selected")}
                    onClick={() => setGroup(group === g.title ? null : g.title)}>
                    {g.title}<span aria-hidden />
                  </button>
                  {group === g.title && (
                    <div id="club-links" className="club-dropdown">{g.links.map(navLink)}</div>
                  )}
                </div>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-3 shrink-0">
              <button
                type="button"
                className="sm:hidden text-xs font-medium px-2.5 py-1.5 rounded-md border border-[var(--color-line)] text-[var(--color-text)] cursor-pointer"
                aria-expanded={navOpen}
                aria-controls="phone-nav"
                onClick={() => setGroup(navOpen ? null : "phone")}
              >
                {navOpen ? "Close" : "Menu"}
              </button>
              <div className="hidden xl:block text-right">
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">Cap Space</div>
                <div
                  className={cx(
                    "text-xs font-semibold tnum",
                    `text-[var(--color-${capSpaceTone(cap.space)})]`
                  )}
                >
                  {formatMoney(cap.space)}
                </div>
              </div>
              <Link
                href="/saves"
                aria-label="Saves"
                className="tap inline-flex items-center text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors"
              >
                <span role="status">{savePending ? "Saving…" : "Saves"}</span>
              </Link>
              <Link
                href="/settings"
                className="tap inline-flex items-center text-xs text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors"
              >
                Settings
              </Link>
            </div>
          </div>

          {navOpen && (
            <nav id="phone-nav" className="sm:hidden club-mobile" data-nav="menu" aria-label="Main">
              {navLink({ href: "/", label: "Hub" })}
              <div className="grid grid-cols-2 gap-3">
                {groups.map((g) => (
                  <div key={g.title}>
                    <div className="club-category">{g.title}</div>
                    {g.links.map(navLink)}
                  </div>
                ))}
              </div>
            </nav>
          )}
        </div>
      </header>
      <ReadOnlyBanner />
      {update && <div role="status" className="text-sm p-3 text-center bg-[var(--color-surface-2)]">
        {update} · <Link href="/settings" className="underline">Version history</Link>{" "}
        <button onClick={()=>setUpdate("")}>Dismiss</button>
      </div>}
      {pathname !== "/draft" && state.phase === "offseason-draft" && (draftAlert || simming) &&
        <div role="status" className="text-center p-2 text-sm"><Link href="/draft" className="underline">
          {draftAlert ? "Draft paused for a trade-up decision" : "Draft in progress"} · Return to draft room
        </Link></div>}
      {!["/play", "/forced-move", "/saves", "/settings", "/week"].includes(pathname) && <FranchiseCalendar key={pathname} state={state} />}

      <main className="max-w-[1400px] mx-auto px-4 py-5 animate-in">{children}</main>

      {toast && (
        <div role="status" aria-live="polite" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 animate-up pointer-events-none">
          <div className="bg-[var(--color-surface-3)] border border-[var(--color-line)] rounded-lg px-4 py-2.5 text-sm shadow-xl">
            {toast}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 animate-up max-w-md">
          <div className="bg-[#3a1d1d] border border-[#5a2c2c] rounded-lg px-4 py-3 text-sm shadow-xl flex items-start gap-3">
            <span className="text-[var(--color-bad)]">{error}</span>
            <button
              onClick={() => setError(null)}
              aria-label="Dismiss"
              className="text-[var(--color-muted)] hover:text-[var(--color-text)] shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
