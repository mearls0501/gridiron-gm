/**
 * Save list rows: the Saves page and the new-game screen read a small summary
 * per save (`summary:<id>` in `meta`), never the saves themselves.
 *
 *   - the row is written with the save, in the same transaction, after the
 *     backup slot (the #305 order is unchanged);
 *   - listing reads the rows only: no save document is read or decoded;
 *   - a save written before rows existed gets one built once, sequentially;
 *   - restore, import and delete keep the row in step with the save;
 *   - the database opens at the version the shipped build created (1), and a
 *     fresh browser gets both stores from the upgrade.
 *
 *   npx tsx lib/store/saveSummary.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { advance } from "../core/season/engine";
import { GameState } from "../core/types";
import { encodeSave } from "./codec";
import { createFakeIndexedDb, type FakeIndexedDb } from "./fakeIndexedDb";
import { SAVE_VERSION } from "./migrations";
import * as save from "./save";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

let fakeDb: FakeIndexedDb = createFakeIndexedDb();
fakeDb.install();

function reinstall(db: FakeIndexedDb) {
  fakeDb.uninstall();
  fakeDb = db;
  fakeDb.install();
}

/** A franchise a few weeks into its season, so the record is not 0-0. */
function playedFranchise(seed: number, name: string, userTeamId: number): GameState {
  const s = newGame({ seed, name, userTeamId });
  for (let i = 0; i < 4 && s.phase !== "offseason-recap"; i++) advance(s);
  return s;
}

/** The encoded document, exactly as a pre-summary build stored it. */
function storedDocument(state: GameState): Record<string, unknown> {
  return JSON.parse(JSON.stringify(encodeSave(state)));
}

// ---------------------------------------------------------------------------
// 1. Written with the save, in one transaction, after the backup
// ---------------------------------------------------------------------------
async function writtenWithTheSave() {
  const s = playedFranchise(5150, "Summary", 6);
  await save.createSave(s);
  const id = s.id;
  const meta = fakeDb.stores.get("meta")!;
  const created = meta.get(save.summaryKey(id)) as save.SaveSummary;
  assert.ok(created, "creating a franchise stores its row");
  assert.deepEqual(
    fakeDb.commits.at(-1),
    [`add saves ${id}`, `put meta ${save.summaryKey(id)}`, "put meta lastSaveId"],
    "create: save and row in one transaction",
  );

  // Fields
  const team = s.teams[s.userTeamId];
  assert.equal(created.id, id);
  assert.equal(created.name, "Summary");
  assert.equal(created.season, s.season);
  assert.equal(created.phase, s.phase);
  assert.equal(created.week, s.week);
  assert.equal(created.userTeamId, 6);
  assert.deepEqual(created.team, {
    abbr: team.abbr, city: team.city, name: team.name, primary: team.primary, secondary: team.secondary,
  });
  const { computeRecords, recordString } = await import("../core/select");
  assert.equal(created.record, recordString(computeRecords(s).get(team.id)!));
  assert.notEqual(created.record, "0-0", "four weeks played");
  assert.equal(created.updatedAt, s.updatedAt);
  assert.equal(created.saveVersion, SAVE_VERSION);
  assert.equal(created.summaryVersion, save.SAVE_SUMMARY_VERSION);
  assert.equal(created.sizeBytes, JSON.stringify(encodeSave(s)).length, "size is the stored JSON's length");
  assert.equal(created.pending, undefined);
  const storedKeys = Object.keys(created).sort();
  assert.ok(!storedKeys.includes("players") && !storedKeys.includes("games"), "the row holds no career data");
  assert.ok(JSON.stringify(created).length < 1024, "the row is small");

  // An autosave: backup, then save, then row, then lastSaveId, all one commit.
  s.name = "Summary 2";
  await save.saveGame(s);
  assert.deepEqual(
    fakeDb.commits.at(-1),
    [
      `put meta ${save.backupKey(id)}`,
      `put saves ${id}`,
      `put meta ${save.summaryKey(id)}`,
      "put meta lastSaveId",
    ],
    "save: backup before replace, row with the save, one transaction",
  );
  assert.equal((meta.get(save.summaryKey(id)) as save.SaveSummary).name, "Summary 2");

  // A failed write lands nothing: save, backup and row all as they were.
  const before = structuredClone(meta.get(save.summaryKey(id)));
  const backupBefore = (meta.get(save.backupKey(id)) as { name: string }).name;
  const commits = fakeDb.commits.length;
  s.name = "Never stored";
  fakeDb.failNextWrite("saves", "QuotaExceededError");
  await assert.rejects(save.saveGame(s), { name: "QuotaExceededError" });
  assert.equal(fakeDb.commits.length, commits, "nothing committed");
  assert.deepEqual(meta.get(save.summaryKey(id)), before, "row untouched by a failed write");
  assert.equal((meta.get(save.backupKey(id)) as { name: string }).name, backupBefore, "backup untouched");
  assert.equal((fakeDb.stores.get("saves")!.get(id) as { name: string }).name, "Summary 2");

  // keepBackup still updates the row but not the backup.
  s.name = "Pinned";
  await save.saveGame(s, { keepBackup: true });
  assert.deepEqual(fakeDb.commits.at(-1), [`put saves ${id}`, `put meta ${save.summaryKey(id)}`, "put meta lastSaveId"]);
  assert.equal((meta.get(save.summaryKey(id)) as save.SaveSummary).name, "Pinned");

  // Restore swaps the save and rewrites the row from the restored copy.
  assert.equal(await save.restoreBackup(id), true);
  assert.equal((meta.get(save.summaryKey(id)) as save.SaveSummary).name, "Summary",
    "the row describes the restored save");
  assert.equal((meta.get(save.summaryKey(id)) as save.SaveSummary).record, created.record);
  console.log("ok    summary write — same transaction as the save, after the backup; failed write lands nothing; restore rewrites it");
  return id;
}

