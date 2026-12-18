import { reactive } from 'vue';
import { recordDebugEvent } from './debugRecorder.js';
import { Capacitor } from '@capacitor/core';
import { api, getDefaultApiBase } from './api.js';
import { kvGet, kvSet, saveLocalImage, getLocalImage, deleteLocalImage, renameLocalImage } from './db.js';
import {
  updateBiometricUserSnapshot,
  verifyAndReadBiometricCredentials,
} from './biometric.js';
import {
  DEFAULT_CATEGORIES,
  computeProfit,
  generateGoodsId,
  generateImageFileName,
  normalizeImageName,
} from './calc.js';

const imageUrlCache = reactive({});

export const store = reactive({
  ready: false,
  isNative: Capacitor.isNativePlatform(),
  apiBase: getDefaultApiBase(),
  autoCloudSave: !Capacitor.isNativePlatform(),
  deductStockOnSale: true,

  // 商家账号与多门店状态
  user: null,
  token: '',
  lastAccount: typeof localStorage !== 'undefined' ? localStorage.getItem('dx_last_account') || '' : '',
  currentStoreId: '',
  offlineGuestMode: false, // 仅安卓端未登录时可显式进入纯本地离线模式

  activeBackup: '',
  backups: [],
  goodsList: [],
  categories: [...DEFAULT_CATEGORIES],
  sales: [],
  appInfo: { available: false, version: '2.1.0' },

  serverOnline: false,
  syncing: false,
  progressText: '',
  progressPercent: 0,

  activeTab: 'goods', // 'goods' | 'add' | 'settlement' | 'backup'
  editContext: null,
  previewImageUrl: '',
  previewImageTitle: '',
  batchRecognizeOpen: false,
  batchRecognizeBackHandler: null,

  toast: { visible: false, message: '', type: 'info' },
});

let toastTimer = null;
export function showToast(message, type = 'info', duration = 2600) {
  recordDebugEvent('ui.toast', String(message || ''), { type }, type === 'error' ? 'error' : 'info');
  store.toast.message = message;
  store.toast.type = type;
  store.toast.visible = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    store.toast.visible = false;
  }, duration);
}

function getAuthCtx() {
  return { token: store.token, storeId: store.currentStoreId };
}

function scopePrefix() {
  const uid = store.user?.id || 'guest_offline';
  const sid = store.currentStoreId || 'local';
  return `${uid}::${sid}`;
}

function scopedImgKey(name) {
  return `${scopePrefix()}::${name}`;
}

export function getCurrentStore() {
  const list = store.user?.stores || [];
  return list.find((s) => s.id === store.currentStoreId) || list[0] || null;
}

export function getImageSrc(goods) {
  const name = normalizeImageName(goods?.image || goods?.imageFileName);
  if (!name) return '';
  if (name.startsWith('data:') || name.startsWith('blob:') || name.startsWith('http://') || name.startsWith('https://')) {
    return name;
  }
  const cacheKey = `${scopePrefix()}::${store.activeBackup || 'local'}::${name}`;
  if (imageUrlCache[cacheKey]) return imageUrlCache[cacheKey];

  getLocalImage(scopedImgKey(name)).then((blob) => {
    if (blob) {
      imageUrlCache[cacheKey] = URL.createObjectURL(blob);
    } else if (store.activeBackup && store.user) {
      imageUrlCache[cacheKey] = api.imageUrl(store.apiBase, {
        backupName: store.activeBackup,
        filename: name,
        storeId: store.currentStoreId,
        token: store.isNative ? store.token : '',
      });
    }
  });

  if (store.activeBackup && store.user) {
    return api.imageUrl(store.apiBase, {
      backupName: store.activeBackup,
      filename: name,
      storeId: store.currentStoreId,
      token: store.isNative ? store.token : '',
    });
  }
  return '';
}

export async function setLocalImageCache(name, blob) {
  await saveLocalImage(scopedImgKey(name), blob);
  const url = URL.createObjectURL(blob);
  const key = `${scopePrefix()}::${store.activeBackup || 'local'}::${name}`;
  imageUrlCache[key] = url;
}

