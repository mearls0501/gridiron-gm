"use client";

import { KickoffRoom } from "@/components/KickoffRoom";
import { labelCase } from "@/lib/view/labels";
import Link from "next/link";
import { ProspectRank } from "@/components/ProspectRank";
import { OffseasonRail } from "@/components/OffseasonRail";
import { TeamScreen, PlayerIdentity } from "@/components/TeamScreen";
import { PlayerPortrait } from "@/components/ClubArt";
import { useEffect, useMemo, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { Rng } from "@/lib/core/rng";
import { playerName } from "@/lib/core/ratings";
import {
  UDFA_SIGNINGS_MAX,
  acceptClockOffer,
  acceptMoveUp,
  availableProspects,
  draftBoard,
  isUserOnClock,
  makePick,
  positionsOfNeed,
  moveUpReview, type MoveUpReview,
  rookieContract,
  signUdfa,
  udfaContract,
  udfaSignedCount,
  userPicks,
} from "@/lib/core/offseason/draft";
import { enterCampAfterDraft } from "@/lib/core/offseason";
import { buildClockOfferReview } from "@/lib/view/clockOfferReview";
import {
  METHOD_LABEL,
  PRIVATE_VISIT_CAP,
  WINDOW_LABEL,
  advanceScoutingWindow,
  calendarView,
  canAdvanceScoutingWindow,
  ensureScouting,
  boardNote, attrBand, personalBoard, METHOD_PER_PROSPECT,
  getIntel,
  methodAtCap, methodUses, reviewsLeft, REVIEW_LIMIT, reportComplete,
  methodCapReason,
  methodsForWindow,
  assignStudy, manualFilmLeft, MANUAL_FILM_LIMIT,
  scoutingBlockReason,
  setBoardNote,
  setFocus,
  focusIds,
} from "@/lib/core/scouting";
import {
  FOCUS_CAP,
  coveringScout,
  leanWord,
  roleWord,
} from "@/lib/core/scoutStaff";
import { draftYearLabel, presentNewsText } from "@/lib/view/draftYear";
import { tradeBoardAssetLabel } from "@/lib/view/tradeBoard";
import {
  boardGrade,
  boardLean, verdictFor,
  consensusGrade,
  consensusValues,
  gradeContext,
  prospectReports,
  prospectTraits,
  schemeFitSortRank,
  scoutedSchemeFit,
  type SchemeFitVerdict,
} from "@/lib/core/scouting-reports";
import { classYearLabel, futureClassCounts, futureClassRows, futureSeasons } from "@/lib/core/futureClass";
import { athleticClass, athleticSheet, boardTesting, ordinal } from "@/lib/view/athleticSheet";
import { enterDraft } from "@/lib/core/offseason";
import { capHit, playerMap } from "@/lib/core/select";
import { formatMoney, fmtSigned } from "@/lib/view/format";
import { reviewedProspect, type PickReview } from "@/lib/view/pickReview";
import { DRAFT_PACE_OPTIONS, tickerPickText, type DraftPace } from "@/lib/view/draftNight";
import { POSITIONS, Player, Position, ScoutingMethod, TradeOffer } from "@/lib/core/types";
import { rosterCapView } from "@/lib/view/rosterCap";
import { draftFinishCap } from "@/lib/view/rookieBill";
import { liveDraftGradePool, recentPickSlots } from "@/lib/view/scoutFog";
import { Term } from "@/components/Term";
import {
  Bar,
  Button,
  Card,
  Cell,
  cx,
  Empty,
  Pill,
  PlayerLink,
  PosBadge,
  Row,
  Stat,
  Table,
  Tabs,
  TeamMark, Help } from "@/components/ui";

/**
 * The draft room.
 *
 * The one rule this screen holds absolutely: a prospect's true overall and
 * potential never reach the DOM. Undrafted names are round grades. A pick
 * already in shows his slot on your board and on consensus — not a rating.
 */

type SortKey = "board" | "consensus" | "age" | "scouted" | "pos" | "fit";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "board", label: "Staff grade" },
  { value: "consensus", label: "Consensus" },
  { value: "fit", label: "Fit" },
  { value: "age", label: "Age" },
  { value: "scouted", label: "Scouting" },
  { value: "pos", label: "Position" },
];

function fitClass(verdict: SchemeFitVerdict): string {
  if (verdict === "strong") return "text-[var(--color-good)] font-medium";
  if (verdict === "poor") return "text-[var(--color-warn)]";
  if (verdict === "?") return "text-[var(--color-faint)]";
  return "text-[var(--color-muted)]";
}

function fitTitle(identity: string | null, applies: boolean, verdict: SchemeFitVerdict): string {
  const name = identity ?? "No identity";
  if (!applies) return `${name} does not grade this position.`;
  if (verdict === "?") return `${name} — the emphasized reads are still wide.`;
  return name;
}

const POS_OPTIONS: { value: Position | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  ...POSITIONS.map((p) => ({ value: p as Position | "ALL", label: p })),
];

// A profile is a detour from the board. Keep one return position in this tab,
// never in the franchise save or across a change of draft class.
let returnBoard: {
  save: string; season: number; pos: Position | "ALL"; sortKey: SortKey; query: string;
  filtersOpen: boolean; personal: boolean; showAll: boolean; heldOrder: Map<number, number> | null; scroll: number;
  group: "all" | "combine" | "campus" | "focus";
} | undefined;

