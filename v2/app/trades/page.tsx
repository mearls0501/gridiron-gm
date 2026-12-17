"use client";

import { commissioner } from "@/lib/core/difficulty";

import Link from "next/link";
import { TeamScreen } from "@/components/TeamScreen";
import { PlayerPortrait } from "@/components/ClubArt";
import { useEffect, useMemo, useState } from "react";
import { useGame } from "@/lib/store/game";
import { teamOutlook } from "@/lib/core/frontOffice";
import { playerName } from "@/lib/core/ratings";
import {
  acceptOffer,
  assetValue,
  executeTrade,
  incomingOffersOnTheTable,
  liveDraftSlot,
  picksOwnedBy,
  proposeFromUser,
  rejectOffer,
  tradeWindowOpen,
} from "@/lib/core/trades";
import { screenCap, screenCapHit } from "@/lib/view/resignStep";
import { isActiveRoster, teamRoster } from "@/lib/core/select";
import { formatMoney } from "@/lib/view/format";
import {
  PickOwnership,
  Player,
  POSITIONS,
  TRADE_DEADLINE_WEEK,
  TradeAsset,
  TradeOffer,
} from "@/lib/core/types";
import { rosterCapView } from "@/lib/view/rosterCap";
import { draftYearLabel } from "@/lib/view/draftYear";
import { tradeOfferWhen } from "@/lib/view/leagueYear";
import {
  pickSlotFromLabel,
  tradeBoardAssetLabel,
  tradeBoardOvr,
  tradeBoardOvrSort,
} from "@/lib/view/tradeBoard";
import { overpayingLine, pickCeilingRead, readOfMargin } from "@/lib/view/tradeRead";
import { offerReason } from "@/lib/view/offerReason";
import { Term } from "@/components/Term";
import { buildOfferReview, OfferReview, ReviewLine } from "@/lib/view/tradeReview";
import {
  CLOSED_WINDOW_ACTIONS,
  incomingOfferAccept,
  incomingOfferReject,
  proposeTradeControl,
} from "@/lib/view/tradeWindow";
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
  TeamMark,
} from "@/components/ui";

/**
 * The trade market.
 *
 * Nothing here decides whether a deal is legal or whether the other club likes
 * it — `checkTrade` and `evaluateOffer` do, and this screen only reads them.
 * The margin the engine returns is never printed: a GM negotiating with another
 * front office hears "we would need more than that", not a number, so the read
 * is translated into words and scaled against the size of the package rather
 * than against a fixed threshold (being 20 short on a seventh-rounder is a very
 * different conversation from being 20 short on a franchise quarterback).
 */

function assetKey(a: TradeAsset): string {
  return a.kind === "player"
    ? `p:${a.playerId}`
    : `d:${a.season}:${a.round}:${a.originalTeamId}`;
}

function pickAsset(pk: PickOwnership): TradeAsset {
  return { kind: "pick", season: pk.season, round: pk.round, originalTeamId: pk.originalTeamId };
}

function toggle(list: TradeAsset[], a: TradeAsset): TradeAsset[] {
  const k = assetKey(a);
  return list.some((x) => assetKey(x) === k) ? list.filter((x) => assetKey(x) !== k) : [...list, a];
}

