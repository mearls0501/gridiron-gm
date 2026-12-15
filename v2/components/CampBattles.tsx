"use client";

import Link from "next/link";
import { useState } from "react";
import { depthList } from "@/lib/core/generate";
import { preseasonFor } from "@/lib/core/preseason";
import { presentedOvr } from "@/lib/core/ratings";
import { capSavingsFromCut, isActiveRoster } from "@/lib/core/select";
import { GameState, POSITION_MIN, POSITIONS, Position, STARTERS } from "@/lib/core/types";
import { formatMoney } from "@/lib/view/format";
import { campLineText } from "@/lib/view/preseasonView";
import { screenCapHit } from "@/lib/view/resignStep";
import { PlayerIdentity } from "./TeamScreen";
import { Button } from "./ui";

export function CampBattles({state}: {state: GameState}) {
  const [pos, setPos] = useState<Position>("QB");
  const ps = preseasonFor(state);
  const team = state.teams[state.userTeamId];
  const players = depthList(state, team, pos).filter(isActiveRoster);
  const healthy = players.filter(p => !p.injuryWeeks && !p.status);
  const needed = POSITION_MIN[pos] - players.length;
  const starters = STARTERS[pos];
  return <section id="battles" className="season-plan scroll-mt-36">
    <div className="plan-head"><div><h2>Position battles · {ps?.week ?? 0} {ps?.week === 1 ? "game" : "games"} played</h2>
      <p>{players.length} {pos} on roster · {healthy.length} available · {starters} starting · {needed > 0 ? `Need ${needed} more to meet the minimum` : "Minimum covered"}</p>
    </div><Link href="/free-agency">Tryouts & signings →</Link></div>
    <div className="flex flex-wrap gap-1 py-3" role="group" aria-label="Compare position">
      {POSITIONS.map(p => <Button key={p} size="sm" pressed={p===pos} onClick={() => setPos(p)}>{p}</Button>)}
    </div>
    <p>Listed in depth order. Preseason totals reflect playing time. A player with no snaps hasn’t been tested.</p>
    {players.map((p,i) => {
      const line = ps?.camp[p.id];
      const available = healthy.indexOf(p);
      return <div key={p.id} className="grid gap-2 md:grid-cols-[2fr_1fr_2fr_1fr] items-center border-t border-[var(--color-line)] py-3 text-sm">
        <PlayerIdentity player={p}><small>{pos}{i+1} · {presentedOvr(p.pos,p.ovr)} OVR · Age {p.age}</small></PlayerIdentity>
        <strong>{p.injuryWeeks ? `Out · ${p.injuryWeeks} wk` : p.status || (available < starters ? "Starter" : "Reserve")}</strong>
        <div>{line?.snaps ? <>{line.snaps} snaps{campLineText(line) !== "—" && ` · ${campLineText(line)}`}</> : "No snaps yet"}</div>
        <div>{formatMoney(screenCapHit(state,p))} cap<small className="block">{formatMoney(capSavingsFromCut(p.contract))} saved if cut</small></div>
      </div>;
    })}
    <div className="flex flex-wrap gap-4 text-link text-sm">
      {!!players.length && <Link href={`/depth-chart?player=${players[0].id}`}>Set {pos} order →</Link>}
      <Link href="/#preseason">Set playing time & review games →</Link>
      <a href="#active">Manage contracts and cuts ↓</a>
    </div>
  </section>;
}
