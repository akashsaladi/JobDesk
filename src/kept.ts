// What a phone keeps of the computer's answers, so jobs and reports open without it.
// One small table in the app's own storage; "Forget this computer" empties it.
const open = (() => {
  let db: Promise<IDBDatabase> | null = null;
  return () => (db ??= new Promise((ok, no) => {
    const r = indexedDB.open("jobdesk", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kept"); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { db = null; no(r.error); };
  }));
})();

async function table<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  return new Promise<T>((ok, no) => {
    const t = db.transaction("kept", mode);
    const r = f(t.objectStore("kept"));
    // A write counts once it is on disk, not when it was asked for.
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => no(t.error ?? r.error);
  });
}

// Storage can be full or blocked. The app then works as long as the computer is there.
export const kept = <T,>(key: string) => table<T | undefined>("readonly", (s) => s.get(key)).catch(() => undefined);
export const keep = (key: string, value: unknown) => table("readwrite", (s) => s.put(value, key)).then(() => true, () => false);
export const dropKept = () => table("readwrite", (s) => s.clear()).then(() => {}, () => {});