export default function TradesPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const apply = useGame((s) => s.apply);

  const [side, setSide] = useState<"send" | "receive">("send");
  const [partner, setPartner] = useState<number | null>(null);
  const [give, setGive] = useState<TradeAsset[]>([]);
  const [get, setGet] = useState<TradeAsset[]>([]);
  const [offerError, setOfferError] = useState<{ id: number; reason: string } | null>(null);
  const [reviewId, setReviewId] = useState<number | null>(null);
  /** The proposal under review; any edit to the deal makes it stale and closes the panel. */
  const [proposalReviewKey, setProposalReviewKey] = useState<string | null>(null);

  // `?player=` (Explore trade on the hub): start a deal with that player on
  // your side and bring the builder into view.
  const [deepLinked, setDeepLinked] = useState(false);
  useEffect(() => {
    if (deepLinked || !state) return;
    setDeepLinked(true);
    const id = Number(new URLSearchParams(window.location.search).get("player"));
    const p = id ? state.players.find((x) => x.id === id) : undefined;
    if (!p || p.teamId !== state.userTeamId) return;
    setGive([{ kind: "player", playerId: p.id }]);
    requestAnimationFrame(() => document.getElementById("propose-trade")?.scrollIntoView({ block: "start" }));
  }, [state, deepLinked]);

  const partnerId = useMemo(() => {
    if (!state) return null;
    const others = state.teams.filter((t) => t.id !== state.userTeamId);
    if (others.length === 0) return null;
    if (partner !== null && others.some((t) => t.id === partner)) return partner;
    return others[0].id;
  }, [state, partner]);

  const proposal = useMemo(() => {
    if (!state || partnerId === null) return null;
    if (give.length === 0 && get.length === 0) return null;
    return proposeFromUser(state, partnerId, give, get);
    // rev changes on every mutation; the state object itself is mutated in place.
  }, [state, rev, partnerId, give, get]);

  const read = useMemo(() => {
    if (!state || commissioner(state) || partnerId === null || !proposal || !proposal.check.ok) return null;
    const { posture } = teamOutlook(state, partnerId);
    let scale = 0;
    for (const a of [...give, ...get]) scale += assetValue(state, partnerId, a, posture);
    const feedback = readOfMargin(proposal.verdict.margin, scale);
    if (!get.length && proposal.verdict.accept) {
      const upgrade = picksOwnedBy(state,partnerId).filter(p => p.season === state.season)
        .sort((a,b)=>a.round-b.round).find(p => {
          const test = proposeFromUser(state,partnerId,give,[{kind:"pick",season:p.season,originalTeamId:p.originalTeamId,round:p.round}]);
          return test.check.ok && test.verdict.accept;
        });
      return {...feedback, overpaying:false, text:upgrade
        ? "They’ll take the contracts and would also return a round " + upgrade.round + " pick this draft."
        : "They’ll take the contracts without returning a player or pick. No available pick this draft fits this package."};
    }
    const ceiling = feedback.overpaying ? pickCeilingRead(state,proposal.offer) : null;
    return ceiling ? { ...feedback, text:ceiling, overpaying:false } : feedback;
  }, [state, rev, partnerId, proposal, give, get]);

  // Rebuilt on every mutation so an injury, IR move or cap change shows up.
  const review = useMemo(() => {
    if (!state || reviewId === null) return null;
    const offer = (state.tradeOffers ?? []).find((o) => o.id === reviewId);
    return offer ? buildOfferReview(state, offer) : null;
  }, [state, rev, reviewId]);

  const proposalKey = `${partnerId}|${give.map(assetKey).join(",")}|${get.map(assetKey).join(",")}`;
  const proposalReview = useMemo(() => {
    if (!state || !proposal || proposalReviewKey !== proposalKey) return null;
    return buildOfferReview(state, proposal.offer);
  }, [state, rev, proposal, proposalReviewKey, proposalKey]);

  if (!state) return null;

  const userId = state.userTeamId;
  const userTeam = state.teams[userId];
  const other = partnerId === null ? null : state.teams[partnerId];
  const open = tradeWindowOpen(state);
  const offers: TradeOffer[] = incomingOffersOnTheTable(state);

  const groups = new Map<string, TradeOffer[]>();
  for (const offer of offers) {
    const key = offer.get.map(assetKey).sort().join("|");
    const group = groups.get(key) ?? [];
    group.push(offer);
    groups.set(key, group);
  }
  const activeRoster = teamRoster(state, userId).filter(isActiveRoster);

  const closedReason =
    state.phase === "playoffs"
      ? "Rosters are frozen for the playoffs. The market reopens once the season is over."
      : state.phase === "regular"
        ? `The deadline passed at the end of Week ${TRADE_DEADLINE_WEEK}. Nothing moves again until the offseason.`
        : "No club is doing business right now.";

  const weeksToDeadline =
    state.phase === "regular" ? TRADE_DEADLINE_WEEK - state.week + 1 : null;

  function resetPartner(id: number) {
    setPartner(id);
    setGive([]);
    setGet([]);
  }

  function openReview(offer: TradeOffer) {
    if (!incomingOfferAccept(open).enabled) {
      setOfferError({ id: offer.id, reason: "The trade window is closed." });
      return;
    }
    setOfferError(null);
    setReviewId(offer.id);
  }

  function accept(offer: TradeOffer) {
    if (!incomingOfferAccept(open).enabled) {
      setOfferError({ id: offer.id, reason: "The trade window is closed." });
      return;
    }
    let failed = "";
    apply((s) => {
      const res = acceptOffer(s, offer.id);
      if (!res.ok) {
        failed = res.reason ?? "That trade could not be completed.";
        return failed;
      }
      return `Trade agreed with ${s.teams[offer.fromTeamId].abbr}`;
    });
    setOfferError(failed ? { id: offer.id, reason: failed } : null);
    if (!failed) setReviewId(null);
  }

  function reject(offer: TradeOffer) {
    const abbr = state!.teams[offer.fromTeamId].abbr;
    apply((s) => {
      rejectOffer(s, offer.id);
      return `Turned down ${abbr}`;
    });
    setOfferError(null);
    if (reviewId === offer.id) setReviewId(null);
  }

  function propose() {
    if (partnerId === null) return;
    const to = partnerId;
    let done = false;
    apply((s) => {
      const fresh = proposeFromUser(s, to, give, get);
      if (!fresh.check.ok) return fresh.check.reason ?? "That trade cannot be made.";
      if (!fresh.verdict.accept) return `${s.teams[to].abbr} turned it down.`;
      // executeTrade advances nextTradeId past this offer's id.
      const res = executeTrade(s, fresh.offer);
      if (!res.ok) return res.reason ?? "That trade could not be completed.";
      done = true;
      return `Trade completed with ${s.teams[to].abbr}`;
    });
    if (done) {
      setGive([]);
      setGet([]);
      setProposalReviewKey(null);
    }
  }

  const acceptBtn = incomingOfferAccept(open);
  const rejectBtn = incomingOfferReject();
  const proposeBtn = proposeTradeControl(
    open,
    !!proposal && proposal.check.ok && proposal.verdict.accept,
  );

  return (
    <TeamScreen
      team={userTeam}
      compact
      title="Trades"
      links={<>
        <a href="#propose-trade">Build a trade</a>
        <a href="#offers">Offers ({offers.length})</a>
        <Link href="/finances">Contracts</Link>
      </>}
    >
      {/* ---- Window ---------------------------------------------------------- */}
      {open ? (
        <div className="team-numbers">
          <Stat
            label="Trade Window"
            value="Open"
            sub={
              weeksToDeadline !== null
                ? weeksToDeadline === 1
                  ? "Deadline is this week"
                  : `${weeksToDeadline} weeks to the deadline`
                : "Deals can be made freely"
            }
            tone="good"
          />
          <Stat
            label="Offers Waiting"
            value={offers.length}
            sub={offers.length === 0 ? "Nobody has called" : "On the table now"}
            tone={offers.length > 0 ? "warn" : undefined}
          />
          <Stat
            label="Roster"
            value={rosterCapView(state, userId).label}
            sub="Both clubs must stay legal"
          />
          <Stat
            label="Your Picks"
            value={picksOwnedBy(state, userId).length}
            sub="Tradeable draft capital"
          />
        </div>
      ) : (
        <Card title="The trade window is closed">
          <div className="flex items-start gap-3">
            <Pill tone="bad">Closed</Pill>
            <p className="text-sm text-[var(--color-muted)]">
              {closedReason} {CLOSED_WINDOW_ACTIONS}
            </p>
          </div>
        </Card>
      )}

      {/* ---- Offers on the table --------------------------------------------- */}
      {offers.length === 0 ? (
        <p id="offers" className="text-sm text-[var(--color-muted)]">No offers waiting.</p>
      ) : <div id="offers" className="space-y-3 scroll-mt-24">
        {Array.from(groups, ([key, group]) => (
          <Card key={key} padded={false}
            title={`Send ${group[0].get.map(a => tradeBoardAssetLabel(state, a)).join(" + ")}`}
            subtitle={group.length > 1 ? `Compare ${group.length} offers. Accepting one closes the others.` : "Incoming offer"}>
          {group.length > 1 && <div className="md:hidden divide-y divide-[var(--color-line)] px-4 py-2 text-xs">
            {group.map(offer => <a key={offer.id} href={`#offer-${offer.id}`} className="block py-2">
              <strong>{state.teams[offer.fromTeamId].abbr} · {offer.give.map(a => tradeBoardAssetLabel(state,a)).join(" + ")}</strong>
              <span className="block text-link">{formatMoney(buildOfferReview(state,offer).cap.spaceAfter)} room after trade ↓</span>
            </a>)}
          </div>}
          <div className={cx("grid gap-px bg-[var(--color-line)]", group.length > 1 && "md:grid-cols-2")}>
            {group.map((offer) => {
              const preview = buildOfferReview(state, offer);
              const positions = new Set(preview.outgoing.flatMap(a => a.kind === "player" ? [a.pos] : []));
              const from = state.teams[offer.fromTeamId];
              const err = offerError?.id === offer.id ? offerError.reason : null;
              return (
                <div key={offer.id} id={`offer-${offer.id}`} className="scroll-mt-24 min-w-0 p-4 bg-[var(--color-surface)]">
                  <div className="flex items-center gap-2.5 mb-3">
                    <TeamMark team={from} size={26} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {from.city} {from.name}
                      </div>
                      <div className="text-xs text-[var(--color-muted)] tnum">
                        {tradeOfferWhen(offer.season, offer.week)}
                      </div>
                    </div>
                  </div>
                  <AssetPanel label={`${userTeam.abbr} receive`} tone="good"
                    items={offer.give.map(a => tradeBoardAssetLabel(state, a))} />
                  <div className="mt-2 text-xs tnum space-y-1">
                    {preview.incoming.map(a => a.kind === "player" && (
                      <p key={a.playerId}>{a.name} · {a.yearsLeft} yr · {formatMoney(a.capAfter)} cap hit</p>
                    ))}
                    <p>Cap room {formatMoney(preview.cap.spaceBefore)} → {formatMoney(preview.cap.spaceAfter)}</p>
                    {Array.from(positions, pos => {
                      const before = activeRoster.filter(p => p.pos === pos).length;
                      const count = (assets: TradeAsset[]) => assets.filter(asset => {
                        if (asset.kind !== "player") return false;
                        const player = state.players.find(p => p.id === asset.playerId);
                        return player?.pos === pos && isActiveRoster(player);
                      }).length;
                      return <p key={pos}>Active {pos} depth {before} → {before - count(offer.get) + count(offer.give)}</p>;
                    })}
                    {!preview.check.ok && <p className="text-[var(--color-warn)]">{preview.check.reason}</p>}
                  </div>

                  {offerReason(state, offer) && (
                    <p className="text-xs text-[var(--color-muted)] mt-3 italic">
                      &ldquo;{offerReason(state, offer)}&rdquo; — {from.abbr} front office
                    </p>
                  )}

                    <div className="flex items-center gap-2 mt-3">
                      <Button writes
                        size="sm"
                        variant={acceptBtn.variant}
                        onClick={() => openReview(offer)}
                        disabled={!acceptBtn.enabled || reviewId === offer.id}
                        className={!acceptBtn.enabled ? "opacity-40 cursor-not-allowed" : undefined}
                        title={
                          acceptBtn.enabled
                            ? "Review injuries, cap and roster before you commit"
                            : "The trade window is closed"
                        }
                      >
                        Accept
                      </Button>
                      <Button writes
                        size="sm"
                        variant={rejectBtn.variant}
                        onClick={() => reject(offer)}
                        disabled={!rejectBtn.enabled}
                      >
                        Reject
                      </Button>
                    </div>
                  {review && review.offerId === offer.id && (
                    <ReviewPanel
                      review={review}
                      userAbbr={userTeam.abbr}
                      partnerAbbr={from.abbr}
                      title="Review before you accept"
                      canConfirm={acceptBtn.enabled && review.check.ok}
                      onConfirm={() => accept(offer)}
                      onBack={() => setReviewId(null)}
                    />
                  )}

                  {err && (
                    <p className="text-xs text-[var(--color-bad)] mt-2">{err}</p>
                  )}
                </div>
              );
            })}
          </div>
          </Card>
        ))}
      </div>}

      {/* ---- Propose --------------------------------------------------------- */}
      <div id="propose-trade" className="team-anchor min-w-0">
      <Card
        title={<span className="desk-title">{other && <TeamMark team={other} size={34} />}Propose a trade</span>}
        subtitle={other ? `Talking to ${other.city} ${other.name}` : undefined}
        actions={
          <select
            aria-label="Trade partner"
            value={partnerId ?? ""}
            onChange={(e) => resetPartner(Number(e.target.value))}
            disabled={!open}
            className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm outline-none focus:border-[var(--color-accent)] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {state.teams
              .filter((t) => t.id !== userId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.city} {t.name}
                </option>
              ))}
          </select>
        }
      >
        <div className="space-y-3">
          {other && (give.length > 0 || get.length > 0) && (
            <div className="off-partners">
              {[userTeam, other].map((club) => (
                <div key={club.id}>
                  <TeamMark team={club} size={48} />
                  <div><small>{club.id === userId ? "Your club" : "Trade partner"}</small>
                    <strong>{club.city} {club.name}</strong>
                    {formatMoney(screenCap(state, club.id).space)} cap room{state.phase === "offseason-tag" && " next league year"} · {picksOwnedBy(state, club.id).length} picks
                  </div>
                </div>
              ))}
            </div>
          )}
          <div id="trade-package" className={give.length + get.length ? "grid sm:grid-cols-2 gap-3 scroll-mt-24" : "hidden"}>
            <AssetPanel
              label={`${userTeam.abbr} send`}
              tone="bad"
              items={give.map((a) => tradeBoardAssetLabel(state, a))}
            />
            <AssetPanel
              label={`${userTeam.abbr} receive`}
              tone="good"
              items={get.map((a) => tradeBoardAssetLabel(state, a))}
            />
          </div>

          <div className="bg-[var(--color-surface-2)] border border-[var(--color-line-soft)] rounded-lg px-3 py-2.5 flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              {!open ? (
                <span className="text-sm text-[var(--color-muted)]">
                  Nothing can be proposed while the window is shut.
                </span>
              ) : !proposal ? (
                <span className="text-sm text-[var(--color-muted)]">
                  Select assets below to start a trade.
                </span>
              ) : !proposal.check.ok ? (
                <span className="flex items-center gap-2 text-sm">
                  <Pill tone="bad">Illegal</Pill>
                  <span className="text-[var(--color-bad)]">
                    {proposal.check.reason ?? "That deal cannot be made."}
                  </span>
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <Pill tone={proposal.verdict.accept ? "good" : "warn"}>
                    {commissioner(state) ? "Commissioner override" : proposal.verdict.accept ? "They accept" : "They decline"}
                  </Pill>
                  {read && (
                    <span
                      className={cx(
                        read.tone === "good"
                          ? "text-[var(--color-good)]"
                          : read.tone === "warn"
                            ? "text-[var(--color-warn)]"
                            : "text-[var(--color-bad)]"
                      )}
                    >
                      {read.text}
                    </span>
                  )}
                  {read?.overpaying && (
                    <span className="text-[var(--color-warn)]">{overpayingLine(give.length)}</span>
                  )}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {(give.length > 0 || get.length > 0) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setGive([]);
                    setGet([]);
                  }}
                >
                  Clear
                </Button>
              )}
              <Button writes
                size="sm"
                variant={proposeBtn.variant}
                onClick={() => setProposalReviewKey(proposalKey)}
                disabled={!proposeBtn.enabled || !!proposalReview}
                className={!proposeBtn.enabled ? "opacity-40 cursor-not-allowed" : undefined}
                title={
                  !open
                    ? "The trade window is closed"
                    : !proposal
                      ? "Put a deal together first"
                      : !proposal.check.ok
                        ? proposal.check.reason
                        : !proposal.verdict.accept
                          ? "They would say no — sweeten it"
                          : undefined
                }
              >
                Propose trade
              </Button>
            </div>
          </div>

          {proposalReview && other && (
            <ReviewPanel
              review={proposalReview}
              userAbbr={userTeam.abbr}
              partnerAbbr={other.abbr}
              title="Review before you propose"
              canConfirm={proposeBtn.enabled}
              onConfirm={propose}
              onBack={() => setProposalReviewKey(null)}
            />
          )}
        </div>
      </Card>
      </div>

      {/* ---- The two sides --------------------------------------------------- */}
      <div className="trade-tools" role="group" aria-label="Trade package">
        <div className="flex gap-2 lg:hidden">
          {(["send", "receive"] as const).map(value =>
            <Button key={value} size="sm" pressed={side === value} onClick={() => {
              setSide(value);
              document.getElementById("trade-sides")?.scrollIntoView({block:"start"});
            }}>{value === "send" ? "Send" : "Receive"}</Button>
          )}
        </div>
        <div className="min-w-0 flex-1 text-xs" aria-live="polite">
          {[give, get].map((assets, index) => (
            <div className="truncate" key={index}>
              <b>{index ? "Receive" : "Send"} ({assets.length})</b> · {assets.map(a => tradeBoardAssetLabel(state,a)).join(" + ") || "None"}
            </div>
          ))}
        </div>
        {give.length + get.length > 0 && <a className="text-link text-sm" href="#trade-package">Review ↑</a>}
      </div>
      <div id="trade-sides" className="grid lg:grid-cols-2 gap-4 scroll-mt-40">
        <div className={side === "send" ? "min-w-0" : "hidden lg:block min-w-0"}>
        <SidePanel
          teamId={userId}
          title={`${userTeam.city} ${userTeam.name} — you send`}
          selected={give}
          onToggle={(a) => setGive((l) => toggle(l, a))}
          disabled={!open}
        />
        </div>
        {other && partnerId !== null && (
          <div className={side === "receive" ? "min-w-0" : "hidden lg:block min-w-0"}>
          <SidePanel key={partnerId}
            teamId={partnerId}
            title={`${other.city} ${other.name} — you receive`}
            selected={get}
            onToggle={(a) => setGet((l) => toggle(l, a))}
            disabled={!open}
          />
          </div>
        )}
      </div>

      <p className="text-xs text-[var(--color-faint)] text-center">
        Both clubs price a deal in their own currency, so a trade only happens when the two
        front offices disagree about what something is worth. Whoever sends a contract eats
        what is left of the signing bonus.
      </p>
    </TeamScreen>
  );
}

