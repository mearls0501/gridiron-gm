/**
 * In-memory IndexedDB for the store tests. Test-only: nothing in the app
 * imports it.
 *
 * It keeps the parts of the contract `save.ts` relies on: requests in a
 * transaction run in order, a request can queue another from its success
 * handler, `oncomplete` fires once every request has settled, and a failed
 * request aborts the whole transaction so none of its writes land (a
 * transaction is all-or-nothing, which is what makes the backup slot safe).
 *
 * It also models the open/upgrade handshake: the database has a version, an
 * `open` at a higher one fires `onupgradeneeded` (where the store may create
 * object stores), and an `open` at a lower one fails with `VersionError`, as a
 * browser does. By default it starts at version 1 with `saves` and `meta`,
 * the database the shipped build has been creating.
 */

type Row = unknown;
export type FakeStores = Map<string, Map<IDBValidKey, Row>>;

export interface FakeIndexedDb {
  stores: FakeStores;
  /** Every write that reached a committed transaction, in order. */
  log: string[];
  /** The writes of each committed transaction, one entry per transaction. */
  commits: string[][];
  /** Every read request (`get saves <key>`, `getAllKeys meta`), in order. */
  reads: string[];
  /** The version each `open` asked for, in order. */
  opens: number[];
  /** The database's current version. */
  version(): number;
  /** Make the next `put`/`add` into `store` fail with this DOMException name. */
  failNextWrite(store: string, name: string): void;
  install(): void;
  uninstall(): void;
}

export interface FakeIndexedDbOptions {
  /** The version the database is already at (0: it does not exist yet). */
  version?: number;
}

export function createFakeIndexedDb(
  storeNames: readonly string[] = ["saves", "meta"],
  opts: FakeIndexedDbOptions = {},
): FakeIndexedDb {
  const stores: FakeStores = new Map(storeNames.map((n) => [n, new Map()]));
  const log: string[] = [];
  const commits: string[][] = [];
  const reads: string[] = [];
  const opens: number[] = [];
  let version = opts.version ?? 1;
  const failing = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");

  const db = {
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore(name: string) {
      if (stores.has(name)) throw new DOMException(`Store ${name} exists`, "ConstraintError");
      stores.set(name, new Map());
      return {};
    },
    onversionchange: null as unknown,
    onclose: null as unknown,
    close() {},
    transaction(names: string | string[], _mode?: IDBTransactionMode) {
      const scope = Array.isArray(names) ? names : [names];
      // Each transaction writes to an overlay; only a completed one publishes it.
      const DELETED = Symbol("deleted");
      const work = new Map(scope.map((n) => {
        if (!stores.has(n)) throw new DOMException(`No store ${n}`, "NotFoundError");
        return [n, new Map<IDBValidKey, unknown>()] as const;
      }));
      const pendingLog: string[] = [];
      let outstanding = 0;
      let finished = false;
      let checkQueued = false;
      const t = {
        error: null as DOMException | null,
        oncomplete: null as null | ((e: Event) => void),
        onabort: null as null | ((e: Event) => void),
        onerror: null as null | ((e: Event) => void),
        abort() {
          if (finished) return;
          finished = true;
          if (!t.error) t.error = new DOMException("The transaction was aborted.", "AbortError");
          queueMicrotask(() => t.onabort?.(new Event("abort")));
        },
        commit() {},
        objectStore(name: string) {
          const overlay = work.get(name);
          if (!overlay) throw new DOMException(`${name} is not in this transaction`, "NotFoundError");
          const base = () => stores.get(name)!;
          const read = (key: IDBValidKey) => {
            if (overlay.has(key)) {
              const v = overlay.get(key);
              return v === DELETED ? undefined : v;
            }
            return base().get(key);
          };
          const has = (key: IDBValidKey) => read(key) !== undefined;
          const keys = () => {
            const all = new Set<IDBValidKey>([...base().keys(), ...overlay.keys()]);
            return [...all].filter(has);
          };
          const keyOf = (value: { id?: string }, key?: IDBValidKey) => key ?? value.id!;
          const write = (value: { id?: string }, key: IDBValidKey | undefined, insert: boolean) =>
            request(() => {
              const id = keyOf(value, key);
              const fail = failing.get(name);
              if (fail) {
                failing.delete(name);
                throw new DOMException(`${fail} (injected)`, fail);
              }
              if (insert && has(id)) throw new DOMException("Key already exists", "ConstraintError");
              overlay.set(id, structuredClone(value));
              pendingLog.push(`${insert ? "add" : "put"} ${name} ${String(id)}`);
              return id;
            });
          return {
            get: (key: IDBValidKey) => request(() => {
              reads.push(`get ${name} ${String(key)}`);
              return structuredClone(read(key));
            }),
            getAllKeys: () => request(() => {
              reads.push(`getAllKeys ${name}`);
              return keys();
            }),
            delete: (key: IDBValidKey) => request(() => {
              overlay.set(key, DELETED);
              pendingLog.push(`delete ${name} ${String(key)}`);
            }),
            put: (value: { id?: string }, key?: IDBValidKey) => write(value, key, false),
            add: (value: { id?: string }) => write(value, undefined, true),
          };
        },
      };
      const maybeComplete = () => {
        if (checkQueued) return;
        checkQueued = true;
        // Two hops: a success handler that queues another request runs first.
        queueMicrotask(() => queueMicrotask(() => {
          checkQueued = false;
          if (finished || outstanding > 0) return;
          finished = true;
          for (const [n, overlay] of work) {
            const data = stores.get(n)!;
            for (const [k, v] of overlay) {
              if (v === DELETED) data.delete(k);
              else data.set(k, v);
            }
          }
          log.push(...pendingLog);
          if (pendingLog.length) commits.push([...pendingLog]);
          t.oncomplete?.(new Event("complete"));
        }));
      };
      function request(action: () => unknown): IDBRequest {
        if (finished) throw new DOMException("The transaction has finished.", "TransactionInactiveError");
        const req = {} as IDBRequest;
        outstanding++;
        queueMicrotask(() => {
          if (finished) return;
          try {
            Object.assign(req, { result: action() });
            req.onsuccess?.call(req, new Event("success"));
          } catch (error) {
            Object.assign(req, { error });
            req.onerror?.call(req, new Event("error"));
            t.error = error as DOMException;
            t.abort();
          } finally {
            outstanding--;
            maybeComplete();
          }
        });
        return req;
      }
      maybeComplete();
      return t;
    },
  };

  function openRequest(_name: string, requested?: number): IDBOpenDBRequest {
    const req = {} as IDBOpenDBRequest;
    const want = requested ?? Math.max(version, 1);
    opens.push(want);
    queueMicrotask(() => {
      if (want < version) {
        Object.assign(req, { error: new DOMException("The requested version is less than the existing version.", "VersionError") });
        req.onerror?.call(req, new Event("error"));
        return;
      }
      Object.assign(req, { result: db });
      if (want > version) {
        version = want;
        req.onupgradeneeded?.call(req, new Event("upgradeneeded") as IDBVersionChangeEvent);
      }
      req.onsuccess?.call(req, new Event("success"));
    });
    return req;
  }

  return {
    stores,
    log,
    commits,
    reads,
    opens,
    version: () => version,
    failNextWrite(store, name) {
      failing.set(store, name);
    },
    install() {
      Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: { open: openRequest } });
    },
    uninstall() {
      if (original) Object.defineProperty(globalThis, "indexedDB", original);
      else Reflect.deleteProperty(globalThis, "indexedDB");
    },
  };
}
