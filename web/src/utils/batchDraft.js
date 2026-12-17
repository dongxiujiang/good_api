// 拍照批量识别未入库草稿持久化（基于 IndexedDB，避免切出软件/后台回收导致识别页丢失）
import { kvGet, kvSet } from './db.js';

const DRAFT_KEY = 'dx_batch_recognize_draft_v1';
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24 小时有效期

export function getBatchDraftScope(storeObj) {
  const uid = storeObj?.user?.id || 'guest_offline';
  const sid = storeObj?.currentStoreId || 'local';
  return `${uid}::${sid}`;
}

export async function saveBatchDraft(draft) {
  try {
    if (!draft || typeof draft.photoPreview !== 'string' || !draft.photoPreview.startsWith('data:')) {
      return;
    }
    const payload = {
      scopeKey: String(draft.scopeKey || ''),
      savedAt: Date.now(),
      photoPreview: draft.photoPreview,
      items: Array.isArray(draft.items) ? draft.items : [],
      aiScene: String(draft.aiScene || ''),
      aiModelUsed: String(draft.aiModelUsed || ''),
      detectorMode: String(draft.detectorMode || ''),
      fallbackWholeImage: Boolean(draft.fallbackWholeImage),
      activeIndex: Number(draft.activeIndex) || 0,
    };
    await kvSet(DRAFT_KEY, payload);
  } catch (err) {
    console.warn('[batchDraft] save failed:', err?.message || err);
  }
}

export async function loadBatchDraft(expectedScopeKey = '') {
  try {
    const draft = await kvGet(DRAFT_KEY, null);
    if (!draft || typeof draft !== 'object') return null;
    if (!draft.savedAt || Date.now() - Number(draft.savedAt) > DRAFT_TTL_MS) {
      await clearBatchDraft();
      return null;
    }
    if (typeof draft.photoPreview !== 'string' || !draft.photoPreview.startsWith('data:')) {
      return null;
    }
    if (expectedScopeKey && draft.scopeKey && draft.scopeKey !== expectedScopeKey) {
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export async function clearBatchDraft() {
  try {
    await kvSet(DRAFT_KEY, null);
  } catch (err) {
    console.warn('[batchDraft] clear failed:', err?.message || err);
  }
}
