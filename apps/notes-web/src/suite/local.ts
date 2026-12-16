// Only ciphertext, opaque IDs and transport state belong in this store.
const db = new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open("prefill-drive", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("pending");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function transaction<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>) {
  const tx = (await db).transaction("pending", mode);
  const request = op(tx.objectStore("pending"));
  return new Promise<T>((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
export const local = {
  get: <T>(key: string) => transaction<T | undefined>("readonly", (s) => s.get(key)),
  put: (key: string, value: unknown) => transaction("readwrite", (s) => s.put(value, key)),
  remove: (key: string) => transaction("readwrite", (s) => s.delete(key)),
  keys: (prefix: string) => transaction("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"))),
};
