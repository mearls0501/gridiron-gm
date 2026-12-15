// From v2: node_modules/.bin/tsx art/render-stadiums.mts /path/to/work BOS BUF ...
// Set BLENDER, THREADS, WIDTH or SAVE_BLEND=1 to override the defaults.
import { stadiumImage, type View } from "../lib/view/stadium";
import { FRANCHISES } from "../lib/core/names";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import sharp from "sharp";

// ALTERNATE=1 renders the opposite lighting for the broadcast camera only.
const alternate = process.env.ALTERNATE === "1";
const venues = JSON.parse(readFileSync("lib/view/stadiums.json", "utf8"));
const [root, ...selection] = process.argv.slice(2);
if (!root) throw new Error("Provide an output folder");
const { BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender", THREADS = "8", WIDTH } = process.env;
for (const key of selection.length ? selection : Object.keys(venues)) {
  const team = FRANCHISES.find(t => t.abbr === key);
  if (!team || !venues[key]) throw new Error(key);
  const width = WIDTH ?? (key === "CLE" ? "2560" : "1700");
  const venue = { ...venues[key] };
  if (alternate) venue.light = venue.light === "night" ? "day" : "night";
  const inside = ["vault","tracks","halo","shed","ridge","iris","dome"].includes(venue.roof);
  if (inside !== (team.climate === "dome" || key === "CLE")) throw new Error("Weather mismatch for "+key);
  const dir = resolve(root, key);
  mkdirSync(dir, {recursive:true});
  const slug = key.toLowerCase();
  await sharp("public/teams/"+slug+".svg",{density:960}).resize(1024,1024,{fit:"contain",background:"#00000000"}).png().toFile(dir+"/logo.png");
  writeFileSync(dir+"/team.json",JSON.stringify({...team,venue,inside}));
  execFileSync(BLENDER,["-b","-t",THREADS,"--python-exit-code","1","-P","art/cleveland.py","--",dir,width,key,...(alternate ? ["bowl"] : [])],{stdio:"inherit"});
  const club = { abbr: key, venue: key === "CLE" ? "foundry" as const : undefined };
  mkdirSync(resolve(root, "public/teams"), { recursive: true });
  for (const view of (alternate ? ["bowl"] : ["wall","bowl","corner","hero"]) as View[]) {
    const file = dir+"/"+view+".png";
    const target = alternate ? resolve(root, "public/teams", slug+"-"+venue.light+".webp")
      : resolve(root, "public", "." + stadiumImage(club, view));
    await sharp(file).resize(Math.min(1700, Number(width))).webp({ quality: 91, effort: 5 }).toFile(target);
  }
  console.log("Rendered",key);
}
