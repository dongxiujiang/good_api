import { Capacitor, registerPlugin } from '@capacitor/core';

const LocalVision = registerPlugin('LocalVision');

// 包装常见无关警示语 / 标注词（不作为商品主名称）
const NOISE_PATTERNS = [
  /本公司提示/,
  /吸烟有害健康/,
  /尽早戒烟/,
  /禁烟场所/,
  /劝阻青少年/,
  /未成年人/,
  /焦油量/,
  /烟气烟碱/,
  /一氧化碳/,
  /烤烟型/,
  /过滤嘴香烟/,
  /中国烟草/,
  /烟草专卖/,
  /FILTER\s*CIGARETTES?/i,
  /SMOKING/i,
  /生产日期/,
  /保质期/,
  /配料表?/,
  /营养成分/,
  /贮存条件/,
  /储存方法/,
  /执行标准/,
  /食品生产许可/,
  /SC\d{8,}/i,
  /图片仅供参考/,
  /扫码领/,
  /微信公众号/,
  /客服热线/,
  /全国统一/,
  /合格证/,
  /条形码/,
  /^[\d\s\-./:%]+$/,
];

// 内置便利店/烟酒百货类目词典
const CATEGORY_KEYWORDS = [
  {
    name: '烟',
    aliases: ['香烟', '卷烟', '烟草'],
    keywords: [
      '贵烟', '云烟', '玉溪', '中华', '利群', '黄鹤楼', '芙蓉王', '南京', '苏烟', '红塔山',
      '白沙', '双喜', '红双喜', '七匹狼', '黄山', '娇子', '泰山', '黄金叶', '红河', '长白山',
      '真龙', '冬虫夏草', '和天下', '天叶', '细支', '中支', '爆珠', '烤烟', '香烟', '卷烟',
      '焦油量', '过滤嘴', '烟草', '万宝路', '煊赫门', '雨花石', '大重九', '宽窄', '荷花',
    ],
    visualLabels: ['cigarette', 'tobacco'],
  },
  {
    name: '酒',
    aliases: ['酒水', '白酒', '啤酒', '红酒'],
    keywords: [
      '茅台', '五粮液', '剑南春', '泸州老窖', '汾酒', '洋河', '习酒', '郎酒', '国窖', '古井贡',
      '西凤', '牛栏山', '红星二锅头', '江小白', '劲酒', '董酒', '珍酒', '金沙', '国台',
      '青岛啤酒', '雪花', '百威', '燕京', '嘉士伯', '乌苏', '喜力', '科罗娜', '哈尔滨啤酒',
      '白酒', '啤酒', '红酒', '葡萄酒', '黄酒', '米酒', '果酒', '洋酒', '威士忌', '伏特加',
      '浓香型', '酱香型', '清香型', '原浆', '精酿', '酒精度', '%vol',
    ],
    visualLabels: ['wine', 'beer', 'liquor', 'alcohol', 'champagne', 'spirits'],
  },
  {
    name: '饮料',
    aliases: ['饮品', '水饮', '茶饮'],
    keywords: [
      '农夫山泉', '怡宝', '百岁山', '哇哈哈', '娃哈哈', '康师傅', '统一', '可口可乐', '百事可乐',
      '雪碧', '芬达', '美年达', '七喜', '王老吉', '加多宝', '红牛', '东鹏特饮', '补水啦', '东鹏补水啦',
      '乐虎', '战马', '脉动', '尖叫', '元气森林', '东方树叶', '茶π', '水溶C100', '冰红茶', '绿茶',
      '茉莉蜜茶', '阿萨姆', '维他奶', '维他柠檬茶', '杨枝甘露', '生椰牛乳', '椰子水', 'AD钙奶', '天府可乐',
      '椰树', '露露', '六个核桃', '旺仔牛奶', '伊利', '蒙牛', '特仑苏', '安慕希', '纯甄',
      '营养快线', '爽歪歪', '养乐多', '美汁源', '果粒橙', '冰糖雪梨', '酸梅汤', '苏打水', '蜂蜜柚子',
      '矿泉水', '天然水', '纯净水', '果汁', '汽水', '咖啡', '雀巢', '星巴克', '瑞幸', '奶茶',
      '能量饮料', '功能饮料', '植物蛋白', '酸奶', '纯牛奶',
    ],
    visualLabels: ['drink', 'beverage', 'soft drink', 'bottle', 'water', 'juice', 'coffee', 'tea', 'milk', 'soda'],
  },
  {
    name: '零食',
    aliases: ['休闲食品', '食品', '糖果', '糕点'],
    keywords: [
      '乐事', '可比克', '上好佳', '薯片', '薯条', '卫龙', '辣条', '魔芋爽', '亲嘴烧', '旺旺',
      '雪饼', '仙贝', '奥利奥', '趣多多', '康师傅妙芙', '达利园', '好丽友', '蛋黄派', '盼盼',
      '三只松鼠', '良品铺子', '洽洽', '瓜子', '花生', '核桃', '开心果', '腰果', '牛肉干',
      '鸡爪', '凤爪', '鸭脖', '卤蛋', '火腿肠', '双汇', '王中王', '德芙', '士力架', '炫迈',
      '益达', '绿箭', '口香糖', '大白兔', '阿尔卑斯', '徐福记', '果冻', '喜之郎', '饼干',
      '威化', '面包', '蛋糕', '巧克力', '糖果', '海苔', '肉松', '锅巴', '豆干', '槟榔', '口味王',
    ],
    visualLabels: ['snack', 'food', 'candy', 'chocolate', 'cookie', 'cake', 'bread', 'pastry', 'baked goods'],
  },
  {
    name: '日化',
    aliases: ['日用', '洗护', '清洁', '百货', '纸品'],
    keywords: [
      '清风', '维达', '心相印', '洁柔', '得宝', '抽纸', '卷纸', '卫生纸', '纸巾', '湿巾',
      '海飞丝', '飘柔', '潘婷', '清扬', '沙宣', '阿道夫', '洗发水', '护发素', '沐浴露', '舒肤佳',
      '六神', '力士', '多芬', '香皂', '肥皂', '洗手液', '蓝月亮', '立白', '雕牌', '奥妙',
      '汰渍', '超能', '洗衣液', '洗衣粉', '洗洁精', '白猫', '洁厕灵', '84消毒液', '威露士',
      '黑人牙膏', '好来', '佳洁士', '高露洁', '云南白药', '冷酸灵', '牙膏', '牙刷', '漱口水',
      '苏菲', '护舒宝', '七度空间', '卫生巾', '护垫', '杜蕾斯', '杰士邦', '冈本', '避孕套',
      '垃圾袋', '保鲜膜', '保鲜袋', '一次性杯', '蚊香', '花露水', '电池', '南孚', '打火机',
    ],
    visualLabels: ['toiletries', 'cosmetics', 'soap', 'shampoo', 'detergent', 'tissue', 'paper', 'toothbrush'],
  },
  {
    name: '方便速食',
    aliases: ['速食', '泡面', '方便面'],
    keywords: [
      '方便面', '泡面', '桶面', '袋面', '红烧牛肉面', '老坛酸菜', '汤达人', '合味道', '白象',
      '今麦郎', '螺蛳粉', '酸辣粉', '自热火锅', '自热米饭', '八宝粥', '银鹭', '火鸡面',
      '挂面', '粉丝', '米粉', '速冻水饺', '汤圆',
    ],
    visualLabels: ['noodle', 'instant noodles', 'ramen'],
  },
  {
    name: '粮油调味',
    aliases: ['调味品', '粮油', '调料'],
    keywords: [
      '海天', '李锦记', '千禾', '厨邦', '欣和', '酱油', '生抽', '老抽', '蚝油', '料酒',
      '陈醋', '米醋', '白醋', '香油', '麻油', '老干妈', '辣椒酱', '豆瓣酱', '郫县', '味精',
      '鸡精', '太太乐', '十三香', '花椒', '食盐', '白砂糖', '冰糖', '金龙鱼', '福临门', '鲁花',
      '花生油', '菜籽油', '大豆油', '玉米油', '调和油', '大米', '面粉', '火锅底料',
    ],
    visualLabels: ['condiment', 'sauce', 'spice', 'oil'],
  },
  {
    name: '生鲜果蔬',
    aliases: ['水果', '蔬菜', '生鲜'],
    keywords: ['苹果', '香蕉', '橙子', '橘子', '西瓜', '葡萄', '草莓', '梨', '桃', '芒果', '鸡蛋', '蔬菜'],
    visualLabels: ['fruit', 'apple', 'banana', 'orange', 'grape', 'watermelon', 'vegetable', 'tomato', 'egg'],
  },
  {
    name: '数码配件',
    aliases: ['数码', '电子', '3C', '电脑配件', '手机配件'],
    keywords: [
      'SONY', '索尼', '联想', 'ThinkPad', '华为', '小米', '苹果', '罗技', '雷柏', '绿联', '品胜', '公牛',
      '耳机', '蓝牙耳机', '鼠标', '键盘', '充电器', '电源适配器', '数据线', '充电宝', '移动电源',
      'U盘', '插线板', '排插', '网线', '路由器', '音箱', '手机壳', '钢化膜', '笔记本电脑',
    ],
    visualLabels: [
      'electronics', 'laptop', 'computer', 'computer mouse', 'mouse', 'keyboard',
      'headphones', 'earphones', 'mobile phone', 'phone', 'charger', 'cable', 'remote', 'gadget',
    ],
  },
  {
    name: '办公文具',
    aliases: ['文具', '办公', '书籍'],
    keywords: [
      '得力', '晨光', '真彩', '齐心', '圆珠笔', '中性笔', '签字笔', '铅笔', '记号笔', '荧光笔',
      '笔记本', '作业本', '便利贴', '文件夹', '订书机', '胶带', '剪刀', '美工刀', '计算器', 'A4纸',
    ],
    visualLabels: ['stationery', 'pen', 'pencil', 'book', 'notebook', 'scissors', 'office supplies'],
  },
  {
    name: '箱包服饰',
    aliases: ['箱包', '服饰', '鞋帽', '劳保'],
    keywords: ['背包', '双肩包', '手提袋', '帆布袋', '雨伞', '帽子', '安全帽', '手套', '袜子', '毛巾', '拖鞋'],
    visualLabels: ['bag', 'backpack', 'handbag', 'luggage', 'suitcase', 'umbrella', 'hat', 'helmet', 'clothing', 'shoe'],
  },
  {
    name: '五金工具',
    aliases: ['五金', '工具', '家居五金'],
    keywords: ['螺丝刀', '扳手', '钳子', '卷尺', '电工胶带', '灯泡', 'LED', '开关', '锁具', '胶水', '502'],
    visualLabels: ['tool', 'hardware', 'wrench', 'screwdriver', 'hammer'],
  },
];

