"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CoachComparison } from "@/components/CoachComparison";
import { coachMarketForReview, planCoachChange } from "@/lib/view/coachComparison";
import { useGame } from "@/lib/store/game";
import {
  CoachPerson,
  CoachRole,
  Team,
} from "@/lib/core/types";
import {
  COACH_ROLES,
  ensureCoaches,
  roleLabel,
  staffSlot,
} from "@/lib/core/coaches";
import { ensureOwners, isPendingForcedMove, ownerJobView, patienceScaleLabel } from "@/lib/core/owner";
import { ownerCardPace, ownerMarginSub } from "@/lib/view/ownerPace";
import { schemeById } from "@/lib/core/staff";
import { coachTermLabel, staffCardFields } from "@/lib/view/staffDesk";
import {
  leanWord,
  lensWord,
  roleWord,
  scoutRecordText,
  scoutRecords,
  userScouts,
} from "@/lib/core/scoutStaff";
import { formatMoney } from "@/lib/core/select";
import {
  Button, Card, Cell, Empty, Pill, Row, Stat, Table, TeamMark,
} from "@/components/ui";

/**
 * The people desk: HC / OC / DC / STC and the owner.
 *
 * Staff budget / schemes still live on /front-office. This page is the
 * named coaches and the owner whose patience makes `firingEnabled` real.
 */

const ROLE_TITLE: Record<CoachRole, string> = {
  hc: "Head Coach",
  oc: "Offensive Coordinator",
  dc: "Defensive Coordinator",
  stc: "Special Teams Coordinator",
};

function schemeName(id: string | undefined): string {
  return schemeById(id)?.name ?? "—";
}

