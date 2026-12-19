/**
 * 本地商品视觉指纹向量库（基于百度 PP-ShiTuV2 512维 L2归一化特征）
 * 1. 新品建档时自动沉淀封面 + 多角度样本图的特征向量
 * 2. 一拍多识时 5ms 内完成本地以图搜图，秒认店铺已有商品（免调大模型）
 * 3. 为后续「视频识别顾客拿取商品并计价」直接提供离线检索底库
 */

const DB_NAME = 'dongxiu_visual_index_v1';
const STORE_NAME = 'product_vectors';
const DB_VERSION = 1;

let dbPromiseCache = null;
const storeRecordsCache = new Map();

function openIndexDb() {
  if (dbPromiseCache) return dbPromiseCache;
  dbPromiseCache = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromiseCache = null;
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const os = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        os.createIndex('storeId', 'storeId', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { dbPromiseCache = null; };
      resolve(db);
    };
    req.onerror = () => {
      dbPromiseCache = null;
      reject(req.error || new Error('Failed to open visual index DB'));
    };
  });
  return dbPromiseCache;
}

async function loadStoreRecords(sid) {
  if (storeRecordsCache.has(sid)) {
    return storeRecordsCache.get(sid);
  }
  const db = await openIndexDb();
  const records = await new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const idx = tx.objectStore(STORE_NAME).index('storeId');
    const req = idx.getAll(sid);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
    req.onerror = () => resolve([]);
  });
  storeRecordsCache.set(sid, records);
  return records;
}

export function normalizeVector(raw) {
  if (!Array.isArray(raw) && !(raw instanceof Float32Array)) return null;
  const len = raw.length;
  if (len < 64) return null;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const v = Number(raw[i]) || 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-6) return null;
  const out = new Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = (Number(raw[i]) || 0) / norm;
  }
  return out;
}

export function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length || vecA.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
  }
  return dot;
}

export async function upsertProductVectors(storeId, product, rawVectors = []) {
  const sid = String(storeId || 'default');
  const name = String(product?.name || '').trim();
  if (!name) return false;

  const normalizedList = [];
  for (const rv of rawVectors) {
    const nv = normalizeVector(rv);
    if (nv) normalizedList.push(nv);
  }
  if (normalizedList.length === 0) return false;

  try {
    const db = await openIndexDb();
    const key = `${sid}::${product?.id || name.toLowerCase()}`;
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const os = tx.objectStore(STORE_NAME);
      const getReq = os.get(key);
      getReq.onsuccess = () => {
        const prev = getReq.result;
        const merged = Array.isArray(prev?.vectors) ? [...prev.vectors] : [];
        for (const nv of normalizedList) {
          const tooClose = merged.some((old) => cosineSimilarity(old, nv) > 0.985);
          if (!tooClose) merged.push(nv);
        }
        const record = {
          key,
          storeId: sid,
          goodsId: product?.id || prev?.goodsId || '',
          name,
          category: String(product?.category || prev?.category || '').trim(),
          code: String(product?.code || prev?.code || '').trim(),
          price: Number(product?.price) || Number(prev?.price) || 0,
          vectors: merged.slice(-16),
          updatedAt: Date.now(),
        };
        os.put(record);
      };
      tx.oncomplete = () => {
        storeRecordsCache.delete(sid);
        resolve(true);
      };
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function searchSimilarProduct(storeId, rawQueryVec, threshold = 0.76) {
  const queryVec = normalizeVector(rawQueryVec);
  if (!queryVec) return null;
  const sid = String(storeId || 'default');

  try {
    const records = await loadStoreRecords(sid);

    let best = null;
    for (const rec of records) {
      if (!Array.isArray(rec.vectors) || rec.vectors.length === 0) continue;
      let maxSim = 0;
      for (const v of rec.vectors) {
        const sim = cosineSimilarity(queryVec, v);
        if (sim > maxSim) maxSim = sim;
      }
      if (maxSim >= threshold && (!best || maxSim > best.score)) {
        best = {
          goodsId: rec.goodsId,
          name: rec.name,
          category: rec.category,
          code: rec.code,
          price: rec.price,
          score: maxSim,
          vectorCount: rec.vectors.length,
        };
      }
    }
    return best;
  } catch {
    return null;
  }
}

export async function getVisualIndexStats(storeId) {
  const sid = String(storeId || 'default');
  try {
    const records = await loadStoreRecords(sid);
    let vectorCount = 0;
    for (const r of records) {
      if (Array.isArray(r.vectors)) vectorCount += r.vectors.length;
    }
    return { productCount: records.length, vectorCount };
  } catch {
    return { productCount: 0, vectorCount: 0 };
  }
}
