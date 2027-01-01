"use client";

import { KickoffRoom } from "@/components/KickoffRoom";
import { cashStatus } from "@/lib/core/cash";
import { capCredit } from "@/lib/core/difficulty";
import Link from "next/link";
import { CapOutlook } from "@/components/CapOutlook";
import { TeamScreen, PlayerIdentity } from "@/components/TeamScreen";
import { useMemo, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  chargedBase, releaseRoom,
  releaseDead, departureBonus,
  teamRoster,
} from "@/lib/core/select";
import { formatMoney } from "@/lib/view/format";
import { leagueYear } from "@/lib/view/leagueYear";
import {
  addVoidYearsPreview,
  extensionAskingApy,
  isOfficeExtensionEligible, extensionLock, extensionResponse,
  officeExtensionTerms,
  restructurePreview,
} from "@/lib/core/offseason/contracts";
import { ContractProposalButton } from "@/components/ContractProposalButton";
import { POSITION_GROUP, POSITIONS, Player } from "@/lib/core/types";
import { presentedOvr } from "@/lib/core/ratings";
import { contractYearSummary } from "@/lib/core/contractYear";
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
  PosBadge,
  Row,
  Stat,
  Table,
} from "@/components/ui";
import { capSpaceTone } from "@/lib/view/tone";

/**
 * Contract office.
 *
 * Cap hit = base salary + prorated signing bonus; cutting accelerates the
 * remaining proration into dead money. Extension terms depend on whether the original deal has expired.
 * Restructure converts this year's base into bonus and spreads it.
 * Void years extend only the new conversion schedule.
 */

const GROUP_ORDER: string[] = Array.from(new Set(POSITIONS.map((p) => POSITION_GROUP[p])));

