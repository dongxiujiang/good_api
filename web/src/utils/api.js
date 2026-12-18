// 后端 API 封装（多商家 + 多门店 + 鉴权）
import { Capacitor } from '@capacitor/core';

export function getDefaultApiBase() {
  if (Capacitor.isNativePlatform()) {
    return 'https://dongxiu.fun';
  }
  if (typeof window !== 'undefined' && /^https?:/.test(window.location.protocol)) {
    return '';
  }
  return 'https://dongxiu.fun';
}

function buildUrl(base, path) {
  const b = String(base || '').replace(/\/+$/, '');
  return `${b}${path}`;
}

async function requestJson(base, path, { token = '', storeId = '', timeoutMs = 12000, ...options } = {}) {
  const headers = {
    ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(storeId ? { 'X-Store-Id': storeId } : {}),
    ...(options.headers || {}),
  };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(buildUrl(base, path), {
      ...options,
      credentials: 'include',
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    });
    const data = await resp.json().catch(() => ({ code: 1, message: `HTTP ${resp.status}` }));
    if (!resp.ok || data.code !== 0) {
      const err = new Error(data.message || `请求失败 (${resp.status})`);
      err.status = resp.status;
      throw err;
    }
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const api = {
  health(base) {
    return requestJson(base, '/api/health', { timeoutMs: 4500 });
  },
  getAppInfo(base) {
    return requestJson(base, '/api/app-info');
  },

  // 认证与账号
  me(base, token) {
    return requestJson(base, '/api/auth/me', { token });
  },
  sendCode(base, payload) {
    return requestJson(base, '/api/auth/send-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  register(base, payload) {
    return requestJson(base, '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(base, { account, password }) {
    return requestJson(base, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ account, password }),
    });
  },
  resetPassword(base, { email, code, newPassword }) {
    return requestJson(base, '/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, code, newPassword }),
    });
  },
  logout(base, token) {
    return requestJson(base, '/api/auth/logout', { method: 'POST', token });
  },
  changePassword(base, token, payload) {
    return requestJson(base, '/api/auth/change-password', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    });
  },
  changeEmail(base, token, { password, newEmail, code }) {
    return requestJson(base, '/api/auth/change-email', {
      method: 'POST',
      token,
      body: JSON.stringify({ password, newEmail, code }),
    });
  },
  changePhone(base, token, { password, newPhone, code }) {
    return requestJson(base, '/api/auth/change-phone', {
      method: 'POST',
      token,
      body: JSON.stringify({ password, newPhone, code }),
    });
  },

  // 门店管理
  listStores(base, token) {
    return requestJson(base, '/api/stores', { token });
  },
  createStore(base, token, { name, copyFromStoreId = '' }) {
    return requestJson(base, '/api/stores', {
      method: 'POST',
      token,
      body: JSON.stringify({ name, copyFromStoreId }),
    });
  },
  renameStore(base, token, { storeId, name }) {
    return requestJson(base, '/api/stores/rename', {
      method: 'POST',
      token,
      body: JSON.stringify({ storeId, name }),
    });
  },
  deleteStore(base, token, { storeId }) {
    return requestJson(base, '/api/stores/delete', {
      method: 'POST',
      token,
      body: JSON.stringify({ storeId }),
    });
  },
  shareStore(base, token, { storeId, enabled }) {
    return requestJson(base, '/api/stores/share', {
      method: 'POST',
      token,
      body: JSON.stringify({ storeId, enabled }),
    });
  },
  getPublicStore(base, shareCode) {
    return requestJson(base, `/api/public/store/${encodeURIComponent(shareCode)}`);
  },
  publicImageUrl(base, shareCode, filename) {
    const b = String(base || '').replace(/\/+$/, '');
    return `${b}/api/public/store/${encodeURIComponent(shareCode)}/image/${encodeURIComponent(filename)}`;
  },

  // 商品备份与流水（均带 token + storeId）
  listBackups(base, ctx) {
    return requestJson(base, '/api/backups', ctx);
  },
  downloadBackup(base, ctx, name) {
    return requestJson(base, `/api/download?name=${encodeURIComponent(name)}`, ctx);
  },
  uploadBackup(base, ctx, { backupName, goodsList, categories }) {
    return requestJson(base, '/api/upload', {
      ...ctx,
      method: 'POST',
      body: JSON.stringify({
        backupName,
        goodsList,
        categories,
        totalCount: goodsList.length,
      }),
    });
  },
  uploadImage(base, ctx, { backupName, goodsId, file, filename }) {
    const fd = new FormData();
    fd.append('backupName', backupName);
    if (goodsId) fd.append('goodsId', goodsId);
    fd.append('file', file, filename);
    return requestJson(base, '/api/upload/image', {
      ...ctx,
      method: 'POST',
      body: fd,
    });
  },
  deleteBackup(base, ctx, { name, password }) {
    return requestJson(base, '/api/delbackup', {
      ...ctx,
      method: 'POST',
      body: JSON.stringify({ name, password }),
    });
  },
  setActiveBackup(base, ctx, name) {
    return requestJson(base, '/api/workspace/active', {
      ...ctx,
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },
  listSales(base, ctx) {
    return requestJson(base, '/api/sales', ctx);
  },
  addSale(base, ctx, record) {
    return requestJson(base, '/api/sales', {
      ...ctx,
      method: 'POST',
      body: JSON.stringify(record),
    });
  },
  analyzeBatchVision(base, ctx, { imageBase64, existingCategories = [] }) {
    return requestJson(base, '/api/vision/analyze-batch', {
      ...ctx,
      method: 'POST',
      timeoutMs: 42000,
      body: JSON.stringify({ imageBase64, existingCategories }),
    });
  },
  uploadDebugSession(base, ctx, payload) {
    return requestJson(base, '/api/debug/session', {
      ...ctx,
      method: 'POST',
      timeoutMs: 25000,
      body: JSON.stringify(payload),
    });
  },
  getDebugSession(base, ctx) {
    return requestJson(base, '/api/debug/session', ctx);
  },
  deleteDebugSession(base, ctx) {
    return requestJson(base, '/api/debug/session', {
      ...ctx,
      method: 'DELETE',
    });
  },
  imageUrl(base, { backupName, filename, storeId, token }) {
    if (!backupName || !filename) return '';
    const params = new URLSearchParams();
    if (storeId) params.set('storeId', storeId);
    if (token) params.set('token', token);
    const qs = params.toString();
    return buildUrl(
      base,
      `/api/images/${encodeURIComponent(backupName)}/images/${encodeURIComponent(filename)}${qs ? `?${qs}` : ''}`
    );
  },
};
