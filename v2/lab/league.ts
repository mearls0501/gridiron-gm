// Offline probes. Use the same new-game, prior-season and advance paths as the UI.
import assert from "node:assert/strict";
import {newGame} from "../lib/core/newGame";
import {preset,capCredit} from "../lib/core/difficulty";
import {simulatePriorSeason} from "../lib/core/priorSeason";
import {advance} from "../lib/core/season/engine";
import {advanceOffseason,isOffseason} from "../lib/core/offseason";
import {teamCap,capHit,isActiveRoster} from "../lib/core/select";
import {STARTERS,GameState} from "../lib/core/types";
import {presentedOvr} from "../lib/core/ratings";
import {validateAccounting} from "../lib/core/accounting";
import {rookieSlotApy} from "../lib/core/offseason/draft";
import {extensionResponse,isOfficeExtensionEligible} from "../lib/core/offseason/contracts";

const avg=(a:number[])=>a.reduce((x,y)=>x+y,0)/a.length;
function snapshot(s: GameState, year:number) {
  validateAccounting(s);
  const slots=new Set<string>();
  const teams=s.teams.map(t=>{
    const all=s.players.filter(p=>p.teamId===t.id&&!p.retired&&!p.prospect);
    const roster=all.filter(isActiveRoster);
    const c=teamCap(s,t.id,true);
    const tag=[s.seed,year,t.abbr].join("/");
    const cost=all.reduce((a,p)=>a+capHit(p.contract),0)+(t.juneHolds??[]).reduce((a,h)=>a+h.hit,0);
    assert.equal(c.space,c.cap+c.carryover+capCredit(s,t.id)-cost-c.dead-c.paidOut,tag);
    assert.ok(year!==1 || c.space>=0,tag);
    assert.ok(year!==1 || roster.length===53,tag);
    const rookies=roster.filter(p=>p.yearsPro===0);
    const starter=(p:typeof roster[number])=>t.depthChart[p.pos].slice(0,STARTERS[p.pos]).includes(p.id);
    const middle=rookies.filter(p=>p.draftedPick!>=33&&p.draftedPick!<=96);
    let eligible=0,fringe=0,accepted=0;
    for(const p of roster){
      assert.ok(p.contract&&p.contract.baseSalary.length===p.contract.yearsRemaining,tag+"/"+p.id);
      if(year!==1) continue;
      if(p.draftedPick){
        const key=p.draftClassSeason+"/"+p.draftedPick;
        assert.ok(!slots.has(key),tag+"/"+key);
        slots.add(key);
      }
      if(!isOfficeExtensionEligible(s,p)) continue;
      const user=s.userTeamId;
      try {
        s.userTeamId=t.id;
        const response=extensionResponse(s,t.id,p);
        s.userTeamId=(t.id+1)%32;
        assert.equal(extensionResponse(s,t.id,p),response,tag+"/"+p.id);
        eligible++;
        if(!starter(p)&&p.contract.yearsRemaining===1&&presentedOvr(p.pos,p.ovr)<60){
          fringe++;
          if(response==="accept") accepted++;
        }
      } finally {s.userTeamId=user;}
    }
    const charges: Record<string,number> = {};
    for (const row of t.book?.rows ?? []) if (row.account==="dead")
      charges[row.reason]=(charges[row.reason]??0)+row.amount;
    assert.equal(Object.values(charges).reduce((a,b)=>a+b,0),c.dead,tag);
    const rookieDeals=all.filter(p=>p.contract?.rookieOrigin && !p.contract.extensionWindow);
    const rookieHit=rookieDeals.reduce((sum,p)=>sum+capHit(p.contract),0);
    return {team:t.abbr,charges,cap:c.cap,bank:c.carryover,closing:0,rookieHit,
      rookieDeals:rookieDeals.length,marketPremium:s.veteranPremium??0,
      pickOne:rookieSlotApy(s,1),openingBids:0,faAdds:0,faCost:0,user:t.id===s.userTeamId,players:roster.length,space:c.space,
      dead:100*c.dead/c.cap,carry:100*c.carryover/c.cap,spending:100*c.committed/c.cap,
      age:avg(roster.map(p=>p.age)),veterans:avg(roster.filter(p=>p.yearsPro).map(p=>presentedOvr(p.pos,p.ovr))),
      rookies:rookies.length,starting:rookies.filter(starter).length,middle:middle.length,
      middleStarting:middle.filter(starter).length,early:rookies.filter(p=>(p.draftedPick??999)<=10).map(p=>p.pos),
      picks:middle.map(p=>[p.id,p.pos,p.draftedPick,starter(p)]),eligible,fringe,accepted,wins:0};
  });
  assert.equal(teams.length,32);
  return teams;
}
function run(seed:number,n:number){
  const s=newGame({seed,userTeamId:12,economyVersion:2,settings:{difficulty:preset(2),firingEnabled:false}});
  for(const _ of simulatePriorSeason(s)) { /* populate prior stats */ }
  const years=[];
  for(let y=1;y<=n;y++){
    const teams=snapshot(s,y), season=s.season, deals=[];
    const decisions: Array<{id:number,club:number,pos:string,age:number,grade:number,reason:string,
      volume:number,yards:number,starts:number,rank:number,room:number,price?:number,other?:number}>=[];
    const fringe=s.players.filter(p=>p.teamId!==null && p.teamId!==s.userTeamId && isActiveRoster(p)
      && p.contract?.yearsRemaining===1 && presentedOvr(p.pos,p.ovr)<60 && isOfficeExtensionEligible(s,p)
      && !s.teams[p.teamId].depthChart[p.pos].slice(0,STARTERS[p.pos]).includes(p.id))
      .map(p=>({p,club:p.teamId!,offers:0}));
    const watch=new Map(fringe.map(x=>[x.p.id,x]));
    let games=0;
    for(let step=0;;step++){
      assert.ok(step<65,seed+"/"+s.phase);
      const phase=s.phase;
      const available=phase==="offseason-fa" ? s.players.filter(p=>p.teamId===null&&!p.retired&&!p.prospect) : [];
      if(isOffseason(phase)) advanceOffseason(s,{onRenewal(p,reason,room,price){
        if(p.pos!=="QB"&&p.pos!=="WR")return;
        const club=p.teamId!, chart=s.teams[club].depthChart[p.pos];
        const prior=p.stats.find(l=>l.season===season);
        decisions.push({id:p.id,club,pos:p.pos,age:p.age,grade:p.ovr,reason,room,price,
          volume:(p.pos==="QB"?prior?.passAtt:prior?.targets)??0,
          yards:(p.pos==="QB"?prior?.passYds:prior?.recYds)??0,starts:prior?.gamesStarted??0,
          rank:chart.indexOf(p.id)+1,other:chart.find(id=>id!==p.id)});
      }}); else advance(s);
      if(phase==="offseason-tag"){
        for(const b of s.fa?.bids??[]){
          teams[b.teamId].openingBids++;
          const x=watch.get(b.playerId);
          if(x&&x.club!==b.teamId)x.offers++;
        }
      }
      if(phase==="offseason-fa")for(const p of available){
        if(p.teamId===null||!p.contract) continue;
        teams[p.teamId].faAdds++;
        teams[p.teamId].faCost+=capHit(p.contract);
      }
      if(phase==="offseason-recap")for(const t of s.teams){
        assert.equal(t.capCarryover,teams[t.id].closing,seed+"/"+season+"/"+t.abbr);
      }
      if(phase==="regular"&&s.phase!==phase){
        for(const t of s.teams){
          const c=teamCap(s,t.id,true);
          const amount=s.closingRoom!.amounts[t.id];
          assert.equal(amount,Math.max(0,c.space-capCredit(s,t.id)),seed+"/"+season+"/"+t.abbr);
          teams[t.id].closing=amount;
        }
        for(const g of s.games.filter(g=>g.season===season&&!g.playoffRound&&g.played)){
          const win=g.homeScore===g.awayScore?.5:Number(g.homeScore>g.awayScore);
          teams[g.homeId].wins+=win;
          teams[g.awayId].wins+=1-win;
          games++;
        }
      }
      if(isOffseason(phase)||phase!==s.phase)validateAccounting(s);
      if(isOffseason(phase)) for(const p of s.players){
        const c=p.contract;
        if(!c||p.teamId===null)continue;
        const tag=phase!=="offseason-final"&&s.phase==="offseason-final"&&s.tagExtensions?.some(t=>
          t.extended&&t.season===season&&t.playerId===p.id);
        const office=s.phase==="preseason"&&c.extensionWindow?.season===s.season;
        if(!tag&&!office)continue;
        // Both retainCpuStarters and isTagExtensionEligible require a single
        // remaining year at signing. A waiver or signing inside finalizeOffseason
        // can replace the contract that existed before this advance.
        const term=c.yearsRemaining-1;
        assert.ok(term>0&&term<=5,JSON.stringify({seed,id:p.id,phase,tag,office,c}));
        const apy=c.baseSalary.slice(-term).reduce((a,b)=>a+b,0)/term;
        assert.equal(apy,c.apy);
        const prior=p.stats.find(l=>l.season===season);
        const usage=prior && (p.pos==="QB" || p.pos==="WR") ? {
          volume:p.pos==="QB" ? prior.passAtt : prior.targets,
          yards:p.pos==="QB" ? prior.passYds : prior.recYds,
          starts:prior.gamesStarted,grade:presentedOvr(p.pos,p.ovr)
        } : null;
        deals.push({id:p.id,club:p.teamId,pos:p.pos,age:p.age,usage,term,pct:100*apy/teamCap(s,p.teamId).cap,phase:s.phase});
      }
      if(s.season>season&&s.phase==="preseason")break;
    }
    assert.equal(games,272,String(seed));
    const outside=fringe.map(({p,club,offers})=>({id:p.id,club,offers,team:p.teamId,
      starts:p.stats.find(l=>l.season===season)?.gamesStarted??0,retired:p.retired}));
    const next=s.players.filter(p=>p.teamId!==null && isActiveRoster(p) && (p.pos==="QB"||p.pos==="WR"))
      .map(p=>[p.id,p.teamId,p.contract?.apy??0,p.stats.find(l=>l.season===season)?.gamesStarted??0]);
    years.push({season,teams,deals,decisions,outside,next});
  }
  return {seed,years};
}
const [years,...seeds]=process.argv.slice(2).map(Number);
for(const seed of seeds) console.log(JSON.stringify(run(seed,years)));
