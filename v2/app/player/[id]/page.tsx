"use client";

import { canFocus, eligibleFocus, MAX_FOCUS } from "@/lib/core/staff";
import { playedSnaps } from "@/lib/core/season/stats";
import { growthBonusLabel, focusGainLabel, focusGain, formatFocusGain } from "@/lib/view/focus";
import { labelCase } from "@/lib/view/labels";
import { TeamScreen } from "@/components/TeamScreen";

import { divisionName } from "@/lib/core/names";
import Link from "next/link";
import { screenCapHit, screenContract } from "@/lib/view/resignStep";
import { useParams } from "next/navigation";
import { ReactNode, useState } from "react";
import { useGame } from "@/lib/store/game";
import {
  ATTR_KEYS, ATTR_LABEL, AttrKey, GameState, Player, Position, SeasonStatLine,
} from "@/lib/core/types";
import {
  MAX_GENERATED_PEAK, POSITION_WEIGHTS, lastDevelopment, ovrTier, presentedAttr, presentedAttrBand, presentedOvr, projectedPotential, relevantAttrs,
} from "@/lib/core/ratings";
import { ProspectRank } from "@/components/ProspectRank";
import { personalBoard, attrBand, knowsTrueRatings, veteranIntel, visibleOvr, visiblePot } from "@/lib/core/scouting";
import { consensusGrade, gradeContext, scoutedSchemeFit, verdictFor } from "@/lib/core/scouting-reports";
import { isFutureProspect } from "@/lib/core/futureClass";
import { classYearLabel } from "@/lib/core/futureClass";
import { draftYearLabel, presentNewsText } from "@/lib/view/draftYear";
import { ledgerCountFor } from "@/lib/view/ledger";
import { prospectGrade, prospectTesting } from "@/lib/view/scoutFog";
import { isRetiredPlayer, retiredLine, retiredSummary } from "@/lib/view/retiredPlayer";
import { capHit, chargedBase, releaseDead, releaseRoom, departureBonus, remainingBonusProration } from "@/lib/core/select";
import { formatMoney, fmtInt } from "@/lib/view/format";
import { careerTotals, cmpPct, fgPct, passerRating, ypc, ypr } from "@/lib/core/season/stats";
import { askingPrice } from "@/lib/core/offseason/contracts";
import {
  Bar, Button, Card, Cell, Empty, Pill, Row, Stat, Table, TeamMark, cx,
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

type StatKind = "passing" | "rushing" | "receiving" | "defense" | "kicking" | "punting" | "snaps";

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
    case "K": return "kicking";
    case "P": return "punting";
    default: return "snaps";
  }
}

const STAT_HEAD: Record<StatKind, string[]> = {
  passing: ["Cmp/Att", "Pct", "Yds", "TD", "INT", "Sk", "Rtg", "Rush", "RuYds"],
  rushing: ["Att", "Yds", "YPC", "TD", "Fum", "Rec", "ReYds", "ReTD"],
  receiving: ["Tgt", "Rec", "Yds", "YPR", "TD", "Fum"],
  defense: ["Snaps", "Tkl", "Sacks", "INT", "PD", "FF"],
  kicking: ["FG", "Pct", "Long", "XP"],
  punting: ["Punts", "Avg", "Long", "Inside 20", "Inside 20 %"],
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
          <Cell>{fmtInt(l.snaps)}</Cell>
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
        </>
      );
    case "punting":
      return (
        <>
          <Cell>{l.punts}</Cell>
          <Cell>{l.punts > 0 ? (l.puntYds / l.punts).toFixed(1) : "—"}</Cell>
          <Cell>{l.puntLong || "—"}</Cell>
          <Cell>{l.puntsInside20}</Cell>
          <Cell>{l.punts > 0 ? (100 * l.puntsInside20 / l.punts).toFixed(1) : "—"}</Cell>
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
          {labelCase(verdict)}
          {uncertain && <span className="text-[var(--color-faint)]">?</span>}
        </span>
      </div>
    );
  }
  return (
    <div className="attribute-meter space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-[var(--color-muted)] truncate">{ATTR_LABEL[k]}</span>
        <span className="text-xs font-semibold tnum">{v}</span>
      </div>
      <Bar value={v} tone={attrTone(v)} />
    </div>
  );
}

