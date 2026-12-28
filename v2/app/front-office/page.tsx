"use client";

import { TeamScreen } from "@/components/TeamScreen";
import DeskLink from "next/link";
import { useEffect, useMemo, useState } from "react";
import { READ_ONLY_HINT, useCanWrite, useGame } from "@/lib/store/game";
import { playerName, presentedOvr, projectedPotential } from "@/lib/core/ratings";
import { ownerSeasonGoal } from "@/lib/core/owner";
import { capOutlook } from "@/lib/view/capOutlook";
import { growthBonusLabel, focusGain, focusGainLabel, formatFocusGain } from "@/lib/view/focus";
import { formatMoney } from "@/lib/view/format";
import { playedSnaps } from "@/lib/core/season/stats";
import { teamRoster } from "@/lib/core/select";
import {
  MAX_FOCUS,
  MIN_BUCKET,
  NEUTRAL_SHARE,
  SCHEMES,
  STAFF_BUCKETS,
  STAFF_POINTS,
  Scheme,
  StaffBucket,
  canFocus, eligibleFocus,
  injuryRiskMultiplier,
  normaliseBudget,
  schemeById,
  schemeFit,
  staffBudget,
} from "@/lib/core/staff";
import { PRIVATE_VISIT_CAP } from "@/lib/core/scouting";
import { Player, StaffBudget } from "@/lib/core/types";
import { UNCOMMITTED_BUDGET_WARNING } from "@/lib/view/budgetLeave";
import { Term } from "@/components/Term";
import {
  Button, Card, Cell, cx, Empty, OvrBadge, Pill, PosBadge, Row, Stat, Table,
} from "@/components/ui";

/**
 * The front office.
 *
 * One pool of points, four places to put them, and no way to fund everything.
 * That is the whole screen and it is the whole strategy: every club in this
 * league has the same cap and the same hundred points, so the only thing
 * separating two front offices is what they decided mattered.
 *
 * Two rules about what is shown here.
 *
 * The consequences are stated in football, not in multipliers. "Your medical
 * staff is thin — expect more soft-tissue injuries" is a thing a general
 * manager would be told; `injuryRiskMultiplier = 1.23` is not. The one place
 * numbers do appear is where the player is being asked to compare two of his
 * own players against each other, because that is a comparison and prose makes
 * comparisons worse.
 *
 * And nothing here decides anything. `normaliseBudget` owns what a legal
 * allocation is, `schemeFit` owns who suits an identity, and this screen only
 * reads them — the same split the trade screen keeps with `evaluateOffer`.
 */

const BUCKET_LABEL: Record<StaffBucket, string> = {
  development: "Player Development",
  scouting: "Scouting",
  training: "Training & Medical",
  scheme: "Scheme Installation",
};

const BUCKET_BLURB: Record<StaffBucket, string> = {
  development:
    "Coaches who make players better. Fund it broadly and the whole roster grows faster; concentrate it and one man can reach a level he was never going to reach on his own.",
  scouting:
    "Eyes on the draft class. Funding the desk changes how well your people read a prospect; the calendar still decides when they can look, and every club gets the same 30 official visits.",
  training:
    "Strength staff, medical staff, sports science. Fewer soft-tissue injuries, quicker returns, and bodies that age a little more slowly.",
  scheme:
    "Practice time spent installing your identity. A committed scheme makes the players who suit it play above their rating — and the ones who don't play below it.",
};

