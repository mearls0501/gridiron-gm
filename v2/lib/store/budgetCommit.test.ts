import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { enterDraft } from "../core/offseason";
import { normaliseBudget, staffBudget } from "../core/staff";
import { useGame } from "./game";
import { drainDraftNight } from "./draftNight";
import { loadGame, saveGame } from "./save";

const stores = new Map<string, Map<IDBValidKey, unknown>>([["saves", new Map()], ["meta", new Map()]]);
const originalDb = Object.getOwnPropertyDescriptor(globalThis,"indexedDB");
const originalFrame = Object.getOwnPropertyDescriptor(globalThis,"requestAnimationFrame");
function request(action:()=>unknown): IDBRequest {
  const r={} as IDBRequest;
  queueMicrotask(()=>{try {Object.assign(r,{result:action()});r.onsuccess?.call(r,new Event("success"));} catch(error) {Object.assign(r,{error});r.onerror?.call(r,new Event("error"));}});
  return r;
}
const db={close(){},transaction(name:string){const data=stores.get(name)!;return {objectStore(){return {
  get:(id:IDBValidKey)=>request(()=>structuredClone(data.get(id))),
  put:(value:{id?:string},key?:IDBValidKey)=>request(()=>{const id=key??value.id!;data.set(id,structuredClone(value));return id;}),
};}};}};
Object.defineProperty(globalThis,"indexedDB",{configurable:true,value:{open:()=>request(()=>db)}});
Object.defineProperty(globalThis,"requestAnimationFrame",{configurable:true,value:(fn:FrameRequestCallback)=>{queueMicrotask(()=>fn(0));return 1;}});

async function main() {
  try {
    const s=newGame({seed:42,userTeamId:4});enterDraft(s);
    const original=structuredClone(staffBudget(s.teams[4]));
    const expected=structuredClone(s);drainDraftNight(expected,"full");
    useGame.setState({state:s,busy:false,simming:false,rev:0,error:null});
    const run=useGame.getState().simDraft("full","fast");
    assert.equal(useGame.getState().simming,true);
    let called=false;
    assert.equal(useGame.getState().apply(state=>{called=true;state.teams[4].staff=normaliseBudget({development:85,scouting:5,training:5,scheme:5});}),false);
    assert.equal(called,false,"blocked edits never run the callback");
    assert.deepEqual(staffBudget(s.teams[4]),original);
    await run;
    assert.equal(useGame.getState().simming,false);
    assert.deepEqual(s.draft?.picks,expected.draft?.picks);
    assert.equal(s.rngState,expected.rngState,"a rejected budget commit cannot alter draft outcomes or RNG");
    assert.deepEqual(staffBudget(s.teams[4]),original);
    const target=normaliseBudget({development:85,scouting:5,training:5,scheme:5});
    assert.equal(useGame.getState().apply(state=>{state.teams[4].staff=target;return "Staff budget set";}),true);
    const live=useGame.getState().state!;
    assert.deepEqual(staffBudget(live.teams[4]),target);
    await saveGame(live);
    assert.deepEqual(staffBudget((await loadGame(live.id))!.teams[4]),target);
    assert.equal(live.rngState,expected.rngState);
    useGame.setState({state:null});
    assert.equal(useGame.getState().apply(()=>{throw Error("must not run without a save");}),false);
    console.log("BUDGET COMMIT PASSED: blocked callback acknowledged, draft picks/RNG unchanged, accepted edit persists after completion and reload");
  } finally {
    if(originalDb)Object.defineProperty(globalThis,"indexedDB",originalDb);else Reflect.deleteProperty(globalThis,"indexedDB");
    if(originalFrame)Object.defineProperty(globalThis,"requestAnimationFrame",originalFrame);else Reflect.deleteProperty(globalThis,"requestAnimationFrame");
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