const VISUAL_LABEL_ZH = {
  bottle: '瓶装商品',
  cup: '杯子/纸杯',
  mug: '马克杯',
  'paper cup': '纸杯',
  tableware: '餐具/杯具',
  drinkware: '饮品杯',
  drink: '饮料',
  beverage: '饮品',
  'soft drink': '碳酸饮料',
  water: '矿泉水',
  juice: '果汁',
  coffee: '咖啡',
  tea: '茶饮',
  milk: '牛奶',
  wine: '红酒',
  beer: '啤酒',
  liquor: '酒水',
  cigarette: '香烟',
  snack: '零食',
  food: '食品',
  candy: '糖果',
  chocolate: '巧克力',
  cookie: '饼干',
  bread: '面包',
  cake: '蛋糕',
  fruit: '水果',
  apple: '苹果',
  banana: '香蕉',
  orange: '橙子',
  vegetable: '蔬菜',
  soap: '香皂/洗护',
  shampoo: '洗发水',
  cosmetics: '日化用品',
  toiletries: '洗护用品',
  tissue: '抽纸/纸巾',
  paper: '纸品',
  'packaged goods': '包装商品',
  package: '包装商品',
  box: '盒装商品',
  'plastic bag': '袋装物品',
  bag: '袋装/包袋',
  backpack: '背包',
  handbag: '手提包',
  laptop: '笔记本电脑',
  computer: '电脑设备',
  'computer mouse': '鼠标',
  mouse: '鼠标',
  keyboard: '键盘',
  headphones: '耳机',
  earphones: '耳机',
  'mobile phone': '手机',
  phone: '手机',
  electronics: '数码配件',
  gadget: '电子配件',
  charger: '充电器/适配器',
  cable: '数据线/线材',
  pen: '笔/文具',
  pencil: '铅笔',
  book: '书籍/本子',
  notebook: '笔记本',
  scissors: '剪刀',
  helmet: '安全帽/头盔',
  hat: '帽子',
  umbrella: '雨伞',
  toy: '玩具',
  tool: '五金工具',
  clock: '时钟',
  bowl: '碗',
  plate: '盘子',
};

