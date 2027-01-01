/**
 * Save safety: pending-write tracking, the backup slot, the tab lock and
 * persistent storage. Pure storage plumbing; no sim runs except the league
 * generator that builds a save to write.
 *
 *   npx tsx lib/store/saveSafety.test.ts
 */
import assert from "node:assert/strict";
import { newGame } from "../core/newGame";
import { createFakeIndexedDb } from "./fakeIndexedDb";
import { createSaveQueue } from "./saveQueue";
import { createTabLock, withDeleteLock, lockName, type ChannelLike, type LocksLike, type TabLockStatus } from "./tabLock";
import { persistenceLabel, persistenceState, requestPersistence } from "./persist";
import * as save from "./save";
import { flushSaves, savePending, useGame } from "./game";

const fakeDb = createFakeIndexedDb();
fakeDb.install();

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// ---------------------------------------------------------------------------
// 1. Pending-write tracking and flush
// ---------------------------------------------------------------------------
async function pendingWrites() {
  const writes: Array<{ value: number; done: ReturnType<typeof deferred> }> = [];
  const changes: boolean[] = [];
  const errors: unknown[] = [];
  const q = createSaveQueue<number>({
    write: (value) => {
      const done = deferred();
      writes.push({ value, done });
      return done.promise;
    },
    onError: (e) => errors.push(e),
    onPendingChange: (p) => changes.push(p),
  });

  assert.equal(q.pending(), false, "idle queue is not pending");
  const first = q.request(1);
  assert.equal(q.pending(), true, "pending from the moment a write is requested");
  assert.deepEqual(writes.map((w) => w.value), [1], "the first write starts at once");

  // Two more while the first runs: only the latest waits.
  const second = q.request(2);
  const third = q.request(3);
  assert.equal(writes.length, 1, "writes run one at a time");

  let flushed = false;
  const flush = q.flush().then(() => {
    flushed = true;
  });
  writes[0].done.resolve();
  await first;
  await tick();
  assert.deepEqual(writes.map((w) => w.value), [1, 3], "a waiting write is replaced by the newest request");
  assert.equal(q.pending(), true, "still pending while the follow-up write runs");
  assert.equal(flushed, false, "flush waits for the follow-up write too");

  writes[1].done.reject(new DOMException("full", "QuotaExceededError"));
  await Promise.all([second, third, flush]);
  assert.equal(flushed, true);
  assert.equal(q.pending(), false, "not pending once every write has settled");
  assert.equal(errors.length, 1, "a failed write is reported, not thrown");
  assert.deepEqual(changes, [true, false], "pending flips on once and off once");

  // The queue keeps going after a failure.
  const after = q.request(4);
  writes[2].done.resolve();
  await after;
  assert.equal(q.pending(), false);

  // suspend(): drops the waiting write, refuses new ones, waits for the running one.
  const running = q.request(5);
  void q.request(6);
  const suspended = q.suspend();
  void q.request(7);
  writes[3].done.resolve();
  await Promise.all([running, suspended]);
  assert.deepEqual(writes.map((w) => w.value), [1, 3, 4, 5], "nothing written after suspend");
  q.resume();
  const resumed = q.request(8);
  writes[4].done.resolve();
  await resumed;
  assert.equal(writes[4].value, 8, "writes resume after resume()");

  // Only the value that actually reaches storage can be published.
  const a = q.commit(9);
  const b = q.commit(10);
  const c = q.commit(11);
  writes[5].done.resolve();
  assert.equal(await a,true);
  assert.equal(writes[6].value,11);
  writes[6].done.resolve();
  assert.deepEqual(await Promise.all([b,c]),[false,true]);
  assert.equal(q.pending(),false);

  // canWrite false: the write is dropped and reported.
  let blocked = 0;
  let allowed = false;
  const gated = createSaveQueue<number>({
    write: async () => {},
    canWrite: () => allowed,
    onBlocked: () => blocked++,
  });
  await gated.request(1);
  assert.equal(blocked, 1, "a write from a tab without the lock is dropped");
  assert.equal(gated.pending(), false);
  allowed = true;
  await gated.request(2);
  assert.equal(blocked, 1);
  console.log("ok    pending writes — tracked, coalesced, flushed, failures reported, suspend/resume, lock gate");
}