// ---------------------------------------------------------------------------

function ReviewLines({
  label,
  lines,
  arriving,
}: {
  label: string;
  lines: ReviewLine[];
  /** Arriving players count base salary only on the user's cap. */
  arriving: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">{label}</div>
      {lines.length === 0 ? (
        <div className="text-sm text-[var(--color-faint)] mt-1">Nothing</div>
      ) : (
        <ul className="mt-1 space-y-1.5">
          {lines.map((l, i) =>
            l.kind === "player" ? (
              <li key={i} className="text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <PosBadge pos={l.pos as Player["pos"]} />
                  <span className="font-medium">{l.name}</span>
                  <OvrBadge ovr={l.ovr} size="sm" />
                  {l.ir && <Pill tone="bad">IR</Pill>}
                  {!l.ir && l.injury && <Pill tone="bad">Injured</Pill>}
                </div>
                <div className="text-xs text-[var(--color-muted)] tnum mt-0.5">
                  Age {l.age} ·{" "}
                  {arriving
                    ? `${formatMoney(l.capAfter)} on your cap`
                    : `${formatMoney(l.capNow)} cap hit`}
                  {l.yearsLeft > 0 ? ` · ${l.yearsLeft} yr${l.yearsLeft === 1 ? "" : "s"} left` : ""}
                  {l.guaranteed > 0 ? ` · ${formatMoney(l.guaranteed)} guaranteed` : ""}
                  {l.injury ? ` · ${l.injury}` : ""}
                </div>
              </li>
            ) : (
              <li key={i} className="text-sm">
                {l.label}
              </li>
            )
          )}
        </ul>
      )}
    </div>
  );
}

