import { reactive } from 'vue';
import { Capacitor } from '@capacitor/core';
import { api } from './api.js';

const STORAGE_PENDING_KEY = 'dongxiu_debug_pending_v1';
const STORAGE_LAST_META_KEY = 'dongxiu_debug_last_meta_v1';
const MAX_EVENTS = 1500;
const MAX_SERIALIZED_BYTES = 1800 * 1024; // ~1.8MB safety cap
const SENSITIVE_KEY_RE = /password|passwd|secret|token|authorization|apikey|api_key|cookie|credential/i;

export const debugState = reactive({
  active: false,
  uploading: false,
  eventCount: 0,
  errorCount: 0,
  startedAt: '',
  lastUploadedAt: '',
  lastUploadSize: 0,
  lastUploadCount: 0,
  pendingSession: false,
  pendingEventCount: 0,
  lastError: '',
});

let currentSession = null;
let approxBytes = 0;
let persistTimer = null;
let listenersAttached = false;

let origConsoleWarn = null;
let origConsoleError = null;
let origFetch = null;

function sanitizeValue(val, depth = 0) {
  if (val === null || val === undefined) return val;
  if (depth > 5) return '[MaxDepth]';
  if (typeof val === 'string') {
    if (val.startsWith('data:image/')) {
      return `[image:${val.length}chars]`;
    }
    if (val.length > 1500) {
      return `${val.slice(0, 1500)}...(len=${val.length})`;
    }
    return val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (val instanceof Error) {
    return {
      name: val.name,
      message: val.message,
      stack: typeof val.stack === 'string' ? val.stack.slice(0, 800) : '',
    };
  }
  if (Array.isArray(val)) {
    const out = [];
    const lim = Math.min(val.length, 40);
    for (let i = 0; i < lim; i++) {
      out.push(sanitizeValue(val[i], depth + 1));
    }
    if (val.length > lim) out.push(`...(+${val.length - lim} more)`);
    return out;
  }
  if (typeof val === 'object') {
    const out = {};
    const keys = Object.keys(val).slice(0, 40);
    for (const k of keys) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeValue(val[k], depth + 1);
      }
    }
    return out;
  }
  return String(val);
}

function sanitizeUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''), typeof window !== 'undefined' ? window.location.origin : 'https://dongxiu.fun');
    ['token', 'password', 'apiKey', 'key'].forEach((k) => {
      if (u.searchParams.has(k)) u.searchParams.set(k, 'REDACTED');
    });
    return `${u.pathname}${u.search}`;
  } catch {
    return String(rawUrl || '').slice(0, 200);
  }
}

function describeElement(el) {
  if (!el || !el.tagName) return null;
  const target = el.closest?.('button, a, input, select, textarea, [role="button"]') || el;
  const tag = String(target.tagName || '').toLowerCase();
  const type = target.getAttribute?.('type') || '';
  const isSensitiveInput = tag === 'input' && (type === 'password' || /pass|pwd|token|phone/i.test(target.name || target.id || ''));
  const rawText = (target.innerText || target.getAttribute?.('aria-label') || target.getAttribute?.('title') || target.getAttribute?.('placeholder') || '').replace(/\s+/g, ' ').trim();
  return {
    tag,
    type: type || undefined,
    id: target.id || undefined,
    text: isSensitiveInput ? '[SENSITIVE_INPUT]' : rawText.slice(0, 60),
    className: typeof target.className === 'string' ? target.className.split(/\s+/).slice(0, 3).join(' ') : undefined,
  };
}

function schedulePersistActive() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    if (!currentSession) return;
    try {
      const json = JSON.stringify({ ...currentSession, interrupted: true });
      if (json.length < 1200 * 1024) {
        localStorage.setItem(STORAGE_PENDING_KEY, json);
      }
    } catch {}
  }, 1500);
}

function saveLastUploadMeta() {
  try {
    localStorage.setItem(
      STORAGE_LAST_META_KEY,
      JSON.stringify({
        lastUploadedAt: debugState.lastUploadedAt,
        lastUploadSize: debugState.lastUploadSize,
        lastUploadCount: debugState.lastUploadCount,
      })
    );
  } catch {}
}

