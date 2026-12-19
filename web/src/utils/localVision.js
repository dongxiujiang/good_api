import { Capacitor, registerPlugin } from '@capacitor/core';
import { searchSimilarProduct } from './visualIndex.js';
import { recordDebugEvent } from './debugRecorder.js';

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
    name: '茶饮',
    aliases: ['茶叶', '茗茶', '花茶'],
    keywords: [
      '单丛茶', '凤凰单丛', '乌龙茶', '铁观音', '普洱茶', '普洱', '龙井', '碧螺春', '毛峰',
      '大红袍', '白茶', '岩茶', '茶叶', '花茶', '菊花茶', '茉莉花茶', '嘉木东来', '八马茶业', '小罐茶',
    ],
    visualLabels: ['tea'],
  },
  {
    name: '冲调饮品',
    aliases: ['冲饮', '咖啡冲调', '养生膏', '滋补冲饮'],
    keywords: [
      '秋梨膏', '枇杷膏', '枇杷秋梨膏', '恩济堂', '蜂蜜', '浓缩咖啡', '浓缩液', '咖啡液',
      '挂耳咖啡', '速溶咖啡', '冻干咖啡', '瑞幸咖啡', '豆浆粉', '麦片', '燕麦片', '藕粉', '芝麻糊', '阿胶膏',
    ],
    visualLabels: ['coffee'],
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

let cachedCropSrc = '';
let cachedCropImgPromise = null;

function loadImageCached(src) {
  if (cachedCropSrc === src && cachedCropImgPromise) {
    return cachedCropImgPromise;
  }
  cachedCropSrc = src;
  cachedCropImgPromise = new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (cachedCropSrc === src) {
        cachedCropSrc = '';
        cachedCropImgPromise = null;
      }
      reject(new Error('Image decode failed'));
    };
    img.src = src;
  });
  return cachedCropImgPromise;
}

export function cropImageByBox(imageDataUrl, box, padRatio = 0.14, canvasSize = 600, enhance = true) {
  if (!imageDataUrl || !box) return Promise.resolve('');
  return loadImageCached(imageDataUrl).then((img) => {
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

        return canvas.toDataURL('image/jpeg', 0.9);
      } catch {
        return '';
      }
  }).catch(() => '');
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
    labels: [],
    embedding: Array.isArray(raw?.embedding) ? raw.embedding : [],
    rawLineCount: lines.length,
    engine: raw?.engine || 'ppocrv5+pp-shituv2',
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
  { storeCategories = [], storeGoodsList = [], storeId = '', maxItems = 45, confThreshold = 0.25 } = {}
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('端侧多商品识图仅在安卓客户端可用');
  }
  const t0 = Date.now();
  const base64 = await blobOrUrlToBase64(blobOrUrl, 2400);
  const raw = await LocalVision.detectAndRecognizeAll({
    base64,
    maxItems,
    confThreshold,
  });
  recordDebugEvent('vision.detect', `本地检测完成：${Array.isArray(raw?.items) ? raw.items.length : 0} 件`, {
    durationMs: Date.now() - t0,
    imageWidth: raw?.imageWidth,
    imageHeight: raw?.imageHeight,
    detectorMode: raw?.detectorMode,
    engine: raw?.engine,
    fallbackWholeImage: raw?.fallbackWholeImage,
    items: (Array.isArray(raw?.items) ? raw.items : []).slice(0, 12).map((x, i) => ({
      i: i + 1,
      conf: x?.confidence,
      box: x?.box,
      ocr: String(x?.fullText || '').slice(0, 60),
      embDim: Array.isArray(x?.embedding) ? x.embedding.length : 0,
    })),
  });

  const rawItems = Array.isArray(raw?.items) ? raw.items : [];
  const seenNamesInPhoto = new Map();
  const items = [];
  for (let idx = 0; idx < rawItems.length; idx++) {
    const it = rawItems[idx];
    const lines = Array.isArray(it?.lines) ? it.lines : [];
    const fullText = String(it?.fullText || '');
    const barcodes = Array.isArray(it?.barcodes) ? it.barcodes : [];
    const labels = Array.isArray(it?.labels) ? it.labels : [];
    const embedding = Array.isArray(it?.embedding) ? it.embedding : [];

    let { name, candidates } = buildNameAndCandidates(lines, labels, it?.imageHeight);
    const attrs = extractAttrs(fullText);
    const barcode = barcodes.find((b) => /^\d{8,14}$/.test(b)) || barcodes[0] || '';
    let { category, suggestedCategory, source } = classifyGoods({
      fullText,
      lines,
      labels,
      storeCategories,
      storeGoodsList,
    });

    // PP-ShiTuV2 本地商品视觉指纹秒级检索（5ms 内命中店铺已建档商品）
    let visualMatch = null;
    if (embedding.length >= 64) {
      visualMatch = await searchSimilarProduct(storeId, embedding, 0.78);
      if (visualMatch && visualMatch.name) {
        name = visualMatch.name;
        candidates = [visualMatch.name, ...candidates.filter((c) => c !== visualMatch.name)].slice(0, 6);
        if (visualMatch.category && storeCategories.includes(visualMatch.category)) {
          category = visualMatch.category;
          suggestedCategory = '';
          source = 'visual-index';
        }
      }
    }

    let duplicate = findPossibleDuplicate(name, barcode, storeGoodsList);
    if (!duplicate && visualMatch && visualMatch.name) {
      duplicate = {
        reason: `指纹命中 ${Math.round(visualMatch.score * 100)}%`,
        goods: { name: visualMatch.name, price: visualMatch.price },
      };
    }
    const normName = cleanTextToken(name).toLowerCase().replace(/\s+/g, '');
    const itemIndex = it?.index || idx + 1;
    if (!duplicate && normName && normName.length >= 2) {
      if (seenNamesInPhoto.has(normName)) {
        duplicate = { reason: '同图重复', goods: { name: `#${seenNamesInPhoto.get(normName)}` } };
      } else {
        seenNamesInPhoto.set(normName, itemIndex);
      }
    }

    items.push({
      index: itemIndex,
      confidence: Number(it?.confidence || 0),
      box: it?.box || { x: 0, y: 0, w: 1, h: 1 },
      cropBase64: it?.cropBase64 || '',
      embedding,
      visualMatch,
      name,
      candidates,
      category,
      suggestedCategory,
      categorySource: source,
      barcode,
      attrs,
      price: visualMatch?.price ? String(visualMatch.price) : '',
      purchasePrice: '',
      selected: !duplicate && Boolean(name),
      duplicate,
      rawLineCount: lines.length,
      ocrText: fullText.replace(/\s+/g, ' ').trim().slice(0, 140),
    });
  }

  return {
    imageDataUrl: base64,
    imageWidth: raw?.imageWidth || 0,
    imageHeight: raw?.imageHeight || 0,
    engine: raw?.engine || 'yoloe26s-pf+pp-shituv2+ppocrv5',
    detectorMode: raw?.detectorMode || 'yoloe26s-pf-sahi',
    fallbackWholeImage: Boolean(raw?.fallbackWholeImage),
    items,
  };
}