async function persistGlobalSettings() {
  if (typeof localStorage !== 'undefined' && store.lastAccount) {
    try {
      localStorage.setItem('dx_last_account', store.lastAccount);
    } catch {}
  }
  await kvSet('global_settings_v21', {
    apiBase: store.apiBase,
    token: store.token,
    lastAccount: store.lastAccount,
    cachedUser: store.user ? JSON.parse(JSON.stringify(store.user)) : null,
    currentStoreId: store.currentStoreId,
    autoCloudSave: store.autoCloudSave,
    deductStockOnSale: store.deductStockOnSale,
  });
  if (store.user) {
    updateBiometricUserSnapshot(store.user, store.currentStoreId);
  }
}

async function persistScopedData() {
  const p = scopePrefix();
  await kvSet(`${p}::goods_data`, store.goodsList);
  await kvSet(`${p}::categories`, store.categories);
  await kvSet(`${p}::sales`, store.sales);
  await kvSet(`${p}::activeBackup`, store.activeBackup);
  await persistGlobalSettings();
}

async function loadScopedLocalData() {
  const p = scopePrefix();
  const localGoods = await kvGet(`${p}::goods_data`, []);
  const localCats = await kvGet(`${p}::categories`, DEFAULT_CATEGORIES);
  const localSales = await kvGet(`${p}::sales`, []);
  const localBackup = await kvGet(`${p}::activeBackup`, '');
  store.goodsList = Array.isArray(localGoods) ? localGoods : [];
  store.categories = Array.isArray(localCats) && localCats.length ? localCats : [...DEFAULT_CATEGORIES];
  store.sales = Array.isArray(localSales) ? localSales : [];
  store.activeBackup = typeof localBackup === 'string' ? localBackup : '';
}

let cloudSaveTimer = null;
function scheduleCloudSave() {
  if (!store.user || !store.autoCloudSave || !store.serverOnline) return;
  const targetName = store.activeBackup || 'default';
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    saveCurrentToCloud({ backupName: targetName, silent: true }).catch(() => {});
  }, 800);
}

let onlineListenerBound = false;

export async function initStore() {
  const saved = await kvGet('global_settings_v21', null);
  if (saved) {
    if (typeof saved.apiBase === 'string' && (store.isNative || saved.apiBase !== '')) {
      store.apiBase = saved.apiBase;
    }
    if (typeof saved.token === 'string') store.token = saved.token;
    if (typeof saved.lastAccount === 'string' && saved.lastAccount) {
      store.lastAccount = saved.lastAccount;
    }
    if (typeof saved.currentStoreId === 'string') store.currentStoreId = saved.currentStoreId;
    if (typeof saved.autoCloudSave === 'boolean') store.autoCloudSave = saved.autoCloudSave;
    if (typeof saved.deductStockOnSale === 'boolean') store.deductStockOnSale = saved.deductStockOnSale;
    // 断网兜底：先从本地缓存恢复已登录账号与本地商品数据，避免没网时掉登录或看不到商品
    if (saved.cachedUser && store.token) {
      store.user = saved.cachedUser;
      ensureValidCurrentStore();
      await loadScopedLocalData();
    }
  }

  // 拉取服务器健康状态、APK 信息与登录会话
  try {
    await api.health(store.apiBase);
    store.serverOnline = true;
    api.getAppInfo(store.apiBase).then((info) => {
      store.appInfo = info.data || { available: false, version: '2.1.0' };
    }).catch(() => {});

    const meRes = await api.me(store.apiBase, store.token);
    if (meRes.data?.authenticated && meRes.data?.user) {
      store.user = meRes.data.user;
      if (meRes.data.token) store.token = meRes.data.token;
      if (!store.lastAccount) {
        store.lastAccount = store.user.email || store.user.username || '';
      }
      ensureValidCurrentStore();
      await loadScopedLocalData();
      await persistGlobalSettings();
      await refreshServerState({ autoLoadWebBackup: !store.isNative || store.goodsList.length === 0 });
    } else if (meRes.data?.authenticated === false) {
      // 仅在服务端明确返回未登录/会话失效时清除登录态，保留 lastAccount
      store.user = null;
      store.token = '';
      await persistGlobalSettings();
    }
  } catch (err) {
    if (err?.status === 401) {
      store.user = null;
      store.token = '';
      await persistGlobalSettings();
    } else {
      store.serverOnline = false;
    }
  }

  if (!onlineListenerBound && typeof window !== 'undefined') {
    onlineListenerBound = true;
    window.addEventListener('online', () => {
      if (store.user && !store.serverOnline) {
        refreshServerState({ autoLoadWebBackup: false }).catch(() => {});
      }
    });
  }

  store.ready = true;
}