function CoachCard({
  person,
  role,
  season,
  canEdit,
  onFire,
  onHire,
}: {
  person: CoachPerson | undefined;
  role: CoachRole;
  season: number;
  canEdit: boolean;
  onFire: () => void;
  onHire: () => void;
}) {
  const fields = staffCardFields(role);
  const term = person ? coachTermLabel(person, season) : null;
  const dials = person
    ? ([
        ["Off", person.offense],
        ["Def", person.defense],
        ["Dev", person.development],
        ["Agg", person.aggression],
        ["Pass", person.passBias >= 0 ? `+${person.passBias.toFixed(2)}` : person.passBias.toFixed(2)],
        ["Shad", person.shadowTendency.toFixed(2)],
      ] as const).filter(([k]) => fields.dials.includes(k))
    : [];
  return (
    <Card
      title={ROLE_TITLE[role]}
      subtitle={person ? person.name : "Vacant"}
      actions={
        canEdit ? (
          person ? (
            <div className="flex flex-wrap gap-1"><Button size="sm" onClick={onHire}>Compare replacements</Button><Button size="sm" variant="danger" onClick={onFire}>Fire</Button></div>
          ) : (
            <Button size="sm" variant="primary" onClick={onHire}>Hire</Button>
          )
        ) : undefined
      }
    >
      {!person || !term ? (
        <Empty title="This chair is empty" hint="Hire from the market, or wait for the offseason carousel to run." />
      ) : (
        <div className="space-y-3">
          <div className={fields.scheme ? "grid gap-2 sm:grid-cols-3" : "grid gap-2 sm:grid-cols-2"}>
            <Stat label="Contract" value={term.value} sub={term.sub} />
            <Stat label="Salary" value={formatMoney(person.salary)} sub="cash / year · not cap" />
            {fields.scheme && <Stat label="Scheme" value={schemeName(person.scheme)} />}
          </div>
          <div className={fields.dials.length > 4 ? "grid grid-cols-3 gap-2 text-center sm:grid-cols-6" : "grid grid-cols-2 gap-2 text-center sm:grid-cols-4"}>
            {dials.map(([k, v]) => (
              <div key={k} className="rounded-lg border border-[var(--color-line-soft)] bg-[var(--color-surface-2)] px-2 py-2">
                <div className="text-[10px] uppercase tracking-wider text-[var(--color-faint)]">{k}</div>
                <div className="tnum text-sm font-semibold mt-0.5">{v}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export default function StaffPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const busy = useGame((s) => s.busy || s.simming);
  const apply = useGame((s) => s.apply);
  const [viewId, setViewId] = useState<number | null>(null);
  const [hiring, setHiring] = useState<{ role: CoachRole; rev: number; market: CoachPerson[] } | null>(null);
  const [compared, setCompared] = useState<number[]>([]);
  const [review, setReview] = useState<{ role: CoachRole; coachId: number | null; rev: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (review && !dialog.current?.open) dialog.current?.showModal(); }, [review]);
  const plan = useMemo(() => state && review ? planCoachChange(state, review.role, review.coachId) : null, [state, rev, review]);

  useEffect(() => {
    if (!state) return;
    if (state.teams[state.userTeamId]?.coaches && state.teams[state.userTeamId]?.owner) return;
    apply((s) => { ensureCoaches(s); ensureOwners(s); });
  }, [state, apply]);

  const teamId = viewId ?? state?.userTeamId ?? 0;
  const team: Team | undefined = state?.teams[teamId];
  const mine = teamId === state?.userTeamId;
  const job = state ? ownerJobView(state, teamId) : null;
  const pace = state && job ? ownerCardPace(state, teamId, job) : null;

  const market = hiring?.market ?? [];
  function openMarket(role: CoachRole) {
    if (!state) return;
    const pool = coachMarketForReview(state, role);
    setHiring({ role, rev, market: pool }); setCompared(pool.slice(0, 2).map((c) => c.id));
  }

  if (!state || !team) return null;
  void rev;

  const seatTone =
    job?.seat === "fired" ? "bad" : job?.seat === "hot" ? "warn" : job?.seat === "watched" ? "accent" : "good";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">Staff</h1>
          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            Head coach, coordinators, and the owner. An empty coordinator chair costs the club. Budget still lives on Front Office.
          </p>
        </div>
        <label className="text-xs text-[var(--color-muted)] flex items-center gap-2">
          Club
          <select
            className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1 text-sm text-[var(--color-text)]"
            value={teamId}
            onChange={(e) => { setViewId(Number(e.target.value)); setHiring(null); setReview(null); }}
          >
            {state.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.city} {t.name}{t.id === state.userTeamId ? " · you" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-3">
        <TeamMark team={team} size={40} />
        <div className="grid flex-1 gap-2 sm:grid-cols-3">
          <Stat label="Head coach" value={staffSlot(team, "hc")?.name ?? "Vacant"} />
          <Stat label="Owner" value={team.owner?.name ?? "—"} />
          <Stat
            label="Job security"
            value={job ? (job.firingEnabled ? job.seat : "guaranteed") : "—"}
            tone={job?.firingEnabled ? (job.seat === "safe" ? "good" : job.seat === "fired" ? "bad" : "warn") : "good"}
          />
        </div>
      </div>

      {job && pace && (
        <Card
          title={`Owner · ${job.owner.name}`}
          subtitle={`${job.posture} club · expects about ${job.expectedWins} wins`}
          actions={<Pill tone={seatTone}>{job.firingEnabled ? job.seat : "firing off"}</Pill>}
        >
          <div className="grid gap-2 sm:grid-cols-4 mb-3">
            <Stat label="Patience" value={job.owner.patience.toFixed(2)} sub={patienceScaleLabel()} />
            <Stat
              label="Weighted wins"
              value={pace.weightedWins.toFixed(1)}
              sub={ownerMarginSub(job, pace)}
            />
            <Stat
              label="Last season"
              value={job.recentWins == null ? "—" : job.recentWins.toFixed(job.recentWins % 1 ? 1 : 0)}
              sub={`${job.seasonsWithGm} season${job.seasonsWithGm === 1 ? "" : "s"} in the chair`}
            />
            <Stat
              label="Would fire"
              value={job.wouldFire ? "yes" : "no"}
              tone={job.wouldFire ? "bad" : "good"}
            />
          </div>
          <p className="text-sm text-[var(--color-muted)]">{job.line}</p>
          {isPendingForcedMove(state) && (
            <p className="text-sm text-[var(--color-bad)] mt-2">
              Forced move is on the desk — <a className="underline" href="/forced-move">take an open chair or retire</a>.
            </p>
          )}
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {COACH_ROLES.map((role) => (
          <CoachCard
            key={role}
            role={role}
            season={state.season}
            person={staffSlot(team, role)}
            canEdit={mine && !busy}
            onFire={() => setReview({ role, coachId: null, rev })}
            onHire={() => openMarket(role)}
          />
        ))}
      </div>

      {mine && (
        <Card
          title="College scouting"
          subtitle="Five people. Lenses and leans, not grades. Accuracy is the scouting share of the staff budget."
        >
          <div className="space-y-3">
            {(() => {
              const records = scoutRecords(state);
              return userScouts(state).map((scout) => {
              const record = records.find((r) => r.scoutId === scout.id);
              return (
                <div key={scout.id} className="border-b border-[var(--color-line-soft)] pb-3 last:border-0 last:pb-0">
                  <div className="text-sm font-medium">{scout.name}</div>
                  <div className="text-xs text-[var(--color-muted)] mt-0.5">
                    {roleWord(scout)} · {leanWord(scout.lean)} · {lensWord(scout)}
                  </div>
                  <div className="text-xs text-[var(--color-faint)] mt-1">
                    {record ? scoutRecordText(record) : "No draft picks on file."}
                  </div>
                </div>
              );
            });
            })()}
          </div>
        </Card>
      )}

      {hiring && mine && (
        <Card
          title={`Hire a ${ROLE_TITLE[hiring.role]}`}
          subtitle="Compare candidates and the incumbent before reviewing a hire."
          actions={<Button size="sm" variant="ghost" onClick={() => setHiring(null)}>Close</Button>}
        >
          {hiring.rev !== rev && <p className="text-sm text-[var(--color-warn)] mb-3">The franchise changed. Close and reopen this market.</p>}
          {market.length > 0 && <div className="space-y-3 mb-4">
            <div className="flex flex-wrap gap-3">{[0, 1].map((slot) => <label key={slot} className="text-xs">Comparison {slot === 0 ? "A" : "B"} <select className="bg-[var(--color-surface-2)] p-2 rounded max-w-full" value={compared[slot] ?? ""} onChange={(e) => setCompared((ids) => { const next = [...ids]; next[slot] = Number(e.target.value); return next; })}>{market.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}</div>
            <CoachComparison state={state} role={hiring.role} candidates={market.filter((c) => compared.includes(c.id))} />
          </div>}
          {market.length === 0 ? (
            <Empty title="The market is empty" hint="Fire someone or wait for the carousel." />
          ) : (
            <Table
              head={["Coach", "Was", "Scheme", "Off", "Def", "Deal", ""]}
            >
              {market.map((c) => (
                <Row key={c.id}>
                  <Cell align="left">{c.name}</Cell>
                  <Cell>{ROLE_TITLE[c.role]}</Cell>
                  <Cell>{schemeName(c.scheme)}</Cell>
                  <Cell>{c.offense}</Cell>
                  <Cell>{c.defense}</Cell>
                  <Cell>{formatMoney(c.salary)}</Cell>
                  <Cell>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={hiring.rev !== rev || busy}
                      onClick={() => setReview({ role: hiring.role, coachId: c.id, rev: hiring.rev })}
                    >
                      Hire
                    </Button>
                  </Cell>
                </Row>
              ))}
            </Table>
          )}
        </Card>
      )}
      {review && plan && mine && <dialog ref={dialog} aria-label="Review coaching decision" onCancel={() => setReview(null)} className="m-auto w-[min(1000px,calc(100vw-2rem))] max-h-[85vh] overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] text-left whitespace-normal p-4 backdrop:bg-black/70">
        <h2 className="font-semibold mb-3">{review.coachId === null ? "Review dismissal" : "Review hire"} · {ROLE_TITLE[review.role]}</h2>
        {plan.ok ? <><p className="text-sm mb-3">{review.coachId === null ? "This leaves the chair vacant. Coordinator vacancies carry the existing on-field penalty until filled." : team.coaches?.[review.role] ? `Replaces ${team.coaches[review.role]!.name} with ${plan.candidate!.name}. The dismissal and hire apply together after this review.` : `Hire ${plan.candidate!.name} into the vacant chair.`}</p><CoachComparison state={state} role={review.role} candidates={plan.candidate ? [plan.candidate] : []} /></> : <p role="status">{plan.reason}</p>}
        {review.rev !== rev && <p role="status" className="text-sm text-[var(--color-warn)] mt-3">The franchise changed. Cancel and reopen the comparison.</p>}
        <div className="flex gap-2 mt-4"><Button onClick={() => setReview(null)}>Cancel</Button><Button variant="primary" disabled={!plan.ok || review.rev !== rev || busy} onClick={() => {
          apply((s) => {
            if (useGame.getState().rev !== review.rev) return "The franchise changed. Reopen the comparison.";
            if (!plan.ok) return plan.reason;
            Object.assign(s, plan.state);
            return review.coachId === null ? `Fired the ${roleLabel(review.role)}` : `Hired ${plan.candidate!.name} as ${roleLabel(review.role)}`;
          }); setReview(null); setHiring(null);
        }}>{review.coachId === null ? "Confirm dismissal" : "Confirm hire"}</Button></div>
      </dialog>}
    </div>
  );
}