export function isLocalVisionSupported() {
  return Capacitor.isNativePlatform();
}

async function blobOrUrlToBase64(input, maxSide = 1280) {
  let blob = input;
  if (typeof input === 'string') {
    const resp = await fetch(input);
    blob = await resp.blob();
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败'));
    };
    img.src = url;
  });
}

export function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl || '').split(',');
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const arr = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    arr[i] = binary.charCodeAt(i);
  }
  return new Blob([arr], { type: mime });
}

export function compressDataUrl(input, maxSide = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('图片压缩失败'));
    img.src = input;
  });
}

function computeAdaptiveFilter(img, x1, y1, cw, ch) {
  try {
    const sample = document.createElement('canvas');
    sample.width = 48;
    sample.height = 48;
    const sctx = sample.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, x1, y1, cw, ch, 0, 0, 48, 48);
    const data = sctx.getImageData(0, 0, 48, 48).data;
    let sumLuma = 0;
    const count = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      sumLuma += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const avgLuma = sumLuma / Math.max(1, count);
    if (avgLuma < 148) {
      const bright = Math.min(1.22, Math.max(1.04, 152 / Math.max(60, avgLuma)));
      return `brightness(${bright.toFixed(2)}) contrast(1.06) saturate(1.08)`;
    }
    return 'contrast(1.04) saturate(1.05)';
  } catch {
    return 'none';
  }
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function cropImageByBox(imageDataUrl, box, padRatio = 0.14, canvasSize = 600, enhance = true) {
  return new Promise((resolve) => {
    if (!imageDataUrl || !box) return resolve('');
    const img = new Image();
    img.onload = () => {
      try {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        const bw = Math.max(0.05, Number(box.w) || 0.2);
        const bh = Math.max(0.05, Number(box.h) || 0.2);
        const padX = bw * padRatio;
        const padY = bh * padRatio;
        const x1 = Math.max(0, Math.round(((Number(box.x) || 0) - padX) * iw));
        const y1 = Math.max(0, Math.round(((Number(box.y) || 0) - padY) * ih));
        const x2 = Math.min(iw, Math.round(((Number(box.x) || 0) + bw + padX) * iw));
        const y2 = Math.min(ih, Math.round(((Number(box.y) || 0) + bh + padY) * ih));
        const cw = Math.max(16, x2 - x1);
        const ch = Math.max(16, y2 - y1);

        // 输出规范 1:1 纯白留白居中商品封面图 + 暗光自适应提亮增彩 + 柔和圆角
        const size = Math.max(320, Math.min(800, Number(canvasSize) || 600));
        const margin = Math.round(size * 0.04);
        const inner = size - margin * 2;
        const scale = Math.min(inner / cw, inner / ch);
        const dw = Math.max(1, Math.round(cw * scale));
        const dh = Math.max(1, Math.round(ch * scale));
        const dx = Math.round((size - dw) / 2);
        const dy = Math.round((size - dh) / 2);

        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        ctx.save();
        drawRoundedRectPath(ctx, dx, dy, dw, dh, Math.min(16, Math.round(Math.min(dw, dh) * 0.04)));
        ctx.clip();
        if (enhance && 'filter' in ctx) {
          ctx.filter = computeAdaptiveFilter(img, x1, y1, cw, ch);
        }
        ctx.drawImage(img, x1, y1, cw, ch, dx, dy, dw, dh);
        ctx.restore();

        resolve(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = imageDataUrl;
  });
}

export function formatSquareCover(imageDataUrl, canvasSize = 600, enhance = true) {
  return cropImageByBox(imageDataUrl, { x: 0, y: 0, w: 1, h: 1 }, 0, canvasSize, enhance);
}

export function computeBoxIoU(a, b) {
  if (!a || !b) return 0;
  const ax1 = Number(a.x) || 0;
  const ay1 = Number(a.y) || 0;
  const ax2 = ax1 + (Number(a.w) || 0);
  const ay2 = ay1 + (Number(a.h) || 0);
  const bx1 = Number(b.x) || 0;
  const by1 = Number(b.y) || 0;
  const bx2 = bx1 + (Number(b.w) || 0);
  const by2 = by1 + (Number(b.h) || 0);
  const xx1 = Math.max(ax1, bx1);
  const yy1 = Math.max(ay1, by1);
  const xx2 = Math.min(ax2, bx2);
  const yy2 = Math.min(ay2, by2);
  const inter = Math.max(0, xx2 - xx1) * Math.max(0, yy2 - yy1);
  if (inter <= 0) return 0;
  const areaA = Math.max(1e-6, (ax2 - ax1) * (ay2 - ay1));
  const areaB = Math.max(1e-6, (bx2 - bx1) * (by2 - by1));
  return inter / (areaA + areaB - inter);
}

function isNoiseLine(text) {
  const t = String(text || '').trim();
  if (t.length < 2) return true;
  if (t.length > 32) return true;
  return NOISE_PATTERNS.some((re) => re.test(t));
}

function cleanTextToken(text) {
  return String(text || '')
    .replace(/[®™©·•|｜\[\]【】()（）<>《》]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAttrs(fullText) {
  const attrs = [];
  const seen = new Set();
  const addAttr = (key, value) => {
    const v = String(value || '').trim();
    if (!v || seen.has(`${key}:${v}`)) return;
    seen.add(`${key}:${v}`);
    attrs.push({ key, value: v });
  };

  // 规格（容量/重量/数量）
  const specMatch = fullText.match(
    /(\d+(?:\.\d+)?\s*(?:mL|ml|ML|毫升|L|升|kg|KG|千克|g|G|克|斤|两|支|抽|张|片|粒|袋|包|瓶|罐|听|盒))/
  );
  if (specMatch) {
    addAttr('规格', specMatch[1].replace(/\s+/g, ''));
  }

  // 香烟/包装款式
  const styleMatch = fullText.match(/(细支|中支|粗支|短支|软盒|硬盒|爆珠|无糖|低糖|原味|冰镇)/);
  if (styleMatch) {
    addAttr('款式', styleMatch[1]);
  }

  // 酒精度数
  const abvMatch = fullText.match(/(\d+(?:\.\d+)?\s*%\s*vol|\d{2}\s*度)/i);
  if (abvMatch) {
    addAttr('度数', abvMatch[1].replace(/\s+/g, ''));
  }

  return attrs;
}

function matchExistingCategory(targetName, aliases, storeCategories) {
  const cats = Array.isArray(storeCategories) ? storeCategories : [];
  if (!cats.length) return '';
  const allNames = [targetName, ...(aliases || [])].map((s) => s.toLowerCase());
  // 1. 精确匹配
  for (const c of cats) {
    if (allNames.includes(String(c).trim().toLowerCase())) return c;
  }
  // 2. 包含关系匹配（如 "饮品/饮料" 包含 "饮料"）
  for (const c of cats) {
    const cl = String(c).trim().toLowerCase();
    if (allNames.some((n) => cl.includes(n) || n.includes(cl))) return c;
  }
  return '';
}

function classifyGoods({ fullText, lines, labels, storeCategories = [], storeGoodsList = [] }) {
  const combined = `${fullText || ''}\n${(lines || []).map((l) => l.text).join(' ')}`;
  const combinedLower = combined.toLowerCase();
  const labelTexts = (labels || []).map((l) => String(l.text || '').toLowerCase());

  // 第 1 优先级：从当前门店已有商品自学习（匹配品牌词/核心商品名）
  const learnedScores = new Map();
  for (const g of storeGoodsList || []) {
    if (!g?.name || !g?.category) continue;
    const tokens = cleanTextToken(g.name)
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !/^\d+$/.test(t));
    for (const tok of tokens) {
      if (combinedLower.includes(tok.toLowerCase())) {
        const weight = tok.length >= 3 ? 4 : 2.5;
        learnedScores.set(g.category, (learnedScores.get(g.category) || 0) + weight);
      }
    }
  }

  let bestLearnedCat = '';
  let bestLearnedScore = 0;
  for (const [cat, score] of learnedScores.entries()) {
    if (score > bestLearnedScore) {
      bestLearnedScore = score;
      bestLearnedCat = cat;
    }
  }
  if (bestLearnedCat && bestLearnedScore >= 2.5) {
    const matched = matchExistingCategory(bestLearnedCat, [], storeCategories);
    if (matched) {
      return { category: matched, suggestedCategory: '', source: 'store-history' };
    }
  }

  // 第 2 优先级：内置便利店类目词典 + 视觉标签打分
  let bestEntry = null;
  let bestScore = 0;
  for (const entry of CATEGORY_KEYWORDS) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (combinedLower.includes(kw.toLowerCase())) {
        score += kw.length >= 3 ? 3 : 2;
      }
    }
    for (const vl of entry.visualLabels || []) {
      if (labelTexts.some((t) => t.includes(vl))) {
        score += 1.2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (bestEntry && bestScore >= 1.2) {
    const existing = matchExistingCategory(bestEntry.name, bestEntry.aliases, storeCategories);
    if (existing) {
      return { category: existing, suggestedCategory: '', source: 'builtin-dict' };
    }
    return { category: '', suggestedCategory: bestEntry.name, source: 'builtin-dict' };
  }

  return { category: '', suggestedCategory: '', source: 'none' };
}

function buildNameAndCandidates(rawLines, labels, imageHeight) {
  const imgH = Math.max(1, Number(imageHeight) || 1000);
  const scored = [];
  const seen = new Set();

  for (const line of rawLines || []) {
    const cleaned = cleanTextToken(line.text);
    if (!cleaned || isNoiseLine(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const h = Number(line.height) || 20;
    const topRatio = Math.max(0, Math.min(1, (Number(line.top) || 0) / imgH));
    const hasChinese = /[\u4e00-\u9fa5]/.test(cleaned);
    // 字号越大、含中文、长度在 2~14 字、位置偏中上者得分最高
    const lenBonus = cleaned.length >= 2 && cleaned.length <= 14 ? 1.25 : 0.85;
    const langBonus = hasChinese ? 1.35 : 0.8;
    const posBonus = topRatio >= 0.08 && topRatio <= 0.72 ? 1.15 : 0.9;
    const score = h * lenBonus * langBonus * posBonus;
    scored.push({ text: cleaned, score, height: h, top: Number(line.top) || 0 });
  }

  scored.sort((a, b) => b.score - a.score);

  const candidates = scored.slice(0, 8).map((s) => s.text);
  let name = '';
  if (scored.length >= 2) {
    // 若第 1、2 名字号接近且较短（如 品牌 + 品名），自动拼接
    const first = scored[0];
    const second = scored[1];
    if (
      first.text.length <= 6 &&
      second.text.length <= 8 &&
      second.score >= first.score * 0.55 &&
      !first.text.includes(second.text) &&
      !second.text.includes(first.text)
    ) {
      const ordered = first.top <= second.top ? [first.text, second.text] : [second.text, first.text];
      name = ordered.join(' ');
    } else {
      name = first.text;
    }
  } else if (scored.length === 1) {
    name = scored[0].text;
  }

  // 如果完全没识别到有效文字，使用视觉标签中文兜底
  if (!name && Array.isArray(labels) && labels.length > 0) {
    for (const l of labels) {
      const zh = VISUAL_LABEL_ZH[String(l.text || '').toLowerCase()];
      if (zh) {
        name = zh;
        if (!candidates.includes(zh)) candidates.push(zh);
        break;
      }
    }
  }

  return { name, candidates };
}

export async function recognizeGoodsLocally(blobOrUrl, { storeCategories = [], storeGoodsList = [] } = {}) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('端侧离线识图仅在安卓客户端可用');
  }
  const base64 = await blobOrUrlToBase64(blobOrUrl);
  const raw = await LocalVision.analyzeImage({ base64 });

  const lines = Array.isArray(raw?.lines) ? raw.lines : [];
  const fullText = String(raw?.fullText || '');
  const barcodes = Array.isArray(raw?.barcodes) ? raw.barcodes : [];
  const labels = Array.isArray(raw?.labels) ? raw.labels : [];

  const { name, candidates } = buildNameAndCandidates(lines, labels, raw?.imageHeight);
  const attrs = extractAttrs(fullText);
  const barcode =
    barcodes.find((b) => /^\d{8,14}$/.test(b)) || barcodes[0] || '';
  const { category, suggestedCategory, source } = classifyGoods({
    fullText,
    lines,
    labels,
    storeCategories,
    storeGoodsList,
  });

  return {
    name,
    candidates,
    category,
    suggestedCategory,
    categorySource: source,
    barcode,
    attrs,
    labels: labels.slice(0, 5),
    rawLineCount: lines.length,
    engine: raw?.engine || 'ppocrv5-onnx',
  };
}

function findPossibleDuplicate(name, barcode, storeGoodsList = []) {
  const bc = String(barcode || '').trim();
  if (bc) {
    const byCode = storeGoodsList.find((g) => String(g.code || '').trim() === bc);
    if (byCode) return { reason: '同条码', goods: byCode };
  }
  const norm = cleanTextToken(name).toLowerCase().replace(/\s+/g, '');
  if (norm && norm.length >= 2) {
    const byName = storeGoodsList.find(
      (g) => cleanTextToken(g.name || '').toLowerCase().replace(/\s+/g, '') === norm
    );
    if (byName) return { reason: '同品名', goods: byName };
  }
  return null;
}

/**
 * 一拍多识：检测照片内所有商品 -> 逐框裁剪 -> PP-OCRv5 + 条码 + 分类推断
 */
export async function recognizeAllGoodsLocally(
  blobOrUrl,
  { storeCategories = [], storeGoodsList = [], maxItems = 45, confThreshold = 0.25 } = {}
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('端侧多商品识图仅在安卓客户端可用');
  }
  const base64 = await blobOrUrlToBase64(blobOrUrl, 2400);
  const raw = await LocalVision.detectAndRecognizeAll({
    base64,
    maxItems,
    confThreshold,
  });

  const rawItems = Array.isArray(raw?.items) ? raw.items : [];
  const seenNamesInPhoto = new Map();
  const items = rawItems.map((it, idx) => {
    const lines = Array.isArray(it?.lines) ? it.lines : [];
    const fullText = String(it?.fullText || '');
    const barcodes = Array.isArray(it?.barcodes) ? it.barcodes : [];
    const labels = Array.isArray(it?.labels) ? it.labels : [];

    const { name, candidates } = buildNameAndCandidates(lines, labels, it?.imageHeight);
    const attrs = extractAttrs(fullText);
    const barcode = barcodes.find((b) => /^\d{8,14}$/.test(b)) || barcodes[0] || '';
    const { category, suggestedCategory, source } = classifyGoods({
      fullText,
      lines,
      labels,
      storeCategories,
      storeGoodsList,
    });
    let duplicate = findPossibleDuplicate(name, barcode, storeGoodsList);
    const normName = cleanTextToken(name).toLowerCase().replace(/\s+/g, '');
    const itemIndex = it?.index || idx + 1;
    if (!duplicate && normName && normName.length >= 2) {
      if (seenNamesInPhoto.has(normName)) {
        duplicate = { reason: '同图重复', goods: { name: `#${seenNamesInPhoto.get(normName)}` } };
      } else {
        seenNamesInPhoto.set(normName, itemIndex);
      }
    }

    return {
      index: itemIndex,
      confidence: Number(it?.confidence || 0),
      box: it?.box || { x: 0, y: 0, w: 1, h: 1 },
      cropBase64: it?.cropBase64 || '',
      name,
      candidates,
      category,
      suggestedCategory,
      categorySource: source,
      barcode,
      attrs,
      price: '',
      purchasePrice: '',
      selected: !duplicate && Boolean(name),
      duplicate,
      rawLineCount: lines.length,
      ocrText: fullText.replace(/\s+/g, ' ').trim().slice(0, 140),
    };
  });

  return {
    imageDataUrl: base64,
    imageWidth: raw?.imageWidth || 0,
    imageHeight: raw?.imageHeight || 0,
    engine: raw?.engine || 'yolo11n-sku110k+general+ppocrv5',
    detectorMode: raw?.detectorMode || '',
    fallbackWholeImage: Boolean(raw?.fallbackWholeImage),
    items,
  };
}

/**
 * 在原图上绘制编号绿框 (#1, #2, ...) 用于 Set-of-Mark (SoM) 逐框 AI 审核，
 * 避免在线视觉模型猜测坐标漂移，同时保留离线 YOLO 的精准选框与裁剪图。
 */
export async function renderAnnotatedImage(dataUrl, items = [], maxSide = 1280, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);

      const lineW = Math.max(3, Math.round(Math.min(w, h) * 0.005));
      const fontSize = Math.max(16, Math.round(Math.min(w, h) * 0.028));
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.textBaseline = 'top';

      for (const it of items) {
        const b = it?.box;
        if (!b) continue;
        const x = Math.max(0, Math.min(1, Number(b.x) || 0)) * w;
        const y = Math.max(0, Math.min(1, Number(b.y) || 0)) * h;
        const bw = Math.max(0.02, Math.min(1, Number(b.w) || 0.1)) * w;
        const bh = Math.max(0.02, Math.min(1, Number(b.h) || 0.1)) * h;

        ctx.strokeStyle = '#00e676';
        ctx.lineWidth = lineW;
        ctx.strokeRect(x, y, bw, bh);

        const label = `#${it.index}`;
        const tw = ctx.measureText(label).width;
        const padX = 6;
        const padY = 3;
        const tagW = tw + padX * 2;
        const tagH = fontSize + padY * 2;
        const tagX = Math.min(Math.max(0, x), Math.max(0, w - tagW));
        const tagY = Math.min(Math.max(0, y), Math.max(0, h - tagH));

        ctx.fillStyle = '#059669';
        ctx.fillRect(tagX, tagY, tagW, tagH);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, tagX + padX, tagY + padY);
      }

      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('生成标注图失败'));
    img.src = dataUrl;
  });
}