// ---------------------------------------------------------------------------
// 2. Backup slot
// ---------------------------------------------------------------------------
async function backupSlot() {
  const s = newGame({ seed: 9090, name: "Backup", userTeamId: 3 });
  await save.createSave(s);
  const id = s.id;
  const prior = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const tab = new Map<string,string>();
  Object.defineProperty(globalThis, "sessionStorage", {configurable:true, value:{
    getItem:(key:string)=>tab.get(key) ?? null,
    setItem:(key:string,value:string)=>tab.set(key,value),
    removeItem:(key:string)=>tab.delete(key),
  }});
  try {
    save.rememberTabSave(id);
    await save.setLastSaveId("other-tab");
    assert.equal(await save.lastSaveId(),id);
    save.rememberTabSave(null);
    assert.equal(await save.lastSaveId(),"other-tab");
  } finally {
    if (prior) Object.defineProperty(globalThis,"sessionStorage",prior);
    else Reflect.deleteProperty(globalThis,"sessionStorage");
  }
  const key = save.backupKey(id);
  const meta = fakeDb.stores.get("meta")!;
  const saves = fakeDb.stores.get("saves")!;
  assert.equal(meta.has(key), false, "a new franchise has no backup yet");
  assert.equal(await save.readBackupSummary(id), null);

  s.week = 3;
  fakeDb.log.length = 0;
  await save.saveGame(s);
  const backupAt = fakeDb.log.indexOf(`put meta ${key}`);
  const mainAt = fakeDb.log.indexOf(`put saves ${id}`);
  assert.ok(backupAt >= 0, "the previous copy is written to the backup slot");
  assert.ok(backupAt < mainAt, `backup written before the main copy is replaced (${fakeDb.log.join(", ")})`);
  assert.equal((meta.get(key) as { week: number }).week, 0, "the backup is the save from before this write");
  assert.equal((saves.get(id) as { week: number }).week, 3);

  s.week = 4;
  await save.saveGame(s);
  assert.equal((meta.get(key) as { week: number }).week, 3, "one slot: each write rolls it forward one step");
  assert.equal([...meta.keys()].filter((k) => String(k).startsWith("backup:")).length, 1, "one backup per franchise");

  // A failed write leaves both copies exactly as they were.
  s.week = 5;
  fakeDb.failNextWrite("saves", "QuotaExceededError");
  await assert.rejects(save.saveGame(s), { name: "QuotaExceededError" });
  assert.equal((saves.get(id) as { week: number }).week, 4, "main copy untouched by a failed write");
  assert.equal((meta.get(key) as { week: number }).week, 3, "backup untouched by a failed write");

  // keepBackup: the slot stays on the save from before a failed action.
  s.week = 6;
  await save.saveGame(s, { keepBackup: true });
  assert.equal((saves.get(id) as { week: number }).week, 6);
  assert.equal((meta.get(key) as { week: number }).week, 3, "a pinned backup is not rolled forward");

  const summary = await save.readBackupSummary(id);
  assert.equal(summary?.week, 3);
  assert.equal(summary?.name, "Backup");

  // Restore swaps: the backup becomes the main save and vice versa.
  assert.equal(await save.restoreBackup(id), true);
  assert.equal((await save.loadGame(id))?.week, 3, "restore brings the previous save back");
  assert.equal((meta.get(key) as { week: number }).week, 6, "the replaced copy becomes the backup (undoable)");
  assert.equal(await save.lastSaveId(), id);
  assert.equal(await save.restoreBackup(id), true);
  assert.equal((await save.loadGame(id))?.week, 6, "restoring twice undoes the restore");

  assert.equal(await save.restoreBackup("save-missing"), false, "no backup: nothing to restore");

  // The backup record does not change the save format: it is the encoded document as stored.
  const raw = meta.get(key) as Record<string, unknown>;
  assert.equal(raw.id, id);
  assert.equal(typeof raw.saveVersion, "number");

  await save.deleteSave(id);
  for (const keepBackup of [false,true]) {
    await assert.rejects(save.saveGame(s,{keepBackup}), /removed/);
    assert.equal(await save.loadGame(id), null, "a stale writer cannot recreate a deleted save");
    assert.equal(meta.has(save.summaryKey(id)), false);
  }
  for (const file of ["{", "{}", '{"teams":[],"players":[]}', JSON.stringify({ ...s, players: [null] })]) {
    assert.throws(() => save.readSaveFile(file), /saves are unchanged/);
  }
  assert.equal(meta.has(key), false, "deleting a franchise deletes its backup");
  console.log("ok    backup slot — written before replace in one transaction, one per franchise, survives a failed write, restore swaps");
}

