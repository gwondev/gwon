// 하던 일을 이 기기에 저장한다(IndexedDB). 서버로는 보내지 않는다.
const open = () =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open("ilson", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("work");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function withStore(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("work", mode);
      const req = fn(tx.objectStore("work"));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// 비공개 창처럼 저장소를 쓸 수 없는 곳에서도 서비스는 돌아가야 한다.
const quietly = (p) => p.catch(() => null);
export const saveWork = (work) => quietly(withStore("readwrite", (s) => s.put(work, "current")));
export const loadWork = () => quietly(withStore("readonly", (s) => s.get("current")));
export const clearWork = () => quietly(withStore("readwrite", (s) => s.delete("current")));
