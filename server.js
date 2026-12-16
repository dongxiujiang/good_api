// server.js - Dongxiu Store API & Web Host (100% compatible with legacy /api/*)
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 8080;
const DELETE_PASSWORD = process.env.DELETE_PASSWORD || 'dongxiu';

const DATA_DIR = path.join(__dirname, 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const DOWNLOADS_DIR = path.join(DATA_DIR, 'downloads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const META_FILE = path.join(DATA_DIR, 'meta.json');
const SALES_FILE = path.join(DATA_DIR, 'sales.json');

// 确保基础目录存在
[DATA_DIR, BACKUPS_DIR, DOWNLOADS_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// 安全路径校验，防止路径穿越，同时保留中文/常见备份名字符
function sanitizeBackupName(name) {
  const cleaned = String(name || '').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  if (/[\/\\:*?"<>|\x00]/.test(cleaned) || cleaned.includes('..')) return '';
  return cleaned;
}

function resolveBackupDir(name) {
  const safe = sanitizeBackupName(name);
  if (!safe) return null;
  const full = path.resolve(BACKUPS_DIR, safe);
  if (!full.startsWith(path.resolve(BACKUPS_DIR) + path.sep)) return null;
  return { safe, full };
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

// 配置 multer 存储，动态目录：backups/<backupName>/images
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const resolved = resolveBackupDir(req.body.backupName || 'default_backup');
    if (!resolved) return cb(new Error('非法的备份名称'));
    const dir = path.join(resolved.full, 'images');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    let originalName = file.originalname;
    try {
      const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8');
      if (!decoded.includes('\uFFFD')) originalName = decoded;
    } catch {}
    const safeName = path.basename(originalName).replace(/[\/\\:*?"<>|\x00]/g, '_') || `${Date.now()}.jpg`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
});

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

// 日志
app.use((req, res, next) => {
  if (req.url.startsWith('/api/')) {
    console.log(`[${new Date().toLocaleString()}] ${req.method} ${req.url}`);
  }
  next();
});

// ---------- 原有接口保留（100% 兼容旧版）----------
app.get('/api/health', (req, res) => {
  res.json({
    code: 0,
    message: '服务正常',
    version: '2.0.0',
    timestamp: new Date().toLocaleString(),
  });
});

// ---------- 上传/保存备份 ----------
app.post('/api/upload', (req, res) => {
  try {
    const { backupName, goodsList, categories } = req.body;
    if (!backupName || !goodsList || !Array.isArray(goodsList)) {
      return res.status(400).json({ code: 1, message: '缺少 backupName 或 goodsList' });
    }
    const resolved = resolveBackupDir(backupName);
    if (!resolved) {
      return res.status(400).json({ code: 1, message: '备份名称包含非法字符' });
    }

    fs.mkdirSync(resolved.full, { recursive: true });
    const jsonFile = path.join(resolved.full, 'backup.json');
    const saveData = {
      backupName: resolved.safe,
      goodsList,
      categories: Array.isArray(categories) ? categories : [],
      serverReceivedTime: new Date().toLocaleString(),
      updatedAt: Date.now(),
    };
    writeJsonAtomic(jsonFile, saveData);

    // 如果尚未设置默认工作库，自动将首次上传的备份设为工作库
    const meta = readJsonSafe(META_FILE, {});
    if (!meta.activeBackup) {
      writeJsonAtomic(META_FILE, { ...meta, activeBackup: resolved.safe });
    }

    console.log(`[上传成功] 备份名: ${resolved.safe}, 商品数: ${goodsList.length}`);
    res.json({ code: 0, message: '上传成功', data: { backupName: resolved.safe, count: goodsList.length } });
  } catch (error) {
    console.error('上传失败:', error);
    res.status(500).json({ code: 1, message: '服务器错误：' + error.message });
  }
});

// ---------- 图片上传 ----------
app.post('/api/upload/image', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ code: 1, message: '图片上传失败：' + err.message });
    }
    try {
      if (!req.file) return res.status(400).json({ code: 1, message: '没有收到图片文件' });
      console.log(`[图片上传] 备份: ${req.body.backupName}, 文件: ${req.file.filename}`);
      res.json({ code: 0, message: '图片上传成功', data: { filename: req.file.filename } });
    } catch (error) {
      res.status(500).json({ code: 1, message: '图片上传失败' });
    }
  });
});

// ---------- 获取备份列表 ----------
app.get('/api/backups', (req, res) => {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return res.json({ code: 0, data: [], activeBackup: '' });
    const meta = readJsonSafe(META_FILE, {});
    const dirs = fs
      .readdirSync(BACKUPS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const jsonPath = path.join(BACKUPS_DIR, d.name, 'backup.json');
        const imgDir = path.join(BACKUPS_DIR, d.name, 'images');
        const info = {
          name: d.name,
          count: 0,
          time: '',
          updatedAt: 0,
          imageCount: 0,
          isActive: meta.activeBackup === d.name,
        };
        if (fs.existsSync(jsonPath)) {
          try {
            const stat = fs.statSync(jsonPath);
            const data = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
            info.count = data.goodsList?.length || 0;
            info.time = data.serverReceivedTime || stat.mtime.toLocaleString();
            info.updatedAt = data.updatedAt || stat.mtimeMs;
          } catch {}
        }
        if (fs.existsSync(imgDir)) {
          try {
            info.imageCount = fs.readdirSync(imgDir).length;
          } catch {}
        }
        return info;
      })
      .sort((a, b) => (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0) || b.updatedAt - a.updatedAt);

    res.json({ code: 0, data: dirs, activeBackup: meta.activeBackup || (dirs[0]?.name || '') });
  } catch (error) {
    res.status(500).json({ code: 1, message: '读取列表失败' });
  }
});

