import { reactive, ref } from 'vue';
import { Capacitor } from '@capacitor/core';
import { api, getDefaultApiBase } from './api.js';
import { kvGet, kvSet, saveLocalImage, getLocalImage, deleteLocalImage, renameLocalImage } from './db.js';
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
  // 网页端默认开启在线自动保存；安卓端默认离线优先，可一键同步云端
  autoCloudSave: !Capacitor.isNativePlatform(),
  deductStockOnSale: true,

  activeBackup: '',
  backups: [],
  goodsList: [],
  categories: [...DEFAULT_CATEGORIES],
  sales: [],
  appInfo: { available: false },

  serverOnline: false,
  syncing: false,
  progressText: '',
  progressPercent: 0,

  // 导航与编辑上下文
  activeTab: 'goods', // 'goods' | 'add' | 'settlement' | 'backup'
  editContext: null, // { mode: 'add'|'edit', id?, code?, imageBlob? }
  previewImageUrl: '',
  previewImageTitle: '',

  toast: { visible: false, message: '', type: 'info' },
});

let toastTimer = null;
export function showToast(message, type = 'info', duration = 2400) {
  store.toast.message = message;
  store.toast.type = type;
  store.toast.visible = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    store.toast.visible = false;
  }, duration);
}

export function getImageSrc(goods) {
  const name = normalizeImageName(goods?.image || goods?.imageFileName);
  if (!name) return '';
  if (name.startsWith('data:') || name.startsWith('blob:') || name.startsWith('http://') || name.startsWith('https://')) {
    return name;
  }
  const cacheKey = `${store.activeBackup || 'local'}::${name}`;
  if (imageUrlCache[cacheKey]) return imageUrlCache[cacheKey];

  // 先查本地 IndexedDB（离线优先 / 刚拍的新图）
  getLocalImage(name).then((blob) => {
    if (blob) {
      imageUrlCache[cacheKey] = URL.createObjectURL(blob);
    } else if (store.activeBackup) {
      imageUrlCache[cacheKey] = api.imageUrl(store.apiBase, store.activeBackup, name);
    }
  });

  if (store.activeBackup) {
    return api.imageUrl(store.apiBase, store.activeBackup, name);
  }
  return '';
}

export async function setLocalImageCache(name, blob) {
  await saveLocalImage(name, blob);
  const url = URL.createObjectURL(blob);
  const key1 = `${store.activeBackup || 'local'}::${name}`;
  const key2 = `local::${name}`;
  imageUrlCache[key1] = url;
  imageUrlCache[key2] = url;
}

async function persistLocal() {
  await kvSet('goods_data', store.goodsList);
  await kvSet('categories', store.categories);
  await kvSet('sales', store.sales);
  await kvSet('settings', {
    apiBase: store.apiBase,
    activeBackup: store.activeBackup,
    autoCloudSave: store.autoCloudSave,
    deductStockOnSale: store.deductStockOnSale,
  });
}

let cloudSaveTimer = null;
function scheduleCloudSave() {
  if (!store.autoCloudSave || !store.activeBackup || !store.serverOnline) return;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    saveCurrentToCloud({ silent: true }).catch(() => {});
  }, 800);
}

export async function initStore() {
  const savedSettings = await kvGet('settings', null);
  if (savedSettings) {
    if (typeof savedSettings.apiBase === 'string' && (store.isNative || savedSettings.apiBase !== '')) {
      store.apiBase = savedSettings.apiBase;
    }
    if (typeof savedSettings.activeBackup === 'string') store.activeBackup = savedSettings.activeBackup;
    if (typeof savedSettings.autoCloudSave === 'boolean') store.autoCloudSave = savedSettings.autoCloudSave;
    if (typeof savedSettings.deductStockOnSale === 'boolean') store.deductStockOnSale = savedSettings.deductStockOnSale;
  }

  const localGoods = await kvGet('goods_data', []);
  const localCats = await kvGet('categories', DEFAULT_CATEGORIES);
  const localSales = await kvGet('sales', []);
  store.goodsList = Array.isArray(localGoods) ? localGoods : [];
  store.categories = Array.isArray(localCats) && localCats.length ? localCats : [...DEFAULT_CATEGORIES];
  store.sales = Array.isArray(localSales) ? localSales : [];
  store.ready = true;

  // 后台检测服务器状态并加载备份列表
  await refreshServerState({ autoLoadWebBackup: !store.isNative });
}

