"use client";

import { BostonPortrait } from "@/components/Boston";

import { divisionName } from "@/lib/core/names";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ReactNode, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  ATTR_KEYS, ATTR_LABEL, AttrKey, GameState, Player, Position, SeasonStatLine,
} from "@/lib/core/types";
import {
  POSITION_WEIGHTS, ovrTier, presentedAttr, presentedAttrBand, presentedOvr, presentedPot, relevantAttrs,
} from "@/lib/core/ratings";
import { attrBand, knowsTrueRatings, veteranIntel, visibleOvr, visiblePot } from "@/lib/core/scouting";
import { boardGrade, consensusGrade, gradeContext, scoutedSchemeFit, verdictFor } from "@/lib/core/scouting-reports";
import { isFutureProspect } from "@/lib/core/futureClass";
import { draftYearLabel } from "@/lib/view/draftYear";
import { ledgerCountFor } from "@/lib/view/ledger";
import { prospectTesting } from "@/lib/view/scoutFog";
import { isRetiredPlayer, retiredLine, retiredSummary } from "@/lib/view/retiredPlayer";
import { capHit, deadMoney } from "@/lib/core/select";
import { formatMoney, fmtInt } from "@/lib/view/format";
import { careerTotals, cmpPct, fgPct, passerRating, ypc, ypr } from "@/lib/core/season/stats";
import { askingPrice } from "@/lib/core/offseason/contracts";
import {
  Bar, Button, Card, Cell, Empty, OvrBadge, Pill, PosBadge, Row, Stat, Table, TeamMark, cx,
} from "@/components/ui";

/**
 * Player card.
 *
 * The one hard rule here: a draft prospect's true ability is never rendered,
 * and neither is a free agent's or another club's veteran's. Those get scouted
 * bands. Own-roster players stay a number. Specialists print the roster scale
 * (`presentedOvr`), and their graded attributes move with it.
 */

/** Left-aligned header cell (Table right-aligns everything after column 0). */
function L(label: string) {
  return <span className="block text-left">{label}</span>;
}

type StatKind = "passing" | "rushing" | "receiving" | "defense" | "kicking" | "snaps";

function statKindFor(pos: Position): StatKind {
  switch (pos) {
    case "QB": return "passing";
    case "RB": return "rushing";
    case "WR":
    case "TE": return "receiving";
    case "EDGE":
    case "DT":
    case "LB":
    case "CB":
    case "S": return "defense";
    case "K":
    case "P": return "kicking";
    default: return "snaps";
  }
}

const STAT_HEAD: Record<StatKind, string[]> = {
  passing: ["Cmp/Att", "Pct", "Yds", "TD", "INT", "Sk", "Rtg", "Rush", "RuYds"],
  rushing: ["Att", "Yds", "YPC", "TD", "Fum", "Rec", "ReYds", "ReTD"],
  receiving: ["Tgt", "Rec", "Yds", "YPR", "TD", "Fum"],
  defense: ["Tkl", "Sacks", "INT", "PD", "FF"],
  kicking: ["FG", "Pct", "Long", "XP", "Punts", "Avg"],
  snaps: ["Snaps"],
};