// =========================
// 离线视觉大模型（MNN-LLM: Qwen3-VL-2B / 4B）与默认模式偏好
// =========================
const VISION_PREFS_KEY = 'dongxiu_vision_prefs_v1';
const VLM_MODEL_IDS = ['qwen3-vl-2b', 'qwen3-vl-4b', 'qwen3-vl-8b', 'qwen3.5-9b'];

export function formatVlmShortName(modelId) {
  if (modelId === 'qwen3.5-9b') return '9B';
  if (modelId === 'qwen3-vl-8b') return '8B';
  if (modelId === 'qwen3-vl-4b') return '4B';
  if (modelId === 'qwen3-vl-2b') return '2B';
  return '大模型';
}

export function formatVlmLabel(modelId) {
  if (modelId === 'qwen3.5-9b') return 'Qwen3.5-9B';
  if (modelId === 'qwen3-vl-8b') return 'Qwen3-VL-8B';
  if (modelId === 'qwen3-vl-4b') return 'Qwen3-VL-4B';
  if (modelId === 'qwen3-vl-2b') return 'Qwen3-VL-2B';
  return '离线大模型';
}

export function getVisionPrefs() {
  const fallback = { defaultMode: 'online', preferredVlmModel: 'qwen3-vl-8b' };
  try {
    const raw = localStorage.getItem(VISION_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const mode = ['online', 'offline-vlm', 'offline-fast'].includes(parsed?.defaultMode)
      ? parsed.defaultMode
      : fallback.defaultMode;
    const model = VLM_MODEL_IDS.includes(parsed?.preferredVlmModel)
      ? parsed.preferredVlmModel
      : fallback.preferredVlmModel;
    return { defaultMode: mode, preferredVlmModel: model };
  } catch {
    return fallback;
  }
}

export function saveVisionPrefs(patch = {}) {
  const next = { ...getVisionPrefs(), ...patch };
  try {
    localStorage.setItem(VISION_PREFS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export async function getVlmModelsStatus() {
  if (!Capacitor.isNativePlatform()) {
    return {
      nativeReady: false,
      downloading: false,
      activeDownloadModelId: '',
      loadedModelId: '',
      models: [
        {
          id: 'qwen3-vl-2b',
          name: 'Qwen3-VL-2B（轻量版）',
          subtitle: '约 1.5 GB · 8GB 内存手机流畅运行，出结果更快',
          recommendTag: '轻量快',
          approxBytes: 1480 * 1024 * 1024,
          downloaded: false,
          diskBytes: 0,
        },
        {
          id: 'qwen3-vl-4b',
          name: 'Qwen3-VL-4B（均衡版）',
          subtitle: '约 3.0 GB · 速度与精度均衡，日常快速识别',
          recommendTag: '均衡',
          approxBytes: 2960 * 1024 * 1024,
          downloaded: false,
          diskBytes: 0,
        },
        {
          id: 'qwen3-vl-8b',
          name: 'Qwen3-VL-8B（旗舰版）',
          subtitle: '约 5.1 GB · 12GB 内存旗舰机推荐，中文商品识别与复杂货架理解大幅跃升',
          recommendTag: '12GB推荐',
          approxBytes: 5455 * 1024 * 1024,
          downloaded: false,
          diskBytes: 0,
        },
        {
          id: 'qwen3.5-9b',
          name: 'Qwen3.5-9B（顶配版）',
          subtitle: '约 6.8 GB · 最新一代 9B 顶配多模态（12GB 机建议清理后台后使用）',
          recommendTag: '顶配',
          approxBytes: 7280 * 1024 * 1024,
          downloaded: false,
          diskBytes: 0,
        },
      ],
    };
  }
  return await LocalVision.getVlmModelsStatus();
}

export async function downloadVlmModel(modelId, onProgress) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('仅安卓客户端支持下载离线大模型');
  }
  let handle = null;
  if (typeof onProgress === 'function' && typeof LocalVision.addListener === 'function') {
    handle = await LocalVision.addListener('vlmDownloadProgress', (ev) => {
      try { onProgress(ev); } catch {}
    });
  }
  try {
    return await LocalVision.downloadVlmModel({ modelId });
  } finally {
    try { await handle?.remove?.(); } catch {}
  }
}

export async function cancelVlmDownload() {
  if (!Capacitor.isNativePlatform()) return;
  await LocalVision.cancelVlmDownload();
}

export async function requestPersistentModelStorage() {
  if (!Capacitor.isNativePlatform()) return { granted: false, openedSettings: false };
  try {
    return await LocalVision.requestPersistentStorage();
  } catch {
    return { granted: false, openedSettings: false };
  }
}

export async function deleteVlmModel(modelId) {
  if (!Capacitor.isNativePlatform()) return null;
  return await LocalVision.deleteVlmModel({ modelId });
}

export async function releaseVlmModel() {
  if (!Capacitor.isNativePlatform()) return;
  try { await LocalVision.releaseVlmModel(); } catch {}
}

function parseVlmJsonWithRescue(rawText) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s >= 0 && e > s) {
    try {
      return JSON.parse(cleaned.slice(s, e + 1));
    } catch {}
  }
  if (s < 0) return null;
  const body = cleaned.slice(s);
  const sceneMatch = body.match(/"scene"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const scene = sceneMatch ? sceneMatch[1].replace(/\\"/g, '"') : '';
  const itemsIdx = body.indexOf('"items"');
  if (itemsIdx < 0) return null;
  const arrStart = body.indexOf('[', itemsIdx);
  if (arrStart < 0) return null;

  const rescued = [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let objStart = -1;
  for (let i = arrStart + 1; i < body.length; i++) {
    const ch = body[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && objStart >= 0) {
        try {
          const parsed = JSON.parse(body.slice(objStart, i + 1));
          if (parsed && typeof parsed === 'object' && (parsed.name || parsed.i != null || parsed.index != null)) {
            rescued.push(parsed);
          }
        } catch {}
        objStart = -1;
      }
    } else if (ch === ']' && depth === 0) break;
  }
  return rescued.length > 0 ? { scene, items: rescued } : null;
}

const VLM_DISTRACTOR_RE = /^(笔记本电脑|笔记本|台式电脑|电脑|显示器|电脑屏幕|屏幕|键盘|鼠标|插线板|排插|电源适配器|充电线|数据线|桌子|椅子|办公桌|书桌|货架|人体|手臂|手指)$/;

export async function analyzeBatchWithLocalVlm(imageDataUrl, existingCategories = [], modelId = 'qwen3-vl-4b') {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('离线视觉大模型仅在安卓客户端可用');
  }
  const catHint = existingCategories.length > 0
    ? `店铺现有分类：[${existingCategories.slice(0, 40).join('、')}]，匹配时优先使用；不匹配则给2-4字常见零售分类。`
    : '请为每个商品给出2-4字常见零售分类（如饮料、零食、日用百货、文具办公、粮油调味、母婴用品等）。';

  const prompt = `你是零售门店商品建档专家。请识别图中所有【待上架的实体零售商品】，严格排除笔记本电脑、显示器、键盘、鼠标、桌面、货架、手和人体等非商品。
${catHint}
要求：
1. name 必须是清晰规范的中文商品名（品牌+品名+关键口味/规格，如“农夫山泉天然水550ml”），不要输出促销语或净含量字样。
2. 同款重复摆放的商品只输出最清晰正面的 1 条（不要重复列出同款），单图最多输出 25 种不同商品。
3. 每个商品必须返回 bbox_2d: [ymin, xmin, ymax, xmax]（0-1000 整数坐标）。
4. 只返回严格 JSON，不要任何解释文字或 markdown：
{"scene":"一句话描述画面","items":[{"name":"商品名","category":"分类","specs":[{"key":"规格","value":"550ml"}],"bbox_2d":[100,200,500,450],"confidence":0.95}]}`;

  const promptPrefix = modelId === 'qwen3.5-9b' ? '/no_think\n' : '';
  const rawRes = await LocalVision.analyzeImageWithVlm({
    imageBase64: imageDataUrl,
    modelId,
    prompt: promptPrefix + prompt,
    maxTokens: 2048,
  });

  const parsed = parseVlmJsonWithRescue(rawRes?.rawText || '');
  if (!parsed || !Array.isArray(parsed.items)) {
    throw new Error('离线大模型未能返回有效商品清单，请靠近重拍或切换在线 AI');
  }

  const seen = new Set();
  const items = [];
  for (const it of parsed.items) {
    const name = String(it?.name || '').trim();
    if (!name || VLM_DISTRACTOR_RE.test(name)) continue;
    const normKey = name.toLowerCase().replace(/\s+/g, '');
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    let box = { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
    const b = Array.isArray(it?.bbox_2d) ? it.bbox_2d.map(Number) : null;
    if (b && b.length === 4 && b.every((n) => Number.isFinite(n))) {
      const y1 = Math.max(0, Math.min(1000, b[0])) / 1000;
      const x1 = Math.max(0, Math.min(1000, b[1])) / 1000;
      const y2 = Math.max(0, Math.min(1000, b[2])) / 1000;
      const x2 = Math.max(0, Math.min(1000, b[3])) / 1000;
      const bw = x2 - x1;
      const bh = y2 - y1;
      if (bw > 0.015 && bh > 0.015) {
        box = { x: x1, y: y1, w: bw, h: bh };
      }
    }

    items.push({
      name,
      category: String(it?.category || '').trim(),
      specs: Array.isArray(it?.specs) ? it.specs : [],
      box,
      confidence: Number(it?.confidence) || 0.9,
    });
  }

  return {
    scene: String(parsed.scene || '').trim(),
    model: `离线 ${formatVlmLabel(modelId)}`,
    elapsedMs: Number(rawRes?.elapsedMs || 0),
    items,
  };
}

/**
 * 离线三合一接力（YOLO 高清找框 + PP-OCRv5 高清读字 + 端侧 VLM 单次 SoM 融合精修）：
 * 彻底绕开端侧视觉编码器 420×420 整图压糊小字与坐标漂移的瓶颈，同时把推理耗时压缩到单次短 JSON。
 */
export async function refineBatchWithLocalVlm(imageDataUrl, localItems = [], existingCategories = [], modelId = 'qwen3-vl-4b') {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('离线视觉大模型仅在安卓客户端可用');
  }
  const candidates = (localItems || []).slice(0, 30);
  if (candidates.length === 0) {
    return await analyzeBatchWithLocalVlm(imageDataUrl, existingCategories, modelId);
  }

  // 在图上标出 #1, #2... 编号绿框，作为 4B 的全局视觉锚点
  const annotatedUrl = await renderAnnotatedImage(imageDataUrl, candidates, 840, 0.85);

  const ocrLines = candidates.map((it) => {
    const ocr = String(it.ocrText || it.name || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 64);
    const bc = it.barcode ? ` 条码:${it.barcode}` : '';
    return `#${it.index} OCR:"${ocr || '无文字'}"${bc}`;
  }).join('\n');

  const catHint = existingCategories.length > 0
    ? `优先分类：[${existingCategories.slice(0, 30).join('、')}]，不匹配给2-4字常见零售分类。`
    : '分类给2-4字常见零售分类（如饮料、零食、日化、烟酒、粮油调味、方便速食）。';

  const prompt = `你是零售商品建档审核专家。图中已用绿框标出 #1 到 #${candidates.length}，下方是每个框高清识别出的包装文字：
${ocrLines}
${catHint}
任务：逐个审核 #1~#${candidates.length}：
1. 若不是实体商品（如电脑、显示器、键盘、鼠标、桌面、货架、手、价签、纯背景），或与前面编号完全同款重复，设 ok:false。
2. 若是商品，结合高清 OCR 文字和画面整理出规范中文商品名 name（品牌+品名+口味/规格，严禁脱离 OCR 乱编无关品牌）、分类 cat、规格 spec（如 500ml，无则留空）。
只返回严格 JSON，不要解释或 markdown，不要输出坐标：
{"items":[{"i":1,"ok":true,"name":"商品名","cat":"饮料","spec":"500ml"},{"i":2,"ok":false}]}`;

  const rawRes = await LocalVision.analyzeImageWithVlm({
    imageBase64: annotatedUrl,
    modelId,
    prompt,
    maxTokens: 1024,
  });

  const rawText = String(rawRes?.rawText || '');
  const parsed = parseVlmJsonWithRescue(rawText);
  const vlmList = Array.isArray(parsed?.items) ? parsed.items : [];
  const byIdx = new Map();
  for (const row of vlmList) {
    const idx = Number(row?.i ?? row?.index);
    if (Number.isFinite(idx) && idx > 0) byIdx.set(idx, row);
  }

  if (byIdx.size === 0) {
    return {
      model: `离线三合一 · ${formatVlmShortName(modelId)}（未生效）`,
      elapsedMs: Number(rawRes?.elapsedMs || 0),
      refinedCount: 0,
      vlmApplied: false,
      rawPreview: rawText.replace(/\s+/g, ' ').trim().slice(0, 80),
      items: [],
    };
  }

  const seenNames = new Set();
  const refined = [];
  for (const orig of candidates) {
    const row = byIdx.get(orig.index);
    if (row && row.ok === false) {
      continue;
    }
    const rawName = String(row?.name || orig.name || '').trim();
    if (!rawName || VLM_DISTRACTOR_RE.test(rawName)) {
      if (row) continue;
    }
    const normKey = rawName.toLowerCase().replace(/\s+/g, '');
    if (normKey && seenNames.has(normKey)) {
      continue;
    }
    if (normKey) seenNames.add(normKey);

    const rawCat = String(row?.cat || row?.category || orig.category || '').trim();
    const specVal = String(row?.spec || '').trim();
    const specs = specVal
      ? [{ key: '规格', value: specVal }]
      : (Array.isArray(orig.specs) ? orig.specs : []);
    const origCands = Array.isArray(orig.candidates) ? orig.candidates : [];
    const mergedCands = rawName
      ? [rawName, ...origCands.filter((c) => c && c !== rawName)].slice(0, 6)
      : origCands;

    refined.push({
      ...orig,
      name: rawName || orig.name || '',
      candidates: mergedCands,
      rawCategory: rawCat,
      specs,
    });
  }

  return {
    model: `离线三合一 · ${formatVlmShortName(modelId)}`,
    elapsedMs: Number(rawRes?.elapsedMs || 0),
    refinedCount: byIdx.size,
    vlmApplied: true,
    rawPreview: '',
    items: refined,
  };
}