export async function refreshServerState({ autoLoadWebBackup = false } = {}) {
  try {
    await api.health(store.apiBase);
    store.serverOnline = true;
    const res = await api.listBackups(store.apiBase);
    store.backups = Array.isArray(res.data) ? res.data : [];

    // 获取 APK 下载信息 & 云端流水
    api.getAppInfo(store.apiBase).then((info) => {
      store.appInfo = info.data || { available: false };
    }).catch(() => {});

    api.listSales(store.apiBase).then((sRes) => {
      if (Array.isArray(sRes.data) && sRes.data.length > 0) {
        const map = new Map();
        for (const item of [...sRes.data, ...store.sales]) {
          if (item && item.id && !map.has(item.id)) map.set(item.id, item);
        }
        store.sales = Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 300);
        kvSet('sales', store.sales).catch(() => {});
      }
    }).catch(() => {});

    if (autoLoadWebBackup && store.backups.length > 0) {
      const target =
        (store.activeBackup && store.backups.find((b) => b.name === store.activeBackup)?.name) ||
        res.activeBackup ||
        store.backups[0].name;
      if (target) {
        await loadBackupFromCloud(target, { mode: 'replace', downloadImages: false, silent: true });
      }
    }
  } catch {
    store.serverOnline = false;
  }
}

export function findGoodsByCode(code, excludeId = null) {
  const c = String(code || '').trim();
  if (!c) return null;
  return store.goodsList.find((g) => String(g.code || '').trim() === c && g.id !== excludeId) || null;
}

export async function upsertGoods(payload, imageBlob = null) {
  const isEdit = Boolean(payload.id && store.goodsList.some((g) => g.id === payload.id));
  const id = isEdit ? payload.id : generateGoodsId();
  const { profit, profitRate } = computeProfit(payload.price, payload.purchasePrice);

  let imageName = normalizeImageName(payload.image);
  const prevGoods = isEdit ? store.goodsList.find((g) => g.id === id) : null;
  const oldImageName = normalizeImageName(prevGoods?.image);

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
      ? payload.customAttrs.filter((a) => a && (String(a.key || '').trim() || String(a.value || '').trim()))
          .map((a) => ({ key: String(a.key || '').trim(), value: String(a.value || '').trim() }))
      : [],
    image: imageName,
  };

  if (imageBlob) {
    const targetName = generateImageFileName(normalized);
    if (oldImageName && oldImageName !== targetName) {
      await deleteLocalImage(oldImageName);
    }
    await setLocalImageCache(targetName, imageBlob);
    normalized.image = targetName;

    // 在线模式下直接上传新图片到当前工作库
    if (store.autoCloudSave && store.activeBackup && store.serverOnline) {
      api.uploadImage(store.apiBase, {
        backupName: store.activeBackup,
        goodsId: id,
        file: imageBlob,
        filename: targetName,
      }).catch(() => {});
    }
  } else if (imageName && oldImageName && imageName === oldImageName) {
    // 商品改名时同步重命名本地图片（兼容旧版）
    const expectedName = generateImageFileName(normalized);
    const localBlob = await getLocalImage(oldImageName);
    if (localBlob && expectedName !== oldImageName) {
      await renameLocalImage(oldImageName, expectedName);
      normalized.image = expectedName;
      const url = URL.createObjectURL(localBlob);
      imageUrlCache[`${store.activeBackup || 'local'}::${expectedName}`] = url;
      if (store.autoCloudSave && store.activeBackup && store.serverOnline) {
        api.uploadImage(store.apiBase, {
          backupName: store.activeBackup,
          goodsId: id,
          file: localBlob,
          filename: expectedName,
        }).catch(() => {});
      }
    }
  } else if (!imageName && oldImageName) {
    await deleteLocalImage(oldImageName);
  }

  if (isEdit) {
    const idx = store.goodsList.findIndex((g) => g.id === id);
    if (idx !== -1) store.goodsList.splice(idx, 1, normalized);
  } else {
    store.goodsList.unshift(normalized);
  }

  await persistLocal();
  scheduleCloudSave();
  return normalized;
}

export async function deleteGoodsById(id) {
  const target = store.goodsList.find((g) => g.id === id);
  if (target?.image) {
    await deleteLocalImage(normalizeImageName(target.image));
  }
  store.goodsList = store.goodsList.filter((g) => g.id !== id);
  await persistLocal();
  scheduleCloudSave();
}

