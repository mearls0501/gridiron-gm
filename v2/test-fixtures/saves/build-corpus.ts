/**
 * Builds the save-compatibility corpus read by `lib/store/saveCompat.test.ts`.
 * Not part of the test run. Kept so the corpus can be extended, not rebuilt:
 * the existing archives are frozen evidence of what old builds wrote.
 *
 * 1. Generate, once per commit, from a detached throwaway worktree of that
 *    commit (its own source, this file's tsx):
 *
 *      ROOT=<worktree>/v2 OUT=<scratch>/raw/<sha> npx tsx test-fixtures/saves/build-corpus.ts gen
 *
 *    One seed (20261208), the app's own write path (ensureCoaches +
 *    ensureOwners + encodeSave + JSON.stringify), saved on entry to: preseason,
 *    week 9, playoffs, Season Review, tag window, FA, draft, cutdown, camp
 *    after one preseason week, and season-2 preseason.
 *
 * 2. Pack:
 *
 *      npx tsx test-fixtures/saves/build-corpus.ts pack <out.jsonl.br> <dir>=<source>[=<pr>] ...
 *
 *    Each line is `{"source","pr","label","save"}` with the save text embedded
 *    verbatim. Brotli with a large window (lgwin 29) so the near-identical saves
 *    of one seed across commits and phases compress against each other: about
 *    290 MB of JSON becomes about 2 MB. A save on its own compresses to ~0.6 MB.
 *    `manifest.json` records every line so a truncated archive fails the test.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

const SEED = 20261208;

async function gen(): Promise<void> {
  const ROOT = process.env.ROOT;
  const OUT = process.env.OUT;
  if (!ROOT || !OUT) throw new Error("ROOT and OUT are required");
  const mod = (p: string) => import(path.join(ROOT, p));
  const { newGame } = await mod("lib/core/newGame.ts");
  const { advance } = await mod("lib/core/season/engine.ts");
  const { advanceOffseason } = await mod("lib/core/offseason/index.ts");
  const { encodeSave } = await mod("lib/store/codec.ts");
  const { ensureCoaches } = await mod("lib/core/coaches.ts");
  const { ensureOwners } = await mod("lib/core/owner.ts");

  fs.mkdirSync(OUT, { recursive: true });
  const st = newGame({ seed: SEED });
  const write = (label: string) => {
    ensureCoaches(st);
    ensureOwners(st);
    fs.writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify(encodeSave(st)));
    console.log(label, st.season, st.phase, st.week);
  };
  write("s1-preseason");
  let g = 0;
  while (!(st.phase === "regular" && st.week === 9) && g++ < 50) advance(st);
  write("s1-regular-wk9");
  while (st.phase !== "playoffs" && g++ < 50) advance(st);
  write("s1-playoffs");
  while (st.phase !== "offseason-recap" && g++ < 50) advance(st);
  write("s1-season-review");
  const off = (phase: string, label: string) => {
    let o = 0;
    while (st.phase !== phase && o++ < 40) advanceOffseason(st);
    if (st.phase !== phase) throw new Error(`never reached ${phase}`);
    write(label);
  };
  off("offseason-tag", "s1-tag");
  off("offseason-fa", "s1-fa");
  off("offseason-draft", "s1-draft");
  off("offseason-final", "s1-cutdown");
  advanceOffseason(st);
  write("s1-camp-wk1");
  let o = 0;
  while (st.phase !== "preseason" && o++ < 10) advanceOffseason(st);
  write("s2-preseason");
}

function pack(out: string, specs: string[]): void {
  const lines: string[] = [];
  const entries: { source: string; pr: string; label: string; bytes: number; sha256: string }[] = [];
  for (const spec of specs) {
    const [dir, source, pr = ""] = spec.split("=");
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
      const text = fs.readFileSync(path.join(dir, f), "utf8").trim();
      if (text.includes("\n")) throw new Error(`${f}: a save is one line of JSON`);
      const label = f.replace(/\.json$/, "");
      lines.push(`{"source":${JSON.stringify(source)},"pr":${JSON.stringify(pr)},"label":${JSON.stringify(label)},"save":${text}}`);
      entries.push({
        source, pr, label, bytes: Buffer.byteLength(text),
        sha256: crypto.createHash("sha256").update(text).digest("hex"),
      });
    }
  }
  const buf = Buffer.from(lines.join("\n"));
  const C = zlib.constants;
  const br = zlib.brotliCompressSync(buf, {
    params: {
      [C.BROTLI_PARAM_QUALITY]: 11,
      [C.BROTLI_PARAM_LARGE_WINDOW]: 1,
      [C.BROTLI_PARAM_LGWIN]: 29,
      [C.BROTLI_PARAM_SIZE_HINT]: buf.length,
    },
  });
  fs.writeFileSync(out, br);
  const manifestPath = path.join(path.dirname(out), "manifest.json");
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {};
  manifest[path.basename(out)] = entries;
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(`${out}: ${entries.length} saves, ${buf.length} -> ${br.length} bytes`);
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "gen") gen().catch((e) => { console.error(e); process.exit(1); });
else if (mode === "pack" && rest.length >= 2) pack(rest[0], rest.slice(1));
else {
  console.error("usage: build-corpus.ts gen | pack <out.jsonl.br> <dir>=<source>[=<pr>] ...");
  process.exit(2);
}