function ensureValidCurrentStore() {
  const list = store.user?.stores || [];
  if (list.length === 0) {
    store.currentStoreId = '';
    return;
  }
  if (!list.some((s) => s.id === store.currentStoreId)) {
    store.currentStoreId = list[0].id;
  }
}

export async function loginWithAccount({ account, password }) {
  const trimmedAccount = String(account || '').trim();
  const res = await api.login(store.apiBase, { account: trimmedAccount, password });
  store.user = res.data.user;
  store.token = res.data.token;
  store.lastAccount = trimmedAccount || store.user?.email || store.user?.username || '';
  store.offlineGuestMode = false;
  store.serverOnline = true;
  ensureValidCurrentStore();
  store.activeTab = 'goods';
  await persistGlobalSettings();
  await loadScopedLocalData();
  await refreshServerState({ autoLoadWebBackup: true });
  showToast(`欢迎回来，${store.user.merchantName}`, 'success');
}

export async function loginWithBiometric() {
  const { account, password, meta } = await verifyAndReadBiometricCredentials();
  store.lastAccount = account;
  try {
    await loginWithAccount({ account, password });
    return { offline: false };
  } catch (err) {
    // 明确账号密码错误时，提示重新密码登录
    if (err?.status === 400 || err?.status === 401 || err?.status === 403) {
      throw new Error(err.message || '账号密码已变更，请用密码重新登录后重新绑定指纹');
    }
    // 断网 / 超时：使用本地缓存快照直接解锁离线查看商品
    if (meta?.userSnapshot) {
      store.user = meta.userSnapshot;
      if (meta.currentStoreId) store.currentStoreId = meta.currentStoreId;
      store.offlineGuestMode = false;
      store.serverOnline = false;
      ensureValidCurrentStore();
      store.activeTab = 'goods';
      await loadScopedLocalData();
      await persistGlobalSettings();
      showToast('当前离线，已通过指纹解锁本地缓存商品', 'info', 3200);
      return { offline: true };
    }
    throw new Error('当前无网络连接，请先在有网环境下登录一次以缓存商品数据');
  }
}

export async function registerWithEmail({ email, code, password, merchantName, username }) {
  const res = await api.register(store.apiBase, { email, code, password, merchantName, username });
  store.user = res.data.user;
  store.token = res.data.token;
  store.lastAccount = email || store.user?.username || '';
  store.offlineGuestMode = false;
  store.serverOnline = true;
  ensureValidCurrentStore();
  store.goodsList = [];
  store.categories = [...DEFAULT_CATEGORIES];
  store.sales = [];
  store.backups = [];
  store.activeBackup = '';
  store.activeTab = 'goods';
  await persistScopedData();
  await refreshServerState({ autoLoadWebBackup: false });
  showToast('注册成功，已进入您的专属空白门店', 'success');
}

export async function logoutAccount() {
  try {
    if (store.serverOnline) await api.logout(store.apiBase, store.token);
  } catch {}
  store.user = null;
  store.token = '';
  store.currentStoreId = '';
  store.backups = [];
  store.goodsList = [];
  store.sales = [];
  store.activeBackup = '';
  store.offlineGuestMode = false;
  store.activeTab = 'goods';
  await persistGlobalSettings();
  showToast('已退出登录', 'info');
}

export async function enterOfflineGuestMode() {
  store.offlineGuestMode = true;
  store.activeTab = 'goods';
  await loadScopedLocalData();
}

export async function switchStore(storeId) {
  if (!store.user || !storeId || storeId === store.currentStoreId) return;
  store.currentStoreId = storeId;
  store.backups = [];
  store.goodsList = [];
  store.sales = [];
  store.activeBackup = '';
  await persistGlobalSettings();
  await loadScopedLocalData();
  await refreshServerState({ autoLoadWebBackup: true });
  const cur = getCurrentStore();
  showToast(`已切换至门店：${cur?.name || storeId}`, 'success');
}

export async function createNewStore({ name, copyFromStoreId = '' }) {
  const res = await api.createStore(store.apiBase, store.token, { name, copyFromStoreId });
  store.user.stores = res.data.stores;
  await switchStore(res.data.store.id);
}

export async function renameStoreById(storeId, name) {
  const res = await api.renameStore(store.apiBase, store.token, { storeId, name });
  store.user.stores = res.data.stores;
  showToast('门店名称已更新', 'success');
}

