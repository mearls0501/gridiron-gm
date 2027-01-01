"use client";

import { KickoffRoom } from "@/components/KickoffRoom";
import Link from "next/link";
import { PracticeReview } from "@/components/PracticeReview";
import { practiceMarketOpen, practiceCandidate, signPracticeFreeAgent } from "@/lib/core/offseason/contracts";
import { practiceSquadContract } from "@/lib/core/rosterStatus";
import { practiceSquadCount, capHit, top51Applies } from "@/lib/core/select";
import { PRACTICE_SQUAD_LIMIT } from "@/lib/core/types";
import { OffseasonRail } from "@/components/OffseasonRail";
import { TeamScreen, PlayerIdentity } from "@/components/TeamScreen";
import { SpendingPreview } from "@/components/CapOutlook";
import { BidTerms } from "@/components/BidTerms";
import { CarryPlan, RoomBreakdown } from "@/components/CarryPlan";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { playerName, presentedOvr } from "@/lib/core/ratings";
import { askingPrice, formatFloor, minimumAcceptableApy, deskSuggestedYears } from "@/lib/core/offseason/contracts";
import { userVeteranView, visibleOvr } from "@/lib/core/scouting";
import {
  FA_ROUNDS, faPool, liveBids, userBids, withdrawUserBid,
} from "@/lib/core/offseason/freeAgency";
import { openFaBidding, runFaWave } from "@/lib/core/offseason";
import { screenCap } from "@/lib/view/resignStep";
import { inviteCampTryouts } from "@/lib/core/offseason/contracts";
import { rosterCount } from "@/lib/core/select";
import { formatMoney } from "@/lib/view/format";
import { FaBid, POSITIONS, Player, Position, rosterLimit } from "@/lib/core/types";
import {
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
import { ContractFinancials } from "@/components/ContractFinancials";
import { Term } from "@/components/Term";
import { bidGuaranteed, pendingMessage, planFreeAgentOffer, type FreeAgentPlan } from "@/lib/view/contractProposal";
import { adoptPlannedState } from "@/lib/view/rosterRepair";
import { bidGuide, bidPullNote, leadingOfferCell, lostBidReason } from "@/lib/view/faMarket";
import type { FaWaveResult } from "@/lib/core/types";
import { capSpaceTone, rosterRoomTone } from "@/lib/view/tone";
import {
  duplicateNameIds, nameDisambiguator, namesakeNote, overbidWarning, rosterAfterOffer, rosterFillWarning,
} from "@/lib/view/bidCheck";
import { ReviewIdentity } from "@/components/ReviewIdentity";

/**
 * The free agent market.
 *
 * Offers are validated by `placeUserBid` (open market) or `signPlayer`
 * (street free agents), not by this screen — the roster limit, the cap and the
 * player's own asking price are all enforced in core, and the rejection reason
 * it returns is surfaced verbatim as the toast. The UI can prefill a sensible
 * offer, but it cannot talk a player into a bad one.
 */

type SortKey = "ovr" | "price" | "age";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "ovr", label: "OVR" },
  { value: "price", label: "Asking price" },
  { value: "age", label: "Age" },
];

const POS_OPTIONS: { value: Position | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  ...POSITIONS.map((p) => ({ value: p as Position | "ALL", label: p })),
];

interface Offer {
  playerId: number;
  years: string;
  apyM: string;
}

function waveDisplay(wave: FaWaveResult) {
  return { ...wave, lost: wave.lost.map(row => ({
    ...row, why: row.bid ? lostBidReason(row.bid,row.team) : "signed elsewhere during the open market",
  })) };
}

// Preserve the guide's $50K increments even above $10M.
const guidePrice = (apy: number) => `$${(apy / 1e6).toFixed(2)}M`;

/** Keep desktop offers in the row. On phones a modal avoids widening the sticky action cell. */
function OfferEditor({ name, close, children }: {
  name: string; close: () => void; children: React.ReactNode;
}) {
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const resize = () => setCompact(query.matches);
    query.addEventListener("change", resize);
    return () => query.removeEventListener("change", resize);
  }, []);
  if (!compact) return <div className="flex flex-wrap items-center justify-end gap-2 whitespace-nowrap w-72">{children}</div>;
  return <dialog className="offer-sheet" aria-label={`Offer for ${name}`}
    ref={node => { if (node && !node.open) node.showModal(); }} onCancel={close}>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </dialog>;
}