/** Public rank for a class that is not scoutable yet. */
function futureConsensus(state: GameState, p: Player): string {
  const pool = state.players.filter(
    (q) => q.prospect && q.draftClassSeason === p.draftClassSeason && !q.retired && !q.pipeline?.camp
  );
  return consensusGrade(state, p, gradeContext(state, pool)).label;
}

function CoachingSplits({ state, player }: { state: GameState; player: Player }) {
  const played = playedSnaps(player, state.season);
  const [preview, setPreview] = useState<number | null>(null);
  const floor = Math.min(700, played);
  const snaps = Math.max(floor, preview ?? floor);
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-[var(--color-accent)]">Compare coaching splits</summary>
      {floor < 700 && (
        <div className="mt-3">
          <label className="block">
            Projected season snaps · <strong className="tnum">{snaps}</strong>
            <input type="range" className="block w-full" min={floor} max={700} value={snaps}
              aria-label="Projected season snaps" onChange={e => setPreview(Number(e.target.value))} />
          </label>
          <button type="button" className="underline underline-offset-4 disabled:no-underline"
            disabled={snaps === floor} onClick={() => setPreview(null)}>Reset to {played} played</button>
          <p className="mt-1 text-[var(--color-muted)]">Preview only. Your depth chart and coaching priorities stay the same.</p>
        </div>
      )}
      <dl aria-live="polite" className="mt-2 grid gap-1">
        {Array.from({ length: MAX_FOCUS }, (_, i) => (
          <div key={i} className="flex flex-wrap justify-between gap-2">
            <dt>{i === 0 ? "Only priority" : `Share with ${i} ${i === 1 ? "teammate" : "teammates"}`}</dt>
            <dd className="tnum">{formatFocusGain(focusGain(state, player, i + 1, snaps))} est.</dd>
          </div>
        ))}
      </dl>
    </details>
  );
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
  const ranked = p.prospect && !future ? personalBoard(state) : [];
  const testing = p.prospect && p.profile ? prospectTesting(state, p) : null;
  const scheme = p.prospect && !future ? scoutedSchemeFit(state, p) : null;
  const deal = screenContract(state, p);
  const previous = p.stats.find(line => line.season === state.season - 1)
    ?? (p.priorSeason?.season === state.season - 1 ? p.priorSeason : undefined);
  const scouted = fog ? veteranIntel(state, p) : null;
  const unsignedFa = p.teamId === null && !p.prospect && !p.retired;
  const showNumber = typeof p.number === "number" && !unsignedFa && !retired;
  const shownOvr = presentedOvr(p.pos, p.ovr);
  const shownPot = projectedPotential(p, state.history, state.developmentReview);
  const focus = team && isUserPlayer && known && canFocus(p) ? eligibleFocus(state, team) : null;
  const priority = focus?.includes(p.id);
  const swap = !priority && focus?.length === MAX_FOCUS;
  const last = known && isUserPlayer ? lastDevelopment(p, state.history, state.developmentReview) : undefined;
  const growthSeasons = p.peakAge - p.age - 1;
  const specialist = p.pos === "K" || p.pos === "P";
  const gradeLabel = specialist
    ? (team?.depthChart[p.pos][0] === p.id ? "Starting specialist" : "Specialist scale")
    : `Rating tier · ${ovrTier(shownOvr).label}`;

  const club = team ?? (retired ? lastClub : null);
  const affiliation = p.prospect
    ? draftYearLabel(p.draftClassSeason ?? state.season)
    : retired ? retiredLine(state, p)
    : team ? `${team.city} ${team.name}` : "Unsigned free agent";

  return (
    <TeamScreen
      team={club}
      player={p}
      eyebrow={<>{affiliation} · {p.pos}{showNumber && ` · #${p.number}`}</>}
      title={`${p.firstName} ${p.lastName}`}
      details={
        <div className="profile-meta">
          <span>Age {p.age}</span>
          {!p.prospect && !retired && <span>{p.yearsPro === 0 ? "Rookie" : `${p.yearsPro} year${p.yearsPro === 1 ? "" : "s"} pro`}</span>}
          {team && <span>{divisionName(team.division)}</span>}
          {!p.prospect && p.draftedRound === null && p.draftClassSeason != null && <span>{p.draftClassSeason + 1} · Undrafted</span>}
          {p.draftedRound !== null && p.draftedPick !== null && <span>{p.draftClassSeason != null ? (p.draftClassSeason + 1) + " · " : ""}Rd {p.draftedRound}, pick {p.draftedPick}</span>}
          {future && <span>Not scoutable yet</span>}
          {retired && <Pill tone="bad">Retired</Pill>}
          {p.status === "ir" && <Pill tone="warn">Injured reserve</Pill>}
          {p.status === "ps" && <Pill tone="info">Practice squad</Pill>}
          {p.status === "future" && <Pill tone="info">Reserve/future · joins at draft</Pill>}
          {injured && !retired && <Pill tone="bad">{labelCase(p.injuryDesc ?? "Injured")} · {p.injuryWeeks}w</Pill>}
        </div>
      }
      links={
        <>
          {isUserPlayer && <Link href="/roster">← Your roster</Link>}
          {isUserPlayer && !retired && !p.prospect && <Link href={`/depth-chart?player=${p.id}`}>Depth Chart →</Link>}
          {p.prospect && <Link href="/draft">Draft Board</Link>}
          {unsignedFa && <Link href="/free-agency">Free Agency</Link>}
          <a href="#career">Career stats</a>
          {ledgerRows > 0 && <Link href={`/history?player=${p.id}#ledger`} data-player-ledger-link>
            Decision ledger ({ledgerRows}) →
          </Link>}
        </>
      }
    >
      <div className="team-numbers">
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
              value={labelCase(scheme?.verdict ?? "?")}
              sub={
                scheme?.verdict === "?"
                  ? "Bands still wide"
                  : scheme?.applies
                    ? (scheme.identity ?? "Your identity")
                    : "Not graded here"
              }
            />
            <Stat label="Scouting" value={`${Math.round(p.scouted)}%`} sub="Effort invested" />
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
            {p.age + 1 >= MAX_GENERATED_PEAK
              ? <Stat label="Potential" value={visibleOvr(state, p)} sub="No projected gain" />
              : <Stat label="Potential" value={visiblePot(state, p)} sub="Scouting estimate" />}
            <Stat label="Availability" value={injured ? "Injured" : "Healthy"} sub={injured ? p.injuryDesc ?? "Injury report" : "No current injury"} tone={injured ? "bad" : undefined} />
            <Stat label="Last Season" value={previous ? `${previous.games} GP` : "—"} sub={previous ? `${previous.gamesStarted} starts` : "No prior season on file"} />
          </>
        ) : (
          <>
            <Stat label="Overall" value={shownOvr} sub={known ? gradeLabel : undefined} />
            <Stat label="Potential" value={shownPot} sub={shownPot > shownOvr ? `+${shownPot - shownOvr} before peak` : focus ? "Under 1 point" : "No projected gain"} />
            <Stat label="Durability" value={p.durability} sub={injured ? "Currently hurt" : "Healthy"} tone={injured ? "bad" : undefined} />
            <Stat label="Peak Age" value={p.peakAge} sub={growthSeasons > 0 ? (p.pot <= p.ovr ? "Already at potential" : `${growthSeasons} growth ${growthSeasons === 1 ? "season" : "seasons"} left`) : p.age < p.peakAge ? "At peak next offseason" : p.age === p.peakAge ? "At peak age" : "Past peak"} />
          </>
        )}
      </div>

      {last && (
        <div className="text-sm text-[var(--color-muted)]">
          Last offseason · {presentedOvr(p.pos, last.before)} → {presentedOvr(p.pos, last.after)} OVR
          {last.focus ? " · Coaching priority" : " · Standard coaching"}
          {last.regular && ` · ${last.regular.snaps} regular season snaps`}
          <p className="text-xs">Total change includes playing time and other development factors.</p>
        </div>
      )}

      {team && focus && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-line-soft)] p-3 text-sm">
          <div>
            <strong>{priority ? `Development priority · ${growthBonusLabel(team, focus.length)} growth rate`
              : swap ? `Swap for a priority · ${growthBonusLabel(team, MAX_FOCUS)} growth rate`
              : `Add to focus for ${growthBonusLabel(team, focus.length + 1)} growth rate`}</strong>
            <p className="mt-1 text-sm">Estimated extra growth next offseason · <strong>{focusGainLabel(state, p, priority || swap ? focus.length : focus.length + 1)}</strong></p>
            {swap && <p className="text-xs">All coaching slots filled. Remove one priority before adding this player.</p>}
            <p className="text-xs text-[var(--color-muted)]">Potential shows the baseline without focus. Actual gains depend on playing time and coaching.</p>
            <p className="text-xs text-[var(--color-muted)]">Based on {playedSnaps(p, state.season)} snaps played. The playing time bonus tops out at 700.</p>
            <CoachingSplits state={state} player={p} key={`${p.id}-${state.season}`} />
          </div>
          <Link href="/front-office#development" className="underline underline-offset-4">Manage focus →</Link>
        </div>
      )}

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
        <Card title={p.prospect && !future ? "My board" : "Contract"} className="profile-contract lg:col-span-1">
          {future ? (
            <div className="space-y-3">
              <p className="text-xs text-[var(--color-muted)]">
                This class is not the one you are scouting. School, listed size, projected draft-year standing, and the
                consensus board are public. Your department does not open a file until the year
                of the draft.
              </p>
              {(p.pipeline?.notes ?? []).length > 0 && (
                <ul className="text-xs text-[var(--color-text)] space-y-1">
                  {p.pipeline!.notes.map((note, i) => (
                    <li key={`${i}:${note}`}>{presentNewsText(note)}</li>
                  ))}
                </ul>
              )}
              <Link href="/draft" className="text-xs text-[var(--color-info)] hover:underline">
                Future classes
              </Link>
            </div>
          ) : p.prospect ? (
            <div className="space-y-3">
              <ProspectRank player={p} rank={ranked.indexOf(p.id) + 1 || undefined} count={ranked.length} />
              <p className="text-xs text-[var(--color-muted)]">
                Draft prospects sign rookie deals the moment they are picked. Nothing is owed until
                then.
              </p>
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
          ) : deal === null ? (
            <Empty
              title={p.contract ? "Contract expires at rollover" : "No active contract."}
              hint={p.contract ? "No playing years or base salary remain next year." : "No deal is on the books."}
            />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Stat
                  label={state.phase === "offseason-tag" ? "Years after rollover" : "Years left"}
                  value={deal.yearsRemaining}
                  sub={`Original term · ${deal.years} yr`}
                />
                <Stat label="Cap Hit" value={formatMoney(screenCapHit(state,p))} sub={state.phase === "offseason-tag" ? "Coming year" : "This season"} />
                <Stat
                  label="Base charged"
                  value={formatMoney(chargedBase(deal))}
                  sub={state.phase === "offseason-tag" ? "Coming year" : "This season"}
                />
                <Stat
                  label="Bonus remaining"
                  value={formatMoney(remainingBonusProration(deal))}
                  sub={
                    deal.conversions?.length ? `${deal.conversions.length} separate conversion schedule${deal.conversions.length === 1 ? "" : "s"}` : deal.bonusProrationYears > 0
                      ? `Original proration · ${deal.bonusProrationYears}y`
                      : "Fully accounted"
                  }
                />
              </div>
              <div className="rounded-lg border border-[var(--color-line-soft)] bg-[var(--color-surface-2)] px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs text-[var(--color-muted)]">Dead money if cut</span>
                  <span className="text-sm font-semibold tnum text-[var(--color-bad)]">
                    {formatMoney(releaseDead(state,deal))}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 mt-1">
                  <span className="text-xs text-[var(--color-muted)]">Cap saved by cutting{state.phase === "offseason-tag" ? " · after rollover" : ""}</span>
                  <span
                    className={cx(
                      "text-sm font-semibold tnum",
                      releaseRoom(state,p,deal) > 0
                        ? "text-[var(--color-good)]"
                        : "text-[var(--color-bad)]"
                    )}
                  >
                    {formatMoney(releaseRoom(state,p,deal))}
                  </span>
                </div>
                <div className="text-xs text-[var(--color-muted)] mt-1.5">
                  Base salary guaranteed for {deal.guaranteedYears} of {deal.yearsRemaining} full remaining {deal.yearsRemaining === 1 ? "season" : "seasons"}.
                  {deal.partialGuarantee ? <> An additional {formatMoney(deal.partialGuarantee)} of the
                    {" "}{state.season + (state.phase === "offseason-tag" ? 1 : 0) + deal.guaranteedYears} base salary is guaranteed and counts toward release costs.</> : null}
                  {!deal.partialGuarantee && deal.guaranteedYears > 0 && <> Guaranteed base ends in {state.season + (state.phase === "offseason-tag" ? 1 : 0) + deal.guaranteedYears - 1}.</>}
                  {" "}{departureBonus(state,deal).deferred > 0
                    ? `A release also leaves ${formatMoney(departureBonus(state,deal).deferred)} of dead money next year.`
                    : "Remaining bonus proration also counts as dead money."}
                </div>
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
                ? "Scouting estimates · ? indicates greater uncertainty"
                : "Listed in order of weight in the overall grade"
          }
          className="profile-attributes max-lg:order-first lg:col-span-2"
          actions={
            future ? undefined : (
              <Button size="sm" variant="ghost" onClick={() => setShowAllAttrs(!showAllAttrs)}>
                {showAllAttrs ? "Hide the rest" : `Show all ${ATTR_KEYS.length}`}
              </Button>
            )
          }
        >
          {known && !retired && (
            <details className="mb-4 text-xs text-[var(--color-muted)]">
              <summary className="cursor-pointer font-medium">How overall is calculated</summary>
              <p className="mt-2">Overall is a weighted average rounded to the nearest point. Individual attributes affect play even when the overall grade stays the same.</p>
              {state.seasonSkills?.season === state.season && state.seasonSkills.adjustments[p.pos] && (
                <p className="mt-2">
                  At kickoff each season, the game compares the league’s starters at this position with a fixed
                  benchmark from the original rosters. Every team uses the same comparison all season. The adjustment tapers near the ends of the rating scale.
                  It affects game results without changing the grades shown here.
                  {" "}Skills compared include {ATTR_KEYS.filter(k => state.seasonSkills?.adjustments[p.pos]?.[k] != null)
                    .map(k => ATTR_LABEL[k]).join(", ")}.
                </p>
              )}
              {(p.pos === "K" || p.pos === "P") && (
                <p className="mt-2">Specialists use a lower roster scale. Compare these grades with other {p.pos === "K" ? "kickers" : "punters"}. Only the weighted attributes use this scale. Other attributes keep their original grades.</p>
              )}
              {p.pos === "P" && (
                <p className="mt-2">Power affects punt distance. Accuracy helps keep punts near the goal line out of the end zone.</p>
              )}
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {key.map(k => <li key={k}>{ATTR_LABEL[k]} <strong className="tnum">{Math.round(weights[k]! * 100)}%</strong></li>)}
              </ul>
            </details>
          )}
          {p.prospect && p.profile && (
            <div className="mb-4 pb-3 border-b border-[var(--color-line-soft)] flex flex-wrap gap-x-6 gap-y-1 text-xs text-[var(--color-muted)]">
              <span>{p.profile.college}</span>
              <span>{classYearLabel(p.profile.classYear)}</span>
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
                <span className="tnum">Bench {testing.bench} reps</span>
              )}
            </div>
          )}
          {future ? (
            <p className="text-xs text-[var(--color-muted)]">
              School and listed size are public. Testing starts in his draft offseason. Attribute ranges are a scouting
              product, and this class is not the one being scouted.
            </p>
          ) : key.length === 0 ? (
            <Empty title="No weighted attributes for this position." />
          ) : (
            <div className="grid gap-x-7 gap-y-3 sm:grid-cols-2">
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
                          {band ? labelCase(verdictFor((band.low + band.high) / 2)) : presentedAttr(p.pos, k, p.attrs[k])}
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

      <div className="team-anchor" id="career">
        <Card title="Career Statistics" subtitle={`${p.pos} splits`} padded={false}>
          {p.priorSeason && (
            <div data-prior-usage>
              <p className="px-4 py-3 text-sm">Before takeover · Simulated prior season. Excluded from franchise totals.
                {p.yearsPro > 1 && " Earlier seasons were not recorded."}
                {!!p.priorSeason.injuryAbsences && ` Missed ${p.priorSeason.injuryAbsences} ${p.priorSeason.injuryAbsences === 1 ? "game" : "games"} through injury.`}</p>
              <Table head={["Season", L("Team"), "GP", "GS", ...STAT_HEAD[kind]]}>
                <Row>
                  <Cell align="left">{p.priorSeason.season}</Cell>
                  <Cell align="left">{p.priorSeason.teamId === null ? "—" : state.teams[p.priorSeason.teamId]?.abbr}</Cell>
                  <Cell>{p.priorSeason.games}</Cell>
                  <Cell>{p.priorSeason.gamesStarted}</Cell>
                  {statCells(kind, p.priorSeason)}
                </Row>
              </Table>
            </div>
          )}
          {seasons.length === 0 ? (
            <Empty
              title={p.priorSeason ? "No games since takeover." : "No games played yet."}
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
                <Cell align="left" className="font-semibold">{p.priorSeason ? "Since takeover" : "Career"}</Cell>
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

      </div>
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
    </TeamScreen>
  );
}