export function initDebugRecorder() {
  try {
    const rawMeta = localStorage.getItem(STORAGE_LAST_META_KEY);
    if (rawMeta) {
      const m = JSON.parse(rawMeta);
      debugState.lastUploadedAt = m.lastUploadedAt || '';
      debugState.lastUploadSize = Number(m.lastUploadSize) || 0;
      debugState.lastUploadCount = Number(m.lastUploadCount) || 0;
    }
  } catch {}
  try {
    const rawPending = localStorage.getItem(STORAGE_PENDING_KEY);
    if (rawPending) {
      const p = JSON.parse(rawPending);
      if (p && Array.isArray(p.events) && p.events.length > 0) {
        debugState.pendingSession = true;
        debugState.pendingEventCount = p.events.length;
      }
    }
  } catch {}
}

export function recordDebugEvent(category, message, data = null, level = 'info') {
  if (!debugState.active || !currentSession) return;
  const now = Date.now();
  const catStr = String(category || 'app');
  const lvlStr = String(level || 'info');
  const msgStr = String(message || '').slice(0, 300);

  // 对 5 秒内高频重复的 console.warn / console.error 做折叠去重，防止第三方插件刷爆事件槽
  if ((catStr === 'console.error' || catStr === 'console.warn') && currentSession.events.length > 0) {
    const prev = currentSession.events[currentSession.events.length - 1];
    if (prev && prev.cat === catStr && prev.msg === msgStr) {
      const prevTs = prev.lastTsMs || (currentSession.startedAtMs + prev.t);
      if (now - prevTs <= 5000) {
        prev.repeatCount = (prev.repeatCount || 1) + 1;
        prev.lastTsMs = now;
        prev.lastT = now - currentSession.startedAtMs;
        if (lvlStr === 'error') debugState.errorCount += 1;
        schedulePersistActive();
        return;
      }
    }
  }

  const entry = {
    t: now - currentSession.startedAtMs,
    ts: new Date(now).toISOString(),
    cat: catStr,
    lvl: lvlStr,
    msg: msgStr,
  };
  if (data !== null && data !== undefined) {
    entry.data = sanitizeValue(data, 0);
  }
  const est = JSON.stringify(entry).length;
  if (currentSession.events.length >= MAX_EVENTS || approxBytes + est > MAX_SERIALIZED_BYTES) {
    currentSession.truncated = true;
    // Drop oldest non-error event to preserve recent timeline
    const dropIdx = currentSession.events.findIndex((e) => e.lvl !== 'error');
    if (dropIdx >= 0) {
      const removed = currentSession.events.splice(dropIdx, 1)[0];
      approxBytes = Math.max(0, approxBytes - JSON.stringify(removed).length);
    } else {
      return;
    }
  }
  currentSession.events.push(entry);
  approxBytes += est;
  debugState.eventCount = currentSession.events.length;
  if (entry.lvl === 'error') {
    debugState.errorCount += 1;
  }
  schedulePersistActive();
}

function onDocClick(ev) {
  const desc = describeElement(ev.target);
  if (!desc) return;
  recordDebugEvent('ui.click', `${desc.tag}${desc.text ? `: ${desc.text}` : ''}`, desc, 'info');
}

function onDocChange(ev) {
  const target = ev.target;
  if (!target || !target.tagName) return;
  const tag = target.tagName.toLowerCase();
  if (tag !== 'select' && !(tag === 'input' && (target.type === 'checkbox' || target.type === 'radio'))) return;
  const desc = describeElement(target);
  recordDebugEvent('ui.change', `${tag} changed`, {
    ...desc,
    checked: target.type === 'checkbox' || target.type === 'radio' ? Boolean(target.checked) : undefined,
    value: tag === 'select' ? String(target.value || '').slice(0, 40) : undefined,
  });
}

function onWindowError(ev) {
  recordDebugEvent(
    'runtime.error',
    ev?.message || 'Uncaught error',
    {
      filename: ev?.filename,
      lineno: ev?.lineno,
      colno: ev?.colno,
      error: ev?.error ? sanitizeValue(ev.error) : undefined,
    },
    'error'
  );
}

function onUnhandledRejection(ev) {
  recordDebugEvent(
    'runtime.rejection',
    ev?.reason?.message || String(ev?.reason || 'Unhandled rejection'),
    { reason: sanitizeValue(ev?.reason) },
    'error'
  );
}