/** Plain-language read on what a share currently buys. */
function verdict(bucket: StaffBucket, share: number): { text: string; tone: "good" | "bad" | "warn" | "default" } {
  const rel = share / NEUTRAL_SHARE;
  if (bucket === "training") {
    if (rel >= 1.6) return { text: "Best in the league. Your stars stay on the field.", tone: "good" };
    if (rel >= 1.15) return { text: "Well staffed. Fewer soft-tissue problems than most.", tone: "good" };
    if (rel <= 0.5) return { text: "Skeletal. You will lose people you cannot afford to lose.", tone: "bad" };
    if (rel <= 0.85) return { text: "Thin. Expect more time missed than the league average.", tone: "warn" };
    return { text: "League average.", tone: "default" };
  }
  if (bucket === "development") {
    if (rel >= 1.6) return { text: "A development factory. Young players get considerably better here.", tone: "good" };
    if (rel >= 1.15) return { text: "Strong. Your projects have a real chance.", tone: "good" };
    if (rel <= 0.5) return { text: "Nobody is coaching anybody up. What you draft is what you get.", tone: "bad" };
    if (rel <= 0.85) return { text: "Light. Players will tend to stall short of what they could be.", tone: "warn" };
    return { text: "League average.", tone: "default" };
  }
  if (bucket === "scouting") {
    if (rel >= 1.6) return { text: "You will go into the draft knowing more than anyone.", tone: "good" };
    if (rel >= 1.15) return { text: "A good look at the class.", tone: "good" };
    if (rel <= 0.5) return { text: "You are drafting nearly blind.", tone: "bad" };
    if (rel <= 0.85) return { text: "You will be guessing on more of the board than you would like.", tone: "warn" };
    return { text: "League average.", tone: "default" };
  }
  if (rel >= 1.6) return { text: "A hard identity. Fit will decide who plays.", tone: "good" };
  if (rel >= 1.15) return { text: "A clear identity your players are built around.", tone: "good" };
  if (rel <= 0.5) return { text: "You do not really have a scheme, just a depth chart.", tone: "bad" };
  if (rel <= 0.85) return { text: "Loosely installed. The identity is mostly on paper.", tone: "warn" };
  return { text: "League average.", tone: "default" };
}

function fitWord(fit: number): { label: string; tone: "good" | "bad" | "warn" | "default" } {
  if (fit >= 0.45) return { label: "Ideal", tone: "good" };
  if (fit >= 0.15) return { label: "Fits", tone: "good" };
  if (fit <= -0.45) return { label: "Wrong fit", tone: "bad" };
  if (fit <= -0.15) return { label: "Awkward", tone: "warn" };
  return { label: "Neutral", tone: "default" };
}

