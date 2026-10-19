/** Built-server flow; controlled Cleveland copies, isolated browser storage. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
const base=process.argv[2]??"http://127.0.0.1:3018",dir=mkdtempSync(join(tmpdir(),"gm-attention-fixtures-")),out=process.env.ARTIFACT_DIR??dir;
mkdirSync(out,{recursive:true});execFileSync(process.execPath,["--import","tsx","scripts/e2e-attention-fixtures.ts",dir],{stdio:"inherit"});
const meta=JSON.parse(readFileSync(join(dir,"expected.json"),"utf8"));
const browser=await chromium.launch({executablePath:process.env.PW_CHROMIUM}),page=await browser.newPage({viewport:{width:414,height:896}}),errors=[];
page.setDefaultTimeout(60000);page.on("pageerror",e=>errors.push(e.message));
const section=name=>page.locator("section").filter({has:page.getByRole("heading",{name,exact:true})}),inbox=()=>section("Needs Your Decision"),row=id=>inbox().locator(`[data-demand-player="${id}"]`);
async function saved(){return page.evaluate(async()=>{const db=await new Promise((res,rej)=>{const r=indexedDB.open("gridiron-gm",1);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});const get=(s,k)=>new Promise((res,rej)=>{const r=db.transaction(s).objectStore(s).get(k);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});const id=await get("meta","lastSaveId"),s=id?await get("saves",id):null;db.close();return s;});}
async function until(fn){for(let i=0;i<150;i++){const s=await saved();if(fn(s))return s;await page.waitForTimeout(100)}throw Error("Attention save never reached expected state")}
async function visit(path){await page.goto(base+path,{waitUntil:"networkidle"})}
async function load(name){await visit("/saves");await page.locator('input[type="file"]').setInputFiles(join(dir,name+".json"));await until(s=>s?.name===`Attention Cleveland ${name}`);await visit("/")}
async function fits(){assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"mobile overflow")}
try{
 await load("clocks");const before=await saved(),hub=await inbox().innerText();
 assert.match(await row(meta.a.id).innerText(),/Week 5.*2 weekly advances/);assert.match(await row(meta.b.id).innerText(),/Week 7.*4 weekly advances/);assert.match(await row(meta.b.id).innerText(),/Filed this week/);
 const summary=inbox().locator("summary").filter({hasText:/Ongoing trade requests/});assert.equal(await summary.evaluate(el=>el.parentElement.open),false);await summary.click();assert.match(await row(meta.c.id).innerText(),/alone does not sideline/);await summary.click();
 assert.deepEqual(await saved(),before);await fits();await page.screenshot({path:join(out,"cleveland-attention-mobile.png"),fullPage:true});await page.setViewportSize({width:1440,height:1000});await inbox().screenshot({path:join(out,"cleveland-attention-desktop.png")});await page.setViewportSize({width:414,height:896});
 await visit("/week");assert.equal(await inbox().innerText(),hub);await page.reload({waitUntil:"networkidle"});assert.deepEqual(await saved(),before);
 await row(meta.a.id).getByRole("button",{name:"Review extension",exact:true}).click();await page.getByRole("dialog").waitFor();await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();assert.deepEqual(await saved(),before);
 await row(meta.a.id).getByRole("button",{name:"Review extension",exact:true}).click();await page.getByRole("dialog").getByRole("button",{name:"Confirm extension",exact:true}).click();const resolved=await until(s=>!s.players.find(p=>p.id===meta.a.id).psychology.holdout);assert.deepEqual(resolved.players.find(p=>p.id===meta.a.id).contract,meta.a.contract);assert.equal(await row(meta.a.id).count(),0);assert.equal(await row(meta.b.id).count(),1);await page.reload({waitUntil:"networkidle"});assert.equal(await row(meta.a.id).count(),0);
 console.log("ok independent clocks, new/ongoing labels, collapsed persistent requests, exact Hub/Week agreement, read-only reload/cancel, exact reviewed extension clears only its demand");
 for(let week=3;week<7;week++){await visit("/");await page.getByRole("button",{name:new RegExp(`^(Play Week ${week}|Advance Week ${week} \\(Bye\\))$`)}).click();await until(s=>s.week===week+1)}
 await visit("/week");assert.equal(await row(meta.b.id).count(),0);assert.match(await inbox().innerText(),new RegExp(`Reported this week:.*${meta.b.name}`));await page.reload({waitUntil:"networkidle"});assert.equal(await row(meta.b.id).count(),0);writeFileSync(join(out,"cleveland-after-report.json"),JSON.stringify(await saved()));
 console.log("ok actual four UI weekly advances automatically report the second player; resolved demand stays absent after reload");
 await load("chores");const automatic=inbox().locator("details").filter({has:page.locator("summary",{hasText:/Automatic game preparation/})});assert.equal(await automatic.evaluate(el=>el.open),false);await visit("/week");const cb=await saved();await page.getByRole("button",{name:"Delegate remaining scratches",exact:true}).click();const delegated=await until(s=>s.teams[4].inactives?.length>0);assert.deepEqual(delegated.teams[4].inactives,meta.inactives);assert.equal(delegated.rngState,cb.rngState);assert.deepEqual(delegated.players,cb.players);assert.deepEqual(delegated.teams[4].depthChart,cb.teams[4].depthChart);assert.equal(await page.getByRole("button",{name:"Delegate remaining scratches",exact:true}).count(),0);await page.reload({waitUntil:"networkidle"});assert.deepEqual((await saved()).teams[4].inactives,meta.inactives);await fits();await section("Gameday Inactives").screenshot({path:join(out,"cleveland-delegated-inactives.png")});
 console.log("ok automatic chores separated; deliberate delegation matches exact core selections, persists without RNG/roster/depth changes and disappears once complete");
 await load("deadline");const dl=inbox().locator("summary").filter({hasText:/Ongoing trade requests/});assert.equal(await dl.evaluate(el=>el.parentElement.open),true);assert.match(await row(meta.c.id).innerText(),/before playing Week 10/);
 await load("closed");await inbox().locator("summary").filter({hasText:/Ongoing trade requests/}).click();assert.match(await row(meta.c.id).innerText(),/Trade window closed/);assert.equal(await row(meta.c.id).getByRole("link",{name:/Explore trade/}).count(),0);
 await load("legacy");await inbox().locator("summary").filter({hasText:/Ongoing trade requests/}).click();assert.match(await row(meta.c.id).innerText(),/Filing date unrecorded/);
 await load("bye");assert.match(await row(meta.a.id).innerText(),/No game this week/);await visit("/week");assert.equal(await section("Gameday Inactives").count(),0);
 await load("eliminated");await visit("/week");assert.equal(await section("Gameday Inactives").count(),0);assert.equal(await page.getByRole("button",{name:"Delegate remaining scratches",exact:true}).count(),0);
 await load("offseason");assert.match(await row(meta.a.id).innerText(),/calendar advances/);assert.doesNotMatch(await row(meta.a.id).innerText(),/starts in the regular season/);
 await visit("/settings");assert.ok(await page.getByText("A starter is injured or begins holding out",{exact:true}).isVisible());
 assert.deepEqual(errors,[]);console.log("ATTENTION E2E PASSED (controlled Cleveland copies; desktop + 414px; no page errors)");
}catch(e){await page.screenshot({path:join(out,"failure.png"),fullPage:true}).catch(()=>{});writeFileSync(join(out,"failure.txt"),await page.locator("body").innerText().catch(()=>""));writeFileSync(join(out,"failure-state.json"),JSON.stringify(await saved().catch(()=>null)));throw e}finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