// ---------------------------------------------------------------------------
// 2. Listing reads rows only
// ---------------------------------------------------------------------------
async function listReadsRowsOnly() {
  const other = newGame({ seed: 77, name: "Other", userTeamId: 12 });
  await save.createSave(other);
  fakeDb.reads.length = 0;
  let progress = 0;
  const rows = await save.listSaves(() => progress++);
  assert.equal(rows.length, 2);
  assert.equal(progress, 0, "nothing to fill in: no placeholder pass");
  assert.ok(rows.every((r) => !r.pending && r.team));
  assert.ok(rows[0].updatedAt >= rows[1].updatedAt, "newest first");
  assert.deepEqual(
    fakeDb.reads.filter((r) => r.startsWith("get saves")),
    [],
    `no save document read (${fakeDb.reads.join(", ")})`,
  );
  assert.deepEqual(fakeDb.reads[0], "getAllKeys saves", "only the saves' keys");
  assert.ok(fakeDb.reads.slice(1).every((r) => r.startsWith("get meta summary:")));
  for (const r of rows) {
    assert.ok(!("players" in r) && !("teams" in r) && !("games" in r), "rows are not decoded saves");
  }
  console.log("ok    list — reads the saves' keys and their rows only, no save document");
}

// ---------------------------------------------------------------------------
// 3. A save from before rows existed gets one, once, sequentially
// ---------------------------------------------------------------------------
async function lazyBackfill() {
  const saves = fakeDb.stores.get("saves")!;
  const meta = fakeDb.stores.get("meta")!;
  const oldA = playedFranchise(31, "Old A", 2);
  oldA.id = "save-old-a";
  oldA.updatedAt = 10;
  const oldB = newGame({ seed: 32, name: "Old B", userTeamId: 9 });
  oldB.id = "save-old-b";
  oldB.updatedAt = 20;
  // Written straight to the store, as the build before rows existed left them.
  // Old B predates saveVersion altogether.
  saves.set(oldA.id, storedDocument(oldA));
  const docB = storedDocument(oldB);
  delete docB.saveVersion;
  saves.set(oldB.id, docB);
  // A row from an older summary format is rebuilt too.
  const stale = { ...(meta.get(save.summaryKey(oldA.id)) ?? {}), id: oldA.id, summaryVersion: 0 };
  meta.set(save.summaryKey(oldA.id), stale);

  fakeDb.reads.length = 0;
  const seen: save.SaveSummary[][] = [];
  const rows = await save.listSaves((r) => seen.push(r));
  assert.equal(rows.length, 4);
  assert.equal(seen.length, 3, "placeholders first, then once per older save");
  assert.equal(seen[0].filter((r) => r.pending).length, 2, "both older saves start as placeholders");
  assert.equal(seen[1].filter((r) => r.pending).length, 1, "they fill in one at a time");
  assert.equal(seen[2].filter((r) => r.pending).length, 0);
  const a = rows.find((r) => r.id === oldA.id)!;
  const b = rows.find((r) => r.id === oldB.id)!;
  assert.equal(a.name, "Old A");
  assert.equal(a.team?.abbr, oldA.teams[2].abbr);
  const { computeRecords, recordString } = await import("../core/select");
  assert.equal(a.record, recordString(computeRecords(oldA).get(2)!));
  assert.equal(a.saveVersion, SAVE_VERSION);
  assert.equal(a.sizeBytes, null, "size is unknown until the next write");
  assert.equal(b.saveVersion, 1, "an unversioned save reads as version 1");
  assert.equal(b.team?.abbr, oldB.teams[9].abbr);
  assert.equal(
    fakeDb.reads.filter((r) => r.startsWith("get saves")).length,
    2,
    "each older save read once",
  );
  assert.ok((meta.get(save.summaryKey(oldA.id)) as save.SaveSummary).summaryVersion === save.SAVE_SUMMARY_VERSION);
  assert.ok(meta.has(save.summaryKey(oldB.id)), "the built row is stored");
  assert.deepEqual(saves.get(oldB.id), docB, "the save document itself is not rewritten");

  fakeDb.reads.length = 0;
  await save.listSaves();
  assert.equal(fakeDb.reads.filter((r) => r.startsWith("get saves")).length, 0, "only once: the next visit reads rows");

  // Sequential, yielding: a timer gets to run between the two older saves.
  meta.delete(save.summaryKey(oldA.id));
  meta.delete(save.summaryKey(oldB.id));
  const order: string[] = [];
  fakeDb.reads.length = 0;
  const listing = save.listSaves((r) => order.push(`progress ${r.filter((x) => x.pending).length}`));
  const timer = (async () => {
    await tick();
    order.push("timer");
  })();
  await Promise.all([listing, timer]);
  assert.ok(order.indexOf("timer") < order.indexOf("progress 0"), `the page gets a turn (${order.join(", ")})`);

  // A row a real write stored meanwhile is not replaced by the backfill.
  meta.delete(save.summaryKey(oldA.id));
  const loaded = await save.loadGame(oldA.id);
  assert.ok(loaded);
  loaded.name = "Old A, saved";
  const pending = save.listSaves();
  await save.saveGame(loaded);
  await pending;
  assert.equal((meta.get(save.summaryKey(oldA.id)) as save.SaveSummary).name, "Old A, saved");

  // A save that cannot be read is left out, as before, and does not hide the others.
  saves.set("save-broken", 42 as unknown as object);
  const withBroken = await save.listSaves();
  assert.equal(withBroken.length, 4);
  saves.delete("save-broken");
  console.log("ok    older saves — placeholder, then a row built once each, sequentially, yielding; stored; save unchanged");
}

