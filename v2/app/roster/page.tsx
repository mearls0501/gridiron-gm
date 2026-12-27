"use client";

import { KickoffRoom } from "@/components/KickoffRoom";
import { labelCase } from "@/lib/view/labels";
import { PlayerIdentity, TeamScreen } from "@/components/TeamScreen";

import Link from "next/link";
import { PracticeReview } from "@/components/PracticeReview";
import { depthList } from "@/lib/core/generate";
import { STARTERS, IR_MIN_GAMES } from "@/lib/core/types";
import { visibleOvr } from "@/lib/core/scouting";
import { CampBattles } from "@/components/CampBattles";
import { useMemo, useState } from "react";
import { RosterRepairButton } from "@/components/RosterRepairButton";
import { preseasonFor } from "@/lib/core/preseason";
import { campLineText } from "@/lib/view/preseasonView";
import { useGame } from "@/lib/store/game";
import {
  capSavingsFromCut, releaseRoom, departureBonus, releaseDead,
  deadMoney, regularWeeksPaid,
  rosterIssues,
  teamRoster,
} from "@/lib/core/select";
import { formatMoney } from "@/lib/view/format";
import { juneDesignation, cutPlayer, cutRefusal, practiceMarketOpen } from "@/lib/core/offseason/contracts";
import {
  resolvePreseasonClaims, submitWaiverClaim, userHasClaim, waiveToPracticeSquad, waiverWindowLabel, waiverWire, withdrawWaiverClaim,
} from "@/lib/core/waivers";
import {
  visibleWaiverRows, waiverDesk, waiverDeskHiddenCopy,
} from "@/lib/view/waiverDesk";
import { refreshUserDepthChart } from "@/lib/core/generate";
import { playerName, presentedOvr, projectedPotential } from "@/lib/core/ratings";
import {
  GameState,
  POSITION_GROUP,
  POSITIONS,
  Player,
} from "@/lib/core/types";
import { isActiveRoster } from "@/lib/core/select";
import {
  practiceSquadContract, activateFromIr, canDesignateIr, irActivationBlock, irReturnsRemaining, canElevateFromPs, canPlaceOnPs, practiceSquadEligible,
  designateIr, elevateFromPs,
} from "@/lib/core/rosterStatus";
import { rosterCapView } from "@/lib/view/rosterCap";
import { screenCap, screenCapHit, screenContract } from "@/lib/view/resignStep";
import { Term } from "@/components/Term";
import {
  Bar,
  Button,
  Card,
  Cell,
  cx,
  Empty,
  OvrBadge,
  Pill,
  PosBadge,
  Row,
  Stat,
  Table,
  Tabs,
} from "@/components/ui";
import { ROSTER_LIMIT } from "@/lib/core/types";
import { capSpaceTone } from "@/lib/view/tone";

/**
 * The user's 53-man roster.
 *
 * Every number on this page comes from the same selectors the simulation uses,
 * so what the GM sees when deciding to cut someone is exactly what the cap will
 * charge them for it.
 */

type SortKey = "name" | "pos" | "age" | "ovr" | "pot" | "cap" | "years" | "status";
type SortDir = "asc" | "desc";

const GROUPS: string[] = ["All", ...Array.from(new Set(POSITIONS.map((p) => POSITION_GROUP[p])))];

/** Numeric-ish sort keys default to descending; names and positions to ascending. */
const DEFAULT_DIR: Record<SortKey, SortDir> = {
  name: "asc", pos: "asc", age: "asc",
  ovr: "desc", pot: "desc", cap: "desc", years: "desc", status: "desc",
};

function yearsLeft(state: GameState, p: Player): number {
  return screenContract(state,p)?.yearsRemaining ?? 0;
}

function compare(state: GameState, a: Player, b: Player, key: SortKey): number {
  switch (key) {
    case "name": return playerName(a).localeCompare(playerName(b));
    case "pos": return POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos);
    case "age": return a.age - b.age;
    case "ovr": return presentedOvr(a.pos, a.ovr) - presentedOvr(b.pos, b.ovr);
    case "pot": return projectedPotential(a, state.history, state.developmentReview) - projectedPotential(b, state.history, state.developmentReview);
    case "cap": return screenCapHit(state,a) - screenCapHit(state,b);
    case "years": return yearsLeft(state,a) - yearsLeft(state,b);
    case "status": return a.injuryWeeks - b.injuryWeeks;
  }
}