// ---------------------------------------------------------------------------
// 3. Store: restore, pinning after a failed action, read-only refusal
// ---------------------------------------------------------------------------
async function storeIntegration() {
  const s = newGame({ seed: 7070, name: "Store", userTeamId: 5 });
  await save.createSave(s);
  useGame.setState({ state: s, rev: 0, error: null, busy: false, simming: false });
  const id = s.id;
  const meta = fakeDb.stores.get("meta")!;
  const key = save.backupKey(id);

  assert.equal(useGame.getState().apply((st) => { st.name = "Store A"; }), true);
  assert.equal(useGame.getState().savePending, true, "an action leaves a write pending");
  await flushSaves();
  assert.equal(savePending(), false);
  assert.equal(useGame.getState().savePending, false, "pending clears once committed");
  assert.equal((meta.get(key) as { name: string }).name, "Store", "backup holds the save from before the action");

  // An action that throws half way pins the backup to the pre-failure copy.
  assert.equal(useGame.getState().apply((st) => { st.name = "Half"; throw new Error("boom"); }), false);
  assert.equal(useGame.getState().apply((st) => { st.name = "Store B"; }), true);
  await flushSaves();
  assert.equal(useGame.getState().apply((st) => { st.name = "Store C"; }), true);
  await flushSaves();
  assert.equal((meta.get(key) as { name: string }).name, "Store A",
    "after a failed action the backup keeps the last save from before it");

  assert.equal(await useGame.getState().restorePrevious(), true);
  assert.equal(useGame.getState().state?.name, "Store A", "the store reopens the restored save");
  assert.equal(useGame.getState().toast, "Previous save restored");
  console.log("ok    store — actions track pending writes, a failed action pins the backup, restorePrevious reopens it");
}

// ---------------------------------------------------------------------------
// 4. Tab lock: two clients
// ---------------------------------------------------------------------------
class FakeLocks implements LocksLike {
  held = new Map<string, { owner: symbol; reject: (e: unknown) => void }>();
  request(
    name: string,
    options: { ifAvailable?: boolean; steal?: boolean },
    callback: (lock: unknown) => unknown,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const current = this.held.get(name);
      if (current && options.ifAvailable) {
        Promise.resolve(callback(null)).then(resolve, reject);
        return;
      }
      if (current && !options.steal) throw new Error("FakeLocks: queued requests are not modelled");
      if (current) {
        this.held.delete(name);
        current.reject(new DOMException("The lock was stolen.", "AbortError"));
      }
      const owner = Symbol(name);
      this.held.set(name, { owner, reject });
      Promise.resolve(callback({ name })).then(
        (v) => {
          if (this.held.get(name)?.owner === owner) this.held.delete(name);
          resolve(v);
        },
        reject,
      );
    });
  }
}

function channelBus() {
  const members = new Set<ChannelLike>();
  return (_name: string): ChannelLike => {
    const ch: ChannelLike = {
      onmessage: null,
      postMessage(message) {
        for (const other of members) {
          if (other === ch) continue;
          const data = structuredClone(message);
          setTimeout(() => other.onmessage?.({ data }), 0);
        }
      },
      close() {
        members.delete(ch);
      },
    };
    members.add(ch);
    return ch;
  };
}