export async function toggleStoreShare(storeId, enabled) {
  const res = await api.shareStore(store.apiBase, store.token, { storeId, enabled });
  if (store.user && res.data?.stores) {
    store.user.stores = res.data.stores;
    await persistGlobalSettings();
  }
  showToast(res.message || (enabled ? '已开启分享' : '已关闭分享'), 'success');
  return res.data;
}

export async function deleteStoreById(storeId) {
  const res = await api.deleteStore(store.apiBase, store.token, { storeId });
  store.user.stores = res.data.stores;
  if (store.currentStoreId === storeId) {
    ensureValidCurrentStore();
    await loadScopedLocalData();
    await refreshServerState({ autoLoadWebBackup: true });
  }
  showToast(res.message || '门店已删除', 'success');
}

export async function refreshServerState({ autoLoadWebBackup = false } = {}) {
  try {
    await api.health(store.apiBase);
    store.serverOnline = true;
    api.getAppInfo(store.apiBase).then((info) => {
      store.appInfo = info.data || { available: false, version: '2.1.0' };
    }).catch(() => {});

    if (!store.user) return;
    const ctx = getAuthCtx();
    const res = await api.listBackups(store.apiBase, ctx);
    store.backups = Array.isArray(res.data) ? res.data : [];

    api.listSales(store.apiBase, ctx).then((sRes) => {
      if (Array.isArray(sRes.data)) {
        const map = new Map();
        for (const item of [...sRes.data, ...store.sales]) {
          if (item && item.id && !map.has(item.id)) map.set(item.id, item);
        }
        store.sales = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 300);
        kvSet(`${scopePrefix()}::sales`, store.sales).catch(() => {});
      }
    }).catch(() => {});

    if (autoLoadWebBackup) {
      if (store.backups.length > 0) {
        const target =
          (store.activeBackup && store.backups.find((b) => b.name === store.activeBackup)?.name) ||
          res.activeBackup ||
          store.backups[0].name;
        if (target) {
          await loadBackupFromCloud(target, { mode: 'replace', downloadImages: false, silent: true });
        }
      } else {
        // 空白新门店：确保不残留旧数据
        store.goodsList = [];
        store.categories = [...DEFAULT_CATEGORIES];
        store.activeBackup = '';
        await persistScopedData();
      }
    }
  } catch (err) {
    if (err?.status === 401) {
      store.user = null;
      store.token = '';
      await persistGlobalSettings();
    } else {
      store.serverOnline = false;
    }
  }
}

export function findGoodsByCode(code, excludeId = null) {
  const c = String(code || '').trim();
  if (!c) return null;
  return store.goodsList.find((g) => String(g.code || '').trim() === c && g.id !== excludeId) || null;
}