// ---------- 下载指定备份 ----------
app.get('/api/download', (req, res) => {
  const resolved = resolveBackupDir(req.query.name);
  if (!resolved) return res.status(400).json({ code: 1, message: '缺少或非法的备份名' });
  try {
    const jsonPath = path.join(resolved.full, 'backup.json');
    if (!fs.existsSync(jsonPath)) return res.status(404).json({ code: 1, message: '备份不存在' });
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    const normalizedGoods = (data.goodsList || []).map((g) => {
      const img = g.image || g.imageFileName || '';
      return {
        ...g,
        image: img,
        imageFileName: img,
      };
    });
    res.json({
      code: 0,
      message: '下载成功',
      data: {
        backupName: resolved.safe,
        goodsList: normalizedGoods,
        categories: data.categories || [],
        backupTime: data.serverReceivedTime || '',
      },
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: '服务器错误' });
  }
});

// ---------- 删除备份（后端校验删除密码）----------
app.post('/api/delbackup', (req, res) => {
  const resolved = resolveBackupDir(req.body.name);
  if (!resolved) return res.status(400).json({ code: 1, message: '缺少或非法的备份名' });
  const password = String(req.body.password ?? '');
  if (password !== DELETE_PASSWORD) {
    return res.status(403).json({ code: 1, message: '删除密码错误' });
  }
  try {
    if (fs.existsSync(resolved.full)) {
      fs.rmSync(resolved.full, { recursive: true, force: true });
      const meta = readJsonSafe(META_FILE, {});
      if (meta.activeBackup === resolved.safe) {
        writeJsonAtomic(META_FILE, { ...meta, activeBackup: '' });
      }
      console.log(`[删除备份] ${resolved.safe}`);
      res.json({ code: 0, message: '删除成功' });
    } else {
      res.status(404).json({ code: 1, message: '备份不存在' });
    }
  } catch (error) {
    res.status(500).json({ code: 1, message: '删除失败' });
  }
});

// ---------- 工作库设置（让网页端自动加载当前默认备份）----------
app.get('/api/workspace', (req, res) => {
  const meta = readJsonSafe(META_FILE, {});
  res.json({ code: 0, data: { activeBackup: meta.activeBackup || '' } });
});

app.post('/api/workspace/active', (req, res) => {
  const resolved = resolveBackupDir(req.body.name);
  if (!resolved) return res.status(400).json({ code: 1, message: '非法的备份名' });
  const meta = readJsonSafe(META_FILE, {});
  writeJsonAtomic(META_FILE, { ...meta, activeBackup: resolved.safe });
  res.json({ code: 0, message: '已切换默认工作库', data: { activeBackup: resolved.safe } });
});

// ---------- 收银流水记录（新增，存于 data/sales.json，不影响旧备份）----------
app.get('/api/sales', (req, res) => {
  const sales = readJsonSafe(SALES_FILE, []);
  res.json({ code: 0, data: Array.isArray(sales) ? sales.slice(0, 300) : [] });
});

app.post('/api/sales', (req, res) => {
  try {
    const record = req.body;
    if (!record || !Array.isArray(record.items) || record.items.length === 0) {
      return res.status(400).json({ code: 1, message: '缺少收银明细' });
    }
    const sales = readJsonSafe(SALES_FILE, []);
    const entry = {
      id: record.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      backupName: record.backupName || '',
      createdAt: record.createdAt || Date.now(),
      time: record.time || new Date().toLocaleString(),
      totalPrice: Number(record.totalPrice) || 0,
      totalProfit: Number(record.totalProfit) || 0,
      totalQuantity: Number(record.totalQuantity) || 0,
      deductedStock: Boolean(record.deductedStock),
      items: record.items.map((it) => ({
        id: it.id || '',
        code: it.code || '',
        name: it.name || '',
        price: Number(it.price) || 0,
        purchasePrice: Number(it.purchasePrice) || 0,
        quantity: Number(it.quantity) || 1,
      })),
    };
    const next = [entry, ...(Array.isArray(sales) ? sales : [])].slice(0, 500);
    writeJsonAtomic(SALES_FILE, next);
    res.json({ code: 0, message: '收银记录已保存', data: entry });
  } catch (error) {
    res.status(500).json({ code: 1, message: '保存收银记录失败' });
  }
});

// ---------- APK 下载信息检查 ----------
app.get('/api/app-info', (req, res) => {
  const apkPath = path.join(DOWNLOADS_DIR, 'DongxiuStore.apk');
  if (!fs.existsSync(apkPath)) {
    return res.json({ code: 0, data: { available: false } });
  }
  const stat = fs.statSync(apkPath);
  res.json({
    code: 0,
    data: {
      available: true,
      url: '/downloads/DongxiuStore.apk',
      size: stat.size,
      updatedAt: stat.mtime.toLocaleString(),
    },
  });
});

// ---------- 静态图片访问 & APK 下载 ----------
app.use('/api/images', express.static(BACKUPS_DIR));
app.use('/downloads', express.static(DOWNLOADS_DIR));

// ---------- 静态托管新版 Web 应用 ----------
if (fs.existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/downloads/')) return next();
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
    next();
  });
}

// 启动
app.listen(PORT, '0.0.0.0', () => {
  console.log('========================================');
  console.log('东秀商品管理系统 v2.0 (API + Web) 已启动');
  console.log(`端口: ${PORT}`);
  console.log(`备份目录: ${BACKUPS_DIR}`);
  console.log(`网页目录: ${PUBLIC_DIR} (${fs.existsSync(PUBLIC_DIR) ? '已就绪' : '未构建'})`);
  console.log('========================================');
});