export default function FinancesPage() {
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);

  const [expiringOnly, setExpiringOnly] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const contracts = useMemo<Player[]>(() => {
    if (!state) return [];
    return teamRoster(state, state.userTeamId)
      .filter((p) => p.contract !== null)
      .sort((a, b) => screenCapHit(state!, b) - screenCapHit(state!, a) || a.id - b.id);
    // rev changes on every mutation; the state object itself is mutated in place.
  }, [state, rev]);

  const byGroup = useMemo(() => {
    const totals = new Map<string, { total: number; count: number }>();
    for (const g of GROUP_ORDER) totals.set(g, { total: 0, count: 0 });
    for (const p of contracts) {
      const g = POSITION_GROUP[p.pos];
      const entry = totals.get(g);
      if (entry) {
        entry.total += screenCapHit(state!, p);
        entry.count += 1;
      }
    }
    return GROUP_ORDER.map((g) => ({ group: g, ...(totals.get(g) ?? { total: 0, count: 0 }) }))
      .sort((a, b) => b.total - a.total);
  }, [contracts, state]);

  if (!state) return null;

  const teamId = state.userTeamId;
  const team = state.teams[teamId];
  const cap = screenCap(state, teamId);
  const cash = cashStatus(state,teamId);
  const maxGroup = byGroup.reduce((m, g) => Math.max(m, g.total), 0);
  const summary = contractYearSummary(state, teamId);
  const expiring = summary.final.sort((a,b) => screenCapHit(state, b) - screenCapHit(state, a) || a.id - b.id);
  // At rollover the projected final-year list concerns next season.
  // Surface this year's unsigned veterans even though their cap hit is zero.
  const tagWindow = state.phase === "offseason-tag";
  const unsigned = tagWindow ? contracts.filter(p => !screenContract(state,p)).sort((a,b) => b.ovr-a.ovr) : [];
  const filterLabel = tagWindow ? "Expiring now" : "Final year";
  const rows = expiringOnly ? (tagWindow ? unsigned : expiring) : showAll ? contracts : contracts.slice(0, 25);
  const top5 = contracts.slice(0, 5).reduce((sum, p) => sum + screenCapHit(state!, p), 0);
  const restructureTargets = contracts.filter((p) => restructurePreview(state, teamId, p).ok);
  const voidTargets = contracts.filter((p) => addVoidYearsPreview(state, teamId, p).ok);

  return (
    <TeamScreen
      team={team}
      title="Contracts"
      links={<>
        <a href="#contracts">Contracts</a>
        <a href="#future">Outlook</a>
        <a href="#allocation">Cap allocation</a>
        <Link href="/free-agency">Free Agency</Link>
      </>}
    >
      {capCredit(state, teamId) > 0 && <p className="text-sm text-[var(--color-info)]">
        Cap room includes {formatMoney(capCredit(state, teamId))} of assistance this year. Unused assistance expires.
      </p>}
      {state.phase === "offseason-tag" && <p className="my-3 text-sm">Expiring deals count as $0 unless retained. All columns project the coming year. Release estimates assume a cut after rollover.</p>}
      <div className="team-numbers five-stats">
        <Stat label={<Term k="salaryCap">Salary Cap</Term>} value={formatMoney(cap.cap)} sub={`${leagueYear(state)} league year`} />
        <Stat
          label={<Term k="carryover">Carryover</Term>}
          value={formatMoney(cap.carryover)}
          sub={cap.carryover > 0 ? "Unused room from last year" : "None this league year"}
        />
        <Stat
          label="Committed"
          value={formatMoney(cap.committed)}
          sub={`${Math.round((cap.committed / cap.cap) * 100)}% of base cap`}
        />
        <Stat
          label={<Term k="deadMoney">Dead Money</Term>}
          value={formatMoney(cap.dead)}
          sub={cap.dead === 0 ? "None this league year" :
            team.book?.rows.some(r => r.account === "dead" && r.reason === "opening")
              ? "Includes opening balance" : "Charges for former players"}
          tone={cap.dead > 0 ? "warn" : undefined}
        />
        <Stat
          label={<Term k="capSpace">Cap Space</Term>}
          value={formatMoney(cap.space)}
          sub={cap.space < 0 ? "Over the cap" : state.phase === "offseason-tag" ? `${contracts.filter(p => screenCapHit(state,p)>0).length} under contract next year` : `${cap.players} players under contract`}
          tone={capSpaceTone(cap.space)}
        />
      </div>

      {state.economyVersion === 2 && state.phase === "offseason-fa" && !state.fa?.complete &&
        <p className="my-3 text-sm"><Link href="/free-agency#carry-plan" className="text-link">Review free agency spending plan →</Link></p>}
      {state.economyVersion === 2 && (
        <section className="rounded-xl border border-[var(--color-line)] p-4 space-y-2 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong>Player cash · {cash.assumedThrough === cash.year - 1 ? cash.year : `${cash.assumedThrough ? cash.assumedThrough + 1 : cash.start}–${cash.year}`}</strong>
            <span className="tnum">{formatMoney(cash.paid)} {cash.closed ? "paid" : "projected"} · {formatMoney(cash.minimum)} minimum through {cash.year}</span>
          </div>
          <progress aria-label="Cash spending against minimum" className="w-full h-2 accent-[var(--color-good)]" value={Math.min(cash.paid,cash.minimum)} max={cash.minimum || 1} />
          <p>{cash.shortfall > 0 ? formatMoney(cash.shortfall) + " below pace." : "On pace."} The club owes players 90% of the combined base caps over the period. The club automatically pays any remaining shortfall at the end of the window. It costs no cap room and carries no GM penalty.</p>
          {cash.assumedThrough && <p className="text-xs text-[var(--color-muted)]">The {cash.start}–{cash.end} window assumes compliance through {cash.assumedThrough}. Only seasons from {cash.assumedThrough+1} count toward the figures above.</p>}
          {team.lastCashSettlement && <p>Last distribution · {team.lastCashSettlement.end} · {formatMoney(team.lastCashSettlement.distribution)}</p>}
          {cash.end > 2030 && <p className="text-xs">Future seasons continue the four-year rule.</p>}
          {["offseason-fa","offseason-draft"].includes(state.phase) && cash.year !== 2030 && <p>June 1 releases · {team.juneHolds?.length ?? 0}/2 used. Review eligible contracts under Roster → Release. Charges stay until camp opens.</p>}
          {team.juneHolds?.map(h=><p key={h.playerId}>{state.players.find(p=>p.id===h.playerId)?.lastName} · {formatMoney(h.hit)} held until camp · {formatMoney(h.bonus)} then due · {formatMoney(h.deferred)} next year</p>)}
        </section>
      )}

      {team.book && team.book.rows.length > 0 && (
        <details className="rounded-lg border border-[var(--color-line-soft)] bg-[var(--color-surface-2)] px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">Salary and dead money journal · {team.book.rows.length} {team.book.rows.length === 1 ? "entry" : "entries"}</summary>
          <p className="my-2 text-xs text-[var(--color-muted)]">
            Salary paid before a departure stays here. Pending charges move to dead money when free agency opens.
            {team.book.rows.some(row => row.reason === "opening") && " Opening dead money represents earlier departures. Inherited guarantees are the remaining cost of roster turnover before takeover. Both are modeled at club level. Older saves may include carried balances."}
          </p>
          <div className="max-h-72 overflow-auto">
            <Table head={["Year", "Player", "Event", "Account", "Amount"]}>
              {team.book.rows.map((row,i) => {
                const player = state.players.find(p => p.id === row.playerId);
                const pending = row.account === "retirement" || row.account === "rollover";
                return (
                  <Row key={i}>
                    <Cell>{team.book!.year + Number(pending)}</Cell>
                    <Cell>{player ? player.firstName + " " + player.lastName : row.playerId === null ? "Opening balance" : "#" + row.playerId}</Cell>
                    <Cell className="capitalize">{row.reason}</Cell>
                    <Cell>{pending ? "Pending" : row.account === "paid" ? "Salary paid" : "Dead money"}</Cell>
                    <Cell className="tnum">${row.amount.toLocaleString("en-US")}</Cell>
                  </Row>
                );
              })}
            </Table>
          </div>
        </details>
      )}

      <KickoffRoom state={state} />
      {cap.space < 0 && (
        <Card
          title={`Over the cap by ${formatMoney(-cap.space)}`}
          subtitle={
            restructureTargets.length > 0 || voidTargets.length > 0
              ? <>{restructureTargets.length} deal{restructureTargets.length === 1 ? "" : "s"} can <Term k="restructure">convert base into bonus</Term>. {voidTargets.length} allow a conversion with void years.</>
              : "No multi-year deal has convertible base. Release someone on the roster."
          }
        >
          {(restructureTargets.length > 0 || voidTargets.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {restructureTargets.slice(0, 8).map((p) => {
                const preview = restructurePreview(state, teamId, p);
                return (
                  <ContractProposalButton
                    key={p.id}
                    kind="restructure"
                    playerId={p.id}
                    label={`${p.lastName} · save ${formatMoney(preview.savings)}`}
                  />
                );
              })}
              {voidTargets.slice(0, 8).map((p) => {
                const preview = addVoidYearsPreview(state, teamId, p);
                return (
                  <ContractProposalButton
                    key={`void-${p.id}`}
                    kind="void"
                    playerId={p.id}
                    label={`${p.lastName} · +${preview.add} void · save ${formatMoney(preview.savings)}`}
                  />
                );
              })}
            </div>
          )}
        </Card>
      )}

      <Card id="future" title="Six-Year Cap Outlook">
        <CapOutlook state={state} />
      </Card>
      <Card
        id="allocation"
        title="Cap Allocation by Position Group"
        subtitle={
          contracts.length > 0
            ? `Top five contracts account for ${formatMoney(top5)} — ${Math.round((top5 / cap.cap) * 100)}% of base cap`
            : undefined
        }
      >
        {contracts.length === 0 ? (
          <Empty
            title="No contracts to allocate"
            hint="Sign players in free agency or auto-fill the roster and their cap charges will break down here."
          />
        ) : (
          <div className="space-y-3">
            {byGroup.map((g) => (
              <div key={g.group} className="flex items-center gap-3">
                <div className="w-10 shrink-0 text-xs font-semibold text-[var(--color-muted)]">
                  {g.group}
                </div>
                <div className="flex-1 min-w-0">
                  <Bar value={g.total} max={maxGroup || 1} />
                </div>
                <div className="w-20 shrink-0 text-right text-xs tnum">{formatMoney(g.total)}</div>
                <div className="w-24 shrink-0 text-right text-xs tnum text-[var(--color-faint)]">
                  {cap.cap > 0 ? `${((g.total / cap.cap) * 100).toFixed(1)}%` : "0.0%"} · {g.count}
                </div>
              </div>
            ))}
            <div className="flex items-center gap-3 pt-2 border-t border-[var(--color-line-soft)]">
              <div className="w-10 shrink-0 text-xs font-semibold">Dead</div>
              <div className="flex-1 min-w-0">
                <Bar value={cap.dead} max={maxGroup || 1} tone="bad" />
              </div>
              <div className="w-20 shrink-0 text-right text-xs tnum">{formatMoney(cap.dead)}</div>
              <div className="w-24 shrink-0 text-right text-xs tnum text-[var(--color-faint)]">
                {cap.cap > 0 ? `${((cap.dead / cap.cap) * 100).toFixed(1)}%` : "0.0%"} · —
              </div>
            </div>
            {cap.paidOut > 0 && (
              <div className="flex items-center gap-3" title="Base salary already paid this season to players since traded or released">
                <div className="w-10 shrink-0 text-xs font-semibold">Paid</div>
                <div className="flex-1 min-w-0">
                  <Bar value={cap.paidOut} max={maxGroup || 1} />
                </div>
                <div className="w-20 shrink-0 text-right text-xs tnum">{formatMoney(cap.paidOut)}</div>
                <div className="w-24 shrink-0 text-right text-xs tnum text-[var(--color-faint)]">
                  {cap.cap > 0 ? `${((cap.paidOut / cap.cap) * 100).toFixed(1)}%` : "0.0%"} · —
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card
        id="contracts"
        title={`${team.city} ${team.name} contracts`}
        subtitle={expiringOnly ? `Showing ${rows.length} ${tagWindow ? "unsigned veterans" : "final-year deals"} out of ${contracts.length} contracts. Select ${filterLabel} again to clear the filter.` : `${contracts.length} contract${contracts.length === 1 ? "" : "s"}, sorted by cap hit. Review offers and counters. Check guaranteed salary and release costs before signing.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" pressed={expiringOnly} onClick={() => setExpiringOnly((v) => !v)}>
              {filterLabel} ({tagWindow ? unsigned.length : expiring.length}) · {tagWindow ? unsigned.filter(p => summary.starters.includes(p)).length : summary.expiring.length} starters
            </Button>
            {!expiringOnly && contracts.length > 25 && (
              <Button size="sm" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "Show top 25" : `Show all ${contracts.length}`}
              </Button>
            )}
          </div>
        }
        padded={false}
      >
        {expiringOnly && !rows.length ? (
          <Empty title={tagWindow ? "No unsigned veterans" : "No final-year contracts"} hint={`Turn off ${filterLabel} to see all deals.`} />
        ) : contracts.length === 0 ? (
          <Empty
            title="No players under contract"
            hint="Every cap figure on this page is zero until the roster has signed players."
          />
        ) : (
          <Table
            className="[&_td]:px-1 [&_th]:px-1"
            head={["Player", "Pos", "Age", "OVR", <Term key="hit" k="capHit">Cap Hit</Term>, "Base charged", <Term key="bonus" k="signingBonus">Bonus</Term>, "Yrs", <Term key="void" k="voidYears">Void</Term>, "Dead if Cut", "Room change if cut", ""]}
            cols={["key", "sm", "sm", "sm", "key", "lg", "lg", "sm", "lg", "lg", "sm", "key"]}
          >
            {rows.map((p) => {
              const deal = screenContract(state,p);
              const dead = releaseDead(state,deal);
              const later = departureBonus(state,deal).deferred;
              const savings = releaseRoom(state,p,deal);
              const lock = extensionLock(state, p);
              const eligible = isOfficeExtensionEligible(state, p);
              const testing = eligible && extensionResponse(state,teamId,p) === "market";
              const canExtend = eligible && !testing;
              const ext = canExtend ? officeExtensionTerms(state, teamId, p) : null;
              const ask = canExtend ? extensionAskingApy(state, teamId, p) : null;
              const extensionTitle = testing ? "He plans to test free agency. Check tag eligibility in the offseason." : lock ?? (ext && ask
                ? `Club offer ${ext.years}yr / ${formatMoney(ext.apy)} per year. Meet asking pays ${formatMoney(Math.max(ask, ext.apy))}.`
                : (p.contract?.yearsRemaining ?? 0) >= 6 ? "Already under contract for six seasons."
                : state.phase === "offseason-final"
                  ? "A tagged tender is extended on the Hub."
                  : "A tagged tender is extended on the July 15 desk in camp.");
              const holding = !!p.psychology?.holdout;
              const rest = restructurePreview(state, teamId, p);
              const voids = addVoidYearsPreview(state, teamId, p);
              return (
                <Row key={p.id}>
                  <Cell align="left" className="min-w-40 sm:min-w-48">
                    <PlayerIdentity player={p}>
                      <small className="sm:hidden">{p.pos} · {presentedOvr(p.pos, p.ovr)} OVR · {deal?.yearsRemaining ?? 0} yr</small>
                    </PlayerIdentity>
                    {lock && <small className="block text-[var(--color-muted)]">{lock}</small>}
                    {testing && <small className="block text-[var(--color-warning)]">Testing free agency</small>}
                    {holding && (
                      <div className="text-[11px] uppercase tracking-wider text-[var(--color-bad)]">Holding out · inactive</div>
                    )}
                  </Cell>
                  <Cell>
                    <PosBadge pos={p.pos} />
                  </Cell>
                  <Cell>{p.age}</Cell>
                  <Cell>
                    <OvrBadge ovr={presentedOvr(p.pos, p.ovr)} size="sm" />
                  </Cell>
                  <Cell className="font-medium">{formatMoney(screenCapHit(state, p))}</Cell>
                  <Cell className="text-[var(--color-muted)]">{formatMoney(chargedBase(deal))}</Cell>
                  <Cell className="text-[var(--color-muted)]">{formatMoney(screenCapHit(state,p) - chargedBase(deal))}</Cell>
                  <Cell>{deal?.yearsRemaining ?? 0}</Cell>
                  <Cell>{deal?.voidYears ?? 0}</Cell>
                  <Cell className="text-[var(--color-muted)]">{formatMoney(dead)}{deal?.partialGuarantee ? <small className="block text-[var(--color-muted)]">{formatMoney(deal.partialGuarantee)} partial base guarantee · {leagueYear(state) + deal.guaranteedYears}</small> : null}{later > 0 && <small className="block">+{formatMoney(later)} next year</small>}</Cell>
                  <Cell className={cx(savings > 0 ? "text-[var(--color-good)]" : savings < 0 && "text-[var(--color-bad)]")}>
                    {formatMoney(savings)}
                  </Cell>
                  <Cell>
                    <div className="grid grid-cols-1 sm:grid-cols-[max-content_max-content] gap-1 justify-end">
                      <ContractProposalButton
                        kind="offer"
                        playerId={p.id}
                        label="Offer"
                        disabled={!canExtend}
                        title={extensionTitle}
                      />
                      <ContractProposalButton
                        kind="meet-asking"
                        playerId={p.id}
                        label="Meet asking"
                        disabled={!canExtend}
                        title={extensionTitle}
                      />
                      <ContractProposalButton
                        kind="restructure"
                        playerId={p.id}
                        label="Restructure"
                        disabled={!rest.ok}
                        title={rest.ok ? `Save ${formatMoney(rest.savings)} in ${leagueYear(state)}` : rest.reason}
                      />
                      <ContractProposalButton
                        kind="void"
                        playerId={p.id}
                        label="Convert + void"
                        disabled={!voids.ok}
                        title={voids.ok ? `Convert salary and add ${voids.add} void year${voids.add === 1 ? "" : "s"} — save ${formatMoney(voids.savings)} in ${leagueYear(state)}` : voids.reason}
                      />
                    </div>
                  </Cell>
                </Row>
              );
            })}
          </Table>
        )}
      </Card>

      {contracts.length > 0 && !expiringOnly && !showAll && contracts.length > rows.length && (
        <p className="text-xs text-[var(--color-faint)] text-center">
          Showing the {rows.length} largest cap hits of {contracts.length}.{" "}
          <button className="underline cursor-pointer hover:text-[var(--color-text)]" onClick={() => setShowAll(true)}>
            Show all
          </button>
        </p>
      )}
    </TeamScreen>
  );
}