export async function upsertGoods(payload, imageBlob = null, extraSampleBlobs = []) {
  const isEdit = Boolean(payload.id && store.goodsList.some((g) => g.id === payload.id));
  const id = isEdit ? payload.id : generateGoodsId();
  const { profit, profitRate } = computeProfit(payload.price, payload.purchasePrice);

  const imageName = normalizeImageName(payload.image || payload.imageFileName);
  const prevGoods = isEdit ? store.goodsList.find((g) => g.id === id) : null;
  const oldImageName = normalizeImageName(prevGoods?.image || prevGoods?.imageFileName);
  const existingSamples = Array.isArray(payload.sampleImages)
    ? payload.sampleImages.map((s) => normalizeImageName(s)).filter(Boolean)
    : (Array.isArray(prevGoods?.sampleImages) ? prevGoods.sampleImages.map((s) => normalizeImageName(s)).filter(Boolean) : []);

  const normalized = {
    id,
    code: String(payload.code || '').trim(),
    name: String(payload.name || '').trim(),
    price: payload.price === '' || payload.price === null || payload.price === undefined ? '' : String(payload.price).trim(),
    purchasePrice: payload.purchasePrice === '' || payload.purchasePrice === null || payload.purchasePrice === undefined ? '' : String(payload.purchasePrice).trim(),
    profit,
    profitRate,
    stock: payload.stock === '' || payload.stock === null || payload.stock === undefined ? '' : String(payload.stock).trim(),
    category: String(payload.category || '').trim(),
    customAttrs: Array.isArray(payload.customAttrs)
      ? payload.customAttrs
          .filter((a) => a && (String(a.key || '').trim() || String(a.value || '').trim()))
          .map((a) => ({ key: String(a.key || '').trim(), value: String(a.value || '').trim() }))
      : [],
    image: imageName,
    imageFileName: imageName,
    sampleImages: [...existingSamples],
  };

  const targetBackup = store.activeBackup || 'default';

  if (imageBlob) {
    const targetName = generateImageFileName(normalized);
    if (oldImageName && oldImageName !== targetName) {
      await deleteLocalImage(scopedImgKey(oldImageName));
    }
    await setLocalImageCache(targetName, imageBlob);
    normalized.image = targetName;
    normalized.imageFileName = targetName;

    if (store.user && store.autoCloudSave && store.serverOnline) {
      api.uploadImage(store.apiBase, getAuthCtx(), {
        backupName: targetBackup,
        goodsId: id,
        file: imageBlob,
        filename: targetName,
      }).catch(() => {});
    }
  } else if (imageName && oldImageName && imageName === oldImageName) {
    const expectedName = generateImageFileName(normalized);
    const localBlob = await getLocalImage(scopedImgKey(oldImageName));
    if (localBlob && expectedName !== oldImageName) {
      await renameLocalImage(scopedImgKey(oldImageName), scopedImgKey(expectedName));
      normalized.image = expectedName;
      normalized.imageFileName = expectedName;
      const url = URL.createObjectURL(localBlob);
      imageUrlCache[`${scopePrefix()}::${targetBackup}::${expectedName}`] = url;
      if (store.user && store.autoCloudSave && store.serverOnline) {
        api.uploadImage(store.apiBase, getAuthCtx(), {
          backupName: targetBackup,
          goodsId: id,
          file: localBlob,
          filename: expectedName,
        }).catch(() => {});
      }
    }
  } else if (!imageName && oldImageName) {
    await deleteLocalImage(scopedImgKey(oldImageName));
  }

  // 保存多角度视觉样本图（供后续视频识别客户拿取自动算价建底库，最多保留 4 张）
  if (Array.isArray(extraSampleBlobs) && extraSampleBlobs.length > 0) {
    const kept = [...normalized.sampleImages];
    for (let i = 0; i < extraSampleBlobs.length && kept.length < 4; i++) {
      const sBlob = extraSampleBlobs[i];
      if (!sBlob) continue;
      const sampleName = `${id}_sample_${Date.now()}_${i + 1}.jpg`;
      await setLocalImageCache(sampleName, sBlob);
      kept.push(sampleName);
      if (store.user && store.autoCloudSave && store.serverOnline) {
        api.uploadImage(store.apiBase, getAuthCtx(), {
          backupName: targetBackup,
          goodsId: id,
          file: sBlob,
          filename: sampleName,
        }).catch(() => {});
      }
    }
    normalized.sampleImages = kept.slice(0, 4);
  }

  if (isEdit) {
    const idx = store.goodsList.findIndex((g) => g.id === id);
    if (idx !== -1) store.goodsList.splice(idx, 1, normalized);
  } else {
    store.goodsList.unshift(normalized);
  }

  await persistScopedData();
  scheduleCloudSave();
  return normalized;
}

export async function deleteGoodsById(id) {
  const target = store.goodsList.find((g) => g.id === id);
  const img = normalizeImageName(target?.image || target?.imageFileName);
  if (img) await deleteLocalImage(scopedImgKey(img));
  store.goodsList = store.goodsList.filter((g) => g.id !== id);
  await persistScopedData();
  scheduleCloudSave();
}

export async function deleteGoodsByCategory(category) {
  const targets =
    category === 'all'
      ? [...store.goodsList]
      : store.goodsList.filter((g) => (g.category || '') === category);
  store.syncing = true;
  store.progressPercent = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const img = normalizeImageName(targets[i]?.image || targets[i]?.imageFileName);
      if (img) await deleteLocalImage(scopedImgKey(img));
      store.progressPercent = Math.round(((i + 1) / Math.max(1, targets.length)) * 100);
      store.progressText = `正在删除 ${i + 1}/${targets.length}`;
    }
    store.goodsList =
      category === 'all'
        ? []
        : store.goodsList.filter((g) => (g.category || '') !== category);
    await persistScopedData();
    scheduleCloudSave();
    showToast(`已删除 ${targets.length} 件商品`, 'success');
  } finally {
    store.syncing = false;
    store.progressText = '';
    store.progressPercent = 0;
  }
}

