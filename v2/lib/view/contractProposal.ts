import { Contract, GameState, LEAGUE_MINIMUM, Player } from "../core/types";
import { defaultGuaranteedYears, makeContract } from "../core/generate";
import { Rng } from "../core/rng";
import { capHit, deadMoney, remainingBonusProration, teamCap } from "../core/select";
import { applyOfficeExtension, applyRestructure, applyTagExtension, applyVoidYears, extensionAskingApy, isOfficeExtensionEligible, isTagExtensionEligible, officeExtensionTerms, tagExtensionTerms } from "../core/offseason/contracts";
export type ContractProposalKind = "extension" | "tag-extension" | "restructure" | "void";

export function applyContractProposal(state: GameState, playerId: number, kind: ContractProposalKind, apy: number) {
  if (kind === "extension") return applyOfficeExtension(state, state.userTeamId, playerId, apy);
  if (kind === "restructure") return applyRestructure(state, state.userTeamId, playerId);
  if (kind === "void") return applyVoidYears(state, state.userTeamId, playerId);
  const rng = new Rng(state.rngState);
  const result = applyTagExtension(state, state.userTeamId, playerId, rng);
  state.rngState = rng.state;
  return result;
}

/** Constructor is deterministic and consumes no RNG; the writer uses this same makeContract. */
export function proposedContract(apy: number, years: number, season: number): Contract {
  return makeContract(new Rng(1), apy, years, season, defaultGuaranteedYears(apy, years));
}

export function contractTimeline(contract: Contract | null, season: number) {
  if (!contract) return [];
  const c = { ...contract, baseSalary: [...contract.baseSalary] };
  const rows = [];
  while (c.yearsRemaining > 0) {
    rows.push({ season: season++, base: c.baseSalary[0] ?? 0, cap: capHit(c), dead: deadMoney(c), guaranteed: c.guaranteedYears > 0 });
    c.yearsRemaining--; c.baseSalary = c.baseSalary.slice(1); c.guaranteedYears = Math.max(0, c.guaranteedYears - 1);
  }
  const acceleration = Math.round(remainingBonusProration(c));
  if (acceleration) rows.push({ season, base: 0, cap: acceleration, dead: acceleration, guaranteed: false });
  return rows;
}

export function contractProposal(state: GameState, p: Player, kind: ContractProposalKind, apy: number) {
  const cap = teamCap(state, state.userTeamId);
  const terms = kind === "tag-extension" ? tagExtensionTerms(state, state.userTeamId, p) : officeExtensionTerms(state, state.userTeamId, p);
  const asking = kind === "tag-extension" ? terms.apy : extensionAskingApy(state, state.userTeamId, p);
  let contract: Contract | null = null, reason: string | undefined;
  if (!p.contract || p.teamId !== state.userTeamId || p.retired || p.prospect) reason = "This player is not eligible on your roster.";
  else if (kind === "extension" || kind === "tag-extension") {
    if (!Number.isFinite(apy) || apy <= 0 || apy > Number.MAX_SAFE_INTEGER / 6) reason = "Enter a positive, finite APY.";
    else {
      contract = proposedContract(kind === "tag-extension" ? terms.apy : apy, terms.years, state.season);
      if (!(kind === "extension" ? isOfficeExtensionEligible(state, p) : isTagExtensionEligible(state, p))) reason = "This extension is not available in the current window.";
      else if (kind === "extension" && apy < asking) reason = "Below the current asking price; this offer would be refused.";
    }
  } else {
    const copy = structuredClone(state);
    const r = applyContractProposal(copy, p.id, kind, 0);
    if (!r.ok) reason = r.reason;
    else contract = copy.players.find((x) => x.id === p.id)!.contract;
  }
  const spaceAfter = cap.space + capHit(p.contract) - capHit(contract);
  if (!reason && contract && spaceAfter < 0 && (kind === "extension" || kind === "tag-extension")) reason = "Not enough cap space for this proposal.";
  return { contract, terms, asking, reason, ok: !!contract && !reason, spaceBefore: cap.space, spaceAfter,
    current: contractTimeline(p.contract, state.season), proposed: contractTimeline(contract, state.season) };
}

/** Same bid floors and outstanding-bid reserve as the existing FA writer. */
export function freeAgentFinancials(state: GameState, playerId: number, years: number, apy: number) {
  if (!Number.isInteger(years) || years < 1 || years > 6 || !Number.isFinite(apy) || apy <= 0 || apy > Number.MAX_SAFE_INTEGER / 6) return null;
  const contract = proposedContract(Math.max(LEAGUE_MINIMUM, Math.round(apy)), years, state.season);
  const bidding = state.phase === "offseason-fa" && !!state.fa && !state.fa.complete;
  const reserved = bidding ? state.fa!.bids.filter((b) => b.teamId === state.userTeamId && b.playerId !== playerId).reduce((n, b) => n + capHit(proposedContract(b.apy, b.years, state.season)), 0) : 0;
  return { contract, apy: Math.max(LEAGUE_MINIMUM, Math.round(apy)), reserved, roomIfAccepted: teamCap(state, state.userTeamId).space - reserved - capHit(contract), bidding };
}
