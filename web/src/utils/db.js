// 基于 IndexedDB 的大容量离线存储层（兼容 Web 与 Android Capacitor WebView）

const DB_NAME = 'dongxiu_store_db_v2';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_IMAGES = 'images';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV);
      if (!db.objectStoreNames.contains(STORE_IMAGES)) db.createObjectStore(STORE_IMAGES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function kvGet(key, fallback = null) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve(req.result === undefined ? fallback : req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return fallback;
  }
}

export async function kvSet(key, value) {
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    const req = tx.objectStore(STORE_KV).put(JSON.parse(JSON.stringify(value)), key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalImage(name, blob) {
  if (!name || !blob) return;
  const db = await openDb();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_IMAGES, 'readwrite');
    const req = tx.objectStore(STORE_IMAGES).put(blob, name);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getLocalImage(name) {
  if (!name) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readonly');
      const req = tx.objectStore(STORE_IMAGES).get(name);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalImage(name) {
  if (!name) return;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      const req = tx.objectStore(STORE_IMAGES).delete(name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {}
}

export async function renameLocalImage(oldName, newName) {
  if (!oldName || !newName || oldName === newName) return;
  const blob = await getLocalImage(oldName);
  if (blob) {
    await saveLocalImage(newName, blob);
    await deleteLocalImage(oldName);
  }
}