export default function RosterPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);

  const [group, setGroup] = useState<string>("All");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("ovr");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [psReview, setPsReview] = useState<number | null>(null);
  const [irReview, setIrReview] = useState<number | null>(null);
  const [movesId, setMovesId] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [wireQuery, setWireQuery] = useState("");
  const [showEntireWire, setShowEntireWire] = useState(false);
  const [claimOutcomes, setClaimOutcomes] = useState<string[]>([]);

  const roster = useMemo<Player[]>(
    () => (state ? teamRoster(state, state.userTeamId) : []),
    // rev changes on every mutation; the state object itself is mutated in place.
    [state, rev]
  );
  const active = useMemo(() => roster.filter(isActiveRoster), [roster]);
  const irList = useMemo(() => roster.filter((p) => p.status === "ir"), [roster]);
  const psList = useMemo(() => roster.filter((p) => p.status === "ps"), [roster]);
  const futures = roster.filter(p=>p.status === "future");
  const healedIr = irList.filter((p) => p.injuryWeeks === 0).length;
  const spareSpecialists = (["K", "P"] as const)
    .map((pos) => ({ pos, n: active.filter((p) => p.pos === pos).length }))
    .filter(({ n }) => n > 1);
  const wire = useMemo(() => (state ? waiverWire(state) : []), [state, rev]);
  const desk = useMemo(() => (state ? waiverDesk(state) : null), [state, rev]);
  const wireRows = useMemo(
    () => (desk ? visibleWaiverRows(desk, wireQuery, showEntireWire) : []),
    [desk, wireQuery, showEntireWire],
  );

  const rows = useMemo<Player[]>(() => {
    const q = query.trim().toLowerCase();
    const filtered = active.filter((p) => {
      if (group !== "All" && POSITION_GROUP[p.pos] !== group) return false;
      if (q && !playerName(p).toLowerCase().includes(q) && !p.pos.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return filtered.sort((a, b) => {
      const c = compare(state!, a, b, sortKey);
      return c !== 0 ? c * dir : a.id - b.id;
    });
  }, [state, active, group, query, sortKey, sortDir]);

  if (!state) return null;

  const teamId = state.userTeamId;
  const team = state.teams[teamId];
  const starters = new Set(Object.keys(STARTERS).flatMap(key => {
    const pos = key as Player["pos"];
    return depthList(state, team, pos).filter(p => !p.status && !p.injuryWeeks).slice(0, STARTERS[pos]).map(p => p.id);
  }));
  const cap = screenCap(state, teamId);
  const issues = rosterIssues(state, teamId);
  const clip = rosterCapView(state, teamId);

  function toggleSort(k: SortKey) {
    if (k === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(k);
      setSortDir(DEFAULT_DIR[k]);
    }
  }

  function release(p: Player, june = false) {
    const name = playerName(p);
    apply((s) => {
      const live = s.players.find((x) => x.id === p.id);
      const refused = live ? cutRefusal(s, live) : null;
      if (!live || live.teamId !== s.userTeamId) return "Player no longer on this roster.";
      if (refused && !june) return refused;
      const res = cutPlayer(s, p.id, june);
      if (!res.ok) return res.reason ?? "That player could not be released.";
      const t = s.teams[s.userTeamId];
      refreshUserDepthChart(s, t);
      if (june) return `Waived ${name}. His cap charge stays until camp opens.`;
      return `Waived ${name} — if no club claims him he becomes a free agent`;
    });
    setConfirmId(null);
  }

  function move(fn: (s: GameState) => { ok: boolean; reason?: string }, ok: string) {
    apply((s) => {
      const res = fn(s);
      if (!res.ok) return res.reason ?? "That move could not be completed.";
      const t = s.teams[s.userTeamId];
      refreshUserDepthChart(s, t);
      return ok;
    });
  }

  // Camp's preseason lines, shown beside the cut controls (information only).
  const camp = state ? preseasonFor(state)?.camp ?? null : null;
  const showCamp = !!camp && Object.keys(camp).length > 0;
  const head = [
    <SortHead key="name" label="Player" k="name" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    <SortHead key="pos" label="Pos" k="pos" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    "#",
    <SortHead key="age" label="Age" k="age" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    <SortHead key="ovr" label="OVR" k="ovr" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    <SortHead key="pot" label="POT" k="pot" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    <SortHead key="cap" label="Cap Hit" k="cap" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    <SortHead key="years" label="Yrs Left" k="years" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    ...(showCamp ? ["Preseason"] : []),
    <SortHead key="status" label="Status" k="status" active={sortKey} dir={sortDir} onSort={toggleSort} />,
    "",
  ];

  return (
    <TeamScreen team={team} title="Roster" links={
      <>
        {state.phase === "offseason-final" && <a href="#battles">Position Battles</a>}
        <a href="#active">Active · {active.length}</a>
        <a href="#reserve">IR · {irList.length}</a>
        <a href="#practice">Practice squad · {psList.length}</a>
        {wire.length > 0 && desk && <a href="#waivers">Waivers · {wire.length}</a>}
        <Link href="/depth-chart">Depth Chart →</Link>
      </>
    }>
      {state.phase === "offseason-final" && <CampBattles state={state} />}
      <div className="team-numbers">
        <Stat
          label="Roster"
          value={clip.label}
          sub={clip.ir || clip.ps ? `${clip.sub} · ${clip.ir} IR · ${clip.ps} PS` : clip.sub}
          tone={clip.tone}
        />
        <Stat
          label="Cap Space"
          value={formatMoney(cap.space)}
          sub={`${formatMoney(cap.space + cap.committed)} adjusted cap · ${formatMoney(cap.carryover)} carryover`}
          tone={capSpaceTone(cap.space)}
        />
        <Stat label="Committed" value={formatMoney(cap.committed)} sub={`${cap.players} under contract`} />
        <Stat
          label="Dead Money"
          value={formatMoney(cap.dead)}
          sub={cap.dead === 0 ? "None this league year" :
            team.book?.rows.some(r => r.account === "dead" && r.reason === "opening")
              ? "Includes opening balance" : "Charges for former players"}
          tone={cap.dead > 0 ? "warn" : undefined}
        />
      </div>

      <KickoffRoom state={state} />
      {claimOutcomes.length > 0 && (
        <Card
          title="Waiver Claim Results"
          actions={<Button size="sm" variant="ghost" onClick={() => setClaimOutcomes([])}>Dismiss</Button>}
        >
          <ul className="text-sm space-y-1.5">
            {claimOutcomes.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
          <p className="text-xs text-[var(--color-muted)] mt-2">
            Open slots can be filled from free agency or Auto-fill. New arrivals join the bottom of the depth chart.
          </p>
        </Card>
      )}

      {(healedIr > 0 || spareSpecialists.length > 0) && (
        <Card title="Roster Decisions" className="roster-notice">
          <ul className="text-sm space-y-1.5">
            {healedIr > 0 && (
              <li>
                {healedIr} healthy player{healedIr === 1 ? "" : "s"} on IR. Check each return below before you fill open slots.
              </li>
            )}
            {spareSpecialists.map(({ pos, n }) => (
              <li key={pos}>{n} active {pos}s. Decide whether the extra one is worth a roster spot.</li>
            ))}
          </ul>
        </Card>
      )}

      {clip.cutdown && (
        <Card
          title={<Term k="cutdown">Cutdown</Term>}
          subtitle={`${clip.label} camp roster — cut ${clip.overSeason} to reach the 53-man season roster`}
        >
          <p className="text-sm text-[var(--color-muted)]">
            Training camp may hold up to {clip.cap}. Release or Place on PS below — both
            go to waivers first. Waiting until after the last preseason game can reduce claim risk.
            Clubs with 53 players and enough depth then look for an upgrade at his position.
            If nobody claims him, Place on PS keeps him on your
            16-man practice squad on a practice-squad deal ($225K a season; any guarantee
            left on his old contract is dead money). Place on PS is offered for players
            with 2 or fewer accrued seasons, plus up to 6 veterans ($302K). A released player becomes
            a free agent. Start the Season still locks the active 53.
            Hub Auto-fix is not required.
          </p>
        </Card>
      )}

      {issues.length > 0 && (
        <Card title={state.phase.startsWith("offseason") ? "Opening-day checklist" : "Roster issues"} subtitle="Meet the roster and cap requirements by kickoff">
          <ul className="space-y-2">
            {issues.map((issue, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <Pill tone={issue.kind === "overCap" || issue.kind === "overLimit" ? "bad" : "warn"}>
                  {issue.kind === "overCap" ? "CAP" : "ROSTER"}
                </Pill>
                <span>
                  {issue.message}
                  {issue.detail && (
                    <span className="text-[var(--color-muted)]"> — {issue.detail}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div id="active" className="team-anchor">
        <Card
          title="Active Roster"
          subtitle={`${rows.length} of ${active.length} active players`}
          actions={
            <RosterRepairButton
              mode="fill"
              label="Auto-fill roster"
              variant={active.length < ROSTER_LIMIT ? "primary" : "default"}
              title="Review 1-year league-minimum deals at positions you're short, up to the roster limit. Does not cut anyone."
            />
          }
          padded={false}
        >
          <div className="roster-tools">
            <Tabs
              value={group}
              onChange={setGroup}
              options={GROUPS.map((g) => ({ value: g, label: g }))}
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or position…"
              aria-label="Search roster by name or position"
              className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm placeholder:text-[var(--color-faint)] outline-none focus:border-[var(--color-accent)] transition-colors min-w-[200px]"
            />
            {(query || group !== "All") && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setQuery("");
                  setGroup("All");
                }}
              >
                Clear
              </Button>
            )}
          </div>

          {active.length === 0 ? (
            <Empty
              title="No players on the roster"
              hint={`Every player has been released or the franchise has not been stocked yet. Auto-fill signs 1-year minimum deals at positions you're short, up to the ${clip.cap}-man limit.`}
              action={<RosterRepairButton mode="fill" label="Auto-fill roster" variant="primary" size="md" />}
            />
          ) : rows.length === 0 ? (
            <Empty
              title="No players match those filters"
              hint="Try a different position group or clear the search."
              action={
                <Button
                  onClick={() => {
                    setQuery("");
                    setGroup("All");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <Table
              head={head}
              className="active-table"
              pack
              sticky="last"
              cols={["key", "sm", "sm", "sm", "key", "lg", "key", "lg", ...(showCamp ? ["lg" as const] : []), "sm", "key"]}
            >
              {rows.map((p) => {
                const dead = releaseDead(state,p.contract);
                const deferred = departureBonus(state,p.contract).deferred;
                const june = confirmId === p.id ? juneDesignation(state,p) : null;
                const savings = releaseRoom(state,p);
                const confirming = confirmId === p.id;
                const blockedWaiver = psReview === p.id && cutRefusal(state,p);
                return (
                  <Row key={p.id} highlight={confirming}>
                    <Cell align="left">
                      <PlayerIdentity player={p}>
                        <small className="block">{p.injuryWeeks ? "Injured" : starters.has(p.id) ? "Starter" : "Backup"} · {p.contract ? yearsLeft(state,p) + " yr left" : "Unsigned"}</small>
                        <small className="block sm:hidden">
                          {p.pos}{typeof p.number === "number" ? ` · #${p.number}` : ""}
                          {p.injuryWeeks > 0 && <b className="block text-[var(--color-warning)]">{labelCase(p.injuryDesc ?? "Injured")} · {p.injuryWeeks}w</b>}
                        </small>
                      </PlayerIdentity>
                    </Cell>
                    <Cell>
                      <PosBadge pos={p.pos} />
                    </Cell>
                    <Cell className="tnum text-[var(--color-muted)]">
                      {typeof p.number === "number" ? `#${p.number}` : "—"}
                    </Cell>
                    <Cell>{p.age}</Cell>
                    <Cell>
                      <OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" />
                    </Cell>
                    <Cell>
                      <div className="flex items-center justify-end gap-2">
                        <span className="text-[var(--color-muted)]">{projectedPotential(p, state.history, state.developmentReview)}</span>
                        <span className="w-12 shrink-0">
                          <Bar
                            value={projectedPotential(p, state.history, state.developmentReview)}
                            tone={projectedPotential(p, state.history, state.developmentReview) > presentedOvr(p.pos, p.ovr) + 6 ? "good" : "accent"}
                          />
                        </span>
                      </div>
                    </Cell>
                    <Cell>{p.contract ? formatMoney(screenCapHit(state, p)) : "—"}</Cell>
                    <Cell>{p.contract ? yearsLeft(state,p) : "—"}</Cell>
                    {showCamp && (
                      <Cell className="text-xs text-[var(--color-muted)] max-w-[16rem] truncate">
                        {camp?.[p.id]?.snaps ? `${camp[p.id].snaps} snaps · ${campLineText(camp[p.id])}` : "Did not play"}
                      </Cell>
                    )}
                    <Cell>
                      {p.injuryWeeks > 0 ? (
                        <Pill tone="bad">
                          {labelCase(p.injuryDesc ?? "Injured")} · {p.injuryWeeks}w
                        </Pill>
                      ) : (
                        <span className="roster-healthy">Healthy</span>
                      )}
                    </Cell>
                    <Cell>
                      {psReview === p.id ? (
                        <PracticeReview title={"Waive " + playerName(p) + "?"} waiver blocked={!!blockedWaiver}
                          onCancel={() => setPsReview(null)} onConfirm={() => {
                            setPsReview(null);
                            move(s => {
                              const live = s.players.find(x => x.id === p.id);
                              if (!live || live.teamId !== s.userTeamId || !canPlaceOnPs(s,live) || !practiceSquadEligible(s,live,s.userTeamId))
                                return { ok: false, reason: "Practice squad placement unavailable." };
                              const refused = cutRefusal(s,live);
                              return refused ? { ok: false, reason: refused } : waiveToPracticeSquad(s,p.id);
                            }, "Waived " + playerName(p) + " pending claims");
                          }}>
                          <p className="text-[var(--color-warn)]">Another club can claim him. If that happens, you lose him.</p>
                          <p>If he clears waivers and you have room, he joins your practice squad at {formatMoney(practiceSquadContract(state,p).baseSalary[0])} per year.</p>
                          <p>Dead money if unclaimed · {formatMoney(state.economyVersion === 2 ? dead : deadMoney(p.contract && !p.contract.startsNextLeagueYear
                            ? { ...p.contract, weeksBefore: Math.max(p.contract.weeksBefore ?? 0,regularWeeksPaid(state)) } : p.contract))}</p>
                          {blockedWaiver && <p className="text-[var(--color-bad)]">You need more cap space to cover his guarantees. This move is blocked.</p>}
                        </PracticeReview>
                      ) : irReview === p.id ? (
                        <div className="max-w-xs whitespace-normal text-sm text-left">
                          <p>Place {playerName(p)} on IR? This frees one active spot. His cap hit stays. In season he must miss {IR_MIN_GAMES} team games, recover and have a return designation and an open spot. A bye counts toward recovery only.</p>
                          <Button writes size="sm" onClick={() => {
                            setIrReview(null);
                            move(s => designateIr(s, p.id), `Designated ${playerName(p)} to IR`);
                          }}>Confirm IR</Button>
                          <Button size="sm" variant="ghost" onClick={() => setIrReview(null)}>Cancel</Button>
                        </div>
                      ) : confirming ? (
                        <div className="release-review flex items-center justify-end gap-2 whitespace-nowrap">
                          <span className="text-xs text-[var(--color-muted)]">
                            Dead <span className="text-[var(--color-bad)]">{formatMoney(dead)}</span>
                            {" · "}
                            Room change{" "}
                            <span className={cx(savings >= 0 ? "text-[var(--color-good)]" : "text-[var(--color-bad)]")}>
                              {formatMoney(savings)}
                            </span>
                          </span>
                          {deferred > 0 && <span className="text-xs">Next year · {formatMoney(deferred)} dead</span>}
                          {june && <div className="whitespace-normal max-w-56 text-xs">
                            <p>Keep {formatMoney(june.hit)} on the cap until camp. Then {formatMoney(dead-june.deferred)} dead this year if unclaimed, {formatMoney(june.deferred)} next year.</p>
                            <Button writes size="sm" variant="danger" onClick={() => release(p,true)}>Confirm June 1 release</Button>
                          </div>}
                          {state.economyVersion !== 2 && savings !== capSavingsFromCut(p.contract) && <span className="text-xs whitespace-normal max-w-44">Top 51 · {formatMoney(capSavingsFromCut(p.contract)-savings)} of the charge is outside the net savings. Full roster change {formatMoney(capSavingsFromCut(p.contract))}.</span>}
                          {cutRefusal(state, p) ? (
                            <span className="text-xs text-[var(--color-bad)] whitespace-normal max-w-[16rem]">
                              {cutRefusal(state, p)}
                            </span>
                          ) : (
                            <Button writes size="sm" variant="danger" onClick={() => release(p)}>
                              Confirm
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId(null)}>
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <>
                          <span className="hidden xl:inline-flex">
                            <Button writes size="sm" variant="ghost" onClick={() => setConfirmId(p.id)}>Release</Button>
                          </span>
                          <Button className="xl:hidden" size="sm" variant="ghost" onClick={() => setMovesId(p.id)}>Moves</Button>
                          <span className="hidden xl:inline-flex">
                            {canDesignateIr(p) && <Button writes size="sm" variant="ghost" onClick={() => setIrReview(p.id)}>Designate IR</Button>}
                            {canPlaceOnPs(state,p) && practiceSquadEligible(state,p,p.teamId!) &&
                              <Button writes size="sm" variant="ghost" onClick={() => setPsReview(p.id)}>Place on PS</Button>}
                          </span>
                          {movesId === p.id && <dialog className="m-auto w-80 max-w-[90vw] rounded-xl bg-[var(--color-surface)] text-[var(--color-text)] p-5 backdrop:bg-black/60"
                            ref={node => { if (node && !node.open) node.showModal(); }}
                            aria-label={`Moves for ${p.firstName} ${p.lastName}`}
                            onCancel={() => setMovesId(null)}>
                            <h3 className="text-base font-semibold">{p.pos} · {p.firstName} {p.lastName}</h3>
                            <p className="my-3 text-sm whitespace-normal">Release would leave {formatMoney(dead)} dead money and {savings < 0 ? "reduce" : "increase"} cap room by {formatMoney(Math.abs(savings))}.</p>
                            <div className="flex flex-col gap-2">
                            <Button size="sm" onClick={() => setMovesId(null)}>Cancel</Button>
                          {canDesignateIr(p) && (
                            <Button writes
                              size="sm"
                              variant="ghost"
                              onClick={() => { setMovesId(null); setConfirmId(null); setIrReview(p.id); }}
                            >
                              Designate IR
                            </Button>
                          )}
                          {canPlaceOnPs(state, p) && practiceSquadEligible(state, p, p.teamId!) && (
                            <Button writes size="sm" variant="ghost" onClick={() => { setMovesId(null); setPsReview(p.id); }}>
                              Place on PS
                            </Button>
                          )}
                          <Button writes size="sm" variant="ghost" onClick={() => { setMovesId(null); setConfirmId(p.id); }}>
                            Release
                          </Button>
                            </div>
                          </dialog>}
                        </>

                      )}
                    </Cell>
                  </Row>
                );
              })}
            </Table>
          )}
        </Card>
      </div>

      {futures.length > 0 && (
        <Card title="Reserve/future" subtitle="Under contract now. These players join the expanded roster at the draft.">
          {futures.map(p => (
            <div className="flex items-center gap-3 py-2" key={p.id}>
              <PosBadge pos={p.pos} /><PlayerIdentity player={p} />
            </div>
          ))}
        </Card>
      )}

      <div id="reserve" className="team-anchor">
        <Card
          title={<Term k="injuredReserve">Injured Reserve</Term>}
          subtitle={`${irList.length} on IR · ${irReturnsRemaining(state, state.userTeamId)} returns left · Excluded from the ${clip.cap}`}
          padded={false}
        >
          {irList.length === 0 ? (
            <Empty title="No one on injured reserve" hint="A player out at least 4 weeks can go on IR to free a roster spot." />
          ) : (
            <Table head={["Player", "Pos", "#", "OVR", "Injury", "Games on IR", "Return"]} cols={["key", "sm", "sm", "sm", "sm", "sm", "key"]} sticky="last">
              {irList.map((p) => (
                <Row key={p.id}>
                  <Cell align="left">
                    <PlayerIdentity player={p}>
                      <small className="block sm:hidden">{p.pos} · {presentedOvr(p.pos, p.ovr)} OVR</small>
                    </PlayerIdentity>
                    <div className="mt-2 space-y-1 text-xs sm:hidden">
                      {p.injuryWeeks > 0 ? (
                        <div className="text-[var(--color-warning)]">{labelCase(p.injuryDesc ?? "Injured")} · {p.injuryWeeks}w</div>
                      ) : (
                        <span className="roster-healthy">Healthy</span>
                      )}
                      <div>{p.irGames ?? 0} {(p.irGames ?? 0) === 1 ? "game" : "games"} on IR</div>
                    </div>
                  </Cell>
                  <Cell><PosBadge pos={p.pos} /></Cell>
                  <Cell className="tnum text-[var(--color-muted)]">
                    {typeof p.number === "number" ? `#${p.number}` : "—"}
                  </Cell>
                  <Cell><OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" /></Cell>
                  <Cell>
                    {p.injuryWeeks > 0 ? (
                      <Pill tone="bad">{labelCase(p.injuryDesc ?? "Injured")} · {p.injuryWeeks}w</Pill>
                    ) : (
                      <span className="roster-healthy">Healthy</span>
                    )}
                  </Cell>
                  <Cell>{p.irGames ?? 0}</Cell>
                  <Cell>
                    {(() => {
                      const block = irActivationBlock(state, p);
                      return (
                        <div className="flex flex-col items-end gap-1 whitespace-normal max-sm:w-28">
                          <Button writes
                            size="sm"
                            variant="ghost"
                            disabled={block !== null}
                            title={block ?? "Return to the active roster"}
                            onClick={() => move((s) => activateFromIr(s, p.id), `Activated ${playerName(p)} from IR`)}
                          >
                            Activate from IR
                          </Button>
                          {block && <span className="text-xs text-[var(--color-muted)]">{block}</span>}
                        </div>
                      );
                    })()}
                  </Cell>
                </Row>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <div id="practice" className="team-anchor">
        <Card
          title={<Term k="practiceSquad">Practice Squad</Term>}
          subtitle={`${psList.length} of 16 · does not count against ${clip.cap}`}
          padded={false}
        >
          {practiceMarketOpen(state) && <Link className="block p-3 text-sm text-[var(--color-info)]" href="/free-agency?market=practice">Find practice squad free agents →</Link>}
          {psList.length === 0 ? (
            <Empty title="Practice squad is empty" hint="Roster players must clear waivers first. Eligible free agents can sign directly during preseason and the season." />
          ) : (
            <Table head={["Player", "Pos", "#", "OVR", <Term key="elev" k="elevation">Elevations</Term>, ""]} cols={["key", "key", "sm", "key", "sm", "key"]} sticky="last">
              {psList.map((p) => (
                <Row key={p.id}>
                  <Cell align="left"><PlayerIdentity player={p} /></Cell>
                  <Cell><PosBadge pos={p.pos} /></Cell>
                  <Cell className="tnum text-[var(--color-muted)]">
                    {typeof p.number === "number" ? `#${p.number}` : "—"}
                  </Cell>
                  <Cell><OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" /></Cell>
                  <Cell>{p.psElevations ?? 0} / 3</Cell>
                  <Cell>
                    {canElevateFromPs(state, p) && (
                      <Button writes
                        size="sm"
                        variant="ghost"
                        onClick={() => move((s) => elevateFromPs(s, p.id), `Elevated ${playerName(p)} from the practice squad`)}
                      >
                        Elevate from PS
                      </Button>
                    )}
                  </Cell>
                </Row>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {wire.length > 0 && desk && (
        <div className="team-anchor" id="waivers">
          <Card
            title={<Term k="waivers">Waivers</Term>}
            subtitle={
              desk.rosterFull
                ? `${wire.length} on the wire · ${desk.toClaim} fits`
                : `${wire.length} on the wire · ${desk.toClaim} to claim`
            }
            padded={false}
          >
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[var(--color-line-soft)]">
              {state.phase === "preseason" && wire.some(({ entry }) => userHasClaim(entry, state.userTeamId)) && (
                <Button writes
                  size="sm"
                  title="Settle the waiver window now. The calendar does not move and nothing else is signed."
                  onClick={() => apply((s) => {
                    const result = resolvePreseasonClaims(s);
                    setClaimOutcomes(result.outcomes);
                    if (!result.ok) return result.reason;
                    refreshUserDepthChart(s, s.teams[s.userTeamId]);
                    return "Preseason claims resolved. Review your roster before you start the season.";
                  })}
                >
                  Resolve preseason claims
                </Button>
              )}
              <input
                value={wireQuery}
                onChange={(e) => setWireQuery(e.target.value)}
                placeholder="Search the wire…"
                aria-label="Search the waiver wire"
                className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm placeholder:text-[var(--color-faint)] outline-none focus:border-[var(--color-accent)] transition-colors min-w-[200px]"
              />
              {desk.hidden.length > 0 && (
                <>
                  <Button
                    size="sm"
                    variant="ghost" pressed={!showEntireWire}
                    onClick={() => setShowEntireWire(false)}
                  >
                    Fits ({desk.featured.length})
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost" pressed={showEntireWire}
                    onClick={() => setShowEntireWire(true)}
                  >
                    Entire wire ({wire.length})
                  </Button>
                </>
              )}
            </div>
            <p className="px-4 py-2 text-xs text-[var(--color-muted)]">
              {waiverWindowLabel(state)} Inverse standings — worse record claims first. No cash bid.
              {desk.rosterFull ? " Roster is full — release someone before a claim can land." : ""}
              {wireQuery.trim()
                ? ` ${wireRows.length} match${wireRows.length === 1 ? "" : "es"} on the full wire.`
                : !showEntireWire && waiverDeskHiddenCopy(desk)
                  ? ` ${waiverDeskHiddenCopy(desk)}`
                  : ""}
            </p>
            {wireRows.length === 0 ? (
              <Empty
                title={wireQuery.trim() ? "No one on the wire matches" : "Nothing to claim from this scan"}
                hint={wireQuery.trim() ? "Try a name or a position." : waiverDeskHiddenCopy(desk) ?? undefined}
              />
            ) : (
              <Table head={["Player", "Pos", "OVR", "Cap Hit", "From", ""]} cols={["key", "sm", "key", "key", "sm", "key"]} sticky="last">
                {wireRows.map((row) => {
                  const p = row.player;
                  const from = state.teams[row.entry.originalTeamId];
                  return (
                    <Row key={p.id}>
                      <Cell align="left">
                        <span className="wire-name flex flex-wrap items-center gap-2">
                          <PlayerIdentity player={p} />
                          {row.need && <Pill tone="accent">Need</Pill>}
                          {row.submitted && <Pill tone="good">Claimed</Pill>}
                          {!row.own && !row.affordable && <Pill tone="warn">Over cap</Pill>}
                        </span>
                      </Cell>
                      <Cell><PosBadge pos={p.pos} /></Cell>
                      <Cell>{visibleOvr(state,p)}</Cell>
                      <Cell>{p.contract ? formatMoney(row.hit) : "—"}</Cell>
                      <Cell>{from?.abbr ?? "—"}</Cell>
                      <Cell>
                        {row.own ? (
                          <span className="text-xs text-[var(--color-muted)]">
                            {row.entry.stash ? "Your waive — if unclaimed, he joins your PS" : "Your waive — if unclaimed, he becomes a free agent"}
                          </span>
                        ) : row.submitted ? (
                          <Button writes
                            size="sm"
                            variant="ghost"
                            onClick={() => move((s) => withdrawWaiverClaim(s, p.id), `Withdrew claim on ${playerName(p)}`)}
                          >
                            Withdraw
                          </Button>
                        ) : desk.rosterFull ? (
                          <span className="text-xs text-[var(--color-muted)]">
                            Release someone to claim
                          </span>
                        ) : (
                          <Button writes
                            size="sm"
                            onClick={() => move((s) => submitWaiverClaim(s, p.id), `Claim submitted on ${playerName(p)}`)}
                          >
                            Claim
                          </Button>
                        )}
                      </Cell>
                    </Row>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>
      )}
    </TeamScreen>
  );
}

function SortHead({
  label, k, active, dir, onSort,
}: {
  label: string; k: SortKey; active: SortKey; dir: SortDir; onSort: (k: SortKey) => void;
}) {
  const isActive = active === k;
  return (
    <button
      onClick={() => onSort(k)}
      className={cx(
        "cursor-pointer transition-colors hover:text-[var(--color-text)]",
        isActive && "text-[var(--color-text)]"
      )}
    >
      {label}
      {isActive && <span className="ml-0.5">{dir === "asc" ? "▲" : "▼"}</span>}
    </button>
  );
}
