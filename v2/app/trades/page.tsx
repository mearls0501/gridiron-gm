"use client";
import { actionableOffer } from "@/lib/core/trades";

import { useEffect, useMemo, useRef, useState } from "react";
import { useGame } from "@/lib/store/game";
import { teamOutlook } from "@/lib/core/frontOffice";
import { playerName } from "@/lib/core/ratings";
import {
  acceptOffer,
  assetValue,
  executeTrade,
  liveDraftSlot,
  picksOwnedBy,
  proposeFromUser,
  rejectOffer,
  tradeWindowOpen,
} from "@/lib/core/trades";
import { capHit, formatMoney, teamRoster } from "@/lib/core/select";
import {
  GameState,
  PickOwnership,
  Player,
  TRADE_DEADLINE_WEEK,
  TradeAsset,
  TradeOffer,
} from "@/lib/core/types";
import { rosterCapView } from "@/lib/view/rosterCap";
import { draftYearLabel } from "@/lib/view/draftYear";
import {
  incomingTradeReview,
  tradeBoardAssetLabel,
  tradeBoardOvr,
  tradeBoardOvrSort,
} from "@/lib/view/tradeBoard";
import { OVERPAYING_LINE, readOfMargin } from "@/lib/view/tradeRead";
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
  const busy = useGame((s) => s.busy || s.simming);
  const [review, setReview] = useState<{ state: GameState; rev: number; offerId: number } | null>(null);

  const [partner, setPartner] = useState<number | null>(null);
  const [give, setGive] = useState<TradeAsset[]>([]);
  const [get, setGet] = useState<TradeAsset[]>([]);
  const [offerError, setOfferError] = useState<{ id: number; reason: string } | null>(null);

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
    if (!state || partnerId === null || !proposal || !proposal.check.ok) return null;
    const { posture } = teamOutlook(state, partnerId);
    let scale = 0;
    for (const a of [...give, ...get]) scale += assetValue(state, partnerId, a, posture);
    return readOfMargin(proposal.verdict.margin, scale);
  }, [state, rev, partnerId, proposal, give, get]);

  if (!state) return null;

  const userId = state.userTeamId;
  const userTeam = state.teams[userId];
  const other = partnerId === null ? null : state.teams[partnerId];
  const open = tradeWindowOpen(state);
  const offers: TradeOffer[] = state.tradeOffers ?? [];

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

  function accept() {
    if (!review) return;
    const current = useGame.getState();
    if (current.busy || current.simming) return;
    if (current.rev !== review.rev || current.state?.id !== review.state.id) return;
    let done = false;
    let failed = "";
    const applied = apply((s) => {
      const offer = s.tradeOffers?.find((o) => o.id === review.offerId);
      if (!offer || offer.toTeamId !== s.userTeamId) {
        failed = "That offer is no longer on the table.";
        return failed;
      }
      const res = acceptOffer(s, offer.id);
      if (!res.ok) {
        failed = res.reason ?? "That trade could not be completed.";
        return failed;
      }
      done = true;
      return `Trade agreed with ${s.teams[offer.fromTeamId].abbr}`;
    });
    if (applied && done) setReview(null);
    setOfferError(failed ? { id: review.offerId, reason: failed } : null);
  }

  function reject(offer: TradeOffer) {
    const abbr = state!.teams[offer.fromTeamId].abbr;
    apply((s) => {
      rejectOffer(s, offer.id);
      return `Turned down ${abbr}`;
    });
    setOfferError(null);
  }

  function propose() {
    if (partnerId === null) return;
    const to = partnerId;
    let done = false;
    apply((s) => {
      const fresh = proposeFromUser(s, to, give, get);
      if (!fresh.check.ok) return fresh.check.reason ?? "That trade cannot be made.";
      if (!fresh.verdict.accept) return `${s.teams[to].abbr} turned it down.`;
      const res = executeTrade(s, fresh.offer);
      if (!res.ok) return res.reason ?? "That trade could not be completed.";
      s.nextTradeId = (s.nextTradeId ?? 1) + 1;
      done = true;
      return `Trade completed with ${s.teams[to].abbr}`;
    });
    if (done) {
      setGive([]);
      setGet([]);
    }
  }

  const acceptBtn = incomingOfferAccept(open);
  const rejectBtn = incomingOfferReject();
  const proposeBtn = proposeTradeControl(
    open,
    !!proposal && proposal.check.ok && proposal.verdict.accept,
  );

  return (
    <div className="space-y-4">
      {review && <IncomingTradeReview state={review.state} offerId={review.offerId} stale={rev !== review.rev || state.id !== review.state.id} busy={busy} error={offerError?.id === review.offerId ? offerError.reason : null} onCancel={() => setReview(null)} onAccept={accept} />}
      {/* ---- Window ---------------------------------------------------------- */}
      {open ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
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
      <Card
        title="Offers on the table"
        subtitle={
          offers.length === 0
            ? "Clubs come to you when they need what you have"
            : `${offers.length} club${offers.length === 1 ? "" : "s"} want to do business`
        }
        padded={false}
      >
        {offers.length === 0 ? (
          <Empty
            title="No offers right now"
            hint="Other clubs make offers as the season and the offseason move on. They come looking when they have a hole you can fill."
          />
        ) : (
          <div className="divide-y divide-[var(--color-line-soft)]">
            {offers.map((offer) => {
              const from = state.teams[offer.fromTeamId];
              const err = offerError?.id === offer.id ? offerError.reason : null;
              const live = actionableOffer(state, offer);
              return (
                <div key={offer.id} className="p-4">
                  <div className="flex items-center gap-2.5 mb-3">
                    <TeamMark team={from} size={26} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {from.city} {from.name}
                      </div>
                      <div className="text-[11px] text-[var(--color-muted)] tnum">
                        {live ? "Available" : "Expired / unavailable"} · {offer.season}
                        {offer.week > 0 ? ` · Week ${offer.week}` : ""}
                      </div>
                    </div>
                    <div className="ml-auto flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant={live ? acceptBtn.variant : "default"}
                        onClick={() => {
                          setOfferError(null);
                          setReview({ state: structuredClone(state), rev, offerId: offer.id });
                        }}
                        disabled={!acceptBtn.enabled || !live || busy}
                        className={!acceptBtn.enabled ? "opacity-40 cursor-not-allowed" : undefined}
                        title={acceptBtn.enabled ? undefined : "The trade window is closed"}
                      >
                        Review trade
                      </Button>
                      <Button
                        size="sm"
                        variant={rejectBtn.variant}
                        onClick={() => reject(offer)}
                        disabled={!rejectBtn.enabled}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <AssetPanel
                      label={`${userTeam.abbr} receive`}
                      tone="good"
                      items={offer.give.map((a) => tradeBoardAssetLabel(state, a))}
                    />
                    <AssetPanel
                      label={`${from.abbr} receive`}
                      tone="bad"
                      items={offer.get.map((a) => tradeBoardAssetLabel(state, a))}
                    />
                  </div>

                  {offer.rationale && (
                    <p className="text-xs text-[var(--color-muted)] mt-3 italic">
                      &ldquo;{offer.rationale}&rdquo; — {from.abbr} front office
                    </p>
                  )}

                  {err && (
                    <p className="text-xs text-[var(--color-bad)] mt-2">{err}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ---- Propose --------------------------------------------------------- */}
      <Card
        title="Propose a trade"
        subtitle={other ? `Talking to ${other.city} ${other.name}` : undefined}
        actions={
          <select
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
          <div className="grid sm:grid-cols-2 gap-3">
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
                  Pick players and picks from either side to put a deal together.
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
                    {proposal.verdict.accept ? "They accept" : "They decline"}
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
                    <span className="text-[var(--color-warn)]">{OVERPAYING_LINE}</span>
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
              <Button
                size="sm"
                variant={proposeBtn.variant}
                onClick={propose}
                disabled={!proposeBtn.enabled}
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
        </div>
      </Card>

      {/* ---- The two sides --------------------------------------------------- */}
      <div className="grid lg:grid-cols-2 gap-4">
        <SidePanel
          teamId={userId}
          title={`${userTeam.city} ${userTeam.name} — you send`}
          selected={give}
          onToggle={(a) => setGive((l) => toggle(l, a))}
          disabled={!open}
        />
        {other && partnerId !== null && (
          <SidePanel
            teamId={partnerId}
            title={`${other.city} ${other.name} — you receive`}
            selected={get}
            onToggle={(a) => setGet((l) => toggle(l, a))}
            disabled={!open}
          />
        )}
      </div>

      <p className="text-xs text-[var(--color-faint)] text-center">
        Both clubs price a deal in their own currency, so a trade only happens when the two
        front offices disagree about what something is worth. Whoever sends a contract eats
        what is left of the signing bonus.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------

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
      <div className="text-[10px] uppercase tracking-wider text-[var(--color-faint)]">{label}</div>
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

  if (!state) return null;
  const team = state.teams[teamId];
  const keys = new Set(selected.map(assetKey));
  const chosen = selected.length;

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
      <div className="max-h-[420px] overflow-y-auto">
        <Table head={["Player", "Pos", "Age", teamId === state.userTeamId ? "OVR" : "Scouted", "Cap Hit"]}>
          {roster.map((p) => {
            const a: TradeAsset = { kind: "player", playerId: p.id };
            const on = keys.has(assetKey(a));
            return (
              <Row key={p.id} highlight={on} onClick={disabled ? undefined : () => onToggle(a)}>
                <Cell align="left">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={on}
                      readOnly
                      disabled={disabled}
                      tabIndex={-1}
                      className="accent-[var(--color-accent)] shrink-0 pointer-events-none"
                    />
                    <span className="truncate font-medium">{playerName(p)}</span>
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
                <Cell>{p.contract ? formatMoney(capHit(p.contract)) : "—"}</Cell>
              </Row>
            );
          })}
        </Table>

        <div className="px-4 py-2 border-y border-[var(--color-line-soft)] text-[10px] uppercase tracking-wider text-[var(--color-faint)] bg-[var(--color-surface-2)]">
          Draft picks
        </div>

        {picks.length === 0 ? (
          <Empty title="No picks owned" hint="Every selection has been traded away." />
        ) : (
          <Table head={["Pick", "Round", "Slot from"]}>
            {picks.map((pk) => {
              const a = pickAsset(pk);
              const on = keys.has(assetKey(a));
              const origin = state.teams[pk.originalTeamId];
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
                        readOnly
                        disabled={disabled}
                        tabIndex={-1}
                        className="accent-[var(--color-accent)] shrink-0 pointer-events-none"
                      />
                      <span className="truncate">{label}</span>
                    </span>
                  </Cell>
                  <Cell>{pk.round}</Cell>
                  <Cell>
                    {pk.originalTeamId === teamId ? (
                      <span className="text-[var(--color-faint)]">Own</span>
                    ) : (
                      origin.abbr
                    )}
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}
      </div>
    </Card>
  );
}

function IncomingTradeReview({ state, offerId, stale, busy, error, onCancel, onAccept }: {
  state: GameState; offerId: number; stale: boolean; busy: boolean; error: string | null;
  onCancel: () => void; onAccept: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const preview = useMemo(() => incomingTradeReview(state, offerId), [state, offerId]);
  const offer = state.tradeOffers?.find((o) => o.id === offerId);
  if (!offer) return null;
  const club = state.teams[state.userTeamId];
  const other = state.teams[offer.fromTeamId];
  function assets(items: TradeAsset[], incoming: boolean) {
    return items.length ? items.map((a) => {
      const p = a.kind === "player" ? state.players.find((p) => p.id === a.playerId) : null;
      return <li key={assetKey(a)} className="space-y-1 rounded-lg border border-[var(--color-line-soft)] p-3">
        <div className="font-medium">{tradeBoardAssetLabel(state, a)}</div>
        {p && <>
          <p>{p.injuryWeeks > 0 ? `Injured · ${p.injuryWeeks} week${p.injuryWeeks === 1 ? "" : "s"} remaining` : "Healthy"} · {p.status === "ir" ? "Injured reserve" : p.status === "ps" ? "Practice squad" : "Active roster"}{p.psychology?.holdout ? " · Holding out" : ""}</p>
          {p.contract ? <>
            <p>{p.contract.yearsRemaining} contract year{p.contract.yearsRemaining === 1 ? "" : "s"} remaining · {incoming ? "Incoming cap hit" : "Current cap hit"}: {formatMoney(incoming ? p.contract.baseSalary[0] ?? 0 : capHit(p.contract))}</p>
            <p>Base salary by season: {p.contract.baseSalary.slice(0, p.contract.yearsRemaining).map((salary, i) => `${state.season + i}: ${formatMoney(salary)}`).join(" · ")}</p>
          </> : <p>No contract</p>}
        </>}
      </li>;
    }) : <li>Nothing</li>;
  }
  return <dialog ref={dialog} aria-label={`Review trade with ${other.abbr}`} onCancel={onCancel} className="m-auto w-[min(900px,calc(100vw-2rem))] max-h-[85vh] overflow-auto rounded-xl border border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-text)] p-4 backdrop:bg-black/70">
    <h2 className="font-semibold">Review trade with {other.city} {other.name}</h2>
    <p className="text-sm my-3">Accept trade transfers these assets immediately. Incoming players retain their injury and roster status. The receiving club inherits base salary; the sending club retains its uncharged signing bonus.</p>
    <div className="grid sm:grid-cols-2 gap-3 text-sm">
      <section><h3 className="font-semibold mb-2">{club.abbr} receive</h3><ul className="space-y-2">{assets(offer.give, true)}</ul></section>
      <section><h3 className="font-semibold mb-2">{club.abbr} send</h3><ul className="space-y-2">{assets(offer.get, false)}</ul></section>
    </div>
    <div className="my-4 text-sm space-y-1">
      <p>{state.season} club cap space: {formatMoney(preview.before.space)} → {formatMoney(preview.after.space)}</p>
      <p>Dead cap: {formatMoney(preview.before.dead)} → {formatMoney(preview.after.dead)} · Added by this trade: {formatMoney(preview.after.dead - preview.before.dead)}</p>
      <p>Active roster: {preview.rosterBefore} → {preview.rosterAfter}</p>
    </div>
    {(!preview.ok || error) && <p role="status" className="text-sm text-[var(--color-warn)]">{error ?? preview.reason}</p>}
    {stale && <p role="status" className="text-sm text-[var(--color-warn)]">The franchise changed. Cancel and reopen to review current terms.</p>}
    {busy && <p role="status" className="text-sm text-[var(--color-warn)]">Wait for the current action to finish.</p>}
    <div className="flex gap-2 mt-4"><Button onClick={onCancel}>Cancel</Button><Button variant="primary" disabled={stale || busy || !preview.ok} onClick={onAccept}>Accept trade</Button></div>
  </dialog>;
}
