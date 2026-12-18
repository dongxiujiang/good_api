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
    debugResultShot: '',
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

function loadCanvasImage(src) {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function truncateText(ctx, text, maxWidth) {
  const s = String(text || '');
  if (!s) return '';
  if (ctx.measureText(s).width <= maxWidth) return s;
  let out = s;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

/**
 * 调试模式自动截取「识图结果带框长图」：
 * 用离屏 Canvas 直接绘制：顶部原图 + 所有商品彩色定位框(#1..#N) + 底部全部商品卡片明细
 * （含 1:1 封面缩略图、品名、分类/建议分类、规格、指纹维度、重复提示与 OCR 原文），
 * 压缩至 <= 355KB JPEG 存入 currentSession.debugResultShot，关闭调试模式时自动随日志上传。
 */
export async function captureDebugResultShot({
  photoDataUrl = '',
  items = [],
  modelName = '',
  scene = '',
  summaryText = '',
} = {}) {
  if (!debugState.active || !currentSession) return '';
  if (typeof document === 'undefined' || typeof Image === 'undefined') return '';
  if (!photoDataUrl && (!Array.isArray(items) || items.length === 0)) return '';

  try {
    const list = Array.isArray(items) ? items.slice(0, 16) : [];
    const [photoImg, ...cropImgs] = await Promise.all([
      loadCanvasImage(photoDataUrl),
      ...list.map((it) => loadCanvasImage(it?.cropBase64 || '')),
    ]);
    if (!currentSession) return '';

    const W = 720;
    const PAD = 16;
    const INNER_W = W - PAD * 2;
    const HEADER_H = 54;
    let photoDrawW = INNER_W;
    let photoDrawH = 0;
    if (photoImg) {
      const nw = photoImg.naturalWidth || photoImg.width || 1;
      const nh = photoImg.naturalHeight || photoImg.height || 1;
      const scale = Math.min(INNER_W / nw, 540 / nh);
      photoDrawW = Math.max(1, Math.round(nw * scale));
      photoDrawH = Math.max(1, Math.round(nh * scale));
    }
    const SCENE_H = scene ? 34 : 0;
    const ROW_H = 98;
    const ROW_GAP = 10;
    const listH = list.length > 0 ? list.length * ROW_H + Math.max(0, list.length - 1) * ROW_GAP : 44;
    const totalH = HEADER_H + (photoDrawH > 0 ? PAD + photoDrawH : 0) + (SCENE_H ? 10 + SCENE_H : 0) + PAD + listH + PAD;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = Math.min(totalH, 3200);
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // 背景
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 顶部信息栏
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(0, 0, W, HEADER_H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px sans-serif';
    const selCount = list.filter((it) => it?.selected).length;
    const headerTitle = `调试自动截屏 · ${modelName || '识图结果'}（共 ${items.length} 件，已选 ${selCount} 件）`;
    ctx.fillText(truncateText(ctx, headerTitle, INNER_W), PAD, 24);
    ctx.fillStyle = '#ccfbf1';
    ctx.font = '13px sans-serif';
    const subLine = summaryText || `截图时间 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
    ctx.fillText(truncateText(ctx, subLine, INNER_W), PAD, 44);

    let y = HEADER_H + PAD;

    // 1. 原图 + 彩色商品定位框与编号标签
    if (photoImg && photoDrawH > 0) {
      const photoX = Math.round((W - photoDrawW) / 2);
      ctx.fillStyle = '#111827';
      ctx.fillRect(photoX - 2, y - 2, photoDrawW + 4, photoDrawH + 4);
      ctx.drawImage(photoImg, photoX, y, photoDrawW, photoDrawH);

      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        const b = it?.box;
        if (!b || !(b.w > 0) || !(b.h > 0)) continue;
        const bx = photoX + Math.round(b.x * photoDrawW);
        const by = y + Math.round(b.y * photoDrawH);
        const bw = Math.max(8, Math.round(b.w * photoDrawW));
        const bh = Math.max(8, Math.round(b.h * photoDrawH));
        const strokeColor = it.duplicate ? '#f59e0b' : '#10b981';

        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 3;
        ctx.strokeRect(bx, by, bw, bh);

        const tag = `#${it.index || i + 1}`;
        ctx.font = 'bold 14px sans-serif';
        const tw = Math.ceil(ctx.measureText(tag).width) + 10;
        const th = 20;
        ctx.fillStyle = strokeColor;
        ctx.fillRect(bx, Math.max(y, by), tw, th);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(tag, bx + 5, Math.max(y, by) + 15);
      }
      y += photoDrawH + 10;
    }

    // 2. 场景摘要
    if (SCENE_H > 0) {
      ctx.fillStyle = '#ecfdf5';
      ctx.fillRect(PAD, y, INNER_W, SCENE_H);
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 1;
      ctx.strokeRect(PAD, y, INNER_W, SCENE_H);
      ctx.fillStyle = '#065f46';
      ctx.font = '13px sans-serif';
      ctx.fillText(truncateText(ctx, `场景：${scene}`, INNER_W - 16), PAD + 8, y + 21);
      y += SCENE_H + 10;
    } else {
      y += 6;
    }

    // 3. 商品识别结果卡片列表
    if (list.length === 0) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(PAD, y, INNER_W, 44);
      ctx.fillStyle = '#6b7280';
      ctx.font = '14px sans-serif';
      ctx.fillText('未检出商品', PAD + 14, y + 27);
    } else {
      for (let i = 0; i < list.length; i++) {
        if (y + ROW_H > canvas.height) break;
        const it = list[i];
        const cropImg = cropImgs[i];

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(PAD, y, INNER_W, ROW_H);
        ctx.strokeStyle = it.duplicate ? '#fcd34d' : '#d1fae5';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(PAD, y, INNER_W, ROW_H);

        // 左侧 1:1 缩略图
        const thumbSize = 76;
        const tx = PAD + 10;
        const ty = y + 11;
        ctx.fillStyle = '#f3f4f6';
        ctx.fillRect(tx, ty, thumbSize, thumbSize);
        if (cropImg) {
          ctx.drawImage(cropImg, tx, ty, thumbSize, thumbSize);
        }
        ctx.fillStyle = it.duplicate ? '#f59e0b' : '#10b981';
        ctx.fillRect(tx, ty, 26, 18);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`#${it.index || i + 1}`, tx + 4, ty + 13);

        // 右侧三行文字
        const textX = tx + thumbSize + 12;
        const textMaxW = W - PAD - textX - 10;

        // 行1：勾选状态 + 品名
        ctx.fillStyle = '#111827';
        ctx.font = 'bold 17px sans-serif';
        const mark = it.selected ? '☑' : '☐';
        ctx.fillText(truncateText(ctx, `${mark} ${it.name || '(未命名)'}`, textMaxW), textX, y + 27);

        // 行2：分类 + 规格 + 指纹维度
        const catText = it.category
          ? `分类:${it.category}`
          : (it.suggestedCategory ? `建议分类:${it.suggestedCategory}` : '未分类');
        const specText = Array.isArray(it.attrs) && it.attrs.length > 0
          ? `  规格:${it.attrs.map((a) => a?.value || '').filter(Boolean).join('/')}`
          : '';
        const embLen = Array.isArray(it.embedding) ? it.embedding.length : 0;
        const embText = embLen > 0 ? `  指纹:${embLen}维` : '';
        ctx.fillStyle = '#0f766e';
        ctx.font = '13px sans-serif';
        ctx.fillText(truncateText(ctx, `${catText}${specText}${embText}`, textMaxW), textX, y + 53);

        // 行3：重复告警 或 OCR 原文
        if (it.duplicate) {
          ctx.fillStyle = '#dc2626';
          ctx.font = '13px sans-serif';
          const dupMsg = `⚠ ${it.duplicate.reason || '重复'}${it.duplicate.goods?.name ? `: ${it.duplicate.goods.name}` : ''}`;
          ctx.fillText(truncateText(ctx, dupMsg, textMaxW), textX, y + 79);
        } else {
          ctx.fillStyle = '#4b5563';
          ctx.font = '12px sans-serif';
          const ocrPreview = String(it.ocrText || '').replace(/\s+/g, ' ').trim();
          ctx.fillText(truncateText(ctx, ocrPreview ? `OCR: ${ocrPreview}` : 'OCR: (无文字)', textMaxW), textX, y + 79);
        }

        y += ROW_H + ROW_GAP;
      }
    }

    let shot = canvas.toDataURL('image/jpeg', 0.78);
    if (shot.length > 345 * 1024) {
      shot = canvas.toDataURL('image/jpeg', 0.62);
    }
    if (shot.length > 345 * 1024) {
      shot = canvas.toDataURL('image/jpeg', 0.46);
    }
    if (shot.length <= 355 * 1024 && currentSession) {
      currentSession.debugResultShot = shot;
      schedulePersistActive();
      recordDebugEvent('debug.screenshot', `已自动截取识图结果长图（${Math.round(shot.length / 1024)}KB，${list.length} 件）`, {
        width: canvas.width,
        height: canvas.height,
        bytes: shot.length,
        itemCount: list.length,
      });
      return shot;
    }
    return '';
  } catch {
    return '';
  }
}