export async function deleteGoodsByCategory(category) {
  const targets = category === 'all'
    ? [...store.goodsList]
    : store.goodsList.filter((g) => (g.category || '') === category);
  store.syncing = true;
  store.progressPercent = 0;
  try {
    for (let i = 0; i < targets.length; i++) {
      const g = targets[i];
      if (g.image) await deleteLocalImage(normalizeImageName(g.image));
      store.progressPercent = Math.round(((i + 1) / Math.max(1, targets.length)) * 100);
      store.progressText = `正在删除 ${i + 1}/${targets.length}`;
    }
    if (category === 'all') {
      store.goodsList = [];
    } else {
      store.goodsList = store.goodsList.filter((g) => (g.category || '') !== category);
    }
    await persistLocal();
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
  await persistLocal();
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
  await persistLocal();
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
    for (const it of items) {
      qtyMap.set(it.id, (qtyMap.get(it.id) || 0) + it.quantity);
    }
    store.goodsList = store.goodsList.map((g) => {
      if (!qtyMap.has(g.id)) return g;
      const current = parseInt(g.stock, 10);
      if (!Number.isFinite(current)) return g;
      return { ...g, stock: String(Math.max(0, current - qtyMap.get(g.id))) };
    });
  }

  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    backupName: store.activeBackup || 'local',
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
  await persistLocal();
  if (deductStock) scheduleCloudSave();

  if (store.serverOnline) {
    api.addSale(store.apiBase, entry).catch(() => {});
  }
  return entry;
}

export async function clearSalesHistory() {
  store.sales = [];
  await persistLocal();
}

/** 从云端加载/导入备份（mode: 'replace' 覆盖切换 | 'merge' 按id合并兼容旧版） */
export async function loadBackupFromCloud(
  backupName,
  { mode = 'merge', downloadImages = false, setAsActive = false, silent = false } = {}
) {
  store.syncing = true;
  store.progressText = `正在拉取备份「${backupName}」...`;
  store.progressPercent = 10;
  try {
    const res = await api.downloadBackup(store.apiBase, backupName);
    const cloudGoods = Array.isArray(res.data?.goodsList) ? res.data.goodsList : [];
    const cloudCats = Array.isArray(res.data?.categories) ? res.data.categories : [];

    // 规范化图片名为纯文件名，兼容旧备份的 imageFileName 字段并修复历史 NaN 毛利率显示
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
      await api.setActiveBackup(store.apiBase, backupName).catch(() => {});
    }

    // 安卓离线模式可选批量缓存图片到本地 IndexedDB
    if (downloadImages) {
      const withImg = normalizedCloud.filter((g) => g.image);
      for (let i = 0; i < withImg.length; i++) {
        const imgName = withImg[i].image;
        store.progressText = `缓存图片 ${i + 1}/${withImg.length}`;
        store.progressPercent = 20 + Math.round(((i + 1) / Math.max(1, withImg.length)) * 80);
        const exists = await getLocalImage(imgName);
        if (!exists) {
          try {
            const url = api.imageUrl(store.apiBase, backupName, imgName);
            const r = await fetch(url);
            if (r.ok) {
              const blob = await r.blob();
              await setLocalImageCache(imgName, blob);
            }
          } catch {}
        }
      }
    }

    await persistLocal();
    if (!silent) {
      showToast(`已加载「${backupName}」（共 ${store.goodsList.length} 件商品）`, 'success');
    }
  } catch (err) {
    if (!silent) showToast(`加载失败：${err.message}`, 'error');
    throw err;
  } finally {
    store.syncing = false;
    store.progressText = '';
    store.progressPercent = 0;
  }
}

/** 上传当前数据与本地图片到云端备份（100% 兼容旧版格式） */
export async function saveCurrentToCloud({ backupName = store.activeBackup, uploadImages = false, silent = false } = {}) {
  const name = String(backupName || '').trim();
  if (!name) throw new Error('请填写备份名称');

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

    await api.uploadBackup(store.apiBase, {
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
        const blob = await getLocalImage(g.image);
        if (blob) {
          try {
            await api.uploadImage(store.apiBase, {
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
    await persistLocal();
    const res = await api.listBackups(store.apiBase).catch(() => null);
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
  await api.deleteBackup(store.apiBase, { name, password });
  if (store.activeBackup === name) {
    store.activeBackup = '';
    await persistLocal();
  }
  await refreshServerState({ autoLoadWebBackup: false });
  showToast(`已删除备份「${name}」`, 'success');
}

export async function updateSettings(patch) {
  Object.assign(store, patch);
  await persistLocal();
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