export async function recalculateAllProfits() {
  store.goodsList = store.goodsList.map((g) => {
    const { profit, profitRate } = computeProfit(g.price, g.purchasePrice);
    return { ...g, profit, profitRate };
  });
  await persistScopedData();
  scheduleCloudSave();
  showToast(`已重新计算 ${store.goodsList.length} 件商品利润与毛利率`, 'success');
}

export async function saveCategoriesList(nextCats, removedName = null) {
  store.categories = [...nextCats];
  if (removedName) {
    store.goodsList = store.goodsList.map((g) =>
      g.category === removedName ? { ...g, category: '' } : g
    );
  }
  await persistScopedData();
  scheduleCloudSave();
}

export async function recordSale(cartItems, { deductStock = store.deductStockOnSale } = {}) {
  let totalPrice = 0;
  let totalProfit = 0;
  let totalQuantity = 0;

  const items = cartItems.map((it) => {
    const price = parseFloat(it.price) || 0;
    const cost = parseFloat(it.purchasePrice) || 0;
    const qty = Number(it.quantity) || 1;
    totalPrice += price * qty;
    totalProfit += (price - cost) * qty;
    totalQuantity += qty;
    return {
      id: it.id,
      code: it.code || '',
      name: it.name,
      price,
      purchasePrice: cost,
      quantity: qty,
    };
  });

  if (deductStock) {
    const qtyMap = new Map();
    for (const it of items) qtyMap.set(it.id, (qtyMap.get(it.id) || 0) + it.quantity);
    store.goodsList = store.goodsList.map((g) => {
      if (!qtyMap.has(g.id)) return g;
      const current = parseInt(g.stock, 10);
      if (!Number.isFinite(current)) return g;
      return { ...g, stock: String(Math.max(0, current - qtyMap.get(g.id))) };
    });
  }

  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    backupName: store.activeBackup || 'default',
    createdAt: Date.now(),
    time: new Date().toLocaleString(),
    totalPrice: Number(totalPrice.toFixed(2)),
    totalProfit: Number(totalProfit.toFixed(2)),
    totalQuantity,
    deductedStock: deductStock,
    items,
  };

  store.sales.unshift(entry);
  store.sales = store.sales.slice(0, 300);
  await persistScopedData();
  if (deductStock) scheduleCloudSave();

  if (store.user && store.serverOnline) {
    api.addSale(store.apiBase, getAuthCtx(), entry).catch(() => {});
  }
  return entry;
}

export async function clearSalesHistory() {
  store.sales = [];
  await persistScopedData();
}

export async function loadBackupFromCloud(
  backupName,
  { mode = 'merge', downloadImages = false, setAsActive = false, silent = false } = {}
) {
  if (!store.user) throw new Error('请先登录商家账号');
  const ctx = getAuthCtx();
  store.syncing = true;
  store.progressText = `正在拉取备份「${backupName}」...`;
  store.progressPercent = 10;
  try {
    const res = await api.downloadBackup(store.apiBase, ctx, backupName);
    const cloudGoods = Array.isArray(res.data?.goodsList) ? res.data.goodsList : [];
    const cloudCats = Array.isArray(res.data?.categories) ? res.data.categories : [];

    const normalizedCloud = cloudGoods.map((g) => {
      const imgName = normalizeImageName(g.image || g.imageFileName);
      return {
        ...g,
        image: imgName,
        imageFileName: imgName,
        customAttrs: Array.isArray(g.customAttrs) ? g.customAttrs : [],
      };
    });

    if (mode === 'replace') {
      store.goodsList = normalizedCloud;
      store.categories = cloudCats.length ? cloudCats : [...DEFAULT_CATEGORIES];
    } else {
      const map = new Map();
      for (const item of store.goodsList) map.set(item.id, item);
      for (const item of normalizedCloud) map.set(item.id, item);
      store.goodsList = Array.from(map.values());
      const mergedCats = Array.from(new Set([...store.categories, ...cloudCats]));
      store.categories = mergedCats.length ? mergedCats : [...DEFAULT_CATEGORIES];
    }

    store.activeBackup = backupName;
    if (setAsActive && store.serverOnline) {
      await api.setActiveBackup(store.apiBase, ctx, backupName).catch(() => {});
    }

    if (downloadImages) {
      const withImg = normalizedCloud.filter((g) => g.image);
      for (let i = 0; i < withImg.length; i++) {
        const imgName = withImg[i].image;
        store.progressText = `缓存图片 ${i + 1}/${withImg.length}`;
        store.progressPercent = 20 + Math.round(((i + 1) / Math.max(1, withImg.length)) * 80);
        const exists = await getLocalImage(scopedImgKey(imgName));
        if (!exists) {
          try {
            const url = api.imageUrl(store.apiBase, {
              backupName,
              filename: imgName,
              storeId: store.currentStoreId,
              token: store.isNative ? store.token : '',
            });
            const r = await fetch(url, { credentials: 'include' });
            if (r.ok) {
              const blob = await r.blob();
              await setLocalImageCache(imgName, blob);
            }
          } catch {}
        }
      }
    }

    await persistScopedData();
    if (!silent) showToast(`已加载「${backupName}」（共 ${store.goodsList.length} 件商品）`, 'success');
  } catch (err) {
    if (!silent) showToast(`加载失败：${err.message}`, 'error');
    throw err;
  } finally {
    store.syncing = false;
    store.progressText = '';
    store.progressPercent = 0;
  }
}