async function tabLockTwoClients() {
  const locks = new FakeLocks();
  const bus = channelBus();
  const seenA: TabLockStatus[] = [];
  const seenB: TabLockStatus[] = [];
  let aDrained = false;
  const a = createTabLock({
    locks,
    channel: bus,
    onChange: (st) => seenA.push(st),
    drain: async () => {
      await tick();
      aDrained = true;
    },
  });
  const b = createTabLock({ locks, channel: bus, onChange: (st) => seenB.push(st), handoffMs: 500 });

  assert.equal(await a.claim("save-1"), "writer", "the first tab writes");
  assert.equal(a.canWrite(), true);
  assert.equal(locks.held.has(lockName("save-1")), true);

  assert.equal(await b.claim("save-1"), "readonly", "a second tab on the same franchise is read-only");
  assert.equal(b.canWrite(), false, "the read-only tab may not write");
  assert.equal(b.status().reason, "open-elsewhere");

  let deletes = 0;
  const remove = async () => { deletes++; };
  assert.equal(await withDeleteLock(locks,"save-1",remove), false);
  assert.equal(deletes, 0);
  assert.equal(await withDeleteLock(locks,"closed",remove), true);
  assert.equal(deletes, 1);
  assert.equal(locks.held.has(lockName("closed")), false);
  assert.equal(a.canWrite(), true);

  // A different franchise is independent.
  const c = createTabLock({ locks, channel: bus });
  assert.equal(await c.claim("save-2"), "writer");
  c.release();

  // Take over: B becomes the writer, A turns read-only and drained first.
  assert.equal(await b.takeOver(), "writer");
  assert.equal(b.canWrite(), true);
  await tick();
  assert.equal(a.canWrite(), false, "the old tab stops writing");
  assert.equal(a.status().reason, "taken-over");
  assert.equal(aDrained, true, "the old tab finished its pending write before handing over");
  assert.equal(a.canWrite() && b.canWrite(), false, "never two writers");

  // A takes it back.
  assert.equal(await a.takeOver(), "writer");
  await tick();
  assert.equal(b.canWrite(), false);
  assert.equal(a.canWrite(), true);

  // Closing the writer frees the lock for a fresh claim.
  a.release();
  await tick();
  assert.equal(locks.held.has(lockName("save-1")), false);
  assert.equal(await b.claim("save-1"), "writer", "once the other tab lets go, a claim writes");

  // No Web Locks: every tab writes, as before.
  const bare = createTabLock({ locks: null, channel: null });
  assert.equal(await bare.claim("save-1"), "writer");
  assert.equal(bare.canWrite(), true);

  assert.ok(seenA.some((st) => st.role === "readonly"));
  assert.ok(seenB.some((st) => st.role === "readonly") && seenB.some((st) => st.role === "writer"));
  console.log("ok    tab lock — second tab read-only, take over hands off after the old tab drains, never two writers");
}

// ---------------------------------------------------------------------------
// 5. persist()
// ---------------------------------------------------------------------------
async function persistRequest() {
  let asked = 0;
  const granted = { persisted: async () => false, persist: async () => { asked++; return true; } };
  assert.equal(await requestPersistence(granted), "persisted", "granted");
  const refused = { persisted: async () => false, persist: async () => { asked++; return false; } };
  assert.equal(await requestPersistence(refused), "best-effort", "refused: play carries on, best effort");
  const throws = { persisted: async () => false, persist: async () => { throw new Error("denied"); } };
  assert.equal(await requestPersistence(throws), "best-effort", "a throwing prompt is a refusal");
  const already = { persisted: async () => true, persist: async () => { asked++; return true; } };
  const before = asked;
  assert.equal(await requestPersistence(already), "persisted");
  assert.equal(asked, before, "already persisted: not asked again (no Firefox prompt)");
  assert.equal(await requestPersistence(null), "unsupported");
  assert.equal(await requestPersistence({}), "unsupported");
  assert.equal(await persistenceState({ persisted: async () => { throw new Error("x"); } }), "unsupported");
  for (const st of ["persisted", "best-effort", "unsupported", null] as const) {
    assert.ok(persistenceLabel(st).length > 0);
  }
  console.log("ok    persist() — granted, refused, throwing, already kept and unsupported all resolve without blocking play");
}

async function main() {
  try {
    await pendingWrites();
    await backupSlot();
    await storeIntegration();
    const kickoff = newGame({seed:77,economyVersion:2});
    await save.createSave(kickoff);
    useGame.setState({state:kickoff,rev:7,busy:false,error:null});
    fakeDb.failNextWrite("saves","QuotaExceededError");
    const failed = useGame.getState().startSeason(7);
    assert.equal(useGame.getState().state?.phase,"preseason");
    assert.equal(await failed,false);
    assert.equal(useGame.getState().state?.phase,"preseason");
    assert.equal((await save.loadGame(kickoff.id))?.phase,"preseason");
    assert.match(useGame.getState().error ?? "",/not saved/);
    assert.equal(await useGame.getState().startSeason(6),false);
    const retry = useGame.getState().startSeason(7);
    assert.equal(await useGame.getState().startSeason(7),false);
    assert.equal(await useGame.getState().takeOver(),false);
    assert.equal(await useGame.getState().restorePrevious(kickoff.id),false);
    await Promise.all([flushSaves(),useGame.getState().saveNow()]);
    assert.ok(await retry);
    assert.equal(useGame.getState().state?.phase,"regular");
    assert.equal(savePending(),false);
    assert.equal((await save.loadGame(kickoff.id))?.phase,"regular");
    console.log("ok    kickoff committed before publication, retry and stale revision protected");
    await tabLockTwoClients();
    await persistRequest();
    console.log("SAVE SAFETY PASSED");
  } finally {
    fakeDb.uninstall();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