function statCells(kind: StatKind, l: SeasonStatLine): ReactNode {
  switch (kind) {
    case "passing":
      return (
        <>
          <Cell>{l.passCmp}/{l.passAtt}</Cell>
          <Cell>{l.passAtt > 0 ? cmpPct(l).toFixed(1) : "—"}</Cell>
          <Cell className="font-semibold">{fmtInt(l.passYds)}</Cell>
          <Cell>{l.passTd}</Cell>
          <Cell>{l.passInt}</Cell>
          <Cell>{l.sacked}</Cell>
          <Cell>{l.passAtt > 0 ? passerRating(l).toFixed(1) : "—"}</Cell>
          <Cell>{l.rushAtt}</Cell>
          <Cell>{fmtInt(l.rushYds)}</Cell>
        </>
      );
    case "rushing":
      return (
        <>
          <Cell>{l.rushAtt}</Cell>
          <Cell className="font-semibold">{fmtInt(l.rushYds)}</Cell>
          <Cell>{l.rushAtt > 0 ? ypc(l).toFixed(1) : "—"}</Cell>
          <Cell>{l.rushTd}</Cell>
          <Cell>{l.fumbles}</Cell>
          <Cell>{l.rec}</Cell>
          <Cell>{fmtInt(l.recYds)}</Cell>
          <Cell>{l.recTd}</Cell>
        </>
      );
    case "receiving":
      return (
        <>
          <Cell>{l.targets}</Cell>
          <Cell>{l.rec}</Cell>
          <Cell className="font-semibold">{fmtInt(l.recYds)}</Cell>
          <Cell>{l.rec > 0 ? ypr(l).toFixed(1) : "—"}</Cell>
          <Cell>{l.recTd}</Cell>
          <Cell>{l.fumbles}</Cell>
        </>
      );
    case "defense":
      return (
        <>
          <Cell className="font-semibold">{l.tackles}</Cell>
          <Cell>{l.sacks.toFixed(1)}</Cell>
          <Cell>{l.ints}</Cell>
          <Cell>{l.passDef}</Cell>
          <Cell>{l.ff}</Cell>
        </>
      );
    case "kicking":
      return (
        <>
          <Cell className="font-semibold">{l.fgm}/{l.fga}</Cell>
          <Cell>{l.fga > 0 ? fgPct(l).toFixed(1) : "—"}</Cell>
          <Cell>{l.longFg > 0 ? l.longFg : "—"}</Cell>
          <Cell>{l.xpm}/{l.xpa}</Cell>
          <Cell>{l.punts}</Cell>
          <Cell>{l.punts > 0 ? (l.puntYds / l.punts).toFixed(1) : "—"}</Cell>
        </>
      );
    case "snaps":
      return <Cell className="font-semibold">{fmtInt(l.snaps)}</Cell>;
  }
}

function attrTone(v: number): "good" | "accent" | "warn" | "bad" {
  if (v >= 85) return "good";
  if (v >= 72) return "accent";
  if (v >= 58) return "warn";
  return "bad";
}

/**
 * One attribute line. For a prospect, `band` is the department's scouted RANGE
 * — centred on a stable wrong estimate, never on the truth. Rendering the true
 * number here was the leak that made every other scouting mechanic cosmetic:
 * true OVR is exactly recoverable from the attribute panel via position
 * weights, so the panel must never hold it for an undrafted man.
 */
function AttrRow({ k, v, band }: { k: AttrKey; v: number; band?: { low: number; high: number } }) {
  if (band) {
    // Prospect: the department's read in scout-speak. No numbers, no bars —
    // a bar at the estimate midpoint is a numeric leak with extra steps.
    const mid = (band.low + band.high) / 2;
    const verdict = verdictFor(mid);
    const uncertain = band.high - band.low > 6;
    return (
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-[var(--color-muted)] truncate">{ATTR_LABEL[k]}</span>
        <span
          className={cx(
            "text-xs font-medium",
            verdict === "elite"
              ? "text-[var(--color-good)]"
              : verdict === "limited"
                ? "text-[var(--color-warn)]"
                : ""
          )}
        >
          {verdict}
          {uncertain && <span className="text-[var(--color-faint)]">?</span>}
        </span>
      </div>
    );
  }
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-[var(--color-muted)] truncate">{ATTR_LABEL[k]}</span>
        <span className="text-xs font-semibold tnum">{v}</span>
      </div>
      <Bar value={v} tone={attrTone(v)} />
    </div>
  );
}