function attachListeners() {
  if (listenersAttached || typeof window === 'undefined') return;
  listenersAttached = true;

  document.addEventListener('click', onDocClick, true);
  document.addEventListener('change', onDocChange, true);
  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  origConsoleWarn = console.warn;
  origConsoleError = console.error;
  console.warn = (...args) => {
    try {
      recordDebugEvent('console.warn', args.map((a) => (typeof a === 'string' ? a : '')).filter(Boolean).join(' ').slice(0, 200) || 'warn', sanitizeValue(args), 'warn');
    } catch {}
    return origConsoleWarn.apply(console, args);
  };
  console.error = (...args) => {
    try {
      const joined = args.map((a) => (typeof a === 'string' ? a : (a?.message || ''))).filter(Boolean).join(' ').slice(0, 200);
      if (/user cancelled photos app/i.test(joined)) {
        recordDebugEvent('ui.cancel', '用户取消了拍照或选图', null, 'info');
      } else {
        recordDebugEvent('console.error', joined || 'error', sanitizeValue(args), 'error');
      }
    } catch {}
    return origConsoleError.apply(console, args);
  };

  if (typeof window.fetch === 'function') {
    origFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const rawUrl = typeof input === 'string' ? input : (input?.url || '');
      const cleanPath = sanitizeUrl(rawUrl);
      // Skip self-upload endpoint to prevent recursion
      if (cleanPath.includes('/api/debug/session')) {
        return origFetch(input, init);
      }
      const method = String(init?.method || (typeof input !== 'string' ? input?.method : '') || 'GET').toUpperCase();
      const t0 = Date.now();
      try {
        const resp = await origFetch(input, init);
        recordDebugEvent(
          'http',
          `${method} ${cleanPath} -> ${resp.status}`,
          { method, path: cleanPath, status: resp.status, ok: resp.ok, durationMs: Date.now() - t0 },
          resp.ok ? 'info' : 'warn'
        );
        return resp;
      } catch (err) {
        recordDebugEvent(
          'http.error',
          `${method} ${cleanPath} failed`,
          { method, path: cleanPath, durationMs: Date.now() - t0, error: err?.message || String(err) },
          'error'
        );
        throw err;
      }
    };
  }
}

function detachListeners() {
  if (!listenersAttached || typeof window === 'undefined') return;
  listenersAttached = false;

  document.removeEventListener('click', onDocClick, true);
  document.removeEventListener('change', onDocChange, true);
  window.removeEventListener('error', onWindowError);
  window.removeEventListener('unhandledrejection', onUnhandledRejection);

  if (origConsoleWarn) {
    console.warn = origConsoleWarn;
    origConsoleWarn = null;
  }
  if (origConsoleError) {
    console.error = origConsoleError;
    origConsoleError = null;
  }
  if (origFetch) {
    window.fetch = origFetch;
    origFetch = null;
  }
}

