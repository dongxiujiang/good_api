// 商品计算、命名规范、图片压缩与 CSV 导出工具

export const DEFAULT_CATEGORIES = ['烟', '饮料', '酒', '日化', '电子产品', '其他'];

export function generateGoodsId() {
  return Date.now().toString() + Math.random().toString(36).slice(2, 8);
}

/**
 * 兼容旧版数据格式并修复进价/售价为 0 时的 NaN 问题：
 * - profit: string (保留2位小数)
 * - profitRate: string (小数字符串，如 "0.2500"；售价 <= 0 时返回 "")
 */
export function computeProfit(priceRaw, purchaseRaw) {
  const price = parseFloat(priceRaw);
  const purchase = parseFloat(purchaseRaw);
  const hasPrice = Number.isFinite(price) && price > 0;
  const hasPurchase = Number.isFinite(purchase) && purchase >= 0;

  if (!hasPrice && !hasPurchase) {
    return { profit: '', profitRate: '' };
  }
  const p = Number.isFinite(price) ? price : 0;
  const c = Number.isFinite(purchase) ? purchase : 0;
  const profitVal = p - c;
  const profit = profitVal.toFixed(2);
  const profitRate = p > 0 ? (profitVal / p).toFixed(4) : '';
  return { profit, profitRate };
}

export function formatProfitRate(goodsOrRate) {
  const raw = typeof goodsOrRate === 'object' && goodsOrRate !== null
    ? goodsOrRate.profitRate
    : goodsOrRate;
  if (raw === '' || raw === null || raw === undefined) return '--';
  const num = parseFloat(raw);
  if (!Number.isFinite(num)) return '--';
  return `${(num * 100).toFixed(1)}%`;
}

export function formatMoney(val) {
  const num = parseFloat(val);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

/** 规范化图片文件名（兼容旧版 `名称_分类_条码.jpg` 规范） */
export function generateImageFileName(goods) {
  const clean = (s, fallback = '') =>
    String(s || fallback)
      .trim()
      .replace(/[\/\\:*?"<>|]/g, '_')
      .slice(0, 30);
  const namePart = clean(goods.name, 'goods');
  const catPart = clean(goods.category, '其他');
  const codePart = clean(goods.code, goods.id || Date.now());
  return `${namePart}_${catPart}_${codePart}.jpg`;
}

/** 提取纯文件名（兼容旧版 `_doc/images/xxx.jpg` 或 `/xxx.jpg`） */
export function normalizeImageName(image) {
  if (!image) return '';
  const str = String(image).trim();
  if (str.startsWith('data:') || str.startsWith('blob:') || str.startsWith('http://') || str.startsWith('https://')) {
    return str;
  }
  const parts = str.replace(/\\/g, '/').split('/');
  return parts[parts.length - 1] || '';
}

/** 压缩图片为 JPEG Blob（默认最长边 1200px，质量 0.82） */
export function compressImageFile(fileOrBlob, maxEdge = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxEdge || height > maxEdge) {
          const ratio = Math.min(maxEdge / width, maxEdge / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(url);
            if (!blob) return reject(new Error('图片压缩失败'));
            resolve(blob);
          },
          'image/jpeg',
          quality
        );
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法读取图片'));
    };
    img.src = url;
  });
}

/** 导出商品列表为 Excel 可直接打开的 UTF-8 BOM CSV */
export function exportGoodsToCsv(goodsList, filename = '商品清单.csv') {
  const headers = ['商品名称', '条码', '分类', '售价', '进价', '利润', '毛利率', '库存', '自定义属性', '图片名', 'ID'];
  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const rows = goodsList.map((g) => {
    const attrs = Array.isArray(g.customAttrs)
      ? g.customAttrs.filter((a) => a && (a.key || a.value)).map((a) => `${a.key || ''}:${a.value || ''}`).join(' ; ')
      : '';
    return [
      g.name || '',
      g.code ? `\t${g.code}` : '',
      g.category || '',
      g.price ?? '',
      g.purchasePrice ?? '',
      g.profit ?? '',
      formatProfitRate(g),
      g.stock ?? '',
      attrs,
      normalizeImageName(g.image),
      g.id || '',
    ].map(escapeCsv).join(',');
  });
  const csv = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