/**
 * 提取单张商品图的 PP-ShiTuV2 512 维视觉指纹向量
 */
export async function extractProductEmbedding(base64) {
  if (!Capacitor.isNativePlatform() || !base64) return null;
  try {
    const res = await LocalVision.extractEmbedding({ base64 });
    return Array.isArray(res?.embedding) && res.embedding.length >= 64 ? res.embedding : null;
  } catch {
    return null;
  }
}

/**
 * 单件商品高清裁剪图一次提取：PP-OCRv5 包装文字 + 条码 + PP-ShiTuV2 512 维视觉指纹（约 100-150ms/件）
 */
export async function analyzeCropWithLocalOcrAndEmbedding(base64) {
  if (!Capacitor.isNativePlatform() || !base64) {
    return { fullText: '', lines: [], barcodes: [], embedding: [] };
  }
  try {
    const res = await LocalVision.analyzeImage({ base64 });
    return {
      fullText: String(res?.fullText || ''),
      lines: Array.isArray(res?.lines) ? res.lines : [],
      barcodes: Array.isArray(res?.barcodes) ? res.barcodes : [],
      embedding: Array.isArray(res?.embedding) && res.embedding.length >= 64 ? res.embedding : [],
    };
  } catch {
    const emb = await extractProductEmbedding(base64);
    return { fullText: '', lines: [], barcodes: [], embedding: emb || [] };
  }
}

// =========================
// 离线视觉大模型（MNN-LLM: MiniCPM-V-4.7-1B / Qwen3.5-4B / 9B）与默认模式偏好
// =========================
const VISION_PREFS_KEY = 'dongxiu_vision_prefs_v1';
const VLM_MODEL_IDS = ['minicpm-v-4.7-1b', 'qwen3.5-4b', 'qwen3.5-9b'];

export function formatVlmShortName(modelId) {
  if (modelId === 'minicpm-v-4.7-1b') return 'MiniCPM-1B';
  if (modelId === 'qwen3.5-4b') return 'Qwen3.5-4B';
  if (modelId === 'qwen3.5-9b') return 'Qwen3.5-9B';
  return '大模型';
}

export function formatVlmLabel(modelId) {
  if (modelId === 'minicpm-v-4.7-1b') return 'MiniCPM-V-4.7-1B';
  if (modelId === 'qwen3.5-4b') return 'Qwen3.5-4B';
  if (modelId === 'qwen3.5-9b') return 'Qwen3.5-9B';
  return '离线大模型';
}