export async function saveCurrentToCloud({ backupName = store.activeBackup || 'default', uploadImages = false, silent = false } = {}) {
  if (!store.user) throw new Error('请先登录商家账号');
  const name = String(backupName || '').trim();
  if (!name) throw new Error('请填写备份名称');

  const ctx = getAuthCtx();
  if (!silent) {
    store.syncing = true;
    store.progressText = `正在保存数据到「${name}」...`;
    store.progressPercent = 15;
  }
  try {
    const cleanGoods = store.goodsList.map((g) => {
      const imgName = normalizeImageName(g.image || g.imageFileName);
      return {
        id: g.id,
        code: g.code || '',
        name: g.name || '',
        price: g.price ?? '',
        purchasePrice: g.purchasePrice ?? '',
        profit: g.profit ?? '',
        profitRate: g.profitRate ?? '',
        stock: g.stock ?? '',
        category: g.category || '',
        customAttrs: Array.isArray(g.customAttrs) ? g.customAttrs : [],
        image: imgName,
        imageFileName: imgName,
      };
    });

    await api.uploadBackup(store.apiBase, ctx, {
      backupName: name,
      goodsList: cleanGoods,
      categories: store.categories,
    });

    if (uploadImages) {
      const withImg = cleanGoods.filter((g) => g.image);
      for (let i = 0; i < withImg.length; i++) {
        const g = withImg[i];
        store.progressText = `上传图片 ${i + 1}/${withImg.length}`;
        store.progressPercent = 25 + Math.round(((i + 1) / Math.max(1, withImg.length)) * 75);
        const blob = await getLocalImage(scopedImgKey(g.image));
        if (blob) {
          try {
            await api.uploadImage(store.apiBase, ctx, {
              backupName: name,
              goodsId: g.id,
              file: blob,
              filename: g.image,
            });
          } catch {}
        }
      }
    }

    store.activeBackup = name;
    await persistScopedData();
    const res = await api.listBackups(store.apiBase, ctx).catch(() => null);
    if (res?.data) store.backups = res.data;

    if (!silent) showToast(`已同步到云端「${name}」`, 'success');
  } catch (err) {
    if (!silent) showToast(`上传失败：${err.message}`, 'error');
    throw err;
  } finally {
    if (!silent) {
      store.syncing = false;
      store.progressText = '';
      store.progressPercent = 0;
    }
  }
}

export async function deleteCloudBackup(name, password) {
  await api.deleteBackup(store.apiBase, getAuthCtx(), { name, password });
  if (store.activeBackup === name) {
    store.activeBackup = '';
    await persistScopedData();
  }
  await refreshServerState({ autoLoadWebBackup: false });
  showToast(`已删除备份「${name}」`, 'success');
}

export async function updateSettings(patch) {
  Object.assign(store, patch);
  await persistGlobalSettings();
}

export function openAddPage(ctx = { mode: 'add' }) {
  store.editContext = ctx;
  store.activeTab = 'add';
}

export function openImagePreview(url, title = '') {
  if (!url) return;
  store.previewImageUrl = url;
  store.previewImageTitle = title;
}

export function closeImagePreview() {
  store.previewImageUrl = '';
  store.previewImageTitle = '';
}