export default function FrontOfficePage() {
  const canWrite = useCanWrite();
  const state = useGame((s) => s.state);
  const apply = useGame((s) => s.apply);
  const busy = useGame((s) => s.busy || s.simming);
  const [sortByLift, setSortByLift] = useState(false);
  const [draft, setDraft] = useState<StaffBudget | null>(null);

  const team = state ? state.teams[state.userTeamId] : null;
  const saved = team ? staffBudget(team) : null;
  const budget = draft ? normaliseBudget(draft) : saved;

  const roster = useMemo(
    () => (state && team ? teamRoster(state, team.id) : []),
    [state, team]
  );

  /**
   * Who is worth developing.
   *
   * Sorted by how much of him is still unrealised, because that is the whole
   * question the development staff answers — a 31-year-old who has been what he
   * is for six years cannot be coached into anything.
   */
  const projects = useMemo(
    () =>
      roster
        .filter(canFocus)
        .map((p) => {
          const room = projectedPotential(p, state?.history, state?.developmentReview) - presentedOvr(p.pos, p.ovr);
          return { p, room };
        })
        .sort((a, b) => b.room - a.room || a.p.id - b.p.id),
    [roster, state?.history]
  );

  const dirty = !!(
    budget && saved && STAFF_BUCKETS.some((k) => Math.round(budget[k]) !== Math.round(saved[k]))
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = UNCOMMITTED_BUDGET_WARNING;
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href === "/front-office") return;
      if (window.confirm(UNCOMMITTED_BUDGET_WARNING)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  if (!state || !team || !budget || !saved) {
    return <Empty title="No franchise loaded" hint="Start or load a save first." />;
  }

  const focus = eligibleFocus(state, team);
  const openSlots = MAX_FOCUS - focus.length;
  const priorities = roster.filter(p => focus.includes(p.id));
  const comparisons = projects.map(project => {
    const on = focus.includes(project.p.id);
    const count = on ? focus.length : Math.min(MAX_FOCUS, focus.length + 1);
    return { ...project, on, lift: focusGain(state, project.p, count) };
  });
  if (sortByLift) comparisons.sort((a, b) => b.lift - a.lift || b.room - a.room || a.p.id - b.p.id);
  const target = team.owner ? ownerSeasonGoal(state, team.id) : null;
  const next = capOutlook(state).projections[0];
  const replacementBalance = next.room - next.starters.reduce((sum, r) => sum + r.cost, 0);
  const totalNow = STAFF_BUCKETS.reduce((a, k) => a + budget[k], 0);

  const setBucket = (bucket: StaffBucket, value: number) => {
    // Everything else absorbs the change proportionally, so the pool always
    // adds up and the player never has to do the arithmetic themselves.
    const next = { ...budget, [bucket]: value } as StaffBudget;
    const others = STAFF_BUCKETS.filter((k) => k !== bucket);
    // Reserve the floors first. Round running shares so the final bucket
    // takes only the remainder, without changing the user's selected value.
    const room = STAFF_POINTS - value - MIN_BUCKET * others.length;
    const excess = others.reduce((sum, k) => sum + budget[k] - MIN_BUCKET, 0);
    let cumulative = 0, allocated = 0;
    for (const k of others) {
      cumulative += excess ? budget[k] - MIN_BUCKET : 1;
      const target = Math.round(room * cumulative / (excess || others.length));
      next[k] = MIN_BUCKET + target - allocated;
      allocated = target;
    }
    setDraft(next);
  };

  const commit = () => {
    const final = normaliseBudget(budget);
    const accepted = apply((s) => {
      s.teams[s.userTeamId].staff = final;
      return "Staff budget set";
    });
    if (accepted) setDraft(null);
  };

  const toggleFocus = (p: Player) => {
    apply((s) => {
      const t = s.teams[s.userTeamId];
      const cur = eligibleFocus(s, t);
      const current = s.players.find(player => player.id === p.id);
      if (current?.teamId !== t.id || !canFocus(current)) return "This player is no longer eligible for focus.";
      if (cur.includes(p.id)) {
        t.devFocus = cur.filter((x) => x !== p.id);
        return `${playerName(p)} is no longer a development priority`;
      }
      if (cur.length >= MAX_FOCUS) {
        return `You can only build around ${MAX_FOCUS} players. Drop somebody first.`;
      }
      t.devFocus = [...cur, p.id];
      return `The staff is building around ${playerName(p)}`;
    });
  };

  const pickScheme = (scheme: Scheme) => {
    apply((s) => {
      const t = s.teams[s.userTeamId];
      if (scheme.side === "offense") t.offScheme = scheme.id;
      else t.defScheme = scheme.id;
      return `${scheme.name} installed`;
    });
  };

  const offScheme = schemeById(team.offScheme);
  const defScheme = schemeById(team.defScheme);

  /** How the current identity reads across the men who actually play. */
  const fitRows = useMemo(() => {
    return roster
      .map((p) => {
        const s = p.teamId !== null ? (["QB", "RB", "WR", "TE", "OT", "OG", "C"] as string[]).includes(p.pos) ? offScheme : defScheme : null;
        return { p, scheme: s, fit: schemeFit(p, s) };
      })
      .filter((r) => r.fit !== 0)
      .sort((a, b) => b.fit - a.fit);
  }, [roster, offScheme, defScheme]);

  const bestFits = fitRows.slice(0, 5);
  const worstFits = fitRows.slice(-5).reverse();

  return (
    <TeamScreen compact team={team} title="Front Office"
      links={<>
        <DeskLink href="/staff">Staff</DeskLink>
        <DeskLink href="/draft">Draft</DeskLink>
        <DeskLink href="/trades">Trades</DeskLink>
        <DeskLink href="/free-agency">Free Agency</DeskLink>
      </>}>

      <nav aria-label="GM desk" className="gm-desk">
        <DeskLink href="/staff">
          <small>{state.season} owner target</small>
          <strong>{target ? `${target.expectedWins} wins` : "Staff outlook"}</strong>
          {state.phase.startsWith("offseason") ? "Next target set at preseason" : "Review job security"} →
        </DeskLink>
        <a href="#development">
          <small>Development focus</small>
          <strong>{focus.length} of {MAX_FOCUS} selected</strong>
          {focus.length ? priorities.map(p => p.lastName).join(" · ") : "Choose priorities"} →
        </a>
        <DeskLink href="/finances#future">
          <small>{next.season} cap outlook</small>
          <strong>{next.starters.length} expiring starter{next.starters.length === 1 ? "" : "s"}</strong>
          {formatMoney(next.room)} projected room →
          {next.starters.length > 0 && <span className="block text-xs">After estimated replacements · {formatMoney(Math.abs(replacementBalance))} {replacementBalance < 0 ? "shortfall" : "left"}</span>}
        </DeskLink>
      </nav>
      <details className="decision-filters" open={state.phase.startsWith("offseason")}>
        <summary className="py-2">Staff Budget · {dirty ? "Uncommitted changes" : "Committed"} · {offScheme?.name} / {defScheme?.name}</summary>
      <Card
        id="budget"
        title={<Term k="staffBudget">Staff Budget</Term>}
        subtitle={`Allocate ${STAFF_POINTS} points across four departments.`}
        actions={
          dirty ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>Discard</Button>
              <Button writes size="sm" disabled={busy} onClick={commit}>Commit budget</Button>
            </>
          ) : (
            <Pill>Committed</Pill>
          )
        }
      >
        {busy && <p role="status" className="mb-3 text-xs text-[var(--color-muted)]">Simulation in progress. Budget edits stay on this page; commit them when it finishes.</p>}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {STAFF_BUCKETS.map((bucket) => {
            const points = budget[bucket];
            const share = totalNow > 0 ? points / totalNow : NEUTRAL_SHARE;
            const v = verdict(bucket, share);
            return (
              <div key={bucket}>
                <div className="flex items-baseline justify-between gap-3 mb-1">
                  <div className="text-sm font-medium">{BUCKET_LABEL[bucket]}</div>
                  <div className="tnum text-sm text-[var(--color-muted)]">
                    {Math.round(points)} pts
                    <span className="text-[var(--color-faint)]"> · {Math.round(share * 100)}%</span>
                  </div>
                </div>
                <input
                  type="range"
                  min={MIN_BUCKET}
                  max={STAFF_POINTS - MIN_BUCKET * (STAFF_BUCKETS.length - 1)}
                  value={Math.round(points)}
                  onChange={(e) => setBucket(bucket, Number(e.target.value))}
                  className="w-full accent-[var(--color-accent)]"
                  aria-label={BUCKET_LABEL[bucket]}
                />
                <p
                  className={cx(
                    "text-xs mt-1 font-medium",
                    v.tone === "good" && "text-[var(--color-good)]",
                    v.tone === "bad" && "text-[var(--color-bad)]",
                    v.tone === "warn" && "text-[var(--color-warn)]"
                  )}
                >
                  {v.text}
                </p>
              </div>
            );
          })}
        </div>

        <details className="decision-filters mt-3">
          <summary>Budget effects · {offScheme?.name} / {defScheme?.name}</summary>
          <div className="grid gap-3 sm:grid-cols-2 mt-3 text-xs text-[var(--color-muted)]">
            {STAFF_BUCKETS.map(bucket => <p key={bucket}><b>{BUCKET_LABEL[bucket]}</b> · {BUCKET_BLURB[bucket]}</p>)}
          </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-5">
          <Stat
            label="Private visits"
            value={PRIVATE_VISIT_CAP}
            sub="League limit each season"
          />
          <Stat
            label="Injury risk"
            value={`${Math.round(injuryRiskMultiplier({ ...team, staff: normaliseBudget(budget) }) * 100)}%`}
            sub="of league average"
            tone={
              injuryRiskMultiplier({ ...team, staff: normaliseBudget(budget) }) > 1.05
                ? "bad"
                : injuryRiskMultiplier({ ...team, staff: normaliseBudget(budget) }) < 0.95
                ? "good"
                : undefined
            }
          />
          <Stat label="Building around" value={`${focus.length} / ${MAX_FOCUS}`} sub="Players selected" />
          <Stat label="Identity" value={offScheme?.name ?? "—"} sub={defScheme?.name ?? "—"} />
        </div>
        </details>
      </Card>
      </details>

      <Card
        id="development"
        className="scroll-mt-24"
        title="Development Focus"
        subtitle={`${openSlots} open ${openSlots === 1 ? "slot" : "slots"} · Select a priority again to remove it.`}
      >
        {projects.length === 0 ? (
          <Empty title="Nobody left to develop" hint="No player has growth room before reaching peak age next offseason." />
        ) : (
          <>
            <div aria-live="polite" className="mb-3 space-y-2">
              <p className="text-sm font-medium">Offseason growth rate bonus per player</p>
              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: MAX_FOCUS }, (_, i) => {
                  const count = i + 1;
                  const active = focus.length === count;
                  return (
                    <div key={count} aria-current={active || undefined}
                      className={cx("rounded-lg border p-2 text-center", active ? "border-[var(--color-accent)] bg-[var(--color-accent)]/10" : "border-[var(--color-line-soft)]")}>
                      <div className="text-xs">{count} {count === 1 ? "player" : "players"}</div>
                      <strong className="tnum text-lg">{growthBonusLabel(team, count)}</strong>
                      {active && <div className="text-xs font-semibold">Active</div>}
                    </div>
                  );
                })}
              </div>
              {priorities.length > 0 ? (
                <div className="flex flex-wrap gap-2 text-sm">
                  {priorities.map(p => <DeskLink key={p.id} href={`/player/${p.id}`} className="underline underline-offset-4">{playerName(p)} · {focusGainLabel(state, p, focus.length)} est.</DeskLink>)}
                </div>
              ) : <p className="text-sm">Add a player to give him the full bonus.</p>}
              {dirty && <p className="text-xs">These rates use your saved budget. Commit your budget to update them.</p>}
            </div>
            <p className="text-xs text-[var(--color-muted)]">Focused coaching is split equally. The percentages apply to growth speed. Focus gain estimates the extra OVR next offseason. Actual gains vary.</p>
            <details className="decision-filters mb-3">
              <summary>How development works</summary>
              {state.economyVersion === 2 && (
                <p className="mt-2">Give young backs, receivers, tight ends and defensive backs snaps early. They tend to peak sooner and decline faster. Quarterbacks can hold their level for several seasons after growth ends.</p>
              )}
              <p className="mt-2">Upside estimates total growth before peak age without focus. Only players with growth room next offseason qualify. For returning players, last offseason’s results can move the estimate up or down. Small gains can show as &lt;1 even when the rounded potential equals overall.</p>
              <p className="mt-2">Focus estimates use your current staff, budget and snaps played, up to 700. The baseline stays fixed so you can compare players.</p>
            </details>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--color-muted)]">
                {focus.length === MAX_FOCUS ? "Other players show the gain if you swap a priority." :
                  focus.length ? "Priorities show their current bonus. Others show what they’d gain if added." :
                    "Compare each player as your only priority."}
              </p>
              <Button size="sm" variant="ghost" onClick={() => setSortByLift(!sortByLift)}>
                {sortByLift ? "Sort by upside" : "Sort by focus gain"}
              </Button>
            </div>
            <Table head={["Focus", "Pos", "Player", "Age", "OVR", "Upside", "Snaps", "Focus gain"]}
              cols={["key", "sm", "key", "sm", "key", "sm", "key", "sm"]}>
              {comparisons.map(({ p, room, on, lift }) => {
                const gain = formatFocusGain(lift);
                return (
                  <Row key={p.id} highlight={on}>
                    <Cell align="left">
                      <Button writes
                        size="sm"
                        disabled={busy || (!on && focus.length >= MAX_FOCUS)}
                        variant={on ? "default" : "ghost"}
                        onClick={() => toggleFocus(p)}
                        title={on ? "Stop building around him" : "Build around him"}
                      >
                        {on ? "Priority" : "Add"}
                      </Button>
                    </Cell>
                    <Cell align="left"><PosBadge pos={p.pos} /></Cell>
                    <Cell align="left">
                      <DeskLink href={`/player/${p.id}`} className="underline underline-offset-4">{playerName(p)}</DeskLink>
                      <span className="block sm:hidden text-xs text-[var(--color-muted)]">
                        {p.pos} · {p.age} yr · <strong className="whitespace-nowrap">{room > 0 ? `+${room}` : "<1"} upside</strong>
                      </span>
                      <span className="block sm:hidden text-xs font-medium text-[var(--color-good)]">Focus · {gain}</span>
                    </Cell>
                    <Cell>{p.age}</Cell>
                    <Cell><OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" /></Cell>
                    <Cell>{room > 0 ? `+${room}` : "<1"}</Cell>
                    <Cell>{playedSnaps(p, state.season)}</Cell>
                    <Cell>{gain}</Cell>
                  </Row>
                );
              })}
            </Table>
          </>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        {(["offense", "defense"] as const).map((side) => {
          const current = side === "offense" ? offScheme : defScheme;
          return (
            <Card
              key={side}
              title={side === "offense" ? "Offensive Identity" : "Defensive Identity"}
              subtitle={current?.blurb}
            >
              <div className="space-y-2">
                {SCHEMES.filter((s) => s.side === side).map((s) => {
                  const on = current?.id === s.id;
                  // How this identity would read across the roster you have.
                  const scores = roster.map((p) => schemeFit(p, s)).filter((f) => f !== 0);
                  const suits = scores.filter((f) => f >= 0.15).length;
                  const misfits = scores.filter((f) => f <= -0.15).length;
                  return (
                    <button
                      key={s.id}
                      disabled={busy || !canWrite}
                      title={canWrite ? undefined : READ_ONLY_HINT}
                      onClick={() => pickScheme(s)}
                      className={cx(
                        "w-full text-left px-3 py-2.5 rounded-lg border transition-colors",
                        on
                          ? "border-[var(--color-accent)] bg-[var(--color-accent-dim)]"
                          : "border-[var(--color-line-soft)] bg-[var(--color-surface-2)] hover:border-[var(--color-line)]"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{s.name}</span>
                        <span className="text-xs tnum text-[var(--color-muted)]">
                          <span className="text-[var(--color-good)]">{suits} suit</span>
                          {" · "}
                          <span className="text-[var(--color-bad)]">{misfits} don&apos;t</span>
                        </span>
                      </div>
                      <p className="text-xs text-[var(--color-muted)] mt-0.5">{s.blurb}</p>
                    </button>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </div>

      <Card
        title="Who Your Scheme Suits"
        subtitle="Fit is measured against what the position is graded on, so a lesser player can suit an identity better than a better one."
      >
        {fitRows.length === 0 ? (
          <Empty title="No opinions yet" hint="Install an identity to see who it suits." />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { label: "Built for it", rows: bestFits },
              { label: "Playing out of position", rows: worstFits },
            ].map(({ label, rows }) => (
              <div key={label}>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">{label}</div>
                <Table head={["Pos", "Player", "OVR", "Fit"]}>
                  {rows.map(({ p, fit }) => {
                    const w = fitWord(fit);
                    return (
                      <Row key={p.id}>
                        <Cell align="left"><PosBadge pos={p.pos} /></Cell>
                        <Cell align="left">{playerName(p)}</Cell>
                        <Cell><OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" /></Cell>
                        <Cell><Pill tone={w.tone}>{w.label}</Pill></Cell>
                      </Row>
                    );
                  })}
                </Table>
              </div>
            ))}
          </div>
        )}
      </Card>
    </TeamScreen>
  );
}