export function getVisionPrefs() {
  const fallback = { defaultMode: 'online', preferredVlmModel: 'qwen3.5-4b' };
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
          id: 'minicpm-v-4.7-1b',
          name: 'MiniCPM-V-4.7-1B（超轻量快）',
          subtitle: '约 1.5 GB · 超轻量极速单品兜底，支持 4×/16× 视觉压缩，8GB 内存流畅运行',
          recommendTag: '超轻量快',
          approxBytes: 1560 * 1024 * 1024,
          downloaded: false,
          diskBytes: 0,
        },
        {
          id: 'qwen3.5-4b',
          name: 'Qwen3.5-4B（均衡推荐）',
          subtitle: '约 2.85 GB · 新一代 4B 多模态，单品包装文字与品牌识别精度高、速度快',
          recommendTag: '推荐',
          approxBytes: 2920 * 1024 * 1024,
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

export function parseVlmJsonWithRescue(rawText) {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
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
  // 单品截断 JSON 抢救（如 {"ok":true,"name":"玉溪软","cat":"烟）
  const singleNameMatch = body.match(/"name"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const singleOkFalse = /"ok"\s*:\s*false\b/i.test(body);
  if (!body.includes('"items"') && (singleNameMatch || singleOkFalse)) {
    const catMatch = body.match(/"(?:cat|category)"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const specMatch = body.match(/"spec"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    return {
      ok: !singleOkFalse,
      name: singleNameMatch ? singleNameMatch[1].replace(/\\"/g, '"') : '',
      cat: catMatch ? catMatch[1].replace(/\\"/g, '"') : '',
      spec: specMatch ? specMatch[1].replace(/\\"/g, '"') : '',
    };
  }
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

const VLM_DISTRACTOR_RE = /^(笔记本电脑|笔记本|台式电脑|电脑|显示器|电脑屏幕|屏幕|键盘|键盘按键|按键|键帽|鼠标|插线板|排插|电源适配器|充电线|数据线|桌子|椅子|办公桌|书桌|货架|人体|手臂|手指)$/;

/**
 * 将 Qwen-VL 返回的 bbox_2d（支持 0~1000 归一化 [xmin,ymin,xmax,ymax]、0~1 归一化数组、或 {x,y,w,h}）
 * 统一规范为 { x, y, w, h }（0~1），并剔除无效/过小退化框。
 */
export function normalizeVlmBbox(rawBox) {
  if (!rawBox) return null;
  let x1;
  let y1;
  let x2;
  let y2;
  if (Array.isArray(rawBox) && rawBox.length >= 4) {
    const nums = rawBox.slice(0, 4).map((v) => Number(v));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const maxVal = Math.max(...nums.map((n) => Math.abs(n)));
    const scale = maxVal > 1.5 ? 1000 : 1;
    x1 = nums[0] / scale;
    y1 = nums[1] / scale;
    x2 = nums[2] / scale;
    y2 = nums[3] / scale;
  } else if (typeof rawBox === 'object') {
    const x = Number(rawBox.x);
    const y = Number(rawBox.y);
    const w = Number(rawBox.w);
    const h = Number(rawBox.h);
    if (![x, y, w, h].every(Number.isFinite)) return null;
    const maxVal = Math.max(Math.abs(x), Math.abs(y), Math.abs(w), Math.abs(h));
    const scale = maxVal > 1.5 ? 1000 : 1;
    x1 = x / scale;
    y1 = y / scale;
    x2 = (x + w) / scale;
    y2 = (y + h) / scale;
  } else {
    return null;
  }
  if (x2 < x1) [x1, x2] = [x2, x1];
  if (y2 < y1) [y1, y2] = [y2, y1];
  x1 = Math.max(0, Math.min(0.98, x1));
  y1 = Math.max(0, Math.min(0.98, y1));
  x2 = Math.max(x1, Math.min(1, x2));
  y2 = Math.max(y1, Math.min(1, y2));
  const w = x2 - x1;
  const h = y2 - y1;
  if (w < 0.025 || h < 0.025) return null;
  return { x: x1, y: y1, w, h };
}

const VLM_LAZY_CATEGORY_RE = /^(其他|其它|未分类|杂项|默认|商品|零售商品|日用品)$/;

const BRAND_ALIAS_RULES = [
  [/\bluckin\s*coffee\b/gi, '瑞幸咖啡'],
  [/\bstarbucks\b/gi, '星巴克'],
  [/\bcoca[\s-]*cola\b/gi, '可口可乐'],
  [/\bpepsi\b/gi, '百事可乐'],
  [/\bred\s*bull\b/gi, '红牛'],
  [/\bnestl[eé]\b/gi, '雀巢'],
  [/\boreo\b/gi, '奥利奥'],
  [/\bsprite\b/gi, '雪碧'],
  [/\bfanta\b/gi, '芬达'],
];

/**
 * 将离线 VLM 整图定位产出的单件商品，与原图高分辨率 PP-OCRv5 文字做快速融合校对：
 * 1. 英文品牌规范化（如 luckin coffee -> 瑞幸咖啡）
 * 2. 反规格幻觉：用 OCR 真实印刷净含量（如 净含量56克 -> 56克）替换 VLM 乱编的 10g/100ml；OCR 有文字但未见 VLM 猜测数字时清空猜测规格
 * 3. 补全关键修饰词（如 益达 口香糖 + OCR 无糖口香糖 -> 益达无糖口香糖）与高置信度 OCR 品牌纠偏（如 木东方 -> 嘉木东来）
 * 4. 消除偷懒分类「其他」，按商品名 + OCR 关键词匹配准确品类（如 茶饮、冲调饮品、零食）
 */
export function fuseVlmItemWithOcr(item = {}, ocrFullText = '', ocrLines = [], existingCategories = []) {
  let name = String(item.name || '').trim();
  for (const [re, zh] of BRAND_ALIAS_RULES) {
    if (re.test(name)) {
      name = name.replace(re, zh).replace(/\s+/g, ' ').trim();
    }
  }
  if (/^瑞幸咖啡\s+浓缩液$/.test(name)) {
    name = '瑞幸咖啡浓缩咖啡液';
  }

  const rawOcr = String(ocrFullText || '')
    .replace(/单从茶/g, '单丛茶')
    .replace(/口香馆/g, '口香糖')
    .replace(/不格器/g, '木糖醇')
    .replace(/生[廊娜]风味/g, '生椰风味')
    .trim();
  const flatOcr = rawOcr.replace(/\s+/g, '');

  // 1. 从高分辨率 OCR 提取真实净含量/规格
  let ocrSpec = '';
  const netMatch = rawOcr.match(/(?:净含量|含量|规格|净重)[：:\s]*(\d+(?:\.\d+)?\s*(?:克|千克|公斤|毫升|升|ml|ML|g|G|kg|KG|L|粒|片|袋|包|瓶|罐|盒|支))/i);
  if (netMatch) {
    ocrSpec = netMatch[1].replace(/\s+/g, '');
  } else {
    const unitMatch = rawOcr.match(/\b(\d+(?:\.\d+)?\s*(?:克|毫升|ml|ML|kg|KG|g|G))\b/i);
    if (unitMatch) {
      ocrSpec = unitMatch[1].replace(/\s+/g, '');
    }
  }

  const rawSpecs = Array.isArray(item.attrs) ? item.attrs : (Array.isArray(item.specs) ? item.specs : []);
  const specItems = rawSpecs
    .filter((s) => s && (s.key || s.value))
    .map((s) => ({ key: String(s.key || '规格').trim(), value: String(s.value || '').trim() }));

  const vlmSpecVal = specItems.map((s) => s.value).filter(Boolean).join(' ');
  let finalSpecs = specItems;
  if (ocrSpec) {
    finalSpecs = [{ key: '规格', value: ocrSpec }];
  } else if (vlmSpecVal && flatOcr.length >= 4) {
    // 若 OCR 读出了清晰包装字，但 VLM 填的数字规格（如 10g/100ml）在 OCR 中完全不存在，说明大概率是整图模糊猜测，剔除防误导
    const numsInVlm = vlmSpecVal.match(/\d+(?:\.\d+)?/g) || [];
    const hasUnverifiedNum = numsInVlm.length > 0 && numsInVlm.every((n) => !flatOcr.includes(n));
    if (hasUnverifiedNum) {
      finalSpecs = [];
    }
  }

  // 2. 缺失修饰词与缺品牌补全
  if (name.includes('口香糖') && !name.includes('无糖') && flatOcr.includes('无糖口香糖')) {
    name = name.replace(/\s*口香糖/, '无糖口香糖');
  }
  if (name === '瑞幸咖啡' && flatOcr.includes('浓缩') && (flatOcr.includes('啡液') || flatOcr.includes('咖啡液'))) {
    name = '瑞幸咖啡浓缩咖啡液';
  }
  if (/^(?:浓缩)?咖啡液$/.test(name) && /luckin|瑞幸/i.test(rawOcr)) {
    name = `瑞幸咖啡 ${name}`;
  }

  // 3. 高置信度 OCR 品牌纠偏、幻觉名救援与图文冲突检测
  const ocrCandidates = [];
  const cleanLines = (Array.isArray(ocrLines) ? ocrLines : [])
    .map((l) => ({
      text: String(typeof l === 'string' ? l : (l?.text || ''))
        .replace(/单从茶/g, '单丛茶')
        .replace(/口香馆/g, '口香糖')
        .replace(/不格器/g, '木糖醇')
        .replace(/生[廊娜]风味/g, '生椰风味')
        .trim(),
      conf: Number(typeof l === 'object' ? (l?.confidence ?? 0.9) : 0.9),
    }))
    .filter((l) => l.text.length >= 2 && l.text.length <= 14 && !NOISE_PATTERNS.some((p) => p.test(l.text)));

  const ocrZhChars = (flatOcr.match(/[\u4e00-\u9fa5]/g) || []).length;
  const compactName = name.replace(/\s+/g, '');
  const nameZhChars = compactName.match(/[\u4e00-\u9fa5]/g) || [];
  let ocrOverlapCount = 0;
  for (const ch of nameZhChars) {
    if (flatOcr.includes(ch)) ocrOverlapCount++;
  }

  // 3a. 跨模态冲突检测与 OCR 救援：
  // - 情形1：VLM 输出短幻觉名（<=4字，如「茶里」）且整词不在 OCR 中
  // - 情形2：VLM 输出商品名（>4字，如「蒙牛酸酸乳」）与高清 OCR 零字重合，且 OCR 含明确零售品名词
  let rescuedByOcr = false;
  let ocrContradiction = false;
  const isShortHallucination = compactName.length <= 4 && !flatOcr.includes(compactName);
  const isLongContradiction = compactName.length > 4 && ocrOverlapCount === 0 && !flatOcr.includes(compactName);
  if (ocrZhChars >= 4 && (isShortHallucination || isLongContradiction)) {
    const productTerms = [];
    for (const rule of CATEGORY_KEYWORDS) {
      for (const kw of rule.keywords) {
        if (kw.length >= 2 && flatOcr.includes(kw) && !productTerms.includes(kw)) {
          productTerms.push(kw);
        }
      }
    }
    if (isShortHallucination || productTerms.length > 0) {
      ocrContradiction = isLongContradiction || productTerms.length > 0;
      const zhLines = cleanLines
        .filter((l) => l.conf >= 0.85 && /^[\u4e00-\u9fa5]{3,8}$/.test(l.text) && !/^(净含量|花香浓郁|醇爽回甘|原叶|新升级)$/.test(l.text))
        .map((l) => l.text);
      const mergedTerms = [];
      const sourceOrder = isShortHallucination ? [...zhLines, ...productTerms] : [...productTerms, ...zhLines];
      for (const t of sourceOrder) {
        const cleanTerm = t.replace(/含木糖醇$/, '').trim();
        if (!cleanTerm) continue;
        if (!mergedTerms.some((m) => m.includes(cleanTerm) || cleanTerm.includes(m))) {
          mergedTerms.push(cleanTerm);
        }
        if (mergedTerms.length >= 2) break;
      }
      if (mergedTerms.length > 0) {
        name = mergedTerms.join(' ');
        if (name === '口香糖' && flatOcr.includes('无糖口香糖')) {
          name = '无糖口香糖';
        }
        rescuedByOcr = true;
      }
    }
  }

  // 3b. 无空格/有空格的品牌前缀 OCR 纠偏（如「木东方 凤凰单丛茶」->「嘉木东来 凤凰单丛茶」，「马谛诗枇杷秋梨膏」->「恩济堂 枇杷秋梨膏」）
  if (!rescuedByOcr && flatOcr.length >= 4) {
    let prefix = '';
    let suffix = '';
    const spaceParts = name.split(/\s+/);
    const isExactBrandlessCore = /^(枇杷秋梨膏|秋梨膏|凤凰单丛茶|单丛茶|浓缩咖啡液|咖啡液|无糖口香糖|口香糖)$/.test(name);
    if (spaceParts.length >= 2) {
      prefix = spaceParts[0];
      suffix = spaceParts.slice(1).join(' ');
    } else if (!isExactBrandlessCore) {
      // 尝试按已知品名核心词切分无空格前缀（如 马谛诗 + 枇杷秋梨膏）
      const coreMatch = name.match(/^([\u4e00-\u9fa5]{2,4})(枇杷秋梨膏|秋梨膏|凤凰单丛茶|单丛茶|无糖口香糖|口香糖|浓缩咖啡液|咖啡液)$/);
      if (coreMatch) {
        prefix = coreMatch[1];
        suffix = coreMatch[2];
      }
    }
    if (prefix && /^[\u4e00-\u9fa5]{2,4}$/.test(prefix) && !flatOcr.includes(prefix)) {
      let bestBrand = '';
      // 优先匹配与 VLM 前缀至少 2 字重合的高置信度 OCR 行（如 木东方 <-> 嘉木东来）
      let bestScore = 0;
      for (const line of cleanLines) {
        if (line.conf < 0.85) continue;
        const t = line.text.replace(/\s+/g, '');
        if (!/^[\u4e00-\u9fa5]{2,4}$/.test(t) || suffix.includes(t)) continue;
        let overlap = 0;
        for (const ch of prefix) {
          if (t.includes(ch)) overlap++;
        }
        if (overlap >= 2 && overlap > bestScore) {
          bestScore = overlap;
          bestBrand = t;
        }
      }
      // 其次：若前缀完全未在 OCR 出现且无字面重叠（如 马谛诗 vs 恩济堂），取高置信度非品类词的 2-4 字中文品牌行
      if (!bestBrand) {
        const genericNonBrandRe = /^(乌龙茶|绿茶|红茶|白茶|黑茶|花茶|茶饮|饮料|零食|饮品|咖啡|原味|无糖|净含量|新升级|浓缩|中国|北京|原叶|特级|精选|配料|成分)$/;
        for (const line of cleanLines) {
          if (line.conf < 0.88) continue;
          const t = line.text.replace(/\s+/g, '');
          if (!/^[\u4e00-\u9fa5]{2,4}$/.test(t) || suffix.includes(t) || genericNonBrandRe.test(t)) continue;
          bestBrand = t;
          break;
        }
      }
      if (bestBrand) {
        name = `${bestBrand} ${suffix}`;
      }
    } else if (!prefix && /^(枇杷秋梨膏|秋梨膏|凤凰单丛茶|单丛茶|浓缩咖啡液|咖啡液|无糖口香糖|口香糖)$/.test(name)) {
      // 3c. VLM 诚实输出无品牌通用名（如「枇杷秋梨膏」）时，若高清 OCR 读出明确中文品牌（如「恩济堂」），自动补全品牌前缀
      const genericNonBrandRe = /^(乌龙茶|绿茶|红茶|白茶|黑茶|花茶|茶饮|饮料|零食|饮品|咖啡|原味|无糖|净含量|新升级|浓缩|中国|北京|原叶|特级|精选|配料|成分|元告|示与|花香浓郁|醇爽回甘)$/;
      for (const line of cleanLines) {
        if (line.conf < 0.88) continue;
        const t = line.text.replace(/\s+/g, '');
        if (!/^[\u4e00-\u9fa5]{2,4}$/.test(t) || name.includes(t) || genericNonBrandRe.test(t)) continue;
        // 优先匹配常见品牌字尾（堂/记/坊/轩/阁/园/茶/达/幸/牛/利/康/旺）或 >=3 字高置信品牌词
        if (t.length >= 3 || /[堂记坊轩阁园达幸]/.test(t)) {
          name = `${t} ${name}`;
          break;
        }
      }
    }
  }

  for (const line of cleanLines) {
    if (line.text !== name && !ocrCandidates.includes(line.text)) {
      ocrCandidates.push(line.text);
    }
    if (ocrCandidates.length >= 4) break;
  }

  // 4. 消除偷懒分类「其他」，并在品名被 OCR 救援时同步修正分类
  let category = String(item.category || item.cat || '').trim();
  if (!category || VLM_LAZY_CATEGORY_RE.test(category) || rescuedByOcr) {
    const combinedText = `${name} ${rawOcr}`.toLowerCase();
    for (const rule of CATEGORY_KEYWORDS) {
      if (rule.keywords.some((kw) => combinedText.includes(kw.toLowerCase()))) {
        const matchedExisting = (existingCategories || []).find(
          (c) => c === rule.name || (rule.aliases || []).includes(c)
        );
        category = matchedExisting || rule.name;
        break;
      }
    }
  }

  const candidates = [name, ...ocrCandidates].filter(Boolean).slice(0, 6);
  return {
    name,
    category,
    attrs: finalSpecs,
    candidates,
    ocrSpec,
    ocrContradiction,
    rescuedByOcr,
  };
}

/**
 * 从整图定位结果中筛选「最值得做单品特写复核」的疑难小图（最多 maxRecheck 件，避免拖慢整图）：
 * 1. VLM 名称与高清 OCR 发生跨模态冲突（如 蒙牛酸酸乳 vs 无糖口香糖）
 * 2. 多个不重叠小框（w<0.16 且 h<0.34）被整图模型猜成完全相同的名字（典型小瓶误判）
 * 3. 极小框（w<0.15）且 OCR 几乎没读出中文（<3 字）
 */
export function selectSuspectItemsForVlmRecheck(mappedItems = [], maxRecheck = 2) {
  if (!Array.isArray(mappedItems) || mappedItems.length === 0) return [];
  const rawNameCounts = new Map();
  for (const it of mappedItems) {
    const k = String(it?.rawVlmName || it?.name || '').trim().toLowerCase().replace(/\s+/g, '');
    if (k) rawNameCounts.set(k, (rawNameCounts.get(k) || 0) + 1);
  }
  const scored = [];
  for (let i = 0; i < mappedItems.length; i++) {
    const it = mappedItems[i];
    const box = it?.box || {};
    const isSmall = Number(box.w || 1) < 0.16 && Number(box.h || 1) < 0.34;
    const rawKey = String(it?.rawVlmName || it?.name || '').trim().toLowerCase().replace(/\s+/g, '');
    const isDupSmall = isSmall && rawKey && (rawNameCounts.get(rawKey) || 0) >= 2;
    const ocrZhLen = (String(it?.ocrText || '').match(/[\u4e00-\u9fa5]/g) || []).length;
    const isWeakSmall = Number(box.w || 1) < 0.15 && ocrZhLen < 3;

    let priority = 0;
    const reasons = [];
    if (it?.ocrContradiction) {
      priority += 4;
      reasons.push('ocr-contradiction');
    }
    if (isDupSmall) {
      priority += 3;
      reasons.push('dup-small-box');
    }
    if (isWeakSmall) {
      priority += 1;
      reasons.push('weak-ocr-small');
    }
    if (priority > 0) {
      // 同为小框复核时，优先复核 OCR 信息更丰富的那一件（例如先确认 #3 益达，再把 #3 作为参考传给弱 OCR 的 #4）
      scored.push({ index: i, priority, ocrZhLen, reasons });
    }
  }
  scored.sort((a, b) => {
    const aHasDup = a.reasons.includes('dup-small-box');
    const bHasDup = b.reasons.includes('dup-small-box');
    if (aHasDup && bHasDup && a.ocrZhLen !== b.ocrZhLen) {
      return b.ocrZhLen - a.ocrZhLen;
    }
    return b.priority - a.priority || b.ocrZhLen - a.ocrZhLen || a.index - b.index;
  });
  return scored.slice(0, maxRecheck);
}

/**
 * 检测离线整图 VLM 是否在密集货架（如便利店冷柜）发生「微小坐标等差步进塌缩」：
 * 例如在冷柜边框上连续生成 7 个 2.9%×3.5% 的相同「瓶装饮料」假框。
 * 命中时拒绝该退化结果，让上层自动切换专为密集货架设计的 SKU-110K 检测器。
 */
export function isDegenerateVlmBoxes(items = []) {
  if (!Array.isArray(items) || items.length < 4) return false;
  let tinyCount = 0;
  for (const it of items) {
    const b = it?.box || {};
    const w = Number(b.w || 0);
    const h = Number(b.h || 0);
    if (w < 0.045 || h < 0.05 || w * h < 0.0025) {
      tinyCount++;
    }
  }
  if (tinyCount / items.length >= 0.7) return true;

  const first = items[0];
  const firstBox = first?.box || {};
  let cloneCount = 0;
  for (const it of items) {
    const b = it?.box || {};
    if (
      String(it?.name || '') === String(first?.name || '') &&
      Math.abs(Number(b.w || 0) - Number(firstBox.w || 0)) < 0.006 &&
      Math.abs(Number(b.h || 0) - Number(firstBox.h || 0)) < 0.006 &&
      Math.abs(Number(b.y || 0) - Number(firstBox.y || 0)) < 0.008
    ) {
      cloneCount++;
    }
  }
  return cloneCount >= 4 && cloneCount / items.length >= 0.7;
}

/**
 * 过滤掉低质量乱码 OCR（如「金i送V」），防止把噪点喂给 VLM 诱发幻觉（如把「送」猜成「达咩」）。
 */
export function sanitizeOcrForPrompt(ocrText = '') {
  const raw = String(ocrText || '').replace(/[\r\n]+/g, ' ').trim();
  if (!raw) return '';
  const zhChars = (raw.match(/[\u4e00-\u9fa5]/g) || []).length;
  const enWords = (raw.match(/[A-Za-z]{3,}/g) || []).length;
  // 少于 2 个有效中文且无 3 字母以上英文词，基本是反光/倾斜噪点，宁可传空不误导 VLM
  if (zhChars < 2 && enWords === 0) return '';
  // 若中文仅 2 字但夹杂大量单字母碎片（如 金i送V），同样视为噪点丢弃
  if (zhChars <= 2 && raw.length <= 6 && /[A-Za-z]/.test(raw)) return '';
  return raw.slice(0, 96);
}

/**
 * 规范化单品基础品名（用于同品牌不同颜色/口味包装自动合并为同一单品）：
 * 去掉末尾颜色/口味括号后缀（如「(绿瓶)」「（蓝莓味）」）并压缩空白。
 */
export function normalizeCanonicalSkuName(name = '') {
  return String(name || '')
    .trim()
    .replace(/[（(][^（）()]{1,10}(?:瓶|袋|盒|罐|装|味|款|色|版)[）)]$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/**
 * 同品牌不同颜色/口味/新旧包装合并为同一单品，同时完整保留全部包装的 1:1 样本图与 512 维 PP-ShiTuV2 视觉特征：
 * - 同图同名（或规范基础名相同）商品：主项保留 selected=true，吸收其余项的 cropBase64 到 sampleBase64List、
 *   吸收其余项的 512 维 embedding 到 mergedEmbeddings；从项标为「同单品不同包装已合并（保留特征）」并取消勾选。
 * - 店内已有同品名/指纹命中商品：标为 duplicate，保留其新包装 embedding 供一键追加特征。
 */
export function mergeSameSkuVariants(mappedItems = [], storeGoodsList = []) {
  if (!Array.isArray(mappedItems) || mappedItems.length === 0) return [];
  const primaryByKey = new Map();

  // 先重置合并态，避免二次重算（如特写复核后）残留旧合并记录
  for (const it of mappedItems) {
    it.mergedVariantIndexes = [];
    it.mergedEmbeddings = [];
    if (Array.isArray(it.manualSampleBase64List)) {
      it.sampleBase64List = [...it.manualSampleBase64List];
    } else {
      it.sampleBase64List = Array.isArray(it.sampleBase64List) ? [...it.sampleBase64List] : [];
    }
  }

  for (const it of mappedItems) {
    const skuKey = normalizeCanonicalSkuName(it.name);
    let duplicate = null;
    if (skuKey.length >= 2) {
      const inStore = (storeGoodsList || []).find(
        (g) => normalizeCanonicalSkuName(g.name) === skuKey
      );
      if (inStore) {
        duplicate = { reason: '同品名', goods: inStore };
      } else if (it.visualMatch && it.visualMatch.name) {
        duplicate = {
          reason: `指纹命中 ${Math.round(it.visualMatch.score * 100)}%`,
          goods: {
            id: it.visualMatch.id || '',
            name: it.visualMatch.name,
            price: it.visualMatch.price,
            category: it.visualMatch.category || '',
          },
        };
      } else if (primaryByKey.has(skuKey)) {
        const primary = primaryByKey.get(skuKey);
        if (it.cropBase64 && !primary.sampleBase64List.includes(it.cropBase64) && primary.sampleBase64List.length < 4) {
          primary.sampleBase64List.push(it.cropBase64);
        }
        if (Array.isArray(it.embedding) && it.embedding.length >= 64) {
          primary.mergedEmbeddings.push(it.embedding);
        }
        primary.mergedVariantIndexes.push(it.index);
        duplicate = {
          reason: '同单品不同包装已合并（保留特征）',
          goods: { name: `#${primary.index}` },
          mergedIntoIndex: primary.index,
        };
      } else {
        primaryByKey.set(skuKey, it);
      }
    }
    it.duplicate = duplicate;
    it.selected = !duplicate && Boolean(it.name);
  }
  return mappedItems;
}

/**
 * 离线多模态大模型「整图一步定位 + 识名 + 分类」：
 * 直接发挥 Qwen3.5-9B / Qwen3-VL 原生视觉定位能力（bbox_2d 0~1000），
 * 1 次推理同时完成全部商品定位与命名，彻底解决 SKU-110K 对近景/桌面大件商品漏检及误框键盘按键问题。
 */
export async function analyzeWholeImageWithLocalVlm(
  imageDataUrl,
  existingCategories = [],
  modelId = 'qwen3.5-4b'
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('离线视觉大模型仅在安卓客户端可用');
  }
  const cleanCats = (existingCategories || [])
    .map((c) => String(c || '').trim())
    .filter((c) => c && !VLM_LAZY_CATEGORY_RE.test(c))
    .slice(0, 28);
  const catHint = cleanCats.length > 0
    ? `分类优先用[${cleanCats.slice(0, 16).join('、')}]，或2-4字品类（茶饮/冲调饮品/饮料/零食/日化/烟酒）。`
    : '分类填2-4字品类（茶饮/冲调饮品/饮料/零食/日化/烟酒）。';

  const prompt = `找出照片中所有待售零售商品（忽略电脑、键盘、按键、鼠标、桌面、人手）。
每件商品输出中文商品名 name、分类 cat、0~1000 边界框 bbox_2d:[xmin,ymin,xmax,ymax]。${catHint}
规则：1. 严禁凭瓶身颜色瞎猜未见品牌，看不清品牌时只写通用商品类型（如无糖口香糖、瓶装饮料），不要编造品牌名；2. 同品牌不同颜色/口味包装统一用同一基础品名；3. 最多12件。只输出单行 JSON：
{"scene":"场景","items":[{"name":"商品名","cat":"分类","bbox_2d":[x1,y1,x2,y2]}]}`;

  const t0 = Date.now();
  // 576 / 512 为 Qwen3-VL / Qwen3.5 官方 32px 视觉网格的整数倍，消除非整数缩放模糊并保持快速推理
  const maxSide = modelId === 'qwen3.5-9b' ? 576 : 512;
  let rawRes;
  try {
    rawRes = await LocalVision.analyzeImageWithVlm({
      imageBase64: imageDataUrl,
      modelId,
      prompt,
      maxTokens: 380,
      maxSide,
    });
  } catch (err) {
    recordDebugEvent('vision.vlm.whole.error', `离线整图定位失败 (${modelId})`, {
      modelId,
      maxSide,
      durationMs: Date.now() - t0,
      error: err?.message || String(err),
    }, 'error');
    throw err;
  }

  const rawText = String(rawRes?.rawText || '');
  const elapsedMs = Number(rawRes?.elapsedMs || (Date.now() - t0));
  const parsed = parseVlmJsonWithRescue(rawText);
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];

  const normalizedItems = [];
  for (const it of rawItems) {
    if (!it || typeof it !== 'object') continue;
    const name = String(it.name || '').trim();
    if (!name || VLM_DISTRACTOR_RE.test(name)) continue;
    const box = normalizeVlmBbox(it.bbox_2d || it.bbox || it.box);
    if (!box) continue;
    // 按空间重叠度（IoU > 0.45）去重，绝不因模型重复命名误删位置完全不同的真实商品
    if (normalizedItems.some((kept) => computeBoxIoU(box, kept.box) > 0.45)) continue;

    const cat = String(it.cat || it.category || '').trim();
    const specStr = String(it.spec || '').trim();
    const specs = Array.isArray(it.specs)
      ? it.specs
      : (specStr ? [{ key: '规格', value: specStr }] : []);

    normalizedItems.push({
      name,
      category: cat,
      specs,
      box,
      confidence: Number(it.confidence) || 0.9,
    });
  }

  if (isDegenerateVlmBoxes(normalizedItems)) {
    recordDebugEvent('vision.vlm.whole.degenerate', `检测到密集货架整图坐标塌缩（${normalizedItems.length} 个微小假框），自动切换 SKU-110K 货架检测`, {
      modelId,
      maxSide,
      elapsedMs,
      itemCount: normalizedItems.length,
      scene: String(parsed?.scene || '').trim(),
      sampleBox: normalizedItems[0]?.box || null,
    }, 'warn');
    return {
      applied: false,
      degenerate: true,
      model: `离线整图定位 · ${formatVlmShortName(modelId)}`,
      scene: String(parsed?.scene || '').trim(),
      elapsedMs,
      rawPreview: rawText.replace(/\s+/g, ' ').trim().slice(0, 120),
      items: [],
    };
  }

  recordDebugEvent('vision.vlm.whole', `离线整图定位完成 (${modelId})：${normalizedItems.length} 件`, {
    modelId,
    maxSide,
    elapsedMs,
    parsedOk: Boolean(parsed),
    rawItemCount: rawItems.length,
    itemCount: normalizedItems.length,
    scene: String(parsed?.scene || '').trim(),
    items: normalizedItems.slice(0, 15).map((it, idx) => ({
      i: idx + 1,
      name: it.name,
      category: it.category,
      box: it.box,
    })),
    rawPreview: rawText.replace(/\s+/g, ' ').trim().slice(0, 260),
  }, normalizedItems.length > 0 ? 'info' : 'warn');

  return {
    applied: normalizedItems.length > 0,
    model: `离线整图定位 · ${formatVlmShortName(modelId)}`,
    scene: String(parsed?.scene || '').trim(),
    elapsedMs,
    rawPreview: rawText.replace(/\s+/g, ' ').trim().slice(0, 120),
    items: normalizedItems,
  };
}

/**
 * 单品高清离线 VLM 精修：
 * 每件商品独享 420×420 完整视觉分辨率 + 高清 PP-OCRv5 包装文字，输出极短单条 JSON（maxTokens=160），
 * 彻底解决整图压糊小字、JSON 截断与乱编品名问题。
 */
export async function identifySingleItemWithLocalVlm(
  cropBase64,
  ocrText = '',
  barcode = '',
  existingCategories = [],
  modelId = 'qwen3.5-4b',
  maxSide = 384,
  siblingHint = ''
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('离线视觉大模型仅在安卓客户端可用');
  }
  const cleanOcr = sanitizeOcrForPrompt(ocrText);
  const bcHint = barcode ? `，条码：${barcode}` : '';
  const sibLine = siblingHint
    ? `\n参考：同排相邻同尺寸商品已确认为「${siblingHint}」，若包装造型属同品牌同系列不同颜色/口味，请直接输出同一基础品名「${siblingHint}」（不要拆分成不同单品）。`
    : '';
  const catHint = existingCategories.length > 0
    ? `优先分类：[${existingCategories.slice(0, 24).join('、')}]，不匹配给2-4字零售分类。`
    : '分类给2-4字常见零售分类（如饮料、零食、日化、烟酒、粮油调味、方便速食）。';

  const prompt = `你是零售商品建档审核专家。这是裁剪出的单件商品特写，辅助 OCR 文字：「${cleanOcr || '无清晰文字'}」${bcHint}。${sibLine}
${catHint}
规则：
1. 若画面不是实体零售商品（如电脑、显示器、键盘、鼠标、桌面、饭碗、人手、空背景），返回 {"ok":false}。
2. 辅助 OCR 常有错别字、形近字或漏字，必须以图片中商品包装上的实际印刷文字与外观为准，严禁盲抄不通顺的 OCR 错字。
3. 严禁瞎猜或编造包装上不存在的品牌与生僻词；若确实看不清品牌，只写通用商品品类（如无糖口香糖、瓶装饮料），不要编造奇怪的 2 字词。
4. 同品牌不同颜色/口味包装统一视为同一单品，输出基础中文商品名 name（不加绿瓶/紫瓶等后缀）、分类 cat、规格 spec（如56克/500ml，看不清留空）。
只输出一行严格 JSON，不要解释：
{"ok":true,"name":"商品名","cat":"分类","spec":""}`;

  const t0 = Date.now();
  let rawRes;
  try {
    rawRes = await LocalVision.analyzeImageWithVlm({
      imageBase64: cropBase64,
      modelId,
      prompt,
      maxTokens: 110,
      maxSide,
    });
  } catch (err) {
    recordDebugEvent('vision.vlm.error', `离线 VLM 单品失败 (${modelId})`, {
      modelId,
      ocr: cleanOcr,
      durationMs: Date.now() - t0,
      error: err?.message || String(err),
    }, 'error');
    throw err;
  }
  const rawText = String(rawRes?.rawText || '');
  const parsed = parseVlmJsonWithRescue(rawText);
  recordDebugEvent('vision.vlm.item', `离线 VLM 单品完成 (${modelId})`, {
    modelId,
    ocr: cleanOcr,
    elapsedMs: Number(rawRes?.elapsedMs || (Date.now() - t0)),
    parsedOk: Boolean(parsed && typeof parsed === 'object'),
    itemOk: parsed ? parsed.ok !== false : null,
    name: parsed?.name || '',
    cat: parsed?.cat || parsed?.category || '',
    rawPreview: rawText.replace(/\s+/g, ' ').trim().slice(0, 240),
  }, parsed ? 'info' : 'warn');
  if (!parsed || typeof parsed !== 'object' || (typeof parsed.ok === 'undefined' && !parsed.name)) {
    return {
      applied: false,
      ok: true,
      name: '',
      cat: '',
      spec: '',
      elapsedMs: Number(rawRes?.elapsedMs || 0),
      rawPreview: rawText.replace(/\s+/g, ' ').trim().slice(0, 60),
    };
  }
  return {
    applied: true,
    ok: parsed.ok !== false,
    name: String(parsed.name || '').trim(),
    cat: String(parsed.cat || parsed.category || '').trim(),
    spec: String(parsed.spec || '').trim(),
    elapsedMs: Number(rawRes?.elapsedMs || 0),
    rawPreview: '',
  };
}

/**
 * 判断单件商品的高清 PP-OCRv5 识别结果是否已足够明确（快路径直出，无需调离线 VLM）：
 * 1. 名称非泛指词（如「包装商品」「瓶装商品」「未命名」）
 * 2. 至少包含 4 个有效汉字，或包含已知零售品牌/品名词且长度 >= 3，或包含清晰英文品牌词（>= 6 字母）
 */
const GENERIC_PLACEHOLDER_NAME_RE = /^(包装商品|瓶装商品|盒装商品|袋装物品|袋装\/包袋|待确认商品|未知商品|商品\d*|饮料|零食|食品|饮品)$/;

export function hasClearOcrIdentity(item = {}) {
  const name = String(item?.name || '').trim();
  const cleanOcr = sanitizeOcrForPrompt(item?.ocrText || '');
  if (!name || !cleanOcr || GENERIC_PLACEHOLDER_NAME_RE.test(name)) return false;
  if (item?.ocrContradiction) return false;
  const zhCount = (name.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (zhCount >= 4) return true;
  const enLong = /[A-Za-z]{6,}/.test(name);
  if (enLong && cleanOcr.length >= 6) return true;
  const lower = name.toLowerCase();
  const hitKnown = CATEGORY_KEYWORDS.some((rule) =>
    rule.keywords.some((kw) => kw.length >= 2 && lower.includes(kw.toLowerCase()))
  );
  return hitKnown && name.replace(/\s+/g, '').length >= 3;
}

/**
 * 批量逐件高清离线精修（YOLOE-26s-pf 通用框选 + PP-ShiTuV2 指纹秒认 + PP-OCRv5 快路径直出 + 仅弱 OCR 单品按需调 VLM）：
 * - 严格保留同品牌不同颜色/口味/新旧包装的全部 1:1 切图与 512 维特征向量（通过 mergeSameSkuVariants 归并，不再 continue 丢弃）
 */
export async function refineBatchPerItemWithLocalVlm(
  localItems = [],
  existingCategories = [],
  modelId = 'qwen3.5-4b',
  storeId = '',
  onProgress = null,
  shouldAbort = null,
  storeGoodsList = []
) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('离线视觉大模型仅在安卓客户端可用');
  }
  const isAborted = () => typeof shouldAbort === 'function' && Boolean(shouldAbort());
  const candidates = (localItems || []).slice(0, 12);
  const refined = [];
  let totalMs = 0;
  let vlmAppliedCount = 0;
  let visualHitCount = 0;
  let ocrFastHitCount = 0;
  let lastRawPreview = '';

  for (let idx = 0; idx < candidates.length; idx++) {
    if (isAborted()) {
      return { aborted: true, model: '', elapsedMs: totalMs, refinedCount: vlmAppliedCount, visualHitCount, ocrFastHitCount, vlmApplied: false, rawPreview: '', items: [] };
    }
    const orig = candidates[idx];
    if (typeof onProgress === 'function') {
      onProgress(idx + 1, candidates.length, orig);
    }

    // 1. 快路径 A：已被 PP-ShiTuV2 本地商品指纹库高置信度命中，直接跳过大模型秒认
    if (orig.visualMatch && orig.visualMatch.score >= 0.76 && orig.visualMatch.name) {
      visualHitCount++;
      refined.push({
        ...orig,
        name: orig.visualMatch.name,
        rawCategory: orig.visualMatch.category || orig.category || '',
      });
      continue;
    }

    // 2. 快路径 B：PP-OCRv5 已清晰读出完整品名/品牌，直接信任真实印刷文字，免调 VLM 防瞎猜提速
    if (hasClearOcrIdentity(orig)) {
      ocrFastHitCount++;
      refined.push({
        ...orig,
        rawCategory: orig.category || orig.suggestedCategory || '',
      });
      continue;
    }

    // 3. 无裁剪图则跳过 VLM
    if (!orig.cropBase64) {
      refined.push(orig);
      continue;
    }

    // 4. 仅对「未命中指纹库且 OCR 残缺」的单品切图按需调用离线 VLM 兜底
    const res = await identifySingleItemWithLocalVlm(
      orig.cropBase64,
      orig.ocrText || orig.name || '',
      orig.barcode || '',
      existingCategories,
      modelId
    );
    if (isAborted()) {
      return { aborted: true, model: '', elapsedMs: totalMs, refinedCount: vlmAppliedCount, visualHitCount, ocrFastHitCount, vlmApplied: false, rawPreview: '', items: [] };
    }
    totalMs += res.elapsedMs;

    if (!res.applied) {
      if (res.rawPreview) lastRawPreview = res.rawPreview;
      refined.push(orig);
      continue;
    }
    vlmAppliedCount++;
    if (!res.ok) {
      continue; // 明确判定为非零售商品杂物，剔除
    }

    const rawName = String(res.name || orig.name || '').trim();
    if (!rawName || VLM_DISTRACTOR_RE.test(rawName)) {
      continue;
    }

    const specs = res.spec
      ? [{ key: '规格', value: res.spec }]
      : (Array.isArray(orig.specs) ? orig.specs : []);
    const origCands = Array.isArray(orig.candidates) ? orig.candidates : [];
    const mergedCands = [rawName, ...origCands.filter((c) => c && c !== rawName)].slice(0, 6);

    refined.push({
      ...orig,
      name: rawName,
      candidates: mergedCands,
      rawCategory: res.cat || orig.category || '',
      specs,
    });
  }

  // 统一执行同品牌不同颜色/口味/新旧包装归并，完整保留每件变体的 1:1 切图与 512 维特征
  const indexed = refined.map((it, idx) => ({ ...it, index: idx + 1 }));
  mergeSameSkuVariants(indexed, storeGoodsList);

  const fastApplied = vlmAppliedCount > 0 || visualHitCount > 0 || ocrFastHitCount > 0;
  return {
    model: fastApplied
      ? `快路径 + 单品兜底 · ${formatVlmShortName(modelId)}`
      : `单品兜底 · ${formatVlmShortName(modelId)}（未生效）`,
    elapsedMs: totalMs,
    refinedCount: vlmAppliedCount,
    visualHitCount,
    ocrFastHitCount,
    vlmApplied: fastApplied,
    rawPreview: lastRawPreview,
    items: indexed,
  };
}

