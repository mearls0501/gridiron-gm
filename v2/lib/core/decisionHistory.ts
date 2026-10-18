import { CoachPerson, Contract, Game, GameState, Player } from "./types";
import { capHit, formatMoney, teamCap } from "./select";
import { isHoldoutInactive } from "./psychology";
export const DECISION_HISTORY_LIMIT = 600;
export const OUTCOME_HISTORY_LIMIT = 10;
const json = (value: unknown) => JSON.stringify(value ?? null);
const name = (p: Player) => `${p.firstName} ${p.lastName}`;
function contractText(c: Contract | null): string {
  if (!c) return "No contract";
  return `${c.yearsRemaining} years remaining · ${formatMoney(capHit(c))} current cap · ${formatMoney(c.signingBonus)} signing bonus · ${c.guaranteedYears} guaranteed years · remaining base ${c.baseSalary.map(formatMoney).join(" / ")}${c.voidYears ? ` · ${c.voidYears} void years` : ""}`;
}
/** Ephemeral primitive snapshot around a user action; no RNG or save mutation. */
export function decisionSnapshot(state: GameState) {
  const teamId = state.userTeamId, team = state.teams[teamId];
  return { teamId, season: state.season, phase: state.phase, week: state.week, cap: teamCap(state, teamId).space,
    players: state.players.filter((p) => p.teamId === teamId && !p.retired && !p.prospect).map((p) => ({ id: p.id, name: name(p), status: p.status ?? "active", contract: json(p.contract), terms: contractText(p.contract) })),
    picks: (state.pickOwners ?? []).filter((p) => p.teamId === teamId).map((p) => json(p)).sort(),
    budget: json(team.staff), focus: json(team.devFocus), depth: json(team.depthChart), coaches: json(team.coaches), identity: json([team.offScheme, team.defScheme]), bids: json(state.fa?.bids.filter((b) => b.teamId === teamId)),
  };
}
export function recordUserDecision(state: GameState, before: ReturnType<typeof decisionSnapshot>, message: string | void): void {
  if (state.userTeamId !== before.teamId || state.season !== before.season) return;
  const after = decisionSnapshot(state);
  const changes: NonNullable<GameState["decisionHistory"]>[number]["changes"] = [];
  const prior = new Map(before.players.map((p) => [p.id, p])), now = new Map(after.players.map((p) => [p.id, p]));
  for (const p of before.players) {
    const next = now.get(p.id);
    if (!next) changes.push({ playerId: p.id, label: p.name, before: `${p.status} roster · ${p.terms}`, after: "Left this club's roster" });
    else {
      if (p.contract !== next.contract) changes.push({ playerId: p.id, label: `${p.name} contract`, before: p.terms, after: next.terms });
      if (p.status !== next.status) changes.push({ playerId: p.id, label: `${p.name} roster status`, before: p.status, after: next.status });
    }
  }
  for (const p of after.players) if (!prior.has(p.id)) changes.push({ playerId: p.id, label: p.name, before: "Outside this club's roster", after: `${p.status} roster · ${p.terms}` });
  const rosterChanged = changes.length > 0;
  for (const key of ["budget", "focus", "depth", "coaches", "identity", "bids"] as const) {
    if (before[key] === after[key] || (key === "depth" && rosterChanged)) continue;
    const labels = { budget: "Staff budget", focus: "Development priorities", depth: "Depth order", coaches: "Coaching staff", identity: "Scheme identity", bids: "Free-agent bids" };
    const describe = (raw: string) => {
      const value = JSON.parse(raw);
      if (!value) return "None";
      if (key === "coaches") return Object.entries(value).map(([role, c]) => `${role}: ${(c as CoachPerson).name} · ${(c as CoachPerson).yearsRemaining} years · ${formatMoney((c as CoachPerson).salary)}/year cash · ${(c as CoachPerson).scheme}`).join(" · ");
      if (key === "focus") return (value as number[]).map((id) => state.players.find((p) => p.id === id)).filter(Boolean).map((p) => name(p!)).join(", ") || "None";
      if (key === "identity") return (value as (string | null)[]).map((v) => v ?? "Unspecified").join(" / ");
      if (key === "bids") return (value as { playerId: number; years: number; apy: number }[]).map((b) => `${state.players.find((p) => p.id === b.playerId)?.lastName ?? b.playerId}: ${b.years} years · ${formatMoney(b.apy)}/year`).join("; ") || "None";
      return Object.entries(value).map(([k, v]) => `${k} ${v}`).join(" · ");
    };
    if (key === "depth") {
      const old = JSON.parse(before.depth), next = JSON.parse(after.depth);
      for (const pos of Object.keys(next)) if (json(old?.[pos]) !== json(next[pos])) {
        const describeOrder = (ids: number[]) => (ids ?? []).map((id) => state.players.find((p) => p.id === id)?.lastName ?? String(id)).join(" → ");
        changes.push({ label: `${pos} depth order`, before: describeOrder(old?.[pos]), after: describeOrder(next[pos]) });
      }
    } else changes.push({ label: labels[key], before: describe(before[key]), after: describe(after[key]) });
  }
  const describePick = (raw: string) => { const p = JSON.parse(raw); return `${p.season} R${p.round} (${state.teams[p.originalTeamId]?.abbr ?? p.originalTeamId})${p.pick ? ` #${p.pick}` : ""}`; };
  for (const pick of before.picks) if (!after.picks.includes(pick)) changes.push({ label: "Draft capital", before: describePick(pick), after: "Sent" });
  for (const pick of after.picks) if (!before.picks.includes(pick)) changes.push({ label: "Draft capital", before: "Not held", after: describePick(pick) });
  if (!changes.length) return;
  const playerIds = new Set(changes.flatMap((c) => c.playerId === undefined ? [] : [c.playerId]));
  if (before.focus !== after.focus) for (const id of [...(JSON.parse(before.focus) ?? []), ...(JSON.parse(after.focus) ?? [])]) playerIds.add(id);
  if (before.bids !== after.bids) for (const b of [...(JSON.parse(before.bids) ?? []), ...(JSON.parse(after.bids) ?? [])]) playerIds.add(b.playerId);
  if (before.depth !== after.depth && !rosterChanged) {
    const old = JSON.parse(before.depth), next = JSON.parse(after.depth);
    for (const pos of Object.keys(next)) if (json(old?.[pos]) !== json(next[pos])) for (const id of [...(old?.[pos] ?? []), ...next[pos]]) playerIds.add(id);
  }
  const history = state.decisionHistory ??= [];
  history.push({ id: (history.at(-1)?.id ?? 0) + 1, season: before.season, teamId: before.teamId, week: before.week, phase: before.phase, summary: message || "Front-office decision", playerIds: [...playerIds], capBefore: before.cap, capAfter: after.cap, changes });
  state.decisionHistory = history.slice(-DECISION_HISTORY_LIMIT);
}
/** Observe actual kickoffs once. Byes and league games after elimination add nothing. */
export function observeUserAvailability(state: GameState, games: readonly Game[]): void {
  const ids = games.filter((g) => !g.played && g.season === state.season && (g.homeId === state.userTeamId || g.awayId === state.userTeamId)).map((g) => g.id);
  if (!ids.length) return;
  const history = state.availabilityHistory ??= [];
  let row = history.find((r) => r.season === state.season && r.teamId === state.userTeamId);
  if (!row) { row = { season: state.season, teamId: state.userTeamId, gameIds: [], players: [] }; history.push(row); }
  const fresh = ids.filter((id) => !row!.gameIds.includes(id));
  if (!fresh.length) return;
  row.gameIds.push(...fresh);
  for (const p of state.players) {
    if (p.teamId !== state.userTeamId || p.prospect || p.retired || p.status === "ps") continue;
    let count = row.players.find((r) => r.playerId === p.id);
    if (!count) { count = { playerId: p.id, observedGames: 0, injuryGames: 0, irGames: 0, holdoutGames: 0 }; row.players.push(count); }
    count.observedGames += fresh.length;
    if (p.injuryWeeks > 0) count.injuryGames += fresh.length;
    if (p.status === "ir") count.irGames += fresh.length;
    if (isHoldoutInactive(state, p)) count.holdoutGames += fresh.length;
  }
  state.availabilityHistory = history.slice(-OUTCOME_HISTORY_LIMIT);
}