/** A prospect's grade in draft-room language — never a number. */
function prospectGrade(state: GameState, p: Player): string {
  const pool = state.players.filter(
    (q) => q.prospect && q.draftClassSeason === p.draftClassSeason && q.teamId === null && !q.retired
  );
  return boardGrade(state, p, gradeContext(state, pool)).label;
}

/** Public rank for a class that is not scoutable yet. */
function futureConsensus(state: GameState, p: Player): string {
  const pool = state.players.filter(
    (q) => q.prospect && q.draftClassSeason === p.draftClassSeason && !q.retired && !q.pipeline?.camp
  );
  return consensusGrade(state, p, gradeContext(state, pool)).label;
}

export default function PlayerPage() {
  const params = useParams<{ id: string }>();
  const state = useGame((s) => s.state);
  const rev = useGame((s) => s.rev);
  const [showAllAttrs, setShowAllAttrs] = useState(false);

  if (!state) return null;
  void rev; // re-render on every mutation; GameState is mutated in place

  const raw = params?.id;
  const id = Number(Array.isArray(raw) ? raw[0] : raw);
  const p = Number.isFinite(id) ? state.players.find((x) => x.id === id) : undefined;

  if (!p) {
    return (
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">Player</h1>
        <Card>
          <Empty
            title="No player with that id."
            hint="They may have retired out of the league, or the link came from a different franchise."
            action={
              <Link href="/roster" className="text-xs text-[var(--color-info)] hover:underline">
                Back to your roster
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  const team = p.teamId !== null ? state.teams[p.teamId] : null;
  const isUserPlayer = p.teamId === state.userTeamId;
  const ledgerRows = ledgerCountFor(state, p.id);
  const injured = p.injuryWeeks > 0;
  const weights = POSITION_WEIGHTS[p.pos];
  const key = relevantAttrs(p.pos)
    .slice()
    .sort((a, b) => (weights[b] ?? 0) - (weights[a] ?? 0));
  const keySet = new Set<AttrKey>(key);
  const rest = ATTR_KEYS.filter((k) => !keySet.has(k));

  const kind = statKindFor(p.pos);
  const seasons = p.stats.slice().sort((a, b) => a.season - b.season);
  const totals = careerTotals(p);
  const known = knowsTrueRatings(state, p);
  // A retired player is out of the league for good: no market, no scouting.
  const retired = isRetiredPlayer(p);
  const career = retiredSummary(p);
  const lastClub = career?.lastTeamId != null ? state.teams[career.lastTeamId] ?? null : null;
  const fog = !p.prospect && !known && !retired;
  const future = isFutureProspect(state, p);
  const testing = p.prospect && p.profile ? prospectTesting(state, p) : null;
  const scheme = p.prospect && !future ? scoutedSchemeFit(state, p) : null;
  const scouted = fog ? veteranIntel(state, p) : null;
  const unsignedFa = p.teamId === null && !p.prospect && !p.retired;
  const showNumber = typeof p.number === "number" && !unsignedFa && !retired;
  const shownOvr = presentedOvr(p.pos, p.ovr);
  const shownPot = presentedPot(p.pos, p.ovr, p.pot);
  const tier = known ? ovrTier(shownOvr) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">
            {showNumber ? `#${p.number} ` : ""}
            {p.firstName} {p.lastName}
          </h1>
          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            {p.prospect
              ? future
                ? `${draftYearLabel(p.draftClassSeason ?? state.season)} — not scoutable yet`
                : draftYearLabel(p.draftClassSeason ?? state.season)
              : retired
                ? retiredLine(state, p)
                : team
                  ? `${team.city} ${team.name}`
                  : "Unsigned free agent"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {ledgerRows > 0 && (
            <Link
              href={`/history?player=${p.id}#ledger`}
              className="text-xs text-[var(--color-info)] hover:underline"
              data-player-ledger-link
            >
              Decision ledger ({ledgerRows}) →
            </Link>
          )}
          {isUserPlayer && <Pill tone="accent">Your roster</Pill>}
        </div>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-4">
          {team?.abbr === "BOS" && !retired && !p.prospect ? (
            <BostonPortrait player={p} size={108} />
          ) : team ? (
            <TeamMark team={team} size={48} />
          ) : (
            <span className="inline-flex items-center justify-center w-12 h-12 rounded bg-[var(--color-surface-3)] text-[11px] font-semibold text-[var(--color-muted)]">
              {p.prospect ? "DRAFT" : retired ? "RET" : "FA"}
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <PosBadge pos={p.pos} />
              {showNumber && (
                <span className="text-lg font-semibold tnum tabular-nums">
                  #{p.number}
                </span>
              )}
              <span className="text-base font-semibold truncate">
                {p.firstName} {p.lastName}
              </span>
              {p.retired && <Pill tone="bad">Retired</Pill>}
              {injured && !retired && (
                <Pill tone="bad">
                  {p.injuryDesc ?? "Injured"} · {p.injuryWeeks}w
                </Pill>
              )}
            </div>
            <div className="text-xs text-[var(--color-muted)] mt-1 tnum">
              Age {p.age} · {p.yearsPro === 0 ? "Rookie" : `${p.yearsPro} year${p.yearsPro === 1 ? "" : "s"} pro`}
              {team ? ` · ${divisionName(team.division)}` : ""}
              {p.draftedRound !== null && p.draftedPick !== null
                ? ` · Rd ${p.draftedRound}, pick ${p.draftedPick}`
                : ""}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-3">
            {p.prospect ? (
              <>
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                    {future ? "Consensus" : "Scouted Grade"}
                  </div>
                  <div className="text-lg font-semibold">
                    {future ? futureConsensus(state, p) : prospectGrade(state, p)}
                  </div>
                </div>
                {scheme && (
                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                      Scheme fit
                    </div>
                    <div className="text-lg font-semibold">
                      {scheme.verdict}
                    </div>
                  </div>
                )}
              </>
            ) : retired && career ? (
              <>
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                    Seasons
                  </div>
                  <div className="text-lg font-semibold tnum">{career.seasons}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                    Games
                  </div>
                  <div className="text-lg font-semibold tnum">{career.games}</div>
                </div>
              </>
            ) : (
              <>
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                    {fog ? "Scouted" : "Overall"}
                  </div>
                  <div className="mt-1">
                    <OvrBadge ovr={fog ? visibleOvr(state, p) : shownOvr} />
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
                    Potential
                  </div>
                  <div className="mt-1">
                    <OvrBadge ovr={fog ? visiblePot(state, p) : shownPot} />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {future ? (
          <>
            <Stat label="Consensus" value={futureConsensus(state, p)} sub="Public board" />
            <Stat label="Scouting" value="Closed" sub="Opens the year of the draft" />
            <Stat label="Age" value={p.age} />
            <Stat
              label="Class"
              value={p.draftClassSeason == null ? "—" : draftYearLabel(p.draftClassSeason)}
              sub={p.profile?.college ?? "Campus"}
            />
          </>
        ) : p.prospect ? (
          <>
            <Stat label="Board Grade" value={prospectGrade(state, p)} sub="Your department's call" />
            <Stat
              label="Scheme fit"
              value={scheme?.verdict ?? "?"}
              sub={
                scheme?.verdict === "?"
                  ? "Bands still wide"
                  : scheme?.applies
                    ? (scheme.identity ?? "Your identity")
                    : "Not graded here"
              }
            />
            <Stat label="Scouting" value={`${Math.round(p.scouted)}%`} sub="Effort invested" />
            <Stat label="Age" value={p.age} />
            <Stat
              label="Class"
              value={p.draftClassSeason == null ? "—" : draftYearLabel(p.draftClassSeason)}
              sub={p.draftedRound !== null ? `Drafted Rd ${p.draftedRound}` : "Undrafted so far"}
            />
          </>
        ) : retired && career ? (
          <>
            <Stat label="Retired" value={career.retiredSeason ?? "—"} sub="After this season" />
            <Stat label="Last club" value={lastClub?.abbr ?? "—"} sub={lastClub ? `${lastClub.city} ${lastClub.name}` : undefined} />
            <Stat label="Seasons" value={career.seasons} sub="With a game played" />
            <Stat label="Games" value={career.games} sub={`${career.gamesStarted} started`} />
          </>
        ) : fog && scouted ? (
          <>
            <Stat label="Scouted OVR" value={visibleOvr(state, p)} sub="Your department's read" />
            <Stat label="Potential" value={visiblePot(state, p)} sub="Estimate — not the answer key" />
            <Stat label="Durability" value={p.durability} sub={injured ? "Currently hurt" : "Healthy"} tone={injured ? "bad" : undefined} />
            <Stat label="Peak Age" value={p.peakAge} sub={p.age < p.peakAge ? "Still rising" : "Past peak"} />
          </>
        ) : (
          <>
            <Stat label="Overall" value={shownOvr} sub={tier?.label} />
            <Stat label="Potential" value={shownPot} sub={shownPot > shownOvr ? `+${shownPot - shownOvr} to grow` : "At ceiling"} />
            <Stat label="Durability" value={p.durability} sub={injured ? "Currently hurt" : "Healthy"} tone={injured ? "bad" : undefined} />
            <Stat label="Peak Age" value={p.peakAge} sub={p.age < p.peakAge ? "Still rising" : "Past peak"} />
          </>
        )}
      </div>

      {retired && career ? (
        <Card title="Career">
          <p className="text-sm" data-retired-career>
            {p.firstName} {p.lastName} retired
            {career.retiredSeason !== null ? ` after the ${career.retiredSeason} season` : ""}
            {lastClub ? `, last with the ${lastClub.city} ${lastClub.name}` : ""}. He played{" "}
            {career.seasons} season{career.seasons === 1 ? "" : "s"} and {career.games} game
            {career.games === 1 ? "" : "s"} ({career.gamesStarted} started).
          </p>
          <p className="text-xs text-[var(--color-muted)] mt-2">
            Retired players cannot be signed, traded or scouted. His record stays in the book.
          </p>
        </Card>
      ) : (
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Contract" className="lg:col-span-1">
          {future ? (
            <div className="space-y-3">
              <p className="text-xs text-[var(--color-muted)]">
                This class is not the one you are scouting. School, size, campus testing, and the
                consensus board are public. Your department does not open a file until the year
                of the draft.
              </p>
              {(p.pipeline?.notes ?? []).length > 0 && (
                <ul className="text-xs text-[var(--color-text)] space-y-1">
                  {p.pipeline!.notes.map((note, i) => (
                    <li key={`${i}:${note}`}>{note}</li>
                  ))}
                </ul>
              )}
              <Link href="/draft" className="text-xs text-[var(--color-info)] hover:underline">
                Future classes
              </Link>
            </div>
          ) : p.prospect ? (
            <div className="space-y-3">
              <p className="text-xs text-[var(--color-muted)]">
                Draft prospects sign rookie deals the moment they are picked. Nothing is owed until
                then.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Class" value={p.draftClassSeason == null ? "—" : draftYearLabel(p.draftClassSeason)} />
                <Stat label="Scouting" value={`${Math.round(p.scouted)}%`} />
              </div>
              <Link href="/draft" className="text-xs text-[var(--color-info)] hover:underline">
                Go to the draft board
              </Link>
            </div>
          ) : p.teamId === null ? (
            <div className="space-y-3">
              <div className="text-sm">
                Free agent — asking{" "}
                <span className="font-semibold tnum">{formatMoney(askingPrice(state, p))}</span>/yr
              </div>
              <p className="text-xs text-[var(--color-muted)]">
                Offers below roughly 92% of that number get turned down.
              </p>
              <Link href="/free-agency" className="text-xs text-[var(--color-info)] hover:underline">
                Open free agency
              </Link>
            </div>
          ) : p.contract === null ? (
            <Empty
              title="No active contract."
              hint="This player is on the roster without a deal on the books — it will be written at the next rollover."
            />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Stat
                  label="Years Left"
                  value={p.contract.yearsRemaining}
                  sub={`of a ${p.contract.years}-year deal`}
                />
                <Stat label="Cap Hit" value={formatMoney(capHit(p.contract))} sub="This season" />
                <Stat
                  label="Base Salary"
                  value={formatMoney(p.contract.baseSalary[0] ?? 0)}
                  sub="This season"
                />
                <Stat
                  label="Signing Bonus"
                  value={formatMoney(p.contract.signingBonus)}
                  sub={
                    p.contract.bonusProrationYears > 0
                      ? `Prorated over ${p.contract.bonusProrationYears}y`
                      : "Fully accounted"
                  }
                />
              </div>
              <div className="rounded-lg border border-[var(--color-line-soft)] bg-[var(--color-surface-2)] px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-[var(--color-muted)]">Dead money if cut</span>
                  <span className="text-sm font-semibold tnum text-[var(--color-bad)]">
                    {formatMoney(deadMoney(p.contract))}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 mt-1">
                  <span className="text-xs text-[var(--color-muted)]">Cap saved by cutting</span>
                  <span
                    className={cx(
                      "text-sm font-semibold tnum",
                      capHit(p.contract) - deadMoney(p.contract) > 0
                        ? "text-[var(--color-good)]"
                        : "text-[var(--color-bad)]"
                    )}
                  >
                    {formatMoney(capHit(p.contract) - deadMoney(p.contract))}
                  </span>
                </div>
                {p.contract.guaranteedYears > 0 && (
                  <div className="text-xs text-[var(--color-faint)] mt-1.5">
                    {p.contract.guaranteedYears} guaranteed year
                    {p.contract.guaranteedYears === 1 ? "" : "s"} remaining.
                  </div>
                )}
              </div>
              {isUserPlayer && (
                <Link href="/finances" className="text-xs text-[var(--color-info)] hover:underline">
                  See the whole cap sheet
                </Link>
              )}
            </div>
          )}
        </Card>

        <Card
          title={`Key Attributes — ${p.pos}`}
          subtitle={
            future
              ? "Public sheet only. Traits open the year of the draft."
              : p.prospect || fog
                ? "Scouted ranges — your department's read, not the truth"
                : "Weighted heaviest for this position"
          }
          className="lg:col-span-2"
          actions={
            future ? undefined : (
              <Button size="sm" variant="ghost" onClick={() => setShowAllAttrs(!showAllAttrs)}>
                {showAllAttrs ? "Hide the rest" : `Show all ${ATTR_KEYS.length}`}
              </Button>
            )
          }
        >
          {p.prospect && p.profile && (
            <div className="mb-4 pb-3 border-b border-[var(--color-line-soft)] flex flex-wrap gap-x-6 gap-y-1 text-xs text-[var(--color-muted)]">
              <span>{p.profile.college}</span>
              <span>{p.profile.classYear.replace("RS_", "RS ")}</span>
              <span className="tnum">
                {Math.floor(p.profile.heightIn / 12)}&apos;{p.profile.heightIn % 12}&quot; · {p.profile.weightLb} lb
              </span>
              {testing?.eraLabel && (
                <span className="uppercase tracking-wider text-[11px] text-[var(--color-faint)]">
                  {testing.eraLabel}
                </span>
              )}
              {testing?.forty != null && (
                <span className="tnum">40yd {testing.forty}s</span>
              )}
              {testing?.vertical != null && (
                <span className="tnum">Vert {testing.vertical}&quot;</span>
              )}
              {testing?.bench != null && (
                <span className="tnum">Bench {testing.bench}</span>
              )}
            </div>
          )}
          {future ? (
            <p className="text-xs text-[var(--color-muted)]">
              School, size, and campus testing are public. Attribute ranges are a scouting
              product, and this class is not the one being scouted.
            </p>
          ) : key.length === 0 ? (
            <Empty title="No weighted attributes for this position." />
          ) : (
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
              {key.map((k) => {
                const band = p.prospect || fog ? attrBand(state, p, k) : undefined;
                return (
                  <AttrRow
                    key={k}
                    k={k}
                    v={p.prospect ? p.attrs[k] : presentedAttr(p.pos, k, p.attrs[k])}
                    band={band && !p.prospect ? presentedAttrBand(p.pos, k, band) : band}
                  />
                );
              })}
            </div>
          )}

          {showAllAttrs && !future && (
            <div className="mt-5 pt-4 border-t border-[var(--color-line-soft)]">
              <div className="text-[11px] uppercase tracking-wider text-[var(--color-faint)] mb-3">
                Everything Else
              </div>
              {rest.length === 0 ? (
                <Empty title="Every attribute matters at this position." />
              ) : (
                <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-3 lg:grid-cols-4">
                  {rest.map((k) => {
                    const raw = p.prospect || fog ? attrBand(state, p, k) : null;
                    const band = raw && !p.prospect ? presentedAttrBand(p.pos, k, raw) : raw;
                    return (
                      <div key={k} className="flex items-baseline justify-between gap-2">
                        <span className="text-xs text-[var(--color-faint)] truncate">
                          {ATTR_LABEL[k]}
                        </span>
                        <span className="text-xs tnum text-[var(--color-muted)]">
                          {band ? verdictFor((band.low + band.high) / 2) : presentedAttr(p.pos, k, p.attrs[k])}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
      )}

      <Card title="Career Statistics" subtitle={`${p.pos} splits`} padded={false}>
        {seasons.length === 0 ? (
          <Empty
            title="No games played yet."
            hint={
              p.prospect
                ? "Prospects have no professional record until they are drafted and play."
                : "Season lines appear the first time this player takes a snap."
            }
          />
        ) : (
          <Table head={["Season", L("Team"), "GP", "GS", ...STAT_HEAD[kind]]}>
            {seasons.map((l) => {
              const lt = l.teamId !== null ? state.teams[l.teamId] : null;
              return (
                <Row key={l.season} highlight={l.season === state.season}>
                  <Cell align="left">{l.season}</Cell>
                  <Cell align="left">
                    {lt ? (
                      <span className="flex items-center gap-2 min-w-0">
                        <TeamMark team={lt} size={20} />
                        <span className="truncate">{lt.abbr}</span>
                      </span>
                    ) : (
                      <span className="text-[var(--color-faint)]">—</span>
                    )}
                  </Cell>
                  <Cell>{l.games}</Cell>
                  <Cell>{l.gamesStarted}</Cell>
                  {statCells(kind, l)}
                </Row>
              );
            })}
            <Row>
              <Cell align="left" className="font-semibold">Career</Cell>
              <Cell align="left" className="text-[var(--color-faint)]">
                {seasons.length} season{seasons.length === 1 ? "" : "s"}
              </Cell>
              <Cell className="font-semibold">{totals.games}</Cell>
              <Cell className="font-semibold">{totals.gamesStarted}</Cell>
              {statCells(kind, totals)}
            </Row>
          </Table>
        )}
      </Card>

      <Card title="Awards & Honors" subtitle={`${p.careerAwards.length} recorded`}>
        {p.careerAwards.length === 0 ? (
          <Empty
            title="No awards yet."
            hint="League honors are handed out during the season review each offseason."
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {p.careerAwards.map((a, i) => (
              <span
                key={`${a}-${i}`}
                className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[var(--color-surface-2)] border border-[var(--color-line-soft)] text-xs"
              >
                {a}
              </span>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