function ReviewPanel({
  review,
  userAbbr,
  partnerAbbr,
  title,
  canConfirm,
  onConfirm,
  onBack,
}: {
  review: OfferReview;
  userAbbr: string;
  partnerAbbr: string;
  title: string;
  canConfirm: boolean;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const { cap, roster, check } = review;
  return (
    <div className="mt-3 border border-[var(--color-accent)] rounded-lg p-3 space-y-3 bg-[var(--color-surface-2)]">
      <div className="text-sm font-semibold">{title}</div>

      <div className="grid sm:grid-cols-2 gap-3">
        <ReviewLines label={`${userAbbr} receive`} lines={review.incoming} arriving />
        <ReviewLines label={`${partnerAbbr} receive`} lines={review.outgoing} arriving={false} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm tnum">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">Cap space now</div>
          {formatMoney(cap.spaceBefore)}
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">After the trade</div>
          <span className={cap.spaceAfter < 0 ? "text-[var(--color-bad)]" : undefined}>
            {formatMoney(cap.spaceAfter)}
          </span>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]"><Term k="deadMoney">Dead money</Term></div>
          {formatMoney(cap.deadAdded)}
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">Roster</div>
          {roster.before} → {roster.after}
        </div>
      </div>

      {review.warnings.length > 0 && (
        <ul className="space-y-1">
          {review.warnings.map((w, i) => (
            <li key={i} className="text-xs text-[var(--color-warn)]">{w}</li>
          ))}
        </ul>
      )}

      {!check.ok && (
        <p className="flex items-center gap-2 text-xs">
          <Pill tone="bad">Can&rsquo;t complete</Pill>
          <span className="text-[var(--color-bad)]">{check.reason ?? "That trade cannot be made."}</span>
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button writes
          size="sm"
          variant={canConfirm ? "primary" : "default"}
          onClick={onConfirm}
          disabled={!canConfirm}
          className={!canConfirm ? "opacity-40 cursor-not-allowed" : undefined}
        >
          Confirm trade
        </Button>
      </div>
    </div>
  );
}

function AssetPanel({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: "good" | "bad";
}) {
  return (
    <div className="bg-[var(--color-surface-2)] border border-[var(--color-line-soft)] rounded-lg px-3 py-2.5">
      <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">{label}</div>
      {items.length === 0 ? (
        <div className="text-sm text-[var(--color-faint)] mt-1">Nothing</div>
      ) : (
        <ul className="mt-1 space-y-1">
          {items.map((t, i) => (
            <li key={i} className="flex items-start gap-2 text-sm">
              <span
                className={cx(
                  "mt-1.5 w-1.5 h-1.5 rounded-full shrink-0",
                  tone === "good" ? "bg-[var(--color-good)]" : "bg-[var(--color-bad)]"
                )}
              />
              <span className="min-w-0">{t}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SidePanel({
  teamId,
  title,
  selected,
  onToggle,
  disabled,
}: {
  teamId: number;
  title: string;
  selected: TradeAsset[];
  onToggle: (a: TradeAsset) => void;
  disabled: boolean;
}) {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);

  const roster = useMemo<Player[]>(
    () =>
      state
        ? teamRoster(state, teamId)
            .slice()
            .sort((a, b) => tradeBoardOvrSort(state, b) - tradeBoardOvrSort(state, a) || a.id - b.id)
        : [],
    // rev changes on every mutation; the state object itself is mutated in place.
    [state, rev, teamId]
  );
  const picks = useMemo<PickOwnership[]>(
    () => (state ? picksOwnedBy(state, teamId) : []),
    [state, rev, teamId]
  );

  const [view, setView] = useState<"players" | "picks">("players");
  const [pos, setPos] = useState<string>("ALL");
  const [query, setQuery] = useState("");

  if (!state) return null;
  const team = state.teams[teamId];
  const keys = new Set(selected.map(assetKey));
  const chosen = selected.length;
  const positions = POSITIONS.filter((x) => roster.some((p) => p.pos === x));
  const q = query.trim().toLowerCase();
  const shown = roster.filter(
    (p) => (pos === "ALL" || p.pos === pos) && (!q || playerName(p).toLowerCase().includes(q))
  );

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <TeamMark team={team} size={18} />
          <span className="truncate">{title}</span>
        </span>
      }
      subtitle={`${roster.length} players · ${picks.length} picks${chosen > 0 ? ` · ${chosen} selected` : ""}`}
      padded={false}
    >
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-[var(--color-line-soft)]">
        <Tabs
          value={view}
          onChange={setView}
          options={[
            { value: "players", label: `Players · ${roster.length}` },
            { value: "picks", label: `Picks · ${picks.length}` },
          ]}
        />
        {view === "players" && (
          <>
            <select
              aria-label={`${team.abbr} position`}
              value={pos}
              onChange={(e) => setPos(e.target.value)}
              className="bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-2 py-1.5 text-sm outline-none focus:border-[var(--color-accent)] cursor-pointer"
            >
              <option value="ALL">All positions</option>
              {positions.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search players…"
              aria-label={`Search ${team.abbr} players`}
              className="flex-1 min-w-[8rem] bg-[var(--color-surface-2)] border border-[var(--color-line)] rounded-lg px-3 py-1.5 text-sm placeholder:text-[var(--color-faint)] outline-none focus:border-[var(--color-accent)]"
            />
          </>
        )}
      </div>
      {/* Phone: the page scrolls, not a box inside it. Wider screens get a tall box. */}
      <div className="sm:max-h-[min(70vh,720px)] sm:overflow-y-auto" tabIndex={0}>
        {view === "players" && (shown.length === 0 ? (
          <Empty title="No players match" hint="Try another position or clear the search." />
        ) : (
        <Table
          head={["Player", "Pos", "Age", teamId === state.userTeamId ? "OVR" : "Scouted", "Cap Hit"]}
          cols={["key", "key", "sm", "key", "key"]}
        >
          {shown.map((p) => {
            const a: TradeAsset = { kind: "player", playerId: p.id };
            const on = keys.has(assetKey(a));
            return (
              <Row key={p.id} highlight={on} onClick={disabled ? undefined : () => onToggle(a)}>
                <Cell align="left">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={disabled}
                      aria-label={`Include ${playerName(p)}`}
                      onChange={() => onToggle(a)}
                      onClick={(e) => e.stopPropagation()}
                      className="shrink-0"
                    />
                    <PlayerPortrait player={p} size={32} />
                    <span className="trade-name">{playerName(p)}</span>
                    {p.injuryWeeks > 0 && <Pill tone="bad">{p.injuryWeeks}w</Pill>}
                  </span>
                </Cell>
                <Cell>
                  <PosBadge pos={p.pos} />
                </Cell>
                <Cell>{p.age}</Cell>
                <Cell>
                  <OvrBadge ovr={tradeBoardOvr(state, p)} size="sm" />
                </Cell>
                <Cell>{p.contract ? formatMoney(screenCapHit(state, p)) : "—"}</Cell>
              </Row>
            );
          })}
        </Table>
        ))}

        {view === "picks" && (picks.length === 0 ? (
          <Empty title="No picks owned" hint="Every selection has been traded away." />
        ) : (
          <Table head={["Pick", "Round", "Slot from"]}>
            {picks.map((pk) => {
              const a = pickAsset(pk);
              const on = keys.has(assetKey(a));
              const slotFrom = pickSlotFromLabel(state, pk, teamId);
              const slot = liveDraftSlot(state, pk);
              const year = draftYearLabel(pk.season);
              const label = slot && slot.playerId === null
                ? `${year} #${slot.pick}`
                : year;
              return (
                <Row
                  key={assetKey(a)}
                  highlight={on}
                  onClick={disabled ? undefined : () => onToggle(a)}
                >
                  <Cell align="left">
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={disabled}
                        aria-label={`Include ${label} round ${pk.round} pick`}
                        onChange={() => onToggle(a)}
                        onClick={(e) => e.stopPropagation()}
                        className="shrink-0"
                      />
                      <span className="truncate">{label}</span>
                    </span>
                  </Cell>
                  <Cell>{pk.round}</Cell>
                  <Cell>
                    {slotFrom === "Own" ? (
                      <span className="text-[var(--color-faint)]">Own</span>
                    ) : (
                      slotFrom
                    )}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        ))}
      </div>
    </Card>
  );
}
