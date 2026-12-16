// 后端 API 封装（100% 兼容 dongxiu.fun/api/* 旧接口 + 新增工作库与流水接口）
import { Capacitor } from '@capacitor/core';

export function getDefaultApiBase() {
  if (Capacitor.isNativePlatform()) {
    return 'https://dongxiu.fun';
  }
  // 网页端同源部署直接走相对路径，本地开发由 Vite proxy 转发
  if (typeof window !== 'undefined' && /^https?:/.test(window.location.protocol)) {
    return '';
  }
  return 'https://dongxiu.fun';
}

function buildUrl(base, path) {
  const b = String(base || '').replace(/\/+$/, '');
  return `${b}${path}`;
}

async function requestJson(base, path, options = {}) {
  const resp = await fetch(buildUrl(base, path), {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await resp.json().catch(() => ({ code: 1, message: `HTTP ${resp.status}` }));
  if (!resp.ok || data.code !== 0) {
    throw new Error(data.message || `请求失败 (${resp.status})`);
  }
  return data;
}

export const api = {
  health(base) {
    return requestJson(base, '/api/health');
  },
  listBackups(base) {
    return requestJson(base, '/api/backups');
  },
  downloadBackup(base, name) {
    return requestJson(base, `/api/download?name=${encodeURIComponent(name)}`);
  },
  uploadBackup(base, { backupName, goodsList, categories }) {
    return requestJson(base, '/api/upload', {
      method: 'POST',
      body: JSON.stringify({
        backupName,
        goodsList,
        categories,
        totalCount: goodsList.length,
      }),
    });
  },
  uploadImage(base, { backupName, goodsId, file, filename }) {
    const fd = new FormData();
    fd.append('backupName', backupName);
    if (goodsId) fd.append('goodsId', goodsId);
    fd.append('file', file, filename);
    return requestJson(base, '/api/upload/image', {
      method: 'POST',
      body: fd,
    });
  },
  deleteBackup(base, { name, password }) {
    return requestJson(base, '/api/delbackup', {
      method: 'POST',
      body: JSON.stringify({ name, password }),
    });
  },
  setActiveBackup(base, name) {
    return requestJson(base, '/api/workspace/active', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },
  listSales(base) {
    return requestJson(base, '/api/sales');
  },
  addSale(base, record) {
    return requestJson(base, '/api/sales', {
      method: 'POST',
      body: JSON.stringify(record),
    });
  },
  getAppInfo(base) {
    return requestJson(base, '/api/app-info');
  },
  imageUrl(base, backupName, filename) {
    if (!backupName || !filename) return '';
    return buildUrl(base, `/api/images/${encodeURIComponent(backupName)}/images/${encodeURIComponent(filename)}`);
  },
};
