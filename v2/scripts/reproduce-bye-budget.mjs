import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
const base=process.argv[2],dir=process.argv[3];
const expected=JSON.parse(readFileSync(join(dir,"budget-expected.json"),"utf8"));
const browser=await chromium.launch({executablePath:process.env.PW_CHROMIUM}),page=await browser.newPage({viewport:{width:1440,height:1000}});
page.setDefaultTimeout(60000);const errors=[];page.on("pageerror",e=>errors.push(e.message));
async function saved(){return page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const q=indexedDB.open("gridiron-gm",1);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});const get=(n,k)=>new Promise((res,rej)=>{const q=db.transaction(n).objectStore(n).get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)});const id=await get("meta","lastSaveId"),s=id?await get("saves",id):null;db.close();return s;});}
async function until(fn){for(let i=0;i<1200;i++){const s=await saved();if(fn(s))return s;await page.waitForTimeout(100)}throw Error("Reproduction checkpoint not reached")}
async function load(file,name){await page.goto(base+"/saves",{waitUntil:"networkidle"});await page.locator('input[type="file"]').setInputFiles(join(dir,file));await until(s=>s?.name===name);await page.goto(base+"/",{waitUntil:"networkidle"})}
async function nav(label,path){await page.getByRole("link",{name:label,exact:true}).first().click();await page.waitForURL(base+path);}
try {
 await load("week1.json","Week 1 bye reproduction");assert.match(await page.locator("main").innerText(),/Advance Week 1 \(Bye\)/);await page.screenshot({path:join(dir,"week1-before.png"),fullPage:true});
 await load("draft-before.json","Delegated budget reproduction");const initial=await saved(),initialDevelopment=initial.teams[initial.userTeamId].staff.development;await nav("Draft","/draft");
 const sim=page.getByRole("button",{name:"Sim entire draft",exact:true});await sim.click();await page.waitForTimeout(150);assert.ok(await sim.isDisabled());
 await nav("Front Office","/front-office");const slider=page.getByRole("slider",{name:"Player Development",exact:true});await slider.fill("85");assert.equal(await slider.inputValue(),"85");
 const commit=page.getByRole("button",{name:"Commit budget",exact:true});assert.ok(await commit.isEnabled());await commit.click();
 assert.equal(await slider.inputValue(),String(initialDevelopment),"the apparently accepted commit immediately falls back to saved funding");assert.ok(await page.getByText("Committed",{exact:true}).isVisible());await page.screenshot({path:join(dir,"budget-rejected-but-committed-before.png"),fullPage:true});
 await nav("Draft","/draft");assert.ok(await page.getByRole("button",{name:"Sim entire draft",exact:true}).isDisabled());
 const end=await until(s=>s?.draft?.complete);assert.equal(end.teams[end.userTeamId].staff.development,initialDevelopment);writeFileSync(join(dir,"draft-finished-before.json"),JSON.stringify(end));
 await nav("Front Office","/front-office");await page.getByRole("slider",{name:"Player Development",exact:true}).fill("85");await page.getByRole("button",{name:"Commit budget",exact:true}).click();await until(s=>s?.teams[s.userTeamId].staff.development===expected.development);await page.reload({waitUntil:"networkidle"});assert.equal(await page.getByRole("slider",{name:"Player Development",exact:true}).inputValue(),String(expected.development));
 assert.deepEqual(errors,[]);writeFileSync(join(dir,"reproduction.json"),JSON.stringify({week1ByeReproduced:true,budget:{commitEnabledDuringDraft:true,uiSaidCommitted:true,persistedDuringDraft:initialDevelopment,persistedAfterDraft:expected.development,rawSliderRequest:85,normalizedBudget:expected,classification:"Commit silently rejected by the active-simulation guard; editor cleared its unsaved draft. No accepted persisted budget was overwritten in this reproduction."},pageErrors:errors},null,2));
 console.log("BOTH REPRODUCED on unchanged build: Week 1 bye; budget commit enabled, silently ignored and editor cleared while draft runs. Same commit works after draft and reload.");
}catch(e){await page.screenshot({path:join(dir,"reproduction-failure.png"),fullPage:true}).catch(()=>{});writeFileSync(join(dir,"reproduction-failure.txt"),await page.locator("body").innerText().catch(()=>""));throw e}finally{await browser.close()}