export default function DraftPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);
  const simming = useGame((s) => s.simming);
  const busy = useGame((s) => s.busy);
  const draftTape = useGame((s) => s.draftTape);
  const draftAlert = useGame((s) => s.draftAlert);
  const simDraft = useGame((s) => s.simDraft);
  const dismissDraftAlert = useGame((s) => s.dismissDraftAlert);
  const cancelDraftRun = useGame((s) => s.cancelDraftRun);
  const pushDraftTape = useGame((s) => s.pushDraftTape);

  const [spotlightId, setSpotlightId] = useState<number | null>(null);
  const [pos, setPos] = useState<Position | "ALL">("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("board");
  const [personal, setPersonal] = useState(false);
  const [heldOrder, setHeldOrder] = useState<Map<number, number> | null>(null);
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [group, setGroup] = useState<"all" | "combine" | "campus" | "focus">("all");
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [closing, setClosing] = useState(false);
  const [endPriority, setEndPriority] = useState(false);
  useEffect(() => {
    const saved = returnBoard;
    if (!state || !saved) return;
    returnBoard = undefined;
    if (saved.save !== state.id || saved.season !== state.season) return;
    setFiltersOpen(saved.filtersOpen);
    setPos(saved.pos);
    setSortKey(saved.sortKey);
    setPersonal(saved.personal);
    setQuery(saved.query);
    setShowAll(saved.showAll);
    setHeldOrder(saved.heldOrder);
    setGroup(saved.group);
    requestAnimationFrame(() => window.scrollTo(0, saved.scroll));
  }, [state]);
  const [filmChange, setFilmChange] = useState<{ id: number; from: number; to: number } | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  const roomTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (focusId !== null) document.getElementById("war-room")?.scrollIntoView({ block: "start" });
  }, [focusId]);
  const [noteDraft, setNoteDraft] = useState("");
  const [reviewedMove, setMoveUpQuote] = useState<MoveUpReview | null>(null);
  const [reviewOfferId, setReviewOfferId] = useState<number | null>(null);
  const [futureSeason, setFutureSeason] = useState<number | null>(null);
  const [futureOpen, setFutureOpen] = useState(false);
  const [showFutureAll, setShowFutureAll] = useState(false);
  const [pace, setPace] = useState<DraftPace>("fast");
  const [pendingPick, setPendingPick] = useState<PickReview | null>(null);
  const calls = useRef<HTMLDialogElement>(null);
  const pickReview = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingPick) pickReview.current?.showModal();
    else pickReview.current?.close();
  }, [pendingPick]);
  const [confirmSimAll, setConfirmSimAll] = useState(false);

  // Board source: the live draft pool when a draft exists, otherwise the class
  // that is currently being scouted ahead of the offseason.
  const pool = useMemo<Player[]>(() => {
    if (!state) return [];
    if (state.draft) return draftBoard(state, "board");
    const scouting = state.players.filter(
      (p) =>
        p.prospect &&
        p.draftClassSeason === state.season &&
        p.teamId === null &&
        !p.retired
    );
    // Same public consensus order as draftBoard() — never the legacy band.
    const value = consensusValues(state, scouting);
    return scouting.sort((a, b) => value.get(b.id)! - value.get(a.id)! || a.id - b.id);
    // rev changes on every mutation; the state object itself is mutated in place.
  }, [state, rev]);

  // Grade context ranks every estimate against the whole class. A live
  // draft includes classmates already picked — draftBoard() is only who
  // is still available, and ranking that list would reprint the best
  // one left as #1. Filters never move a slot.
  const gradePool = useMemo(() => {
    if (!state) return pool;
    return liveDraftGradePool(state) ?? pool;
  }, [state, pool, rev]);
  const ctx = useMemo(() => gradeContext(state!, gradePool), [state, gradePool, rev]);

  const horizon = state ? futureSeasons(state) : [];
  const shownFuture = futureSeason != null && horizon.includes(futureSeason)
    ? futureSeason
    : horizon[0] ?? null;
  const futureRows = useMemo(
    () => (state && shownFuture != null ? futureClassRows(state, shownFuture) : []),
    [state, shownFuture, rev],
  );
  const futureCounts = futureClassCounts(futureRows);
  const futureVisible = showFutureAll ? futureRows : futureRows.slice(0, 32);
  const athletics = useMemo(
    () => (state ? athleticClass(state, state.draft?.season ?? state.season) : null),
    [state, rev],
  );

  const fits = useMemo(() => {
    const m = new Map<number, ReturnType<typeof scoutedSchemeFit>>();
    if (!state) return m;
    for (const p of pool) m.set(p.id, scoutedSchemeFit(state, p));
    return m;
  }, [state, pool, rev]);

  const ranks = useMemo(() => new Map((state ? personalBoard(state) : []).map((id, i) => [id, i + 1])), [state, rev]);
  const rows = useMemo<Player[]>(() => {
    const q = query.trim().toLowerCase();
    const filtered = pool.filter((p) => {
      if (group === "focus" && state && !focusIds(state).includes(p.id)) return false;
      if (group === "combine" && !athletics?.invite.has(p.id)) return false;
      if (group === "campus" && athletics?.invite.has(p.id)) return false;
      if (personal && !ranks.has(p.id)) return false;
      if (pos !== "ALL" && p.pos !== pos) return false;
      if (q && !playerName(p).toLowerCase().includes(q)) return false;
      return true;
    });
    if (personal) return filtered.sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!);
    // A changed grade can move a prospect past the 60-row cutoff. Keep
    // the current page in place until the GM requests a new ordering.
    if (heldOrder) return filtered.sort((a, b) => (heldOrder.get(a.id) ?? Infinity) - (heldOrder.get(b.id) ?? Infinity));
    const slot = (p: Player) => boardGrade(state!, p, ctx).slot;
    if (sortKey === "board") {
      return filtered.slice().sort((a, b) => slot(a) - slot(b) || a.id - b.id);
    }
    return filtered.slice().sort((a, b) => {
      switch (sortKey) {
        case "consensus":
          return consensusGrade(state!, a, ctx).slot - consensusGrade(state!, b, ctx).slot;
        case "age":
          return a.age - b.age || slot(a) - slot(b);
        case "scouted":
          return b.scouted - a.scouted || slot(a) - slot(b);
        case "pos":
          return (
            POSITIONS.indexOf(a.pos) - POSITIONS.indexOf(b.pos) ||
            slot(a) - slot(b)
          );
        case "fit": {
          const fa = fits.get(a.id);
          const fb = fits.get(b.id);
          return (
            schemeFitSortRank(fa?.verdict ?? "?") - schemeFitSortRank(fb?.verdict ?? "?") ||
            slot(a) - slot(b)
          );
        }
      }
    });
  }, [pool, pos, sortKey, query, state, ctx, rev, fits, personal, ranks, heldOrder, group, athletics]);

  const byId = useMemo(
    () => (state ? playerMap(state) : new Map<number, Player>()),
    [state, rev]
  );

  if (!state || !athletics) return null;

  const teamId = state.userTeamId;
  const clip = rosterCapView(state, teamId);
  const cal = calendarView(state);
  const filmLeft = manualFilmLeft(state);
  const filmReset = cal.window === "udfaPrep" ? "next draft class" : state.phase === "preseason" ? "Week 1" : "next week";
  const filmStatus = filmLeft + "/" + MANUAL_FILM_LIMIT + " manual studies left · resets " + filmReset;
  const windowMethods = methodsForWindow(cal.window);
  const defaultMethod = windowMethods[0] ?? "film";
  const canCloseWindow = canAdvanceScoutingWindow(state);
  const d = state.draft;
  const onClock = d && !d.complete ? d.picks[d.onClock] ?? null : null;
  const onClockTeam = onClock ? state.teams[onClock.teamId] : null;
  const myTurn = isUserOnClock(state);
  const needs = positionsOfNeed(state, teamId);
  const remaining = d ? availableProspects(state, d.season).length : pool.length;
  const udfaPrice = d?.complete && !d.udfaDone ? formatMoney(udfaContract(state, new Rng(state.rngState)).apy!) : "";
  const udfaTaken = udfaSignedCount(state, teamId);
  const rosterFull = clip.count >= clip.cap;
  const udfaFull = rosterFull || udfaTaken >= UDFA_SIGNINGS_MAX;

  const mine = userPicks(state);
  const myUpcoming = mine.filter((p) => p.playerId === null);
  const myMade = mine.filter((p) => p.playerId !== null);
  const nextMine = myUpcoming[0] ?? null;
  const picksAway =
    nextMine && onClock ? Math.max(0, nextMine.pick - onClock.pick) : 0;

  // Preview only — the Rng is constructed from a copy of the seed and never
  // written back, so rendering this cannot advance the league's random stream.
  const rookieCost = nextMine
    ? capHit(rookieContract(state, nextMine.round, new Rng(state.rngState), nextMine.pick))
    : null;

  const finishCap = d && !d.complete ? draftFinishCap(state) : null;

  const recent = d
    ? d.picks.filter((p) => p.playerId !== null).slice(-15).reverse()
    : [];

  const visible = personal || showAll ? rows : rows.slice(0, 60);

  const latest = recent[0];
  const selection = latest?.playerId != null ? byId.get(latest.playerId) : undefined;
  const staffOrder = pool.filter((p) => p.profile)
    .map((player) => ({ player, slot: boardGrade(state, player, ctx).slot }))
    .sort((a, b) => a.slot - b.slot);
  const leaders = staffOrder.slice(0, 3);
  const pinned = new Set(focusIds(state));
  const filmDone = (p: Player) => reportComplete(state, p) || methodAtCap(state, p.id, "film");
  const finished = [...pinned].filter(id => {
    const p = byId.get(id);
    return p && filmDone(p);
  });
  const priority = staffOrder.map(row => row.player)
    .sort((a, b) => (ranks.get(a.id) ?? Infinity) - (ranks.get(b.id) ?? Infinity));
  const replacements = cal.window === "filmFocus" && finished.length
    ? priority.filter(p => !pinned.has(p.id) && !filmDone(p)).slice(0, finished.length) : [];
  const left = reviewsLeft(state, defaultMethod);
  const queue = Number.isFinite(left) && left > 0 ? priority.filter(p =>
    (ranks.has(p.id) || pinned.has(p.id)) && !reportComplete(state, p)
    && !methodAtCap(state, p.id, defaultMethod)).slice(0, Math.min(left, 3)) : [];
  const reviewLabel = (p: Player, m: ScoutingMethod) =>
    m === "medical" && !athletics.invite.has(p.id) ? "Records Review" : METHOD_LABEL[m];

  function openReport(p: Player) {
    roomTrigger.current = document.activeElement as HTMLElement;
    if (focusId === p.id) {
      document.getElementById("war-room")?.scrollIntoView({ block: "start" });
      return;
    }
    setFocusId(p.id);
    setNoteDraft("");
  }

  const testingOpen = athletics.phase !== "before";
  function filmRead(p: Player, key: "spd" | "agi" | "str" | "jmp") {
    if (!getIntel(state!, p).methods.film) return "—";
    const band = attrBand(state!, p, key);
    return labelCase(verdictFor((band.low + band.high) / 2));
  }

  function scout(p: Player, method: ScoutingMethod = "film") {
    if (!personal && !heldOrder) setHeldOrder(new Map(rows.map((row, i) => [row.id, i])));
    const name = playerName(p);
    const before = boardGrade(state!, p, ctx).slot;
    let after: number | undefined;
    const applied = apply((s) => {
      const blocked = scoutingBlockReason(s, method, p.id);
      if (blocked) return blocked;
      if (method === "film" && !manualFilmLeft(s)) return "No manual studies left until " + filmReset;
      const ok = assignStudy(s, p.id, method);
      if (!ok) return `Could not run ${METHOD_LABEL[method].toLowerCase()}.`;
      const updated = s.players.find((x) => x.id === p.id);
      const ranked = liveDraftGradePool(s) ?? pool;
      const result = updated && boardGrade(s, updated, gradeContext(s, ranked));
      after = result?.slot;
      const grade = result?.label ?? "?";
      const cal = ensureScouting(s);
      return `${METHOD_LABEL[method]}: ${name} — board grade ${grade} · ${method === "film" ? manualFilmLeft(s) + " manual studies left" : WINDOW_LABEL[cal.window]}`;
    });
    if (applied && method === "film" && after != null) {
      setSpotlightId(p.id);
      setFilmChange({ id: p.id, from: before, to: after });
    }
  }

  function closeWindow() {
    apply((s) => {
      const before = ensureScouting(s).window;
      const ok = advanceScoutingWindow(s);
      if (!ok) return "That window cannot close yet.";
      return `${WINDOW_LABEL[before]} is closed. ${WINDOW_LABEL[ensureScouting(s).window]} is open.`;
    });
  }

  function setNote(p: Player, patch: Parameters<typeof setBoardNote>[2]) {
    apply((s) => {
      setBoardNote(s, p.id, patch);
      return null as unknown as string;
    });
  }

  function pinFocus(p: Player) {
    apply((s) => {
      const on = focusIds(s).includes(p.id);
      const result = setFocus(s, p.id, !on);
      if (result === "full") return `The focus list holds ${FOCUS_CAP}.`;
      if (result === "closed") return "That class is not scoutable yet.";
      if (result === "removed") return `${playerName(p)} is off the focus list. The file stays.`;
      return `${playerName(p)} is on the focus list.`;
    });
  }

  function acceptOffer(offerId: number) {
    calls.current?.close();
    setReviewOfferId(null);
    apply((s) => {
      const rng = new Rng(s.rngState);
      const ok = acceptClockOffer(s, offerId, rng);
      s.rngState = rng.state;
      if (!ok) return "That offer fell through.";
      const live = s.draft;
      if (live && !live.complete && live.picks[live.onClock]?.teamId === s.userTeamId) {
        return "Trade done — you are still on the clock at your new slot.";
      }
      return "Trade done — you moved down. The room rolls on to your next pick.";
    });
  }

  function declineOffers() {
    calls.current?.close();
    setReviewOfferId(null);
    apply((s) => {
      if (s.draft) s.draft.clockOffers = [];
      return "Offers declined. Your pick.";
    });
  }

  const moveUpQuote = reviewedMove && reviewedMove.save === state.id && reviewedMove.season === state.season
    && reviewedMove.buyer === teamId && reviewedMove.pick === onClock?.pick && reviewedMove.seller === onClock.teamId
    ? reviewedMove : null;

  function doMoveUp(review: MoveUpReview) {
    cancelDraftRun();
    setMoveUpQuote(null);
    const sent: string[] = [];
    const applied = apply((s) => {
      const paid = acceptMoveUp(s, review);
      if (!paid) return "The pick or price changed. Ask for a new quote.";
      sent.push(...paid.map(a => tradeBoardAssetLabel(s, a)));
      return `You are on the clock at pick ${review.pick}.`;
    });
    if (applied && sent.length) pushDraftTape({
      kind: "trade", pick: review.pick, club: "You",
      text: `You move up to #${review.pick} — send ${sent.join(" + ")}`, sent,
    });
  }

  function signPriority(p: Player) {
    const name = playerName(p);
    apply((s) => {
      const rng = new Rng(s.rngState);
      const ok = signUdfa(s, s.userTeamId, p.id, rng);
      s.rngState = rng.state;
      return ok ? `${name} signed as a priority free agent.` : `${name} is off the market.`;
    });
  }

  function finishUdfa() {
    apply((s) => {
      const rng = new Rng(s.rngState);
      const n = enterCampAfterDraft(s, rng);
      s.rngState = rng.state;
      return `The league chases the rest — ${n} priority free agents signed around the league.`;
    });
  }

  function draftProspect(review: PickReview) {
    setPendingPick(null);
    apply((s) => {
      const p = reviewedProspect(s, review);
      if (!p) return "The pick or prospect changed. Select again from the current board.";
      const draft = s.draft!;
      const slot = draft.picks[draft.onClock];
      const name = playerName(p);
      const position = p.pos;
      const rng = new Rng(s.rngState);
      const ok = makePick(s, p.id, rng);
      s.rngState = rng.state;
      if (!ok) return `${name} is no longer available.`;
      return `Round ${slot?.round ?? "?"}, pick ${slot?.pick ?? "?"} — you select ${name} (${position})`;
    });
  }

  function simToMe() {
    void simDraft("until", pace).then(() => {
      requestAnimationFrame(() => document.querySelector("[data-on-the-clock]")?.scrollIntoView({block: "center"}));
    });
  }

  // Sim entire draft signs the user's remaining picks too. With a pick
  // left, it stops on a confirm showing those rookie deals and the room
  // they leave (`draftFinishCap`).
  function simAll() {
    if (state && draftFinishCap(state) && !confirmSimAll) {
      setConfirmSimAll(true);
      return;
    }
    setConfirmSimAll(false);
    void simDraft("full", pace);
  }

  function openDraftRoom() {
    apply((s) => {
      enterDraft(s);
      const live = s.draft;
      const slot = live ? live.picks[live.onClock] : undefined;
      return slot
        ? `The draft is open — ${s.teams[slot.teamId].abbr} on the clock at pick ${slot.pick}`
        : "The draft is open.";
    });
  }

  const boardHead = [
    "Prospect",
    "Pos",
    "Age",
    "Size",
    ...(testingOpen ? ["40", "Bench", "Vert"] : ["Speed", "Agility", "Strength"]),
    "Staff grade",
    "Consensus",
    "Fit",
    "Scouting",
    "",
  ];

  // While the draft is live the focus list waits below the clock, so the pick comes first.
  const focusCard = (
      <Card
        id="focus-list"
        title={<Term k="focusList">Focus list</Term>}
        subtitle={`${focusIds(state).length} of ${FOCUS_CAP}. It stays until you take a name off. Taking him off leaves the file.`}
      >
        {cal.window === "filmFocus" && finished.length > 0 && <div className="mb-3 text-sm">
          <p>{finished.length} finished · {pinned.size - finished.length} still eligible for staff film. My board and reports stay saved.</p>
          {replacements.length > 0 && <>
            <p>Next up by My board, then staff rank · {replacements.map(p => playerName(p)).join(", ")}</p>
            <Button writes size="sm" onClick={() => apply(s => {
              for (const id of finished.slice(0, replacements.length)) setFocus(s, id, false);
              for (const p of replacements) setFocus(s, p.id, true);
              return `Added ${replacements.length} fresh film targets.`;
            })}>Rotate {replacements.length} finished</Button>
          </>}
        </div>}
        {focusIds(state).length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]">
            Choose Add to focus in the war room to track a prospect. During the season staff film counts toward the two-study limit.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {focusIds(state).map((id) => {
              const p = byId.get(id);
              if (!p) return null;
              const scout = coveringScout(state, p);
              return (
                <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
                  <Pill>Film {methodUses(state, id, "film")}/2{filmDone(p) ? " · Done" : ""}</Pill>
                  <PlayerIdentity player={p} />
                  {p.teamId !== null && <Pill>{d?.picks.some(pick => pick.playerId === p.id) ? "Drafted" : "Signed"} · {state.teams[p.teamId]?.abbr}</Pill>}
                  <PosBadge pos={p.pos} />
                  <span className="text-xs text-[var(--color-faint)] truncate">
                    {scout.name} · {labelCase(leanWord(scout.lean))}
                  </span>
                  <Button writes size="sm" variant="ghost" onClick={() => pinFocus(p)}>Remove</Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
  );

  if (state.phase === "offseason-final") return (
    <TeamScreen team={state.teams[teamId]} title="Rookie class" links={<>
      <Link href="/roster#battles">Position Battles</Link><Link href="/free-agency">Camp Tryouts</Link>
    </>}>
      <Card title="Priority signings closed" subtitle="Evaluate your rookies in preseason. The next scouting class opens at kickoff.">
        {myMade.map(pick => {
          const p = pick.playerId === null ? undefined : byId.get(pick.playerId);
          return p && <div key={p.id} className="flex items-center gap-4 py-2"><span>#{pick.pick} · {p.pos}</span><PlayerIdentity player={p} /></div>;
        })}
        <Link className="text-link" href="/roster">Review all camp players →</Link>
      </Card>
    </TeamScreen>
  );

  const event = {
    filmFocus: "Study film twice per player, including automatic focus work. Add players to My board to rank them. Interviews open at season review.",
    allStar: "Interview selected prospects once through the tag window. Verified testing starts when free agency opens.",
    combine: "Drills publish automatically for invitees. Invitees get an on-site medical check. Others use a records review and test on campus. Both reviews use the same staff budget.",
    proDays: "Campus results are in. Spend one pro day look per prospect to improve your report. Missing drills have no recorded result.",
    privateVisits: "Each private workout costs one visit, including repeats until 100% scouted. Your shared budget expires at the last pick.",
    udfaPrep: "Use any remaining film and interview looks. Sign priority rookies from the board before entering camp."
  }[cal.window];
  const seen = pool.filter(p => windowMethods.some(m => (state.scouting?.intel[p.id]?.methods[m] ?? 0) > 0)).length;
  const studied = pool.filter(p => Object.values(state.scouting?.intel[p.id]?.methods ?? {}).some(n => n > 0)).length;
  const work = {filmFocus:"studied on film", allStar:"interviewed", combine:"medically reviewed",
    proDays:"evaluated at pro days", privateVisits:"visited", udfaPrep:"studied on film or interviewed"}[cal.window];
  const invitees = pool.filter(p => athletics.invite.has(p.id)).length;
  const filmPicks = leaders.map(l => l.player);
  const spotlight = pool.find(p => p.id === spotlightId) ?? filmPicks[0];
  const filmDesk = !d && cal.window === "filmFocus" && spotlight;
  const draftDetails = (
    <>
      <section className="season-plan" aria-label="Scouting department">
        {!filmDesk && <div className="plan-head"><div><h2>{WINDOW_LABEL[cal.window]} · {seen} {work}{cal.window === "udfaPrep" ? " this cycle" : " this stage"}</h2>
          <p>{studied} of {pool.length} available prospects scouted across all stages</p>
          <p>{event}</p></div><a href="#big-board">Open board →</a></div>}
        <p>My board · {ranks.size} ranked · Focus · {focusIds(state).length}/{FOCUS_CAP} · <Link className="text-link" href="/staff#college-scouting">Scouting Staff →</Link></p>
        {windowMethods.map(m => REVIEW_LIMIT[m] && <p key={m}>
          {METHOD_LABEL[m]} · {reviewsLeft(state, m)}/{REVIEW_LIMIT[m]} staff slots left this class
        </p>)}
        {queue.length > 0 && <div className="my-2 text-sm">
          <p>My board first, then focus by staff rank · {queue.map(p => playerName(p)).join(", ")}</p>
          <Button writes size="sm" onClick={() => apply(s => {
            const count = queue.filter(p => assignStudy(s, p.id, defaultMethod)).length;
            return `Reviewed ${count} prospects · ${reviewsLeft(s, defaultMethod)} slots left`;
          })}>Review next {queue.length}</Button>
        </div>}
        {canCloseWindow && <div className="flex flex-wrap items-center gap-3 mt-2">
          {closing ? <>
            <span className="text-sm">Unused {METHOD_LABEL[defaultMethod]} opportunities expire. Published results stay available.</span>
            <Button writes size="sm" onClick={() => { setClosing(false); closeWindow(); }}>Confirm close</Button>
            <Button size="sm" variant="ghost" onClick={() => setClosing(false)}>Cancel</Button>
          </> : <><Button writes size="sm" onClick={() => setClosing(true)}>Close {WINDOW_LABEL[cal.window]}</Button>
          <span className="text-xs">Next · {cal.window === "combine" ? "Pro days" : "Private visits"} · No market advance</span></>}
        </div>}
      </section>
      {!d?.complete && <div className={cx("team-numbers", d && "five-stats")}>
        {d ? (
          <>
            <Stat
              label="On the Clock"
              value={onClockTeam ? onClockTeam.abbr : "—"}
              sub={
                onClock
                  ? `Round ${onClock.round}, pick ${onClock.pick} of ${d.picks.length}`
                  : "Draft complete"
              }
              tone={myTurn ? "good" : undefined}
            />
            <Stat
              label="Your Next Pick"
              value={nextMine ? `#${nextMine.pick}` : "—"}
              sub={
                nextMine
                  ? myTurn
                    ? "You are on the clock"
                    : `Round ${nextMine.round} · ${picksAway} pick${picksAway === 1 ? "" : "s"} away`
                  : "No picks left"
              }
            />
            <Stat
              label="Prospects Left"
              value={remaining}
              sub={`${d.picks.filter((p) => p.playerId !== null).length} of ${d.picks.length} picks made`}
            />
            <Stat
              label={<Term k="scoutingCalendar">Scouting window</Term>}
              value={WINDOW_LABEL[cal.window]}
              sub={cal.window === "privateVisits" ? `${cal.visitsRemaining} of ${PRIVATE_VISIT_CAP} visits left` : defaultMethod === "film" ? filmStatus : METHOD_LABEL[defaultMethod]}
              tone={cal.visitsRemaining === 0 ? "warn" : undefined}
            />
            <Stat
              label="Roster"
              value={clip.label}
              sub={clip.sub}
              tone={clip.tone === "warn" ? "warn" : undefined}
            />
          </>
        ) : (
          <>
            <Stat label="Class Size" value={pool.length} sub={draftYearLabel(state.season)} />
            <Stat
              label={<Term k="scoutingCalendar">Scouting window</Term>}
              value={WINDOW_LABEL[cal.window]}
              sub={cal.window === "privateVisits" ? `${cal.visitsRemaining} of ${PRIVATE_VISIT_CAP} visits left` : defaultMethod === "film" ? filmStatus : METHOD_LABEL[defaultMethod]}
              tone={cal.visitsRemaining === 0 ? "warn" : undefined}
            />
            <Stat
              label="Roster"
              value={clip.label}
              sub={clip.camp ? clip.sub : "Rookies count against the camp cap"}
            />
            <Stat
              label="Draft Opens"
              value="Offseason"
              sub="Miss a window and that look is gone"
            />
          </>
        )}
      </div>}

      {d && !d.complete && (selection || onClock) && (
        <section className="off-stage" aria-label="Draft night">
          <div className="off-reveal" key={latest?.pick ?? 0} aria-live="polite">
            {selection ? (
              <>
                <PlayerPortrait player={selection} size={80} />
                <div>
                  <small>Pick {latest.pick} · {state.teams[latest.teamId].abbr} select</small>
                  <strong>{playerName(selection)}</strong>
                  {selection.pos} · {selection.profile?.college ?? "College unknown"}
                </div>
              </>
            ) : onClockTeam && (
              <>
                <TeamMark team={onClockTeam} size={62} />
                <div><small>Opening pick</small><strong>{onClockTeam.city} {onClockTeam.name}</strong>On the clock</div>
              </>
            )}
          </div>
          {onClock ? (
            <ol aria-label="Upcoming draft order">
              {d.picks.slice(d.onClock, d.onClock + 6).map((slot) => (
                <li key={slot.pick} className={slot.teamId === teamId ? "owned" : ""}>
                  <small>#{slot.pick}</small>
                  <TeamMark team={state.teams[slot.teamId]} size={32} />
                  {state.teams[slot.teamId].abbr}
                </li>
              ))}
            </ol>
          ) : <strong>Draft complete</strong>}
        </section>
      )}
      {!d?.complete && (
        <OffseasonRail title="Top Available by Staff Grade" action="View scouting report" onSelect={openReport}
          entries={leaders.map(({ player, slot }) => ({
            player, label: `Staff #${slot}`,
            detail: `Consensus #${consensusGrade(state, player, ctx).slot} · ${player.profile?.college}`,
          }))} />
      )}

      {!d && (
        <Card
          title={state.phase === "offseason-draft" ? "Draft day" : "Scouting calendar"}
          subtitle={`Scouting the ${draftYearLabel(state.season)}`}
          actions={
            state.phase === "offseason-draft" ? (
              <Button writes variant="primary" size="sm" onClick={openDraftRoom}>
                Open the draft room
              </Button>
            ) : undefined
          }
        >
          <p className="text-sm text-[var(--color-muted)]">
            The draft runs in the offseason, after free agency closes. Until then this is
            a scouting board.
          </p>
          <Help label="What the board shows" className="mt-1">
            <p>
              You will never see a rating — only your department&apos;s rank, its round
              shade, and what your people wrote. The free look already disagrees with the
              media in places. Film and visits tighten that lean, and both sides are
              sometimes wrong.
            </p>
          </Help>
        </Card>
      )}

      {!(d && !d.complete) && focusCard}

      {d && !d.complete && (
        <Card
          id="draft-controls"
          className={myTurn && !d.complete ? "border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]" : undefined}
          title={
            d.complete
              ? "The draft is over"
              : myTurn
                ? "You are on the clock"
                : `${onClockTeam?.city ?? ""} ${onClockTeam?.name ?? ""} are on the clock`
          }
          subtitle={
            d.complete
              ? `${d.picks.filter((p) => p.playerId !== null).length} picks made`
              : onClock
                ? `Round ${onClock.round}, pick ${onClock.pick}`
                : undefined
          }
          actions={
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button writes
                size="sm"
                onClick={simToMe}
                disabled={d.complete || myTurn || myUpcoming.length === 0 || simming || busy || draftAlert !== null}
                title={
                  d.complete
                    ? "The draft is complete"
                    : myTurn
                      ? "You are already on the clock"
                      : myUpcoming.length === 0
                        ? "You have no picks left"
                        : "Run CPU picks until your next selection"
                }
              >
                Sim to my pick
              </Button>
              <Button writes
                size="sm"
                variant={myTurn ? "ghost" : "default"}
                onClick={simAll}
                disabled={d.complete || simming || busy || draftAlert !== null || (myTurn && rosterFull)}
                title={
                  d.complete
                    ? "The draft is complete"
                    : "Auto-pick the rest of the draft, including your remaining selections"
                }
              >
                Sim entire draft
              </Button>
            </div>
          }
        >
          {!d.complete && confirmSimAll && finishCap && (
            <div
              role="group"
              aria-label="Confirm sim entire draft"
              data-draft-finish-confirm
              className={`mb-3 rounded-lg border px-3 py-2.5 space-y-2 ${finishCap.over ? "border-[var(--color-bad)]" : "border-[var(--color-line)]"}`}
            >
              <p className="text-sm">Staff selects your remaining picks using its own grades and team needs. My board rankings stay personal. Rookie deals are signed automatically.</p>
              <p className={`text-sm tnum ${finishCap.over ? "text-[var(--color-bad)]" : "text-[var(--color-muted)]"}`}>
                {finishCap.line}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button writes size="sm" variant="primary" onClick={simAll} disabled={simming || busy}>
                  Confirm sim entire draft
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmSimAll(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
          {!d.complete && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">Pace</span>
              <Tabs
                value={pace}
                onChange={(next) => {
                  if (!simming && !busy) setPace(next);
                }}
                options={DRAFT_PACE_OPTIONS}
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">
                Your remaining picks
              </div>
              {myUpcoming.length === 0 ? (
                <span className="text-xs text-[var(--color-muted)]">
                  {myMade.length > 0
                    ? `All ${myMade.length} of your picks are in.`
                    : "You have no picks in this draft."}
                </span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {myUpcoming.map((p) => (
                    <Pill key={p.pick} tone={p.pick === onClock?.pick ? "accent" : "default"}>
                      R{p.round} · #{p.pick}{p.compensatory ? <> <Term k="compensatoryPick">Comp</Term></> : ""}
                    </Pill>
                  ))}
                </div>
              )}
            </div>

            {rookieCost !== null && nextMine && (
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">
                  Round {nextMine.round} rookie deal
                </div>
                <span className="text-xs tnum text-[var(--color-muted)]">
                  about {formatMoney(rookieCost)} against this year&apos;s cap · 4 years
                </span>
              </div>
            )}

            <div>
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1.5">
                Positions of need
              </div>
              {needs.length === 0 ? (
                <span className="text-xs text-[var(--color-muted)]">
                  Every position is at its target count — take the best player available.
                </span>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {needs.slice(0, 8).map((n) => (
                    <Pill key={n} tone="warn">
                      {n}
                    </Pill>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      {d && !d.complete && focusCard}

      {d && (simming || draftTape.length > 0) && (
        <Card
          title="Draft Ticker"
          subtitle={simming ? "The room is moving" : "Latest from this sitting"}
          padded={false}
        >
          {draftTape.length === 0 ? (
            <Empty title="The room is coming to order" hint="The next selection will read out here." />
          ) : (
            <div>
              {(() => {
                const live = draftTape[draftTape.length - 1];
                if (live.kind === "trade") {
                  return (
                    <div className="px-4 py-3 text-sm">
                      <span className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mr-2">Trade</span>
                      {live.text}
                    </div>
                  );
                }
                return (
                  <Table head={["Club", "Player", "Pos", "School", "Staff grade", "Consensus", "Reach / slide"]}>
                    <Row highlight>
                      <Cell align="left">{live.club}</Cell>
                      <Cell>{live.player}</Cell>
                      <Cell>{live.forfeited ? "—" : <PosBadge pos={live.pos as Position} />}</Cell>
                      <Cell>{live.school}</Cell>
                      <Cell>{live.board}</Cell>
                      <Cell>{live.consensus}</Cell>
                      <Cell>
                        <span
                          className={
                            live.reachSlide.startsWith("reach")
                              ? "text-[var(--color-warn)]"
                              : live.reachSlide.startsWith("slide")
                                ? "text-[var(--color-good)]"
                                : "text-[var(--color-muted)]"
                          }
                        >
                          {live.reachSlide}
                        </span>
                      </Cell>
                    </Row>
                  </Table>
                );
              })()}
              {draftTape.length > 1 && (
                <div className="px-4 py-2 border-t border-[var(--color-line-soft)] space-y-1">
                  {draftTape.slice(0, -1).reverse().map((item, i) => (
                    <div key={`${item.kind}-${item.pick}-${i}`} className="text-xs text-[var(--color-muted)]">
                      {item.kind === "trade" ? item.text : tickerPickText(item)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {d && draftAlert && !d.complete && (
        <Card
          title="He will not last"
          subtitle={`${draftAlert.name} is a watchlist or tier 1 prospect projected to go before your pick.`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="font-medium">{draftAlert.name}</span>
            <PosBadge pos={draftAlert.pos as Position} />
            <span className="text-[var(--color-muted)]">{draftAlert.school}</span>
            <span className="text-xs text-[var(--color-muted)]">Staff grade {draftAlert.board}</span>
            <span className="text-xs text-[var(--color-muted)]">Consensus {draftAlert.consensus}</span>
            <span className="text-xs text-[var(--color-faint)]">
              On the clock at #{draftAlert.onPick} · you pick at #{draftAlert.userPick}
            </span>
          </div>
          {(() => {
            const review = moveUpReview(state);
            const bundle = review?.assets;
            const price = bundle ? bundle.map((a) => tradeBoardAssetLabel(state, a)).join(" + ") : null;
            return (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="text-sm">
                  {price ? (
                    <>They want: <span className="font-medium">{price}</span></>
                  ) : (
                    <span className="text-[var(--color-muted)]">No deal — you cannot cover their price for this slot.</span>
                  )}
                </span>
                <Button writes size="sm" onClick={() => review && doMoveUp(review)} disabled={!price}>
                  Move up to #{onClock?.pick}
                </Button>
                <Button size="sm" variant="ghost" onClick={dismissDraftAlert}>
                  Let the room have him
                </Button>
              </div>
            );
          })()}
        </Card>
      )}

      {!d && needs.length > 0 && (
        <Card title="Positions of Need" subtitle="Below the target count on your roster right now">
          <div className="flex flex-wrap gap-1.5">
            {needs.map((n) => (
              <Pill key={n} tone="warn">
                {n}
              </Pill>
            ))}
          </div>
        </Card>
      )}

      {d && !d.complete && !myTurn && myUpcoming.length > 0 && !draftAlert && !simming && (
        <Card
          title="Work the Phones"
          subtitle={`${onClockTeam?.abbr ?? ""} are on the clock at #${onClock?.pick ?? ""}. You can call about moving up.`}
        >
          {moveUpQuote === null ? (
            <Button writes size="sm" onClick={() => setMoveUpQuote(moveUpReview(state))}>
              Ask their price
            </Button>
          ) : !moveUpQuote.assets ? (
            <div className="flex items-center gap-3">
              <span className="text-sm text-[var(--color-muted)]">
                No deal — you cannot cover their price for this slot.
              </span>
              <Button size="sm" variant="ghost" onClick={() => setMoveUpQuote(null)}>
                OK
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm">
                They want: <span className="font-medium">{moveUpQuote.assets.map(a => tradeBoardAssetLabel(state, a)).join(" + ")}</span>
              </span>
              <Button writes size="sm" variant="primary" onClick={() => doMoveUp(moveUpQuote)}>
                Do it — move up to #{onClock?.pick}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setMoveUpQuote(null)}>
                Walk away
              </Button>
            </div>
          )}
        </Card>
      )}

      {(() => {
        const focus = focusId !== null ? byId.get(focusId) : undefined;
        if (!focus || !focus.prospect || !focus.profile) return null;
        const intel = getIntel(state, focus);
        const note = boardNote(state, focus.id);
        const desk = coveringScout(state, focus);
        const pr = focus.profile;
        const sheet = athleticSheet(state, focus, athletics);
        const eraNote =
          sheet.era === "campus"
            ? testingOpen ? "Awaiting pro day. No combine results for this player." : "Verified drills arrive at the combine and pro days."
            : sheet.era === "combine"
              ? "Combine. A blank is a drill he did not run."
              : "Pro day. A blank is a drill he did not run.";
        const methods: ScoutingMethod[] = ["film", "proDay", "privateWorkout", "medical", "interview"];
        return (
          <Card
            id="war-room"
            title={<span className="desk-title"><PlayerPortrait player={focus} size={52} />War Room — {playerName(focus)}</span>}
            subtitle={`${focus.pos} · ${pr.college} · ${classYearLabel(pr.classYear)} · age ${focus.age}`}
            actions={
              <Button size="sm" variant="ghost" onClick={() => {
                setFocusId(null);
                roomTrigger.current?.focus();
              }}>
                Close
              </Button>
            }
          >
            <div className="grid gap-5 lg:grid-cols-4 sm:grid-cols-2">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-1">
                  Testing — {sheet.eraLabel}
                </div>
                <p className="text-[11px] text-[var(--color-faint)] mb-2">{eraNote}</p>
                <div className="space-y-1">
                  {sheet.rows.map((row) => (
                    <div key={row.label} className="flex justify-between gap-3 text-xs">
                      <span className="text-[var(--color-faint)]">{row.label}</span>
                      <span className="tnum text-right">
                        {row.value}
                        {row.percentile != null && (
                          <span className="text-[var(--color-faint)]"> · {ordinal(row.percentile)}</span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
                <h4 className="mt-4 mb-1 text-xs font-semibold">Film estimates · {intel.methods.film ?? 0}/{METHOD_PER_PROSPECT.film} studies</h4>
                {intel.methods.film ? ([["spd", "Speed"], ["agi", "Agility"], ["str", "Strength"], ["jmp", "Jumping"]] as const).map(([key, label]) => (
                  <div key={key} className="flex justify-between text-xs py-0.5">
                    <span>{label}</span><span className="capitalize text-[var(--color-info)]">{filmRead(focus, key)}</span>
                  </div>
                )) : <p className="text-xs text-[var(--color-muted)]">No film on file.</p>}
              </div>

              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">
                  Your department&apos;s read
                </div>
                {(() => {
                  const g = boardGrade(state, focus, ctx);
                  const m = consensusGrade(state, focus, ctx);
                  const lean = boardLean(g, m);
                  return (
                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between gap-3">
                        <span className="text-[var(--color-faint)]">Board grade</span>
                        <span className="font-medium text-right">{g.label}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--color-faint)]">Conviction</span>
                        <span
                          className={
                            g.conviction === "high"
                              ? "text-[var(--color-good)]"
                              : g.conviction === "medium"
                                ? "text-[var(--color-warn)]"
                                : "text-[var(--color-faint)]"
                          }
                        >
                          {labelCase(g.conviction)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[var(--color-faint)]"><Term k="draftConsensus">Consensus</Term></span>
                        <span className="text-[var(--color-muted)] text-right">{m.label}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[var(--color-faint)]">Vs market</span>
                        <span
                          className={
                            lean > 0
                              ? "text-[var(--color-good)]"
                              : lean < 0
                                ? "text-[var(--color-warn)]"
                                : "text-[var(--color-muted)]"
                          }
                        >
                          {lean === 0 ? "In line" : lean > 0 ? `${lean} higher` : `${-lean} lower`}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--color-faint)]">Work invested</span>
                        <span className="tnum">{intel.effort}%</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--color-faint)]">Medical</span>
                        <span className={intel.medical && intel.medical !== "clean" ? "text-[var(--color-warn)]" : ""}>
                          {labelCase(intel.medical ?? "unknown")}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--color-faint)]">Character</span>
                        <span className={intel.character && intel.character !== "clean" ? "text-[var(--color-warn)]" : ""}>
                          {labelCase(intel.character ?? "unknown")}
                        </span>
                      </div>
                      {(() => {
                        const fit = fits.get(focus.id) ?? scoutedSchemeFit(state, focus);
                        return (
                          <>
                            <div className="flex justify-between gap-3">
                              <span className="text-[var(--color-faint)]">Scheme fit</span>
                              <span
                                className={fitClass(fit.verdict)}
                                title={fitTitle(fit.identity, fit.applies, fit.verdict)}
                              >
                                {labelCase(fit.verdict)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-3">
                              <span className="text-[var(--color-faint)]">Best identity</span>
                              <span className="text-right">{fit.best ?? "—"}</span>
                            </div>
                          </>
                        );
                      })()}
                      <div className="flex justify-between">
                        <span className="text-[var(--color-faint)]">Coachability</span>
                        <span>
                          {(intel.methods.proDay ?? 0) > 0
                            ? pr.coachability >= 80
                              ? "Sponge"
                              : pr.coachability >= 60
                                ? "Receptive"
                                : pr.coachability >= 40
                                  ? "His Own Way"
                                  : "Uncoachable"
                            : "Unknown"}
                        </span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">
                  {WINDOW_LABEL[cal.window]}
                </div>
                <div className="flex flex-col gap-1.5">
                  {methods.map((m) => {
                    const done = intel.methods[m] ?? 0;
                    const revealed =
                      (m === "medical" && intel.medical !== null) ||
                      (m === "interview" && intel.character !== null);
                    const open = windowMethods.includes(m);
                    const noFilm = m === "film" && filmLeft === 0;
                    const noVisits = m === "privateWorkout" && cal.visitsRemaining <= 0;
                    const doneReason = reportComplete(state, focus) ? "Fully scouted" : !reviewsLeft(state, m) ? "No slots left" : null;
                    const atCap = methodAtCap(state, focus.id, m);
                    const capReason = atCap ? methodCapReason(m) : null;
                    return (
                      <Button writes
                        key={m}
                        size="sm"
                        variant="ghost"
                        onClick={() => scout(focus, m)}
                        disabled={!!doneReason || !open || noVisits || noFilm || revealed || atCap}
                        title={doneReason ?? (
                          revealed
                            ? "Already on file"
                            : atCap
                              ? (capReason ?? "Already used on this prospect")
                              : !open
                                ? `Not this window — ${WINDOW_LABEL[cal.window]}`
                                : noVisits
                                  ? `No private visits remaining (${PRIVATE_VISIT_CAP} per season)`
                                  : reviewLabel(focus, m)
                        )}
                      >
                        {reviewLabel(focus, m)}
                        {!open ? " · Closed" : doneReason ? " · " + doneReason : noFilm ? " · " + filmStatus : noVisits ? " · No Visits" : atCap ? " · Done" : ""}
                        {m === "film" ? ` (${done}/${METHOD_PER_PROSPECT.film})` : done > 0 && !revealed ? ` (×${done})` : ""}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">
                  Board call
                </div>
                <div className="mb-3"><ProspectRank player={focus} rank={ranks.get(focus.id)} count={ranks.size} /></div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {([1, 2, 3, 4, 5] as const).map((t) => (
                    <Button writes
                      key={t}
                      size="sm"
                      variant="ghost" pressed={note.tier === t}
                      onClick={() => setNote(focus, { tier: note.tier === t ? undefined : t })}
                    >
                      T{t}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  <Button writes
                    size="sm"
                    variant="ghost" pressed={note.watch}
                    onClick={() => setNote(focus, { watch: !note.watch })}
                  >
                    {note.watch ? "★ Watching" : "☆ Watch"}
                  </Button>
                  <Button writes
                    size="sm"
                    variant="ghost" pressed={focusIds(state).includes(focus.id)}
                    onClick={() => pinFocus(focus)}
                  >
                    {focusIds(state).includes(focus.id) ? "On the focus list" : "Add to focus"}
                  </Button>
                  <Button writes
                    size="sm"
                    variant="ghost" pressed={note.avoid}
                    onClick={() => setNote(focus, { avoid: !note.avoid })}
                  >
                    {note.avoid ? "✕ Do not draft" : "Do not draft"}
                  </Button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder={note.note ?? "Scout's note…"}
                    className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1 text-xs placeholder:text-[var(--color-faint)] outline-none focus:border-[var(--color-accent)] w-full"
                  />
                  <Button writes
                    size="sm"
                    onClick={() => {
                      setNote(focus, { note: noteDraft || undefined });
                      setNoteDraft("");
                    }}
                  >
                    Save
                  </Button>
                </div>
                {note.note && (
                  <div className="text-xs text-[var(--color-muted)] mt-2 italic">“{note.note}”</div>
                )}
              </div>
            </div>

            {/* ---- The file: what your people wrote ------------------------- */}
            <div className="mt-5 pt-4 border-t border-[var(--color-line-soft)]">
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-2">
                The File
              </div>
              <p className="text-xs text-[var(--color-muted)] mb-2">
                {desk.name}, {labelCase(roleWord(desk))} · {labelCase(leanWord(desk.lean))}
              </p>
              <div className="space-y-2.5">
                {prospectReports(state, focus, ctx).map((r, i) => (
                  <div key={i} className="text-sm">
                    <p>{r.text}</p>
                    <p className="text-xs text-[var(--color-faint)] mt-0.5">
                      — {r.source.name}, {labelCase(r.source.role)}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
                {prospectTraits(state, focus).map((t) => (
                  <span key={t.key} className="text-xs whitespace-nowrap">
                    <span className="text-[var(--color-faint)]">{t.label}:</span>{" "}
                    <span
                      className={cx(
                        t.verdict === "elite"
                          ? "text-[var(--color-good)] font-medium"
                          : t.verdict === "limited"
                            ? "text-[var(--color-warn)]"
                            : ""
                      )}
                    >
                      {labelCase(t.verdict)}
                      {!t.certain && "?"}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </Card>
        );
      })()}

      {shownFuture != null && (
        <Card
          title="Future Classes"
          subtitle={
            futureCounts.names === 0
              ? `${draftYearLabel(shownFuture)} is empty`
              : `${futureCounts.names} names · ${futureCounts.injuries} injur${futureCounts.injuries === 1 ? "y" : "ies"} · ${futureCounts.declared} early declaration${futureCounts.declared === 1 ? "" : "s"} · ${futureCounts.returned} staying in school`
          }
          actions={
            <Button size="sm" variant="ghost" onClick={() => setFutureOpen((v) => !v)}>
              {futureOpen ? "Hide" : "Show"}
            </Button>
          }
          padded={false}
        >
          {futureOpen && (<>
          <div className="px-4 py-3 space-y-3 border-b border-[var(--color-line-soft)]">
            <p className="text-sm text-[var(--color-muted)]">
              These classes are already in the league. Film, visits, and medicals stay on the{" "}
              {draftYearLabel(state.season)}. You can see each player’s school, listed size, projected draft-year standing,
              and the consensus board. A knee or an early declaration changes who is in the class
              before that year opens.
            </p>
            <Tabs
              value={String(shownFuture)}
              onChange={(year) => {
                setFutureSeason(Number(year));
                setShowFutureAll(false);
              }}
              options={horizon.map((year) => ({ value: String(year), label: draftYearLabel(year) }))}
            />
          </div>
          {futureRows.length === 0 ? (
            <Empty title={`No one is in the ${draftYearLabel(shownFuture)}.`} />
          ) : (
            <Table
              head={["Prospect", "Pos", "Year", "School", "Size", "Consensus", "News"]}
            >
              {futureVisible.map((row) => (
                <Row key={row.id}>
                  <Cell align="left">
                    {(() => {
                      const person = state.players.find((p) => p.id === row.id);
                      return person ? <PlayerLink p={person} className="font-medium" /> : row.name;
                    })()}
                  </Cell>
                  <Cell>
                    <PosBadge pos={row.pos} />
                  </Cell>
                  <Cell>{row.classYear}</Cell>
                  <Cell>{row.college}</Cell>
                  <Cell>{row.size}</Cell>
                  <Cell>{row.consensus}</Cell>
                  <Cell align="left">
                    {row.notes.length > 0 ? presentNewsText(row.notes[row.notes.length - 1]) : "—"}
                  </Cell>
                </Row>
              ))}
            </Table>
          )}
          {futureRows.length > 32 && (
            <div className="px-4 py-3">
              <Button size="sm" variant="ghost" onClick={() => setShowFutureAll((v) => !v)}>
                {showFutureAll ? "Show the top 32" : `Show all ${futureRows.length}`}
              </Button>
            </div>
          )}
          </>)}
        </Card>
      )}
    </>
  );

  const board = (
    <div id="big-board" className="scroll-mt-28 min-w-0">
      <Card
        title={d ? "Big board" : draftYearLabel(state.season)}
        subtitle={`${rows.length} of ${pool.length} prospects · grades are your department's opinion, not the truth`}
        padded={false}
      >
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-[var(--color-line-soft)]">
          <div className="flex flex-wrap gap-2 items-center w-full">
            <Button size="sm" pressed={!personal && group === "all"} onClick={() => { setPersonal(false); setGroup("all"); }}>All prospects</Button>
            <Button size="sm" pressed={personal} onClick={() => { setPersonal(true); setGroup("all"); setPos("ALL"); setQuery(""); }}>My board ({ranks.size})</Button>
            {(!myTurn || personal) && <span className="text-xs text-[var(--color-muted)]">{personal
              ? "Choose a rank to move a player. Drafted players leave this list."
              : "Add prospects to rank them separately from staff grades."}</span>}
          </div>
          <div className="decision-filters w-full">
            <button type="button" aria-expanded={filtersOpen} aria-controls="draft-filters"
              className="text-left font-semibold text-[var(--kit)] py-1"
              onClick={() => setFiltersOpen(open => !open)}>
              <span aria-hidden="true">{filtersOpen ? "▾" : "▸"} </span>Filters &amp; sorting · {pos === "ALL" ? "All positions" : pos}{group !== "all" && ` · ${group}`}{!personal && ` · ${SORTS.find(o => o.value === sortKey)?.label}`}
            </button>
            <div id="draft-filters" hidden={!filtersOpen}>
            {filtersOpen && <div className="flex flex-wrap gap-2 items-center pt-2">
          <p className="text-xs text-[var(--color-muted)] w-full">
            {defaultMethod === "film" && <><strong>{filmStatus}.</strong> Staff focus work is separate. Both count toward the two studies per player.{" "}</>}
            {testingOpen ? "Combine results appear first. Other prospects test at pro days. A dash means no result."
              : "Study film for speed, agility and strength estimates. Timed drills, bench reps and vertical jumps arrive at the combine and pro days."}
          </p>
          <Button size="sm" pressed={group === "focus"} onClick={() => { setPersonal(false); setGroup("focus"); }}>Focus players</Button>
          {testingOpen && <>
            <Button size="sm" pressed={group === "combine"} onClick={() => { setPersonal(false); setGroup("combine"); }}>Combine invitees ({invitees})</Button>
            {cal.window !== "combine" && <Button size="sm" pressed={group === "campus"} onClick={() => { setPersonal(false); setGroup("campus"); }}>Campus testing ({pool.length-invitees})</Button>}
          </>}
          <Tabs value={pos} onChange={value => { setPos(value); setHeldOrder(null); }} options={POS_OPTIONS} />
          {!personal && <Tabs value={sortKey} onChange={value => { setSortKey(value); setHeldOrder(null); }} options={SORTS} />}
          {!personal && <Button size="sm" variant="ghost" disabled={!heldOrder} onClick={() => setHeldOrder(null)}>Refresh order</Button>}
            </div>}
            </div>
          </div>
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setHeldOrder(null); }}
            placeholder="Search prospects…"
            className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm placeholder:text-[var(--color-faint)] outline-none focus:border-[var(--color-accent)] transition-colors min-w-[180px]"
          />
          {(query || pos !== "ALL" || sortKey !== "board" || group !== "all") && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery(""); setGroup("all");
                setPos("ALL");
                setSortKey("board");
                setHeldOrder(null);
              }}
            >
              Reset
            </Button>
          )}
        </div>

        {pool.length === 0 ? (
          <Empty
            title="No prospects to scout"
            hint={`Next year's class is generated when the season rolls over. Once it exists, every player here carries a round grade and a file instead of a rating.`}
          />
        ) : personal && !ranks.size ? (
          <Empty title="Your board is empty" hint="Add a player from All prospects or the War Room to start ranking."
            action={<Button onClick={() => setPersonal(false)}>Browse prospects</Button>} />
        ) : rows.length === 0 ? (
          <Empty
            title="No prospects match those filters"
            hint="Try a different position or clear the search."
            action={
              <Button
                onClick={() => {
                  setQuery(""); setGroup("all");
                  setPos("ALL");
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <Table
            head={boardHead}
            cols={["key", "key", "lg", "lg", "lg", "lg", "lg", "key", "sm", "sm", "lg", "key"]}
            sticky="last"
          >
            {visible.map((p) => {
              const windowOpen = left > 0 && windowMethods.includes(defaultMethod)
                && (defaultMethod !== "privateWorkout" || cal.visitsRemaining > 0);
              const atCap = methodAtCap(state, p.id, defaultMethod);
              const note = boardNote(state, p.id);
              const intel = getIntel(state, p);
              return (
                <Row key={p.id} highlight={myTurn && needs.includes(p.pos)}>
                  <Cell align="left">
                    <span className="flex items-center gap-1.5 min-w-0" onClickCapture={e => {
                      if (!(e.target as Element).closest("a")) return;
                      returnBoard = {filtersOpen, save: state.id, season: state.season, pos, sortKey, query, personal, showAll, heldOrder, group, scroll: window.scrollY};
                    }}>
                      <PlayerIdentity player={p}>
                        {myTurn && <small className="sm:hidden">{p.scouted}% scouted</small>}
                      </PlayerIdentity>
                      {note.tier && <Pill tone="accent">T{note.tier}</Pill>}
                      {note.watch && <span title="Watchlist">★</span>}
                      {note.avoid && (
                        <span className="text-[var(--color-warn)]" title="Do not draft">
                          ✕
                        </span>
                      )}
                    </span>
                    <div className="mt-1.5"><ProspectRank player={p} rank={ranks.get(p.id)} count={ranks.size} /></div>
                  </Cell>
                  <Cell>
                    <PosBadge pos={p.pos} />
                  </Cell>
                  <Cell>{p.age}</Cell>
                  {(() => {
                    const sheet = athleticSheet(state, p, athletics);
                    const meas = boardTesting(sheet, p.pos);
                    if (!testingOpen) return <>
                      <Cell>{meas.size}</Cell>
                      {(["spd", "agi", "str"] as const).map(key =>
                        <Cell key={key}><span className="capitalize text-[var(--color-info)]">{filmRead(p, key)}</span></Cell>)}
                    </>;
                    return (
                      <>
                        <Cell>
                          <span className="tnum whitespace-nowrap text-xs">{meas.size}</span>
                          <span className="block text-[11px] text-[var(--color-muted)]">{sheet.era === "campus" ? "Pro day pending" : sheet.eraLabel}</span>
                        </Cell>
                        <Cell>
                          <span className="tnum whitespace-nowrap" title={meas.fortyTitle}>
                            {meas.forty}
                            {meas.fortyPct && (
                              <span className="text-[11px] text-[var(--color-faint)]"> {meas.fortyPct}</span>
                            )}
                          </span>
                        </Cell>
                        <Cell>
                          <span className="tnum whitespace-nowrap" title={meas.benchTitle}>
                            {meas.bench}
                            {meas.benchPct && (
                              <span className="text-[11px] text-[var(--color-faint)]"> {meas.benchPct}</span>
                            )}
                          </span>
                        </Cell>
                        <Cell>
                          <span className="tnum whitespace-nowrap" title={meas.verticalTitle}>
                            {meas.vertical}
                            {meas.verticalPct && (
                              <span className="text-[11px] text-[var(--color-faint)]"> {meas.verticalPct}</span>
                            )}
                          </span>
                        </Cell>
                      </>
                    );
                  })()}
                  <Cell>
                    {(() => {
                      const g = boardGrade(state, p, ctx);
                      const m = consensusGrade(state, p, ctx);
                      const lean = boardLean(g, m);
                      return (
                        <div className="board-grade flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <span
                            className={cx(
                              "w-1.5 h-1.5 rounded-full shrink-0",
                              g.conviction === "high"
                                ? "bg-[var(--color-good)]"
                                : g.conviction === "medium"
                                  ? "bg-[var(--color-warn)]"
                                  : "bg-[var(--color-faint)]"
                            )}
                            title={`${labelCase(g.conviction)} conviction`}
                          />
                          <span className="text-xs font-semibold tnum">#{g.slot}</span>
                          <span className="text-[11px] text-[var(--color-muted)]">{g.shade}</span>
                          {lean !== 0 && (
                            <span
                              className={cx(
                                "text-[11px] tnum font-medium",
                                lean > 0 ? "text-[var(--color-good)]" : "text-[var(--color-warn)]"
                              )}
                              title={
                                lean > 0
                                  ? `${lean} spots higher than consensus`
                                  : `${-lean} spots lower than consensus`
                              }
                            >
                              {fmtSigned(lean)}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </Cell>
                  <Cell>
                    {(() => {
                      const m = consensusGrade(state, p, ctx);
                      return (
                        <span className="text-xs text-[var(--color-muted)] whitespace-nowrap">
                          <span className="tnum">#{m.slot}</span>{" "}
                          <span className="text-[11px]">{m.shade}</span>
                        </span>
                      );
                    })()}
                  </Cell>
                  <Cell>
                    {(() => {
                      const fit = fits.get(p.id);
                      const verdict = fit?.verdict ?? "?";
                      return (
                        <span
                          className={cx("text-xs whitespace-nowrap", fitClass(verdict))}
                          title={fit ? fitTitle(fit.identity, fit.applies, fit.verdict) : undefined}
                        >
                          {labelCase(verdict)}
                        </span>
                      );
                    })()}
                  </Cell>
                  <Cell>
                    <div className="flex items-center justify-end gap-2">
                      <span className="text-[var(--color-muted)] text-xs">{p.scouted}%</span>
                      <span className="w-12 shrink-0">
                        <Bar value={p.scouted} max={100} tone={p.scouted >= 70 ? "good" : "accent"} />
                      </span>
                    </div>
                  </Cell>
                  <Cell>
                    <div className="flex max-sm:flex-col items-center justify-end gap-2 whitespace-nowrap">
                      {d && !d.complete && <Button className="sm:hidden" size="sm" variant="ghost"
                        onClick={() => openReport(p)} title="Report and private workouts">Report</Button>}
                      <span className={cx("contents", d && !d.complete && "max-sm:hidden")}>
                      <Button writes
                        size="sm"
                        variant="ghost"
                        onClick={() => scout(p, defaultMethod)}
                        disabled={!windowOpen || reportComplete(state, p) || atCap || (defaultMethod === "film" && !filmLeft)}
                        title={
                          !left ? "No slots left" : defaultMethod === "film" && !filmLeft ? filmStatus : reportComplete(state, p)
                            ? "Fully scouted"
                            : atCap
                              ? (methodCapReason(defaultMethod) ?? "Already used on this prospect")
                              : windowOpen
                                ? `${reviewLabel(p, defaultMethod)} — ${WINDOW_LABEL[cal.window]}. Open the war room for the full toolkit.`
                                : `${METHOD_LABEL[defaultMethod]} is not available during ${WINDOW_LABEL[cal.window]}`
                        }
                      >
                        {defaultMethod === "film" ? (atCap ? "Film done" : !filmLeft ? "No studies left" : "Scout") : !left ? "No slots left" : reviewLabel(p, defaultMethod)}
                      </Button>
                      {defaultMethod === "film" && (
                        <span className="text-[11px] tnum text-[var(--color-muted)]">Film {intel.methods.film ?? 0}/{METHOD_PER_PROSPECT.film}</span>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openReport(p)}
                        title="Open the war room on this prospect"
                      >
                        Room
                      </Button>
                      </span>
                      {d && !d.complete && (
                        <Button writes
                          size="sm"
                          onClick={() => onClock && setPendingPick({
                            saveId: state.id, season: state.season, teamId, pick: onClock.pick, playerId: p.id,
                          })}
                          disabled={!myTurn || simming || busy || rosterFull}
                          title={
                            myTurn
                              ? `Select ${playerName(p)} at pick ${onClock?.pick ?? ""}`
                              : "You are not on the clock"
                          }
                        >
                          Draft
                        </Button>
                      )}
                      {d && d.complete && !d.udfaDone && (
                        <Button writes
                          size="sm"
                          onClick={() => signPriority(p)}
                          disabled={udfaFull}
                          title={
                            udfaFull
                              ? rosterFull ? "Roster full" : `Priority UDFA cap reached (${udfaTaken}/${UDFA_SIGNINGS_MAX})`
                              : `Sign ${playerName(p)} for ${udfaPrice} per year over three years (${udfaTaken}/${UDFA_SIGNINGS_MAX})`
                          }
                        >
                          Sign
                        </Button>
                      )}
                    </div>
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}

        {rows.length > visible.length && (
          <div className="px-4 py-3 border-t border-[var(--color-line-soft)] text-center">
            <Button size="sm" onClick={() => setShowAll(true)}>
              Show all {rows.length} prospects
            </Button>
          </div>
        )}
        {!personal && showAll && rows.length > 60 && (
          <div className="px-4 py-3 border-t border-[var(--color-line-soft)] text-center">
            <Button size="sm" variant="ghost" onClick={() => setShowAll(false)}>
              Show top 60 only
            </Button>
          </div>
        )}
      </Card>
    </div>
  );

  return (
    <TeamScreen
      team={state.teams[teamId]}
      compact={myTurn || !!filmDesk}
      title={d?.complete ? "Priority signings" : d ? "Draft Room" : "Scouting"}
      links={<>
        <Link href="/draft#big-board">Draft Board</Link>
        <Link href="/draft#focus-list">Focus list</Link>
        <Link href="/roster">Roster</Link>
      </>}
    >
      <KickoffRoom state={state} />
      {d && rosterFull && <p role="status" className="p-3 text-sm">
        Roster full · <Link className="text-link" href="/roster">Open a roster spot</Link> before {d.complete ? "signing a rookie" : "making your next selection"}. Your pick stays on hold.
      </p>}
      <dialog ref={pickReview} onCancel={() => setPendingPick(null)} aria-labelledby="pick-title"
        className="m-auto bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl p-5 w-[calc(100%-2rem)] max-w-md">
        {pendingPick && (() => {
          const p = reviewedProspect(state, pendingPick);
          if (!p) return <div className="space-y-3 text-sm">
            <h2 id="pick-title" className="text-lg font-semibold">Pick No Longer Available</h2>
            <p>The pick or prospect changed. Select again from the current board.</p>
            <Button onClick={() => setPendingPick(null)}>Back to Board</Button>
          </div>;
          const market = consensusGrade(state, p, ctx).slot;
          const later = myUpcoming[1]?.pick;
          return <div className="space-y-3 text-sm">
            <h2 id="pick-title" className="text-lg font-semibold">Review pick #{pendingPick.pick} · {p.pos} {playerName(p)}</h2>
            <p>Staff #{boardGrade(state,p,ctx).slot} · Consensus #{market} · {state.players.filter(x => x.teamId === teamId && !x.retired && x.pos === p.pos).length} {p.pos} on roster</p>
            {later && <p>Your next pick is #{later}. {market < later ? "Consensus puts him earlier. He may be gone by then." : "Consensus suggests he could still be available then."}</p>}
            <p>First-year cap hit {formatMoney(rookieCost ?? 0)}. Confirming signs him and ends this pick.</p>
            <div className="flex gap-2 justify-end">
              <Button onClick={() => setPendingPick(null)}>Cancel</Button>
              <Button writes variant="primary" disabled={simming || busy} onClick={() => draftProspect(pendingPick)}>Confirm pick</Button>
            </div>
          </div>;
        })()}
      </dialog>
      {d && d.complete && !d.udfaDone && (
        <Card
          title={`Priority free agency — ${udfaTaken}/${UDFA_SIGNINGS_MAX}`}
          subtitle={`The draft is over. ${remaining} undrafted men are taking calls — sign up to ${UDFA_SIGNINGS_MAX} before the league picks the pool clean.`}
          actions={
            endPriority ? <div className="flex gap-2">
              <Button writes size="sm" onClick={finishUdfa}>Confirm entry to camp</Button>
              <Button size="sm" onClick={() => setEndPriority(false)}>Cancel</Button>
            </div> : <Button writes size="sm" variant="primary" onClick={() => setEndPriority(true)}>Enter Training Camp</Button>
          }
        >
          <p className="text-xs text-[var(--color-faint)] mb-1">
            Three years at {udfaPrice} per year with no signing bonus. Entering camp ends priority access and lets other teams sign the rest. <a className="text-link" href="#big-board">Review available rookies →</a>
          </p>
        </Card>
      )}

      {filmDesk && (() => {
        const p = filmDesk;
        const studies = getIntel(state,p).methods.film ?? 0;
        const tracked = focusIds(state).includes(p.id);
        const blocked = scoutingBlockReason(state,"film",p.id);
        const staff = boardGrade(state,p,ctx).slot;
        const market = consensusGrade(state,p,ctx).slot;
        return <Card title="In-Season Film" subtitle={filmStatus}
          actions={<select aria-label="Featured prospect" className="rounded-lg bg-[var(--color-surface-2)] p-2 text-sm max-w-56"
            value={p.id} onChange={e => { setFilmChange(null); setSpotlightId(Number(e.target.value)); }}>
            {Array.from(new Set([p,...filmPicks,...pool.filter(q => focusIds(state).includes(q.id))])).map(q =>
              <option key={q.id} value={q.id}>{q.pos} · {playerName(q)}</option>)}
          </select>}>
          <div className="flex gap-3 items-center flex-wrap">
            <PlayerIdentity player={p}><small>{p.pos} · {p.profile?.college}</small></PlayerIdentity>
            <div className="text-sm tnum">Staff {filmChange?.id === p.id && filmChange.to === staff && <>#{filmChange.from} → </>}#{staff} · Consensus #{market} · {p.scouted}% scouted</div>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 mt-4 text-xs text-[var(--color-muted)]">
            <div><ProspectRank player={p} rank={ranks.get(p.id)} count={ranks.size} /><p className="mt-1">Rank on My board without spending film.</p></div>
            <div><Button writes size="sm" pressed={tracked} disabled={!tracked && focusIds(state).length >= FOCUS_CAP}
              onClick={() => { setSpotlightId(p.id); pinFocus(p); }}>{tracked ? "Remove focus" : "Focus"} · {focusIds(state).length}/{FOCUS_CAP}</Button>
              <p className="mt-1">Track for staff studies. Staff and manual film share the player limit.</p></div>
            <div><Button writes size="sm" variant="primary" disabled={!!blocked || !filmLeft || methodAtCap(state,p.id,"film") || reportComplete(state, p)}
              onClick={() => { setSpotlightId(p.id); scout(p,"film"); }}>Scout</Button>
              <p className="mt-1">{blocked || `Spend one study · ${studies}/${METHOD_PER_PROSPECT.film} used on this player`}</p></div>
          </div>
          <div className="flex flex-wrap gap-3 items-center mt-3 text-sm" aria-live="polite">
            {studies > 0 && <span>Speed {filmRead(p,"spd")} · Agility {filmRead(p,"agi")} · Strength {filmRead(p,"str")}</span>}
            <Button size="sm" onClick={() => openReport(p)}>Full report</Button>
            <a href="#big-board" className="text-link">All prospects ↓</a>
          </div>
        </Card>;
      })()}
      {myTurn && d && onClock && <>
        <section data-on-the-clock className="decision-strip" aria-label="On the clock">
          <div>
            <h2>Round {onClock.round} · Pick #{onClock.pick} is yours</h2>
            <p>{formatMoney(rookieCost ?? 0)} rookie cap hit · {cal.visitsRemaining} visits left{myUpcoming[1] && ` · Next #${myUpcoming[1].pick}`}</p>
          </div>
          <div className="hidden lg:flex gap-3 text-xs tnum" aria-label="Upcoming picks">
            {d.picks.slice(d.onClock + 1, d.onClock + 5).map(slot => (
              <span key={slot.pick}>#{slot.pick} {state.teams[slot.teamId].abbr}</span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="primary" disabled={!d.clockOffers?.length} onClick={() => calls.current?.showModal()}>
              Trade down ({d.clockOffers?.length ?? 0})
            </Button>
            <a href="#draft-controls" className="text-link text-sm">Picks &amp; simulation ↓</a>
          </div>
        </section>
        <dialog ref={calls} onClose={() => setReviewOfferId(null)} aria-label="Trade-down offers"
          className="fixed inset-0 m-auto p-3 bg-[var(--color-surface)] text-[var(--color-text)] backdrop:bg-black/70 border border-[var(--color-line)] rounded-xl w-[calc(100%-1rem)] max-w-2xl max-h-[90dvh] overflow-y-auto">
          <Button size="sm" className="mb-2" onClick={() => calls.current?.close()}>← Back to board</Button>
        <Card
          title="The phones are ringing"
          subtitle="Clubs below you want this pick. Accepting moves you down and hands them the slot."
          actions={
            <Button writes size="sm" variant="ghost" onClick={declineOffers}>
              Decline all
            </Button>
          }
        >
          <div className="space-y-2">
            {(d.clockOffers ?? []).map((o) => (
              <div key={o.id} className="rounded-lg border border-[var(--color-line-soft)] px-3 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium flex items-center gap-2">
                      <TeamMark team={state.teams[o.fromTeamId]} size={20} />
                      {state.teams[o.fromTeamId].city} {state.teams[o.fromTeamId].name}
                    </div>
                    <div className="text-xs text-[var(--color-muted)] mt-0.5">
                      They send: {o.give.map((a) => tradeBoardAssetLabel(state, a)).join(" + ")} · for
                      your pick #{onClock?.pick}
                    </div>
                    <div className="text-[11px] text-[var(--color-faint)] mt-0.5">{o.rationale}</div>
                  </div>
                  {reviewOfferId !== o.id && (
                    <Button writes size="sm" onClick={() => setReviewOfferId(o.id)}>
                      Review
                    </Button>
                  )}
                </div>
                {reviewOfferId === o.id && (
                  <ClockOfferPanel
                    offer={o}
                    onConfirm={() => acceptOffer(o.id)}
                    onBack={() => setReviewOfferId(null)}
                  />
                )}
              </div>
            ))}
          </div>
        </Card>
        </dialog>
        {board}
      </>}

      {filmDesk && board}
      {draftDetails}
      {!myTurn && !filmDesk && board}

      {d && (
        <Card
          title="Recent Picks"
          subtitle={
            recent.length > 0
              ? `Last ${recent.length} selections, newest first`
              : undefined
          }
          padded={false}
        >
          {recent.length === 0 ? (
            <Empty
              title="No picks have been made yet"
              hint="Selections appear here as they happen. Use “Sim to my pick” to let the CPU run its board."
            />
          ) : (
            <Table head={["Rd", "Pick", "Team", "Player", "Pos", "Staff grade", "Consensus"]}>
              {recent.map((pick) => {
                const p = pick.playerId !== null ? byId.get(pick.playerId) : undefined;
                const pickTeam = state.teams[pick.teamId];
                const slots = p ? recentPickSlots(state, p) : null;
                return (
                  <Row key={pick.pick} highlight={pick.teamId === teamId}>
                    <Cell align="left">{pick.round}</Cell>
                    <Cell>#{pick.pick}</Cell>
                    <Cell>
                      <div className="flex items-center justify-end gap-2">
                        <TeamMark team={pickTeam} size={20} />
                        <span className="text-xs">{pickTeam.abbr}</span>
                      </div>
                    </Cell>
                    <Cell>
                      {p ? (
                        <PlayerIdentity player={p} />
                      ) : (
                        <span className="text-[var(--color-faint)]">Pick forfeited</span>
                      )}
                    </Cell>
                    <Cell>{p ? <PosBadge pos={p.pos} /> : "—"}</Cell>
                    <Cell>{slots ? slots.board : "—"}</Cell>
                    <Cell>{slots ? slots.consensus : "—"}</Cell>
                  </Row>
                );
              })}
            </Table>
          )}
        </Card>
      )}
    </TeamScreen>
  );
}

/** Review a trade-down before it commits: what goes, what comes back, where you pick next. */
function ClockOfferPanel({
  offer,
  onConfirm,
  onBack,
}: {
  offer: TradeOffer;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const state = useGame((s) => s.state);
  useGame((s) => s.rev);
  const panel = useRef<HTMLDivElement>(null);
  // The review opens inline under its offer; bring it into view, not below the fold.
  useEffect(() => {
    panel.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);
  if (!state) return null;
  const view = buildClockOfferReview(state, offer);
  if (!view) return null;
  const { review, givingPick, nextPick, picksLeft } = view;
  const partner = state.teams[review.partnerTeamId];
  const label = (l: (typeof review.incoming)[number]) =>
    l.kind === "player" ? `${l.name} (${l.pos})` : l.label;
  return (
    <div ref={panel} className="mt-2 border border-[var(--color-accent)] rounded-lg p-3 space-y-3 bg-[var(--color-surface-2)] scroll-mt-20">
      <div className="text-sm font-semibold">
        Trade down{givingPick != null ? ` from #${givingPick}` : ""} with {partner?.abbr ?? "?"}
      </div>
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">You receive</div>
          <ul className="mt-1 space-y-0.5">
            {review.incoming.map((l, i) => <li key={i}>{label(l)}</li>)}
          </ul>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">{partner?.abbr ?? "They"} receive</div>
          <ul className="mt-1 space-y-0.5">
            {review.outgoing.map((l, i) => <li key={i}>{label(l)}</li>)}
          </ul>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm tnum">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">Your next pick</div>
          {nextPick ? `#${nextPick.pick} (round ${nextPick.round})` : "None left this draft"}
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">Picks this draft</div>
          {picksLeft.before} → {picksLeft.after}
        </div>
      </div>
      {!review.check.ok && (
        <p className="flex items-center gap-2 text-xs">
          <Pill tone="bad">Can&rsquo;t complete</Pill>
          <span className="text-[var(--color-bad)]">{review.check.reason ?? "That trade cannot be made."}</span>
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button writes
          size="sm"
          variant={review.check.ok ? "primary" : "default"}
          onClick={onConfirm}
          disabled={!review.check.ok}
          className={!review.check.ok ? "opacity-40 cursor-not-allowed" : undefined}
        >
          Confirm and move down
        </Button>
      </div>
    </div>
  );
}