export function startDebugSession(meta = {}) {
  if (debugState.active) return;
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try { localStorage.removeItem(STORAGE_PENDING_KEY); } catch {}
  debugState.pendingSession = false;
  debugState.pendingEventCount = 0;
  debugState.lastError = '';

  const now = Date.now();
  const sessionId = `dbg_${now}_${Math.random().toString(36).slice(2, 8)}`;
  currentSession = {
    schemaVersion: 1,
    sessionId,
    startedAt: new Date(now).toISOString(),
    startedAtMs: now,
    endedAt: '',
    durationMs: 0,
    truncated: false,
    env: {
      isNative: Capacitor.isNativePlatform(),
      platform: Capacitor.getPlatform(),
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
      screen: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio || 1}` : '',
    },
    initialMeta: sanitizeValue(meta, 0),
    finalMeta: null,
    debugThumbnail: '',
    events: [],
  };
  approxBytes = 0;
  debugState.active = true;
  debugState.eventCount = 0;
  debugState.errorCount = 0;
  debugState.startedAt = currentSession.startedAt;

  attachListeners();
  recordDebugEvent('session', '调试模式已开启', { sessionId, ...sanitizeValue(meta, 0) });
}

async function uploadPayload(payload, { apiBase, token, storeId }) {
  debugState.uploading = true;
  debugState.lastError = '';
  try {
    const resp = await api.uploadDebugSession(apiBase, { token, storeId }, payload);
    const data = resp?.data || {};
    debugState.lastUploadedAt = data.receivedAt || new Date().toISOString();
    debugState.lastUploadSize = Number(data.sizeBytes) || JSON.stringify(payload).length;
    debugState.lastUploadCount = Array.isArray(payload.events) ? payload.events.length : 0;
    debugState.pendingSession = false;
    debugState.pendingEventCount = 0;
    try { localStorage.removeItem(STORAGE_PENDING_KEY); } catch {}
    saveLastUploadMeta();
    return { ok: true, data };
  } catch (err) {
    const msg = err?.message || '上传失败';
    debugState.lastError = msg;
    try {
      localStorage.setItem(STORAGE_PENDING_KEY, JSON.stringify(payload));
      debugState.pendingSession = true;
      debugState.pendingEventCount = Array.isArray(payload.events) ? payload.events.length : 0;
    } catch {}
    return { ok: false, error: msg };
  } finally {
    debugState.uploading = false;
  }
}

export async function stopAndUploadDebugSession({ apiBase, token, storeId, finalMeta = {} } = {}) {
  if (!debugState.active || !currentSession) {
    return { ok: false, error: '当前未开启调试模式' };
  }
  recordDebugEvent('session', '调试模式已关闭，准备上传');
  detachListeners();
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }

  const now = Date.now();
  const mergedFinalMeta = {
    ...(finalMeta || {}),
    storeId: (finalMeta && finalMeta.storeId) || storeId || '',
  };
  const cleanEvents = currentSession.events.map((e) => {
    if (!e || e.lastTsMs === undefined) return e;
    const copy = { ...e };
    delete copy.lastTsMs;
    return copy;
  });
  const payload = {
    ...currentSession,
    events: cleanEvents,
    endedAt: new Date(now).toISOString(),
    durationMs: Math.max(0, now - currentSession.startedAtMs),
    finalMeta: sanitizeValue(mergedFinalMeta, 0),
    stats: {
      eventCount: cleanEvents.length,
      errorCount: cleanEvents.reduce((acc, e) => acc + (e.lvl === 'error' ? (e.repeatCount || 1) : 0), 0),
      warnCount: cleanEvents.reduce((acc, e) => acc + (e.lvl === 'warn' ? (e.repeatCount || 1) : 0), 0),
      httpCount: cleanEvents.filter((e) => e.cat === 'http' || e.cat === 'http.error').length,
      visionCount: cleanEvents.filter((e) => String(e.cat).startsWith('vision')).length,
    },
  };
  delete payload.startedAtMs;

  currentSession = null;
  approxBytes = 0;
  debugState.active = false;
  debugState.startedAt = '';

  if (!token) {
    try {
      localStorage.setItem(STORAGE_PENDING_KEY, JSON.stringify(payload));
      debugState.pendingSession = true;
      debugState.pendingEventCount = payload.events.length;
    } catch {}
    debugState.lastError = '当前未登录，已暂存本地，登录后可一键上传';
    return { ok: false, error: debugState.lastError };
  }

  return await uploadPayload(payload, { apiBase, token, storeId });
}

export async function retryUploadPendingDebugSession({ apiBase, token, storeId } = {}) {
  if (!token) {
    return { ok: false, error: '请先登录后再上传调试数据' };
  }
  try {
    const raw = localStorage.getItem(STORAGE_PENDING_KEY);
    if (!raw) {
      debugState.pendingSession = false;
      debugState.pendingEventCount = 0;
      return { ok: false, error: '本地无待上传的调试记录' };
    }
    const payload = JSON.parse(raw);
    return await uploadPayload(payload, { apiBase, token, storeId });
  } catch (err) {
    return { ok: false, error: err?.message || '读取本地待上传记录失败' };
  }
}

export function attachDebugThumbnail(dataUrl) {
  if (!debugState.active || !currentSession || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return;
  if (typeof Image === 'undefined' || typeof document === 'undefined') return;
  try {
    const img = new Image();
    img.onload = () => {
      try {
        if (!currentSession) return;
        const maxSide = 720;
        let w = img.naturalWidth || img.width || 1;
        let h = img.naturalHeight || img.height || 1;
        if (w > maxSide || h > maxSide) {
          const r = Math.min(maxSide / w, maxSide / h);
          w = Math.max(1, Math.round(w * r));
          h = Math.max(1, Math.round(h * r));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const thumb = canvas.toDataURL('image/jpeg', 0.65);
        if (thumb.length <= 200 * 1024) {
          currentSession.debugThumbnail = thumb;
          schedulePersistActive();
        }
      } catch {}
    };
    img.src = dataUrl;
  } catch {}
}

export function discardPendingDebugSession() {
  try { localStorage.removeItem(STORAGE_PENDING_KEY); } catch {}
  debugState.pendingSession = false;
  debugState.pendingEventCount = 0;
  debugState.lastError = '';
}