export default function FreeAgencyPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const setToast = useGame((s) => s.setToast);
  const busy = useGame((s) => s.busy || s.simming);

  const [view, setView] = useState<"available" | "mine" | "rivals" | "results">("available");
  const [pos, setPos] = useState<Position | "ALL">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("ovr");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [practice, setPractice] = useState(false);
  const [psId, setPsId] = useState<number | null>(null);
  useEffect(() => { setPractice(new URLSearchParams(window.location.search).get("market") === "practice"); }, []);
  const practiceOnly = !!state && practiceMarketOpen(state) && practice;
  const [offer, setOffer] = useState<Offer | null>(null);
  const [review, setReview] = useState<
    { plan: FreeAgentPlan; rev: number; playerId: number; name: string; years: number; apy: number } | null
  >(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);
  /** The explicit yes a far-above-asking offer needs (`overbidWarning`). */
  const [overbidOk, setOverbidOk] = useState(false);
  useEffect(() => {
    if (review && !reviewDialog.current?.open) reviewDialog.current?.showModal();
  }, [review]);
  const waves = (state?.fa?.results ?? []).map(waveDisplay);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const lastWave = waves.find((wave) => wave.round === selectedRound) ?? waves.at(-1);

  const pool = useMemo<Player[]>(
    () => (state ? faPool(state).filter(p => !practiceOnly || practiceCandidate(state,p)) : []),
    // rev changes on every mutation; the state object itself is mutated in place.
    [state, rev, practiceOnly]
  );

  const rows = useMemo<Player[]>(() => {
    if (!state) return [];
    const q = query.trim().toLowerCase();
    const filtered = pool.filter(
      (p) => (pos === "ALL" || p.pos === pos) && (!q || playerName(p).toLowerCase().includes(q))
    );
    return filtered.sort((a, b) => {
      const va = presentedOvr(a.pos, userVeteranView(state, a).ovr);
      const vb = presentedOvr(b.pos, userVeteranView(state, b).ovr);
      switch (sortKey) {
        case "ovr":
          return vb - va || a.id - b.id;
        case "price":
          return practiceOnly
            ? practiceSquadContract(state,b).baseSalary[0] - practiceSquadContract(state,a).baseSalary[0] || vb - va
            : askingPrice(state, b) - askingPrice(state, a) || vb - va;
        case "age":
          return a.age - b.age || vb - va;
      }
    });
  }, [state, pool, pos, sortKey, query, practiceOnly]);

  const cpuBids = useMemo<FaBid[]>(
    () => (state ? liveBids(state).filter((b) => b.teamId !== state.userTeamId) : []),
    [state, rev]
  );
  const myBids = useMemo<FaBid[]>(
    () => (state ? userBids(state) : []),
    [state, rev]
  );

  useEffect(() => {
    if (!state || state.phase !== "offseason-fa") return;
    if (state.fa?.complete) return;
    if (state.fa && (state.fa.bids.length > 0 || state.fa.round >= 1)) return;
    apply((s) => {
      openFaBidding(s);
    });
  }, [state, rev, apply]);

  if (!state) return null;

  const teamId = state.userTeamId;
  const team = state.teams[teamId];
  const cap = screenCap(state, teamId);
  const count = rosterCount(state, teamId);
  const limit = rosterLimit(state.phase);
  const rosterFull = count >= limit;
  const faPhase = state.phase === "offseason-fa";
  const marketRound = state.fa?.round ?? 1;
  const marketMax = state.fa?.maxRounds ?? FA_ROUNDS;
  const marketDone = !!state.fa?.complete;
  const voided = faPhase && !marketDone ? state.fa?.bids.filter(b => b.teamId === teamId &&
    !myBids.some(live => live.playerId === b.playerId)) ?? [] : [];
  const veterans = pool.filter(p => p.yearsPro > 0 && (pos === "ALL" || p.pos === pos)).length;
  const veteranCount = `${veterans} ${pos === "ALL" ? "" : pos + " "}veteran${veterans === 1 ? "" : "s"} available`;
  const best = pool[0] ?? null;
  const visible = showAll ? rows : rows.slice(0, 40);
  const playerById = new Map<number, Player>();
  for (const p of state.players) playerById.set(p.id, p);
  const interest = new Map<number, number>();
  for (const bid of [...cpuBids, ...myBids]) {
    interest.set(bid.playerId, (interest.get(bid.playerId) ?? 0) + 1);
  }
  const targets = pool.filter((p) => interest.has(p.id))
    .sort((a, b) => interest.get(b.id)! - interest.get(a.id)!).slice(0, 3);
  const bidBoard = cpuBids
    .slice()
    .sort((a, b) => b.apy - a.apy || a.playerId - b.playerId)
    .slice(0, 16);
  // Namesakes: about one player in five shares a full name (playtest 3, M3).
  const poolDupes = duplicateNameIds(pool);
  const boardDupes = duplicateNameIds(bidBoard.map((b) => playerById.get(b.playerId)).filter((p): p is Player => !!p));
  const myDupes = duplicateNameIds(myBids.map((b) => playerById.get(b.playerId)).filter((p): p is Player => !!p));
  const target = offer && playerById.get(offer.playerId);
  const guide = target && offer && faPhase && !marketDone
    ? bidGuide(state, target, Number(offer.years), pool.filter(p => p.pos !== "K" && p.pos !== "P").slice(0, 15).includes(target))
    : null;
  const reviewPlayer = review ? playerById.get(review.playerId) ?? null : null;
  const reviewOverbid = review?.plan.ok && reviewPlayer
    ? overbidWarning(state, reviewPlayer, review.years, review.apy)
    : null;
  const reviewNamesake = reviewPlayer && reviewPlayer.teamId === null ? namesakeNote(state, reviewPlayer, pool) : null;
  const reviewRosterFill = review?.plan.ok && !review.plan.rookieWarning
    ? rosterFillWarning(state, rosterAfterOffer(state, review.playerId, review.plan.bidding), review.plan.roomAfter)
    : null;

  /** Prefill the editor from this desk's read of the free agent. */
  function startOffer(p: Player, asking: number) {
    if (!state) return;
    const existing = myBids.find(b => b.playerId === p.id);
    setOffer({
      playerId: p.id,
      years: String(existing?.years ?? deskSuggestedYears(state, p)),
      apyM: existing ? String(existing.apy / 1_000_000) : asking < 1_000_000 ? (Math.ceil(asking / 1000) / 1000).toFixed(3) : (Math.ceil(asking / 10_000) / 100).toFixed(2),
    });
  }

  /**
   * Review before a bid or signing. The real writer runs on a copy; the
   * dialog shows that result and Confirm adopts it.
   */
  function submitOffer(p: Player) {
    if (!offer || !state) return;
    const years = Number(offer.years);
    const apyM = Number(offer.apyM);
    if (!Number.isInteger(years) || years < 1 || years > 6) {
      setToast("Contracts run 1 to 6 years.");
      return;
    }
    if (!Number.isFinite(apyM) || apyM <= 0) {
      setToast("Enter a salary greater than zero.");
      return;
    }
    const apy = Math.round(apyM * 1_000_000);
    setOverbidOk(false);
    setReview({ plan: planFreeAgentOffer(state, p.id, years, apy), rev, playerId: p.id, name: playerName(p), years, apy });
  }

  function closeReview() {
    reviewDialog.current?.close();
    setReview(null);
    setOverbidOk(false);
  }

  function confirmReview() {
    const planned = review;
    if (!planned) return;
    if (reviewOverbid && !overbidOk) return;
    closeReview();
    let adopted = false;
    apply((s) => {
      if (useGame.getState().rev !== planned.rev) return "The franchise changed. Review the offer again.";
      if (!planned.plan.ok || !planned.plan.state) return planned.plan.message;
      adoptPlannedState(s, planned.plan.state);
      adopted = true;
      return planned.plan.message;
    });
    if (adopted) setOffer(null);
  }

  function cancelBid(playerId: number, name: string) {
    apply((s) => {
      withdrawUserBid(s, playerId);
      return `Withdrew the bid for ${name}`;
    });
  }

  function advanceMarket() {
    const round = state?.fa?.round ?? 1;
    apply((s) => {
      runFaWave(s, s.fa?.round ?? round);
      const result = s.fa?.results?.at(-1);
      if (!result) return "No new market results.";
      const { signings: captured, won, lost } = waveDisplay(result);

      // The headline is whatever happened to the user's own bids. Losing a
      // player you bid on is the thing worth telling him about; the rest of the
      // market moving is background.
      if (lost.length > 0) {
        const first = lost[0];
        const terms = `${first.years}yr / ${formatMoney(first.apy)}`;
        const line = `${first.name} ${first.why} — ${terms}`;
        return lost.length === 1
          ? line
          : `You lost ${lost.length} bids — ${line}`;
      }
      if (won.length > 0) {
        return won.length === 1
          ? `You won the bidding for ${won[0].name}`
          : `You won ${won.length} bids`;
      }
      if (captured.length === 0) return `Wave ${round}: nobody moved — the market is quiet`;
      return `Wave ${round}: ${captured.length} free agent${captured.length === 1 ? "" : "s"} signed elsewhere`;
    });
    setSelectedRound(null);
    setPos("ALL");
    setQuery("");
    setShowAll(false);
    setView("results");
    setOffer(null);
  }

  const advanceButton = offer && !visible.some(p => p.id === offer.playerId) ? (
    <Button size="sm" onClick={() => setOffer(null)}>Cancel hidden offer</Button>
  ) : faPhase && !marketDone ? (
    <Button writes size="sm" variant="primary" onClick={advanceMarket}
      disabled={!!offer}
      title={offer ? "Finish or cancel the offer first" : "Resolve this wave, including rival bids"}>
      Advance free agency
    </Button>
  ) : undefined;

  return (
    <TeamScreen
      team={team}
      compact={faPhase}
      title="Free Agency"
      links={<>
        {faPhase ? <Link href="/draft">Scouting</Link> : <a href="#market">Available players</a>}
        <Link href="/finances">Contracts</Link>
        <Link href="/roster">Roster</Link>
      </>}
    >
      {state.phase === "offseason-tag" && <p className="my-3 text-sm">Roster slots still include expiring deals. Cap room reflects next year after unsigned contracts expire. <Link href="/#retain" className="text-link">Retain players →</Link></p>}
      {state.phase === "offseason-final" && <section className="season-plan">
        <div className="plan-head"><div><h2>Camp Tryouts</h2>
        <p>{veteranCount} before search filters. Check waivers as clubs trim their rosters.</p>
        <p>{state.campTryoutYear === state.season + 1
          ? "Tryouts joined the market. Filter by position below and review a contract to sign a player."
          : "Invite unsigned depth players at every position once this camp. Only signed contracts use cap room or roster spots."}</p></div>
        {state.campTryoutYear !== state.season + 1 && <Button writes size="sm" onClick={() => apply(s => { inviteCampTryouts(s); })}>Invite tryout class</Button>}</div>
        <Link href="/roster#waivers">Review waiver claims →</Link>
      </section>}
      <KickoffRoom state={state} />
      {faPhase && state.economyVersion===2 && (marketDone || view==="mine" || (view==="results" && !waves.at(-1)?.lost.length)) &&
        <details className="my-3 text-sm"><summary className="cursor-pointer">Review unused cap room</summary>
          <RoomBreakdown state={state}/>
        </details>}
      {faPhase && !marketDone && !offer && state.economyVersion === 2 && (view === "available" || (view === "results" && !!waves.at(-1)?.lost.length)) && <CarryPlan key={rev} state={state} onPlaced={() => setView("mine")} />}
      {faPhase ? (
        <section className="decision-strip" id="market-views" aria-label="Free agency market">
          <div>
            <h2><Term k="freeAgency">{marketDone ? "Bidding closed" : `Wave ${marketRound}/${marketMax}`}</Term> · {formatMoney(cap.space)} room · {count}/{limit} roster</h2>
            <p>{marketDone ? "Sign remaining players directly." : marketRound === marketMax
              ? `Final bidding wave · ${veteranCount}. Fill priority needs now. The pool shrinks when teams fill camp rosters.`
              : "Advancing a wave leaves scouting open."}</p>
          </div>
          {voided.map(b => {
            const p = playerById.get(b.playerId);
            return <div key={b.playerId} role="status">
              <p>{p ? playerName(p) : "Former target"} · Bid voided. {p && pool.includes(p)
                ? `The minimum offer is now ${formatFloor(minimumAcceptableApy(state,p))} per year. Submit a new bid to compete.`
                : "This player is no longer available."}</p>
              <Button writes size="sm" onClick={() => apply(s => { withdrawUserBid(s,b.playerId); })}>Dismiss</Button>
            </div>;
          })}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Market views">
            <Button size="sm" pressed={view === "available"} onClick={() => setView("available")}>Available ({pool.length})</Button>
            {!marketDone && <Button size="sm" disabled={!!offer} pressed={view === "mine"} onClick={() => setView("mine")}>My bids ({myBids.length})</Button>}
            {!marketDone && <Button size="sm" disabled={!!offer || !cpuBids.length} pressed={view === "rivals"} onClick={() => setView("rivals")}>Rivals ({cpuBids.length})</Button>}
            {view === "results" && marketDone && <Button size="sm" variant="primary" onClick={() => {
              setQuery(""); setPos("ALL"); setView("available");
            }}>Sign remaining players</Button>}
            {(view === "results" || view === "rivals" || (view === "mine" && !myBids.length)) && advanceButton}
            {waves.length > 0 && <Button size="sm" disabled={!!offer} pressed={view === "results"} onClick={() => setView("results")}>Results</Button>}
          </div>
        </section>
      ) : <div className="team-numbers three-stats">
        <Stat
          label="Cap Space"
          value={formatMoney(cap.space)}
          sub={`Adjusted cap · ${formatMoney(cap.space + cap.committed)}${state.phase === "offseason-tag" ? " · coming year" : ""}`}
          tone={capSpaceTone(cap.space)}
        />
        <Stat
          label="Roster"
          value={`${count}/${limit}`}
          sub={
            count > limit
              ? `${count - limit} over the limit`
              : count === limit
                ? "Full · active signings require a vacancy"
                : `Room for ${limit - count} more`
          }
          tone={rosterRoomTone(count, limit)}
        />
        <Stat
          label={practiceOnly ? "Squad candidates" : "Free Agents"}
          value={pool.length}
          sub={best ? `Best available: ${playerName(best)} (${best.pos})` : "Market is empty"}
        />
      </div>}

      {faPhase && view === "rivals" && (
        <OffseasonRail title={targets.length ? "Most active bidding" : "Top available"} action="Show in market"
          onSelect={(p) => {
            setView("available");
            setQuery(playerName(p));
            setPos("ALL");
            setShowAll(false);
            document.getElementById("market-views")?.scrollIntoView({ block: "start" });
          }}
          entries={(targets.length ? targets : pool.slice(0, 3)).map((player) => {
            const bids = interest.get(player.id) ?? 0;
            const lead = leadingOfferCell(state, player.id);
            return {
              player, label: bids ? `${bids} bid${bids === 1 ? "" : "s"}` : "Available",
              detail: lead ? `Leads · ${lead.text}` : `Asking ${formatFloor(askingPrice(state, player))}/yr`,
            };
          })} />
      )}
      {!practiceOnly && !faPhase && state.phase !== "offseason-final" && (
        <details className="decision-filters"><summary>In-season market · depth and replacements</summary>
          Most starters are under contract. Available players can still sign within the roster and cap limits.
        </details>
      )}

      {practiceMarketOpen(state) && (
        <div className="flex flex-wrap gap-2 items-center text-sm">
          <details className="decision-filters"><summary>Practice squad · {practiceSquadCount(state,teamId)}/{PRACTICE_SQUAD_LIMIT}</summary>
          <p className="text-sm mb-2">Minimum-salary free agents can sign directly without waivers or an active roster spot. Squad pay counts toward the cap. Up to six veterans can join.</p></details>
          <Button size="sm" pressed={practiceOnly} onClick={() => {
            window.history.replaceState(window.history.state, "", practiceOnly ? "/free-agency" : "/free-agency?market=practice");
            setPractice(!practiceOnly); setPsId(null); setOffer(null); setQuery(""); setPos("ALL"); setShowAll(false);
          }}>{practiceOnly ? "Show active roster market" : "Find practice squad players"}</Button>
        </div>
      )}
      {rosterFull && !practiceOnly && (
        <p className="text-sm">Your roster is full · {limit}/{limit}. <Link href="/roster" className="text-link">Free a spot</Link> before an active signing.</p>
      )}

      {faPhase && view === "mine" && !myBids.length && (
        <Empty title="No outstanding bids" hint="Choose a free agent to make an offer."
          action={<Button onClick={() => setView("available")}>Browse players</Button>} />
      )}
      {faPhase && view === "mine" && myBids.length > 0 && (
        <Card
          actions={advanceButton}
          title="Your Outstanding Bids"
          subtitle="Rival clubs answer these when you advance the market. Nothing is signed until then."
          padded={false}
        >
          <ul className="divide-y divide-[var(--color-line)]">
            {myBids.map(b => {
              const p = playerById.get(b.playerId);
              if (!p) return null;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                  <div className="flex items-center gap-2">
                    <PlayerIdentity player={p} />
                    {myDupes.has(p.id) && <NameTag text={nameDisambiguator(state, p)} />}
                    <PosBadge pos={p.pos} />
                    <OvrBadge ovr={visibleOvr(state,p)} size="sm" />
                  </div>
                  <div className="flex-1 basis-56 tnum">
                    <b>{b.years} yr · {formatMoney(b.apy)}/yr</b> · {formatMoney(bidGuaranteed(b,state))} guaranteed
                    <p className="text-xs text-[var(--color-muted)]">Leading offer · {leadingOfferCell(state,p.id)?.text ?? "—"}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button writes size="sm" onClick={() => {
                      setQuery(playerName(p));
                      setPos("ALL");
                      setView("available");
                      startOffer(p, askingPrice(state,p));
                    }}>Revise</Button>
                    <Button writes size="sm" onClick={() => cancelBid(b.playerId, playerName(p))}>Withdraw</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {faPhase && view === "rivals" && cpuBids.length > 0 && (
        <Card
          title="Rival Bids"
          subtitle={`${cpuBids.length} outstanding — bid now to contest a player before the wave lands`}
          padded={false}
        >
          <Table head={["Player", "Pos", "OVR", "Club", "Years", "Per Year"]} cols={["key", "sm", "key", "key", "sm", "key"]}>
            {bidBoard.map((b) => {
              const p = playerById.get(b.playerId);
              if (!p) return null;
              return (
                <Row key={`${b.teamId}-${b.playerId}`}>
                  <Cell align="left" className="font-medium">
                    <PlayerIdentity player={p} />
                    {boardDupes.has(p.id) && <NameTag text={nameDisambiguator(state, p)} />}
                  </Cell>
                  <Cell>
                    <PosBadge pos={p.pos} />
                  </Cell>
                  <Cell>
                    <OvrBadge ovr={visibleOvr(state, p)} size="sm" />
                  </Cell>
                  <Cell>{state.teams[b.teamId]?.abbr ?? b.teamId}</Cell>
                  <Cell>{b.years}</Cell>
                  <Cell>{formatMoney(b.apy)}</Cell>
                </Row>
              );
            })}
          </Table>
        </Card>
      )}

      {(!faPhase || view === "results") && <>
      {waves.length > 0 && (
        <nav id="results" className="off-waves scroll-mt-24" aria-label="Free agency results">
          <small>{state.season + 1} free agency results</small>
          {waves.map((wave) => (
            <Button key={wave.round} size="sm" variant="ghost" pressed={lastWave === wave}
              onClick={() => setSelectedRound(wave.round)}>
              Wave {wave.round} · {wave.won.length} won / {wave.lost.length} lost
            </Button>
          ))}
        </nav>
      )}
      {lastWave && lastWave.won.length > 0 && (
        <Card
          title="You won the bidding"
          subtitle="These players chose your offer."
          padded={false}
        >
          <Table head={["Player", "Pos", "OVR", "Years", "Per Year"]}>
            {lastWave.won.map((sg) => (
              <Row key={`won-${sg.key}`}>
                <Cell align="left" className="font-medium">{sg.name}</Cell>
                <Cell>
                  <PosBadge pos={sg.pos} />
                </Cell>
                <Cell>
                  <OvrBadge ovr={sg.ovr} size="sm" />
                </Cell>
                <Cell>{sg.years}</Cell>
                <Cell>{formatMoney(sg.apy)}</Cell>
              </Row>
            ))}
          </Table>
        </Card>
      )}

      {lastWave && lastWave.lost.length > 0 && (
        <Card
          title="Bids You Lost"
          subtitle="Each player took the offer he valued most: money against his asking price, how much is up front, and the club's last-season record."
          padded={false}
        >
          <Table head={["Player", "Pos", "OVR", "Signed with", "Years", "Per Year", "Why"]}>
            {lastWave.lost.map((sg) => (
              <Row key={`lost-${sg.key}`}>
                <Cell align="left" className="font-medium">{sg.name}</Cell>
                <Cell>
                  <PosBadge pos={sg.pos} />
                </Cell>
                <Cell>
                  <OvrBadge ovr={sg.ovr} size="sm" />
                </Cell>
                <Cell className="font-medium">{sg.team}</Cell>
                <Cell>{sg.years}</Cell>
                <Cell>{formatMoney(sg.apy)}</Cell>
                <Cell align="left" className="text-xs text-[var(--color-muted)] whitespace-normal min-w-[220px]">{sg.why}</Cell>
              </Row>
            ))}
          </Table>
        </Card>
      )}

      {lastWave && (
        <Card
          title={`Wave ${lastWave.round} results`}
          subtitle={
            lastWave.signings.length > 0
              ? `${lastWave.signings.length} player${lastWave.signings.length === 1 ? "" : "s"} came off the board`
              : undefined
          }
          padded={false}
        >
          {lastWave.signings.length === 0 ? (
            <Empty
              title="No signings in that wave"
              hint="Either the CPU teams are out of cap space and roster spots, or there is nobody left worth signing."
            />
          ) : (
            <Table head={["Player", "Pos", "OVR", "Signed by", "Years", "Per Year"]}>
              {lastWave.signings.map((sg) => (
                <Row key={sg.key}>
                  <Cell align="left" className="font-medium">
                    {sg.name}
                  </Cell>
                  <Cell>
                    <PosBadge pos={sg.pos} />
                  </Cell>
                  <Cell>
                    <OvrBadge ovr={sg.ovr} size="sm" />
                  </Cell>
                  <Cell>{sg.team}</Cell>
                  <Cell>{sg.years}</Cell>
                  <Cell>{formatMoney(sg.apy)}</Cell>
                </Row>
              ))}
            </Table>
          )}
        </Card>
      )}

      </>}
      {(!faPhase || view === "available") && <>
      <Card
        id="market"
        title={`${practiceOnly ? "Practice squad candidates" : "Free agents"} — ${team.abbr}`}
        subtitle={`${rows.length} of ${pool.length} available${offer ? " · finish or cancel your offer to sign someone else" : ""}`}
        actions={advanceButton}
        padded={false}
      >
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[var(--color-line-soft)]">
          <details className="decision-filters" open={!faPhase}>
            <summary>Filters &amp; sorting · {pos === "ALL" ? "All positions" : pos} · {SORTS.find(item => item.value === sortKey)?.label}</summary>
            <div className="flex flex-wrap gap-2 pt-2">
              <Tabs value={pos} onChange={setPos} options={POS_OPTIONS} />
              <Tabs value={sortKey} onChange={setSortKey} options={SORTS} />
            </div>
          </details>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search free agents…"
            className="max-sm:order-first max-sm:w-full bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm placeholder:text-[var(--color-faint)] outline-none focus:border-[var(--color-accent)] transition-colors min-w-[180px]"
          />
          {faPhase && !marketDone && (
            <span className="text-xs text-[var(--color-faint)]">
              Leading offer — based on pay, guarantees and team record. Rivals may still counter.
            </span>
          )}
          {(query || pos !== "ALL" || sortKey !== "ovr") && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery("");
                setPos("ALL");
                setSortKey("ovr");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        {pool.length === 0 ? (
          <Empty
            title="No free agents available"
            hint={state.phase === "offseason-final" ? "Check tryouts above or review waiver claims on the roster." : "More players enter the market as contracts expire or teams make cuts."}
          />
        ) : rows.length === 0 ? (
          <Empty
            title="No free agents match those filters"
            hint="Try a different position or clear the search."
            action={
              <Button
                onClick={() => {
                  setQuery("");
                  setPos("ALL");
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <Table head={["Player", "Pos", "Age", "OVR", practiceOnly ? "PS rate" : <Term key="ask" k="askingPrice">Asking</Term>, !faPhase ? <span key="direct" title="Rivals may still counter during open bidding waves only. Direct signings show the minimum instead.">Leading offer / minimum</span> : !marketDone ? <span key="bid" title="The bid on the board he would take now, by his own read: money against his asking price, how much is up front, and the club's last-season record. Rivals may still counter when the market advances.">Leading offer</span> : "Min. per year", "Sug. Yrs", ""]} cols={["key", "sm", "sm", "key", "key", "sm", "sm", "key"]} sticky="last">
            {visible.map((p) => {
              const asking = askingPrice(state, p);
              const lead = cpuBids.some((b) => b.playerId === p.id) || myBids.some((b) => b.playerId === p.id)
                ? leadingOfferCell(state, p.id)
                : null;
              const mine = myBids.find((b) => b.playerId === p.id);
              const editing = offer?.playerId === p.id;
              const psDeal = practiceOnly ? practiceSquadContract(state,p) : null;
              const total = editing
                ? Math.round(Number(offer.apyM) * 1_000_000) * Math.round(Number(offer.years))
                : 0;
              return (
                <Row key={p.id} highlight={editing}>
                  <Cell align="left">
                    <PlayerIdentity player={p}>
                      <small className="sm:hidden">{p.pos} · Age {p.age}</small>
                    </PlayerIdentity>
                    {poolDupes.has(p.id) && <NameTag text={nameDisambiguator(state, p)} />}
                  </Cell>
                  <Cell>
                    <PosBadge pos={p.pos} />
                  </Cell>
                  <Cell>{p.age}</Cell>
                  <Cell>
                    <OvrBadge ovr={visibleOvr(state, p)} size="sm" />
                  </Cell>
                  <Cell className={cx((psDeal ? capHit(psDeal) : asking) > cap.space && "text-[var(--color-bad)]")}>
                    {psDeal ? formatMoney(psDeal.baseSalary[0]) : formatFloor(asking)}
                    {lead && <div className="sm:hidden text-[var(--color-info)] text-[11px] whitespace-normal">Lead {lead.text}</div>}
                  </Cell>
                  <Cell
                    className={lead ? (lead.mine ? "text-[var(--color-good)]" : "text-[var(--color-info)]") : "text-[var(--color-faint)]"}
                  >
                    {lead ? <span title={lead.title}>{lead.text}</span> : (faPhase && !marketDone) || psDeal ? "—" : formatFloor(minimumAcceptableApy(state,p))}
                  </Cell>
                  <Cell className="text-[var(--color-muted)]">{psDeal ? 1 : deskSuggestedYears(state, p)}</Cell>
                  <Cell>
                    {psDeal ? (psId === p.id ? (
                      <PracticeReview title={"Sign " + playerName(p) + " to the practice squad?"}
                        onCancel={() => setPsId(null)} onConfirm={() => {
                          setPsId(null);
                          apply(s => {
                            const result = signPracticeFreeAgent(s,p.id);
                            return result.ok ? "Signed " + playerName(p) + " to the practice squad" : result.reason;
                          });
                        }}>
                        <p>One season · {formatMoney(psDeal.baseSalary[0])} annual rate · {formatMoney(capHit(psDeal))} cap hit</p>
                        <p>He joins directly without waivers. Your active roster stays at {count} and your practice squad goes to {practiceSquadCount(state,teamId) + 1} of {PRACTICE_SQUAD_LIMIT}.</p>
                      </PracticeReview>
                    ) : <Button writes size="sm" disabled={practiceSquadCount(state,teamId) >= PRACTICE_SQUAD_LIMIT || capHit(psDeal) > cap.space}
                      onClick={() => setPsId(p.id)}>{practiceSquadCount(state,teamId) >= PRACTICE_SQUAD_LIMIT ? "Squad full" : capHit(psDeal) > cap.space ? "Over cap" : "Sign to PS"}</Button>) : editing ? (
                      <OfferEditor name={playerName(p)} close={() => setOffer(null)}>
                        <div className="w-full md:hidden space-y-1">
                          <strong>{playerName(p)} · {p.pos} · {visibleOvr(state,p)} OVR</strong>
                          <p>Ask {formatFloor(asking)}/yr · {faPhase && !marketDone ? (lead ? "Lead " + lead.text : "No leading bid") : "Minimum " + formatFloor(minimumAcceptableApy(state,p))}</p>
                        </div>
                        {guide && (
                          <div data-bid-guide className="w-full rounded-lg border border-sky-300/30 bg-sky-400/5 p-2.5 text-left text-xs whitespace-normal space-y-2">

                            <strong className="block text-sky-200">Competitive range · per year</strong>
                            <div className="flex gap-2">
                              {[...new Set([guide.low, guide.high])].map(price => (
                                <Button key={price} size="sm" variant="ghost"
                                  onClick={() => setOffer({ ...offer, apyM: (price / 1e6).toFixed(2) })}>
                                  Use {guidePrice(price)}
                                </Button>
                              ))}
                            </div>
                            <p>{guide.rivals ? `${guide.rivals} rival bid${guide.rivals === 1 ? "" : "s"}. The lower suggested price would lead for now.` : "No competing bids this wave."}</p>
                            <p className="text-[var(--color-muted)]">Estimate only · {formatMoney(guide.room)} left after rookies and other bids.</p>
                            {Number(offer.apyM) > 0 && Number.isFinite(total) && <p className="font-medium">
                              Estimated room with this bid · {formatMoney(guide.roomAfter(Math.round(Number(offer.apyM) * 1e6)))}
                            </p>}
                            {Number(offer.apyM) > 0 && !guide.fits(Number(offer.apyM) * 1e6) &&
                              <p className="text-[var(--color-warning)]">This offer would eat into your rookie budget or exceed available room.</p>}
                          </div>
                        )}
                        <label className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                          Yrs
                        </label>
                        <input
                          type="number"
                          aria-label="Contract years"
                          min={1}
                          max={6}
                          step={1}
                          value={offer.years}
                          onChange={(e) =>
                            setOffer({ ...offer, years: e.target.value })
                          }
                          className="w-14 bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1 text-sm tnum text-right outline-none focus:border-[var(--color-accent)] transition-colors"
                        />
                        <label className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                          $M / yr
                        </label>
                        <input
                          type="number"
                          min={0}
                          aria-label="Annual salary in millions"
                          step={0.001}
                          value={offer.apyM}
                          onChange={(e) => setOffer({ ...offer, apyM: e.target.value })}
                          className="w-24 bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1 text-sm tnum text-right outline-none focus:border-[var(--color-accent)] transition-colors"
                        />
                        <span className="text-xs text-[var(--color-muted)] tnum">
                          {Number.isFinite(total) && total > 0 ? formatMoney(total) : "—"} total
                        </span>
                        {(!Number.isInteger(Number(offer.years)) || Number(offer.years) < 1 || Number(offer.years) > 6 || Number(offer.apyM) <= 0) &&
                          <p className="w-full whitespace-normal text-xs text-[var(--color-warn)]" role="alert">Choose 1–6 whole years and a positive salary.</p>}
                        <div className="offer-actions flex gap-2">
                        <Button writes size="sm" onClick={() => submitOffer(p)}>
                          Offer
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setOffer(null)}>
                          Cancel
                        </Button>
                        </div>
                      </OfferEditor>
                    ) : (
                      <Button writes size="sm" onClick={() => startOffer(p, asking)}>
                        {faPhase && !marketDone ? (mine ? "Revise" : "Bid") : "Sign"}
                      </Button>
                    )}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}

        {rows.length > visible.length && (
          <div className="px-4 py-3 border-t border-[var(--color-line-soft)] text-center">
            <Button size="sm" onClick={() => setShowAll(true)}>
              Show all {rows.length} free agents
            </Button>
          </div>
        )}
        {showAll && rows.length > 40 && (
          <div className="px-4 py-3 border-t border-[var(--color-line-soft)] text-center">
            <Button size="sm" variant="ghost" onClick={() => setShowAll(false)}>
              Show top 40 only
            </Button>
          </div>
        )}
      </Card>

      <p className="text-xs text-[var(--color-faint)] text-center">
        {practiceOnly ? "Squad pay is shown at the annual rate. Review the remaining cap charge before you sign." : <>Offers must meet both the service minimum and 92% of asking. No deal can
        put you over the cap or past {limit} players.{" "}
        {faPhase ? marketDone ? "Review and confirm a signing to add the player immediately." : (
          <>Place a bid and advance the market. Players compare offers from the clubs on the board.</>
        ) : (
          <Pill>Regular market</Pill>
        )}</>}
      </p>
      </>}
      {review && (
        <dialog
          ref={reviewDialog}
          onCancel={() => setReview(null)}
          aria-labelledby="fa-review-title"
          className="fixed inset-0 m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-2xl dialog-h contract-review text-left whitespace-normal"
        >
          <div className="space-y-4 overflow-y-auto min-h-0 px-5 py-4">
          <h2 id="fa-review-title" className="font-semibold">
            Review {review.plan.bidding ? "bid" : "signing"} · {review.name}
          </h2>
          {reviewPlayer && (
            <ReviewIdentity
              state={state}
              player={reviewPlayer}
              extra={`asking ${formatFloor(askingPrice(state, reviewPlayer))}/yr`}
            />
          )}
          {review.plan.ok && review.plan.state && review.rev === rev && <SpendingPreview before={state} state={review.plan.state} />}
          {review.plan.bidding && review.plan.ok && reviewPlayer && review.rev === rev && state.economyVersion===2 &&
            <BidTerms state={state} player={reviewPlayer} years={review.years} apy={review.apy} choose={years=>{
              setOverbidOk(false);
              setOffer({playerId:review.playerId,apyM:String(review.apy/1e6),years:String(years)});
              setReview({...review,years,plan:planFreeAgentOffer(state,review.playerId,years,review.apy)});
            }}/>}
          {review.plan.bidding && guide && (
            <p className="text-sm text-sky-200">Estimated range {guidePrice(guide.low)}–{guidePrice(guide.high)}/yr · {review.apy < guide.low ? "Below range" : review.apy > guide.high ? "Above range" : "In range"}</p>
          )}
          {reviewNamesake && (
            <p role="note" className="text-sm text-[var(--color-warning)]" data-namesake-note>{reviewNamesake}</p>
          )}
          {reviewOverbid && (
            <div
              role="alert"
              data-overbid-warning
              className="rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-bg)] p-3 space-y-2"
            >
              <p className="text-sm font-semibold text-[var(--color-warning)]">
                Far above his asking price
              </p>
              <p className="text-sm text-[var(--color-text)]">{reviewOverbid.message}</p>
              <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={overbidOk}
                  onChange={(e) => setOverbidOk(e.target.checked)}
                />
                <span className="tnum">{reviewOverbid.confirmLabel}</span>
              </label>
            </div>
          )}
          <p className="text-sm text-[var(--color-muted)]">
            {review.plan.bidding
              ? "The player chooses when the wave advances. These terms apply if you win."
              : "This signs him as soon as you confirm."}
          </p>
          {review.plan.ok ? (
            <>
              <p className="font-semibold tnum">{formatMoney(review.apy)} per year · {formatMoney(capHit(review.plan.contract))} first-year cap hit</p>
              {top51Applies(state.phase) && <p className="text-sm">
                {review.plan.bidding ? "Bids reserve the full first-year charge until settled." :
                  "Current top-51 cost · " + formatMoney(review.plan.roomBefore-review.plan.roomAfter) + "."}
                {" "}Camp counts the top 51 plus other bonuses and excess base pay. Every contract counts at kickoff.
              </p>}
              <p className="text-sm">{pendingMessage(review.plan.message)}</p>
              {review.plan.bidding && (
                <p className="text-sm text-[var(--color-muted)]" data-fa-pull-note>
                  {bidPullNote(state, review.playerId, review.years, review.apy)}
                </p>
              )}
              {review.plan.bidding && review.plan.reserved > 0 && (
                <p className="text-sm">Your other outstanding bids hold {formatMoney(review.plan.reserved)} of room.</p>
              )}
              <ContractFinancials
                state={state}
                before={null}
                after={review.plan.contract}
                roomBefore={review.plan.roomBefore}
                roomAfter={review.plan.roomAfter}
                roomLabel={review.plan.bidding ? "Cap room if every bid holds" : "Cap room"}
              />
              {review.plan.rookieWarning && (
                <p role="status" className="text-sm text-[var(--color-warning)]" data-rookie-bill-warning>
                  {review.plan.rookieWarning}
                </p>
              )}
              {reviewRosterFill && (
                <p role="status" className="text-sm text-[var(--color-warning)]" data-roster-fill-warning>
                  {reviewRosterFill}
                </p>
              )}
            </>
          ) : (
            <p role="status" className="text-sm text-[var(--color-bad)]">{review.plan.message}</p>
          )}
          {review.rev !== rev && (
            <p role="status" className="text-sm text-[var(--color-bad)]">The franchise changed. Cancel and review again.</p>
          )}
          </div>
          <div className="dialog-footer flex justify-end gap-2">
            <Button onClick={closeReview}>Cancel</Button>
            <Button writes
              variant="primary"
              disabled={review.rev !== rev || busy || !review.plan.ok || (!!reviewOverbid && !overbidOk)}
              title={reviewOverbid && !overbidOk ? "Tick the box above to confirm this amount" : undefined}
              onClick={confirmReview}
            >
              {review.plan.bidding ? "Confirm bid" : "Confirm signing"}
            </Button>
          </div>
        </dialog>
      )}
    </TeamScreen>
  );
}

/** Disambiguator under a name another row in the same table shares. */
function NameTag({ text }: { text: string }) {
  return (
    <span data-name-disambiguator className="block text-[11px] font-normal text-[var(--color-faint)] tnum whitespace-nowrap">
      {text}
    </span>
  );
}