// ---------------------------------------------------------------------------
// 4. Delete removes save, backup and row
// ---------------------------------------------------------------------------
async function deleteAll(id: string) {
  const meta = fakeDb.stores.get("meta")!;
  assert.ok(meta.has(save.backupKey(id)) && meta.has(save.summaryKey(id)));
  await save.deleteSave(id);
  assert.deepEqual(
    fakeDb.commits.at(-1),
    [`delete saves ${id}`, `delete meta ${save.backupKey(id)}`, `delete meta ${save.summaryKey(id)}`],
    "one transaction",
  );
  assert.equal(fakeDb.stores.get("saves")!.has(id), false);
  assert.equal(meta.has(save.backupKey(id)), false);
  assert.equal(meta.has(save.summaryKey(id)), false);
  assert.ok(!(await save.listSaves()).some((r) => r.id === id));
  console.log("ok    delete — save, backup and row go together in one transaction");
}

// ---------------------------------------------------------------------------
// 5. Import and export
// ---------------------------------------------------------------------------
async function importExport() {
  const s = playedFranchise(888, "Traveller", 20);
  const text = save.exportSaveText(s);
  const file = new File([text], "traveller.json", { type: "application/json" });
  const imported = await save.importSave(file);
  const row = fakeDb.stores.get("meta")!.get(save.summaryKey(imported.id)) as save.SaveSummary;
  assert.equal(row.name, "Traveller");
  assert.equal(row.team?.abbr, s.teams[20].abbr);
  const back = save.readSaveFile(save.exportSaveText(imported));
  assert.equal(back.name, "Traveller");
  assert.equal(back.season, s.season);
  console.log("ok    import — the imported save gets its row; export/import round trip unchanged");
}

// ---------------------------------------------------------------------------
// 6. Database version: unchanged, and a fresh browser still gets its stores
// ---------------------------------------------------------------------------
async function databaseVersion() {
  // The current database: version 1, saves + meta, as #305's build left it.
  const shipped = createFakeIndexedDb(["saves", "meta"], { version: 1 });
  reinstall(shipped);
  const legacy = newGame({ seed: 4040, name: "Shipped", userTeamId: 1 });
  legacy.id = "save-shipped";
  legacy.updatedAt = 5;
  shipped.stores.get("saves")!.set(legacy.id, storedDocument(legacy));
  shipped.stores.get("meta")!.set("lastSaveId", legacy.id);
  const rows = await save.listSaves();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "Shipped");
  assert.equal(shipped.version(), 1, "no upgrade: the database version is unchanged");
  assert.ok(shipped.opens.every((v) => v === 1), "this build opens version 1, so an older build still can");
  assert.equal([...shipped.stores.keys()].join(","), "saves,meta", "no new object store");
  const loaded = await save.loadGame(legacy.id);
  assert.equal(loaded?.name, "Shipped");
  await save.saveGame(loaded!);
  assert.ok(shipped.stores.get("meta")!.has(save.backupKey(legacy.id)), "backup slot works on the shipped database");

  // A fresh browser: no database yet, the upgrade creates both stores.
  const fresh = createFakeIndexedDb([], { version: 0 });
  reinstall(fresh);
  const s = newGame({ seed: 1, name: "Fresh" });
  await save.createSave(s);
  assert.equal(fresh.version(), 1);
  assert.deepEqual([...fresh.stores.keys()].sort(), ["meta", "saves"]);
  assert.equal((await save.listSaves())[0].name, "Fresh");

  // A database from a newer build refuses this one, as a browser would.
  const newer = createFakeIndexedDb(["saves", "meta"], { version: 2 });
  reinstall(newer);
  await assert.rejects(save.listSaves(), { name: "VersionError" });
  console.log("ok    database — still version 1 with saves + meta (no upgrade, rollback-safe); a fresh database upgrades from 0");
}

async function main() {
  try {
    const id = await writtenWithTheSave();
    await listReadsRowsOnly();
    await lazyBackfill();
    await deleteAll(id);
    await importExport();
    await databaseVersion();
    console.log("SAVE SUMMARY PASSED");
  } finally {
    fakeDb.uninstall();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
