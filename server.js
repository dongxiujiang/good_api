// server.js - 东秀商品管理系统 v2.1 (多商家 + 单商家多门店 + 手机号注册 + 全接口鉴权 + 100%保留旧数据)
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const multer = require('multer');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 8080;
const DELETE_PASSWORD = process.env.DELETE_PASSWORD || 'dongxiu';
const DEFAULT_ADMIN_EMAIL = '1289227619@qq.com';

// QQ 邮箱 SMTP 验证码配置（SMTP_PASS 填 QQ 邮箱 16 位授权码；未配置时自动进入演示验证码模式）
const SMTP_HOST = (process.env.SMTP_HOST || 'smtp.qq.com').trim();
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_SECURE = String(process.env.SMTP_SECURE || (SMTP_PORT === 465 ? 'true' : 'false')).toLowerCase() === 'true';
const SMTP_USER = (process.env.SMTP_USER || DEFAULT_ADMIN_EMAIL).trim();
const SMTP_PASS = (process.env.SMTP_PASS || '').trim();
const SMTP_FROM = (process.env.SMTP_FROM || `东秀商品管理 <${SMTP_USER}>`).trim();

function isEmailConfigured() {
  return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS);
}

// 短信网关配置（历史兼容保留）
const SMS_PROVIDER = (process.env.SMS_PROVIDER || '').trim().toLowerCase(); // '' | 'webhook'
const SMS_WEBHOOK_URL = (process.env.SMS_WEBHOOK_URL || '').trim();
const SMS_WEBHOOK_TOKEN = (process.env.SMS_WEBHOOK_TOKEN || '').trim();

// 魔搭免费视觉多模态模型配置（仅配置在服务端 .env，绝不提交 Git）
const MODELSCOPE_API_KEY = (process.env.MODELSCOPE_API_KEY || '').trim();
const MODELSCOPE_API_URL = (process.env.MODELSCOPE_API_URL || 'https://api-inference.modelscope.cn/v1/chat/completions').trim();
const MODELSCOPE_VISION_MODELS = (process.env.MODELSCOPE_VISION_MODELS || 'Qwen/Qwen3.8-Flash-Next,Qwen/Qwen3.8-27B')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const DATA_DIR = path.join(__dirname, 'data');
const LEGACY_BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const LEGACY_META_FILE = path.join(DATA_DIR, 'meta.json');
const LEGACY_SALES_FILE = path.join(DATA_DIR, 'sales.json');
const MERCHANTS_DIR = path.join(DATA_DIR, 'merchants');
const DOWNLOADS_DIR = path.join(DATA_DIR, 'downloads');
const DEBUG_DIR = path.join(DATA_DIR, 'debug');
const DEBUG_LATEST_FILE = path.join(DEBUG_DIR, 'latest_session.json');
const BUNDLED_DIR = path.join(__dirname, 'bundled');
const PUBLIC_DIR = path.join(__dirname, 'public');

const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

// 确保基础目录存在（绝不删除或改动原有 LEGACY_BACKUPS_DIR）
[DATA_DIR, LEGACY_BACKUPS_DIR, MERCHANTS_DIR, DOWNLOADS_DIR, DEBUG_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function syncBundledApk() {
  try {
    const bundledApk = path.join(BUNDLED_DIR, 'DongxiuStore.apk');
    if (fs.existsSync(bundledApk)) {
      const targetApk = path.join(DOWNLOADS_DIR, 'DongxiuStore.apk');
      const needSync = !fs.existsSync(targetApk) || sha256File(bundledApk) !== sha256File(targetApk);
      if (needSync) {
        const tmp = `${targetApk}.${process.pid}.${Date.now()}.tmp`;
        fs.copyFileSync(bundledApk, tmp);
        fs.renameSync(tmp, targetApk);
        console.log(`[apk] synced bundled DongxiuStore.apk -> ${targetApk} (${fs.statSync(targetApk).size} bytes)`);
      }
    }
    const bundledMeta = path.join(BUNDLED_DIR, 'apk-meta.json');
    if (fs.existsSync(bundledMeta)) {
      const targetMeta = path.join(DOWNLOADS_DIR, 'apk-meta.json');
      const needMeta = !fs.existsSync(targetMeta) || sha256File(bundledMeta) !== sha256File(targetMeta);
      if (needMeta) {
        const tmp = `${targetMeta}.${process.pid}.${Date.now()}.tmp`;
        fs.copyFileSync(bundledMeta, tmp);
        fs.renameSync(tmp, targetMeta);
      }
    }
    const bundledOtaZip = path.join(BUNDLED_DIR, 'web-bundle.zip');
    if (fs.existsSync(bundledOtaZip)) {
      const targetOtaZip = path.join(DOWNLOADS_DIR, 'web-bundle.zip');
      const needOtaZip = !fs.existsSync(targetOtaZip) || sha256File(bundledOtaZip) !== sha256File(targetOtaZip);
      if (needOtaZip) {
        const tmp = `${targetOtaZip}.${process.pid}.${Date.now()}.tmp`;
        fs.copyFileSync(bundledOtaZip, tmp);
        fs.renameSync(tmp, targetOtaZip);
        console.log(`[ota] synced bundled web-bundle.zip -> ${targetOtaZip} (${fs.statSync(targetOtaZip).size} bytes)`);
      }
    }
    const bundledOtaMeta = path.join(BUNDLED_DIR, 'ota-meta.json');
    if (fs.existsSync(bundledOtaMeta)) {
      const targetOtaMeta = path.join(DOWNLOADS_DIR, 'ota-meta.json');
      const needOtaMeta = !fs.existsSync(targetOtaMeta) || sha256File(bundledOtaMeta) !== sha256File(targetOtaMeta);
      if (needOtaMeta) {
        const tmp = `${targetOtaMeta}.${process.pid}.${Date.now()}.tmp`;
        fs.copyFileSync(bundledOtaMeta, tmp);
        fs.renameSync(tmp, targetOtaMeta);
      }
    }
  } catch (err) {
    console.error('[apk] syncBundledApk failed:', err.message);
  }
}
syncBundledApk();

// ---------------- 基础工具 ----------------
function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

function sanitizeName(name) {
  const cleaned = String(name || '').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  if (/[\/\\:*?"<>|\x00]/.test(cleaned) || cleaned.includes('..')) return '';
  return cleaned;
}

function isValidPhone(phone) {
  return /^1[3-9]\d{9}$/.test(String(phone || '').trim());
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email));
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  });
  return out;
}

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

// ---------------- 商家用户 & 会话管理 ----------------
function loadUsers() {
  let users = readJsonSafe(USERS_FILE, null);
  if (!Array.isArray(users) || users.length === 0) {
    // 初始化主账号 dongxiu（继承现有旧数据目录，零迁移、图片零丢失）
    const now = Date.now();
    users = [
      {
        id: 'merchant_dongxiu',
        username: 'dongxiu',
        email: DEFAULT_ADMIN_EMAIL,
        phone: '18168868930',
        merchantName: '东秀总店',
        role: 'admin',
        passwordHash: hashPassword(process.env.ADMIN_INIT_PASSWORD || 'dongxiu'),
        createdAt: now,
        stores: [
          {
            id: 'legacy_main',
            name: '主店（原有数据）',
            legacy: true,
            createdAt: now,
          },
        ],
      },
    ];
    writeJsonAtomic(USERS_FILE, users);
  } else {
    // 自动为已有主账号 dongxiu 补齐绑定邮箱（不覆盖其他已有数据）
    const admin = users.find((u) => u.id === 'merchant_dongxiu' || u.username === 'dongxiu');
    if (admin && !admin.email) {
      admin.email = DEFAULT_ADMIN_EMAIL;
      writeJsonAtomic(USERS_FILE, users);
    }
  }
  return users;
}

function saveUsers(users) {
  writeJsonAtomic(USERS_FILE, users);
}

// 启动时确保主账号已初始化
loadUsers();

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // 30 天免登录
let sessions = readJsonSafe(SESSIONS_FILE, {});

function saveSessions() {
  const now = Date.now();
  const pruned = {};
  for (const [token, info] of Object.entries(sessions)) {
    if (info && info.expiresAt > now) pruned[token] = info;
  }
  sessions = pruned;
  writeJsonAtomic(SESSIONS_FILE, sessions);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions[token] = { userId, createdAt: Date.now(), expiresAt: Date.now() + SESSION_TTL_MS };
  saveSessions();
  return token;
}

function deleteSession(token) {
  if (token && sessions[token]) {
    delete sessions[token];
    saveSessions();
  }
}

function setAuthCookie(res, token) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `dx_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`
  );
}

function clearAuthCookie(res) {
  res.setHeader('Set-Cookie', 'dx_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function extractToken(req) {
  const auth = String(req.headers.authorization || '');
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req.headers.cookie || '');
  if (cookies.dx_token) return cookies.dx_token;
  if (req.query && typeof req.query.token === 'string' && req.query.token) return req.query.token.trim();
  return '';
}

function publicUserView(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email || '',
    phone: user.phone || '',
    merchantName: user.merchantName || user.username,
    role: user.role || 'merchant',
    stores: Array.isArray(user.stores) ? user.stores : [],
    emailConfigured: isEmailConfigured(),
    smsConfigured: Boolean(SMS_PROVIDER === 'webhook' && SMS_WEBHOOK_URL),
  };
}

// ---------------- 邮箱 / 短信验证码存储（内存，带冷却/过期/错误锁定）----------------
const emailCodes = new Map(); // key: `${purpose}:${email}` -> { code, expiresAt, sentAt, attempts }
let mailTransporter = null;

function getMailTransporter() {
  if (!mailTransporter) {
    mailTransporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
  }
  return mailTransporter;
}

const EMAIL_PURPOSE_LABELS = {
  register: '账号注册',
  'reset-password': '重置 / 修改密码',
  'change-email': '绑定 / 更换邮箱',
};

async function dispatchEmailCode(email, code, purpose) {
  const label = EMAIL_PURPOSE_LABELS[purpose] || '安全验证';
  if (isEmailConfigured()) {
    const transporter = getMailTransporter();
    await transporter.sendMail({
      from: SMTP_FROM,
      to: email,
      subject: `【东秀商品管理】${label}验证码：${code}`,
      text: `您好，您正在进行【东秀商品管理】${label}操作，本次验证码为：${code}（5分钟内有效）。如非本人操作请忽略此邮件。`,
      html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 20px; color: #1f2329;">
        <h2 style="margin: 0 0 12px; color: #07c160;">东秀商品管理 · ${label}</h2>
        <p style="margin: 0 0 16px; font-size: 14px;">您本次的 6 位邮箱验证码为（5 分钟内有效）：</p>
        <div style="display: inline-block; padding: 12px 24px; font-size: 28px; font-weight: 700; letter-spacing: 6px; background: #f2f3f5; border-radius: 8px; color: #111;">${code}</div>
        <p style="margin: 16px 0 0; font-size: 12px; color: #86909c;">如非本人操作，请忽略此邮件，切勿将验证码泄露给他人。</p>
      </div>`,
    });
    return { devMode: false };
  }
  console.log(`[EMAIL-DEV] 邮箱=${email} 用途=${purpose} 验证码=${code} (5分钟有效)`);
  return { devMode: true, devCode: code };
}

function verifyEmailCode(email, purpose, inputCode) {
  const key = `${purpose}:${normalizeEmail(email)}`;
  const rec = emailCodes.get(key);
  if (!rec) return { ok: false, message: '请先获取邮箱验证码' };
  if (Date.now() > rec.expiresAt) {
    emailCodes.delete(key);
    return { ok: false, message: '验证码已过期，请重新获取' };
  }
  if (rec.attempts >= 5) {
    emailCodes.delete(key);
    return { ok: false, message: '验证码错误次数过多，请重新获取' };
  }
  if (String(inputCode || '').trim() !== rec.code) {
    rec.attempts += 1;
    return { ok: false, message: '验证码错误' };
  }
  emailCodes.delete(key);
  return { ok: true };
}

const smsCodes = new Map(); // key: `${purpose}:${phone}` -> { code, expiresAt, sentAt, attempts }

async function dispatchSms(phone, code, purpose) {
  if (SMS_PROVIDER === 'webhook' && SMS_WEBHOOK_URL) {
    const resp = await fetch(SMS_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(SMS_WEBHOOK_TOKEN ? { Authorization: `Bearer ${SMS_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({ phone, code, purpose }),
    });
    if (!resp.ok) throw new Error(`短信网关返回 HTTP ${resp.status}`);
    return { devMode: false };
  }
  console.log(`[SMS-DEV] 手机号=${phone} 用途=${purpose} 验证码=${code} (5分钟有效)`);
  return { devMode: true, devCode: code };
}

function verifySmsCode(phone, purpose, inputCode) {
  const key = `${purpose}:${phone}`;
  const rec = smsCodes.get(key);
  if (!rec) return { ok: false, message: '请先获取短信验证码' };
  if (Date.now() > rec.expiresAt) {
    smsCodes.delete(key);
    return { ok: false, message: '验证码已过期，请重新获取' };
  }
  if (rec.attempts >= 5) {
    smsCodes.delete(key);
    return { ok: false, message: '验证码错误次数过多，请重新获取' };
  }
  if (String(inputCode || '').trim() !== rec.code) {
    rec.attempts += 1;
    return { ok: false, message: '验证码错误' };
  }
  smsCodes.delete(key);
  return { ok: true };
}

// ---------------- 门店路径解析（严格按 merchantId + storeId 隔离）----------------
function getStorePaths(user, requestedStoreId) {
  const stores = Array.isArray(user.stores) ? user.stores : [];
  let store = stores.find((s) => s.id === requestedStoreId);
  if (!store) store = stores[0];
  if (!store) return null;

  if (store.legacy && user.id === 'merchant_dongxiu') {
    return {
      store,
      backupsDir: LEGACY_BACKUPS_DIR,
      metaFile: LEGACY_META_FILE,
      salesFile: LEGACY_SALES_FILE,
    };
  }
  const storeRoot = path.join(MERCHANTS_DIR, user.id, 'stores', store.id);
  const backupsDir = path.join(storeRoot, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  return {
    store,
    backupsDir,
    metaFile: path.join(storeRoot, 'meta.json'),
    salesFile: path.join(storeRoot, 'sales.json'),
  };
}

function resolveBackupDirIn(backupsDir, name) {
  const safe = sanitizeName(name);
  if (!safe) return null;
  const full = path.resolve(backupsDir, safe);
  if (!full.startsWith(path.resolve(backupsDir) + path.sep)) return null;
  return { safe, full };
}

// ---------------- 鉴权中间件 ----------------
function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token || !sessions[token]) {
    return res.status(401).json({ code: 401, message: '请先登录商家账号' });
  }
  const sess = sessions[token];
  if (Date.now() > sess.expiresAt) {
    deleteSession(token);
    return res.status(401).json({ code: 401, message: '登录已过期，请重新登录' });
  }
  const users = loadUsers();
  const user = users.find((u) => u.id === sess.userId);
  if (!user) {
    deleteSession(token);
    return res.status(401).json({ code: 401, message: '账号不存在，请重新登录' });
  }
  const storeId = String(req.headers['x-store-id'] || req.query.storeId || req.body?.storeId || '').trim();
  const storeCtx = getStorePaths(user, storeId);
  if (!storeCtx) {
    return res.status(400).json({ code: 1, message: '当前账号下没有可用门店' });
  }
  req.authToken = token;
  req.user = user;
  req.storeCtx = storeCtx;
  next();
}

// ---------------- 中间件配置 ----------------
app.use(cors({ origin: true, credentials: true }));
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

app.use((req, res, next) => {
  if (req.url.startsWith('/api/')) {
    console.log(`[${new Date().toLocaleString()}] ${req.method} ${req.path}`);
  }
  next();
});

// 图片上传（走鉴权后从 req.storeCtx 写入当前商家的当前门店目录）
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const storeId = String(req.headers['x-store-id'] || req.query.storeId || req.body?.storeId || '').trim();
      const ctx = getStorePaths(req.user, storeId) || req.storeCtx;
      const resolved = resolveBackupDirIn(ctx.backupsDir, req.body.backupName || 'default_backup');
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
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ================= 公开接口（未登录可访问）=================
app.get('/api/health', (req, res) => {
  res.json({
    code: 0,
    message: '服务正常',
    version: '2.1.0',
    emailConfigured: isEmailConfigured(),
    smtpUser: SMTP_USER,
    smsConfigured: Boolean(SMS_PROVIDER === 'webhook' && SMS_WEBHOOK_URL),
    visionAiConfigured: Boolean(MODELSCOPE_API_KEY),
    timestamp: new Date().toLocaleString(),
  });
});

app.get('/api/app-info', (req, res) => {
  const apkPath = path.join(DOWNLOADS_DIR, 'DongxiuStore.apk');
  const apkMeta = readJsonSafe(path.join(DOWNLOADS_DIR, 'apk-meta.json'), {});
  const version = apkMeta.version || '2.1.0';
  if (!fs.existsSync(apkPath)) {
    return res.json({ code: 0, data: { available: false, version } });
  }
  const stat = fs.statSync(apkPath);
  res.json({
    code: 0,
    data: {
      available: true,
      version,
      buildType: apkMeta.buildType || 'debug',
      commit: apkMeta.commit || '',
      url: '/downloads/DongxiuStore.apk',
      size: stat.size,
      updatedAt: stat.mtime.toLocaleString(),
    },
  });
});

app.get('/api/app-ota/latest', (req, res) => {
  const otaZipPath = path.join(DOWNLOADS_DIR, 'web-bundle.zip');
  const otaMeta = readJsonSafe(path.join(DOWNLOADS_DIR, 'ota-meta.json'), {});
  if (!fs.existsSync(otaZipPath)) {
    return res.json({ code: 0, data: { available: false } });
  }
  const stat = fs.statSync(otaZipPath);
  res.json({
    code: 0,
    data: {
      available: true,
      version: otaMeta.version || '2.1.0',
      nativeVersion: otaMeta.nativeVersion || '2.1.0',
      commit: otaMeta.commit || '',
      sha256: otaMeta.sha256 || sha256File(otaZipPath),
      size: stat.size,
      url: '/downloads/web-bundle.zip',
      notes: otaMeta.notes || '',
      builtAt: otaMeta.builtAt || stat.mtime.toISOString(),
    },
  });
});

// ================= 认证与账号接口 =================
app.post('/api/auth/send-code', async (req, res) => {
  try {
    const emailRaw = String(req.body.email || '').trim();
    const phone = String(req.body.phone || '').trim();
    const purpose = String(req.body.purpose || 'register').trim();

    // 邮箱验证码（支持注册、重置/修改密码、绑定/更换邮箱）
    if (emailRaw || !phone) {
      const email = normalizeEmail(emailRaw);
      if (!isValidEmail(email)) {
        return res.status(400).json({ code: 1, message: '请输入正确的邮箱地址' });
      }
      if (!['register', 'reset-password', 'change-email'].includes(purpose)) {
        return res.status(400).json({ code: 1, message: '非法的验证码用途' });
      }
      const users = loadUsers();
      const exists = users.find((u) => u.email && normalizeEmail(u.email) === email);
      if (purpose === 'register' && exists) {
        return res.status(400).json({ code: 1, message: '该邮箱已注册，请直接登录' });
      }
      if (purpose === 'change-email' && exists) {
        return res.status(400).json({ code: 1, message: '该邮箱已被其他商家账号绑定' });
      }
      if (purpose === 'reset-password' && !exists) {
        return res.status(400).json({ code: 1, message: '该邮箱尚未注册，请先注册或检查邮箱拼写' });
      }

      const key = `${purpose}:${email}`;
      const existing = emailCodes.get(key);
      const now = Date.now();
      if (existing && now - existing.sentAt < 60 * 1000) {
        const wait = Math.ceil((60 * 1000 - (now - existing.sentAt)) / 1000);
        return res.status(429).json({ code: 1, message: `发送过于频繁，请 ${wait} 秒后再试` });
      }

      const code = String(Math.floor(100000 + Math.random() * 900000));
      emailCodes.set(key, { code, sentAt: now, expiresAt: now + 5 * 60 * 1000, attempts: 0 });
      const dispatch = await dispatchEmailCode(email, code, purpose);
      return res.json({
        code: 0,
        message: dispatch.devMode
          ? '当前未配置 QQ 邮箱授权码（SMTP_PASS），已生成临时演示验证码（5分钟有效）'
          : '验证码已发送至您的邮箱，请注意查收（如未收到请检查垃圾箱）',
        data: dispatch.devMode ? { devMode: true, devCode: dispatch.devCode } : { devMode: false },
      });
    }

    // 仅保留已有账号换绑手机号的兼容能力，关闭手机号注册
    if (purpose === 'register') {
      return res.status(400).json({ code: 1, message: '当前仅支持邮箱注册，请使用邮箱获取验证码' });
    }
    if (!isValidPhone(phone)) {
      return res.status(400).json({ code: 1, message: '请输入正确的 11 位中国大陆手机号' });
    }
    if (!['change-phone'].includes(purpose)) {
      return res.status(400).json({ code: 1, message: '非法的验证码用途' });
    }
    const users = loadUsers();
    if (purpose === 'change-phone' && users.some((u) => u.phone === phone)) {
      return res.status(400).json({ code: 1, message: '该手机号已被其他商家账号绑定' });
    }

    const key = `${purpose}:${phone}`;
    const existing = smsCodes.get(key);
    const now = Date.now();
    if (existing && now - existing.sentAt < 60 * 1000) {
      const wait = Math.ceil((60 * 1000 - (now - existing.sentAt)) / 1000);
      return res.status(429).json({ code: 1, message: `发送过于频繁，请 ${wait} 秒后再试` });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    smsCodes.set(key, { code, sentAt: now, expiresAt: now + 5 * 60 * 1000, attempts: 0 });
    const dispatch = await dispatchSms(phone, code, purpose);
    res.json({
      code: 0,
      message: dispatch.devMode
        ? '当前未配置短信服务，已生成临时演示验证码（5分钟有效）'
        : '验证码已发送，请注意查收短信',
      data: dispatch.devMode ? { devMode: true, devCode: dispatch.devCode } : { devMode: false },
    });
  } catch (err) {
    res.status(500).json({ code: 1, message: '发送验证码失败：' + err.message });
  }
});

app.post('/api/auth/register', (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');
    const prefix = (email.split('@')[0] || '商家').slice(0, 12);
    const merchantName = String(req.body.merchantName || '').trim() || `${prefix}的店铺`;
    const usernameInput = String(req.body.username || '').trim();

    if (!isValidEmail(email)) return res.status(400).json({ code: 1, message: '请输入正确的邮箱地址' });
    if (password.length < 6) return res.status(400).json({ code: 1, message: '密码至少需要 6 位' });

    const codeCheck = verifyEmailCode(email, 'register', code);
    if (!codeCheck.ok) return res.status(400).json({ code: 1, message: codeCheck.message });

    const users = loadUsers();
    if (users.some((u) => u.email && normalizeEmail(u.email) === email)) {
      return res.status(400).json({ code: 1, message: '该邮箱已注册，请直接登录' });
    }
    const username = usernameInput || email;
    if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ code: 1, message: '该用户名已被占用' });
    }

    const now = Date.now();
    const userId = `m_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const storeId = `s_${now}_${crypto.randomBytes(2).toString('hex')}`;
    const newUser = {
      id: userId,
      username,
      email,
      phone: '',
      merchantName,
      role: 'merchant',
      passwordHash: hashPassword(password),
      createdAt: now,
      stores: [
        {
          id: storeId,
          name: `${merchantName}（总店）`,
          legacy: false,
          createdAt: now,
        },
      ],
    };
    users.push(newUser);
    saveUsers(users);

    // 立即创建独立空白门店目录（严禁从其他账号复制）
    fs.mkdirSync(path.join(MERCHANTS_DIR, userId, 'stores', storeId, 'backups'), { recursive: true });

    const token = createSession(userId);
    setAuthCookie(res, token);
    res.json({
      code: 0,
      message: '注册成功，已为您创建独立空白门店',
      data: { token, user: publicUserView(newUser) },
    });
  } catch (err) {
    res.status(500).json({ code: 1, message: '注册失败：' + err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const account = String(req.body.account || '').trim();
    const password = String(req.body.password || '');
    if (!account || !password) {
      return res.status(400).json({ code: 1, message: '请输入账号（邮箱、手机号或用户名）和密码' });
    }
    const acctLower = account.toLowerCase();
    const users = loadUsers();
    const user = users.find(
      (u) =>
        (u.email && normalizeEmail(u.email) === acctLower) ||
        (u.phone && u.phone === account) ||
        (u.username && u.username.toLowerCase() === acctLower)
    );
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ code: 1, message: '账号或密码错误' });
    }
    const token = createSession(user.id);
    setAuthCookie(res, token);
    res.json({
      code: 0,
      message: '登录成功',
      data: { token, user: publicUserView(user) },
    });
  } catch (err) {
    res.status(500).json({ code: 1, message: '登录失败：' + err.message });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    const newPassword = String(req.body.newPassword || '');
    if (!isValidEmail(email)) {
      return res.status(400).json({ code: 1, message: '请输入正确的邮箱地址' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ code: 1, message: '新密码至少需要 6 位' });
    }
    const users = loadUsers();
    const idx = users.findIndex((u) => u.email && normalizeEmail(u.email) === email);
    if (idx === -1) {
      return res.status(400).json({ code: 1, message: '该邮箱尚未注册' });
    }
    const codeCheck = verifyEmailCode(email, 'reset-password', code);
    if (!codeCheck.ok) return res.status(400).json({ code: 1, message: codeCheck.message });

    users[idx].passwordHash = hashPassword(newPassword);
    saveUsers(users);
    res.json({ code: 0, message: '密码已重置，请使用新密码登录' });
  } catch (err) {
    res.status(500).json({ code: 1, message: '重置密码失败：' + err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractToken(req);
  deleteSession(token);
  clearAuthCookie(res);
  res.json({ code: 0, message: '已退出登录' });
});

app.get('/api/auth/me', (req, res) => {
  const token = extractToken(req);
  if (!token || !sessions[token] || Date.now() > sessions[token].expiresAt) {
    return res.json({ code: 0, data: { authenticated: false, user: null } });
  }
  const users = loadUsers();
  const user = users.find((u) => u.id === sessions[token].userId);
  if (!user) return res.json({ code: 0, data: { authenticated: false, user: null } });
  res.json({ code: 0, data: { authenticated: true, token, user: publicUserView(user) } });
});

app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const oldPassword = String(req.body.oldPassword || '');
  const code = String(req.body.code || '').trim();
  const newPassword = String(req.body.newPassword || '');
  if (newPassword.length < 6) {
    return res.status(400).json({ code: 1, message: '新密码至少需要 6 位' });
  }
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === req.user.id);
  if (idx === -1) {
    return res.status(404).json({ code: 1, message: '账号不存在' });
  }
  if (code) {
    const userEmail = normalizeEmail(users[idx].email);
    if (!isValidEmail(userEmail)) {
      return res.status(400).json({ code: 1, message: '当前账号尚未绑定邮箱，请先绑定邮箱或使用原密码修改' });
    }
    const codeCheck = verifyEmailCode(userEmail, 'reset-password', code);
    if (!codeCheck.ok) return res.status(400).json({ code: 1, message: codeCheck.message });
  } else if (!verifyPassword(oldPassword, users[idx].passwordHash)) {
    return res.status(400).json({ code: 1, message: '原密码不正确' });
  }
  users[idx].passwordHash = hashPassword(newPassword);
  saveUsers(users);
  res.json({ code: 0, message: '密码修改成功' });
});

app.post('/api/auth/change-email', requireAuth, (req, res) => {
  const password = String(req.body.password || '');
  const newEmail = normalizeEmail(req.body.newEmail);
  const code = String(req.body.code || '').trim();
  if (!isValidEmail(newEmail)) {
    return res.status(400).json({ code: 1, message: '请输入正确的新邮箱地址' });
  }
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === req.user.id);
  if (idx === -1 || !verifyPassword(password, users[idx].passwordHash)) {
    return res.status(400).json({ code: 1, message: '当前账号密码不正确' });
  }
  if (users.some((u) => u.email && normalizeEmail(u.email) === newEmail && u.id !== req.user.id)) {
    return res.status(400).json({ code: 1, message: '该邮箱已被其他商家占用' });
  }
  const codeCheck = verifyEmailCode(newEmail, 'change-email', code);
  if (!codeCheck.ok) return res.status(400).json({ code: 1, message: codeCheck.message });

  users[idx].email = newEmail;
  saveUsers(users);
  res.json({ code: 0, message: '邮箱已成功绑定 / 更换', data: { user: publicUserView(users[idx]) } });
});

app.post('/api/auth/change-phone', requireAuth, (req, res) => {
  const password = String(req.body.password || '');
  const newPhone = String(req.body.newPhone || '').trim();
  const code = String(req.body.code || '').trim();
  if (!isValidPhone(newPhone)) {
    return res.status(400).json({ code: 1, message: '请输入正确的 11 位新手机号' });
  }
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === req.user.id);
  if (idx === -1 || !verifyPassword(password, users[idx].passwordHash)) {
    return res.status(400).json({ code: 1, message: '当前账号密码不正确' });
  }
  if (users.some((u) => u.phone === newPhone && u.id !== req.user.id)) {
    return res.status(400).json({ code: 1, message: '该手机号已被其他商家占用' });
  }
  const smsCheck = verifySmsCode(newPhone, 'change-phone', code);
  if (!smsCheck.ok) return res.status(400).json({ code: 1, message: smsCheck.message });

  users[idx].phone = newPhone;
  saveUsers(users);
  res.json({ code: 0, message: '手机号更换成功', data: { user: publicUserView(users[idx]) } });
});

// ================= 单商家多门店管理 =================
app.get('/api/stores', requireAuth, (req, res) => {
  res.json({ code: 0, data: req.user.stores || [] });
});

app.post('/api/stores', requireAuth, (req, res) => {
  try {
    const name = sanitizeName(req.body.name);
    const copyFromStoreId = String(req.body.copyFromStoreId || '').trim();
    if (!name || name.length > 20) {
      return res.status(400).json({ code: 1, message: '请输入 1-20 字的合法门店名称' });
    }
    const users = loadUsers();
    const idx = users.findIndex((u) => u.id === req.user.id);
    if (idx === -1) return res.status(404).json({ code: 1, message: '账号不存在' });

    const newStore = {
      id: `s_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      name,
      legacy: false,
      createdAt: Date.now(),
    };
    const newBackupsDir = path.join(MERCHANTS_DIR, req.user.id, 'stores', newStore.id, 'backups');
    fs.mkdirSync(newBackupsDir, { recursive: true });

    // 仅允许复制同一商家自己的其他门店（严禁跨账号）
    if (copyFromStoreId) {
      const srcStore = (users[idx].stores || []).find((s) => s.id === copyFromStoreId);
      if (srcStore) {
        const srcCtx = getStorePaths(users[idx], srcStore.id);
        if (srcCtx && fs.existsSync(srcCtx.backupsDir)) {
          copyDirRecursive(srcCtx.backupsDir, newBackupsDir);
        }
      }
    }

    users[idx].stores.push(newStore);
    saveUsers(users);
    res.json({
      code: 0,
      message: copyFromStoreId ? `已创建分店「${name}」并复制商品数据` : `已创建空白分店「${name}」`,
      data: { store: newStore, stores: users[idx].stores },
    });
  } catch (err) {
    res.status(500).json({ code: 1, message: '创建门店失败：' + err.message });
  }
});

app.post('/api/stores/rename', requireAuth, (req, res) => {
  const storeId = String(req.body.storeId || '').trim();
  const name = sanitizeName(req.body.name);
  if (!name || name.length > 20) return res.status(400).json({ code: 1, message: '请输入合法的门店名称' });
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === req.user.id);
  const store = (users[idx]?.stores || []).find((s) => s.id === storeId);
  if (!store) return res.status(404).json({ code: 1, message: '门店不存在' });
  store.name = name;
  saveUsers(users);
  res.json({ code: 0, message: '门店已重命名', data: { stores: users[idx].stores } });
});

app.post('/api/stores/delete', requireAuth, (req, res) => {
  const storeId = String(req.body.storeId || '').trim();
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === req.user.id);
  const stores = users[idx]?.stores || [];
  if (stores.length <= 1) return res.status(400).json({ code: 1, message: '至少保留一个门店' });
  const target = stores.find((s) => s.id === storeId);
  if (!target) return res.status(404).json({ code: 1, message: '门店不存在' });
  if (target.legacy) return res.status(400).json({ code: 1, message: '原有主店受保护，不可删除' });

  users[idx].stores = stores.filter((s) => s.id !== storeId);
  saveUsers(users);
  const dir = path.join(MERCHANTS_DIR, req.user.id, 'stores', storeId);
  if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  res.json({ code: 0, message: `已删除门店「${target.name}」`, data: { stores: users[idx].stores } });
});

function generateUniqueShareCode(users) {
  const used = new Set();
  for (const u of users) {
    for (const s of u.stores || []) {
      if (s.shareCode) used.add(s.shareCode);
    }
  }
  for (let i = 0; i < 20; i += 1) {
    const code = 'dx' + crypto.randomBytes(4).toString('hex');
    if (!used.has(code)) return code;
  }
  return 'dx' + Date.now().toString(36);
}

function getStoreStorage(user, targetStore) {
  if (targetStore.legacy) {
    return { backupsDir: LEGACY_BACKUPS_DIR, metaFile: LEGACY_META_FILE };
  }
  const base = path.join(MERCHANTS_DIR, user.id, 'stores', targetStore.id);
  return { backupsDir: path.join(base, 'backups'), metaFile: path.join(base, 'meta.json') };
}

function findPublicSharedStore(shareCode) {
  const code = String(shareCode || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,32}$/.test(code)) return null;
  const users = loadUsers();
  for (const u of users) {
    for (const s of u.stores || []) {
      if (s.shareCode === code && s.shareEnabled === true) {
        const { backupsDir, metaFile } = getStoreStorage(u, s);
        return { user: u, store: s, backupsDir, metaFile };
      }
    }
  }
  return null;
}

function resolvePublicActiveBackup(backupsDir, metaFile) {
  if (!fs.existsSync(backupsDir)) return '';
  const meta = readJsonSafe(metaFile, {});
  if (meta.activeBackup) {
    const p = resolveBackupDirIn(backupsDir, meta.activeBackup);
    if (p && fs.existsSync(path.join(p.full, 'backup.json'))) return p.safe;
  }
  const dirs = fs
    .readdirSync(backupsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const jsonPath = path.join(backupsDir, d.name, 'backup.json');
      if (!fs.existsSync(jsonPath)) return null;
      const stat = fs.statSync(jsonPath);
      const data = readJsonSafe(jsonPath, {});
      return { name: d.name, updatedAt: data.updatedAt || stat.mtimeMs };
    })
    .filter(Boolean)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return dirs[0]?.name || '';
}

app.post('/api/stores/share', requireAuth, (req, res) => {
  const storeId = String(req.body.storeId || '').trim();
  const enabled = req.body.enabled !== false;
  const users = loadUsers();
  const idx = users.findIndex((u) => u.id === req.user.id);
  const stores = users[idx]?.stores || [];
  const sIdx = stores.findIndex((s) => s.id === storeId);
  if (sIdx === -1) return res.status(404).json({ code: 1, message: '门店不存在' });

  if (!stores[sIdx].shareCode) {
    stores[sIdx].shareCode = generateUniqueShareCode(users);
  }
  stores[sIdx].shareEnabled = Boolean(enabled);
  saveUsers(users);
  res.json({
    code: 0,
    message: enabled ? '已开启店铺公开分享' : '已关闭店铺公开分享',
    data: {
      storeId,
      shareCode: stores[sIdx].shareCode,
      shareEnabled: stores[sIdx].shareEnabled,
      stores: users[idx].stores,
    },
  });
});

// ================= 公开分享店铺只读接口（严格隐藏进价、利润、毛利率）=================
app.get('/api/public/store/:shareCode', (req, res) => {
  try {
    const found = findPublicSharedStore(req.params.shareCode);
    if (!found) {
      return res.status(404).json({ code: 1, message: '店铺分享不存在或已关闭' });
    }
    const { user, store: targetStore, backupsDir, metaFile } = found;
    const activeBackup = resolvePublicActiveBackup(backupsDir, metaFile);
    let goodsList = [];
    let categories = [];
    let updatedAt = '';

    if (activeBackup) {
      const jsonPath = path.join(backupsDir, activeBackup, 'backup.json');
      const data = readJsonSafe(jsonPath, {});
      categories = Array.isArray(data.categories) ? data.categories : [];
      updatedAt = data.serverReceivedTime || '';
      goodsList = (Array.isArray(data.goodsList) ? data.goodsList : []).map((g) => {
        const img = sanitizeName(g.image || g.imageFileName || '');
        const sampleImages = Array.isArray(g.sampleImages)
          ? g.sampleImages.map((s) => sanitizeName(s)).filter(Boolean).slice(0, 4)
          : [];
        return {
          id: String(g.id || ''),
          name: String(g.name || '未命名'),
          code: String(g.code || ''),
          category: String(g.category || ''),
          price: g.price ?? '',
          stock: g.stock ?? '',
          customAttrs: Array.isArray(g.customAttrs) ? g.customAttrs : [],
          image: img,
          sampleImages,
        };
      });
    }

    res.json({
      code: 0,
      data: {
        merchantName: user.merchantName || '东秀门店',
        storeName: targetStore.name || '默认门店',
        shareCode: targetStore.shareCode,
        categories,
        goodsList,
        updatedAt,
      },
    });
  } catch (err) {
    res.status(500).json({ code: 1, message: '读取公开店铺失败：' + err.message });
  }
});

app.get('/api/public/store/:shareCode/image/:filename', (req, res) => {
  const found = findPublicSharedStore(req.params.shareCode);
  if (!found) return res.status(404).send('Not found');
  const safeFile = sanitizeName(req.params.filename);
  if (!safeFile) return res.status(400).send('Invalid filename');
  const activeBackup = resolvePublicActiveBackup(found.backupsDir, found.metaFile);
  if (!activeBackup) return res.status(404).send('Not found');
  const imgPath = path.join(found.backupsDir, activeBackup, 'images', safeFile);
  if (!fs.existsSync(imgPath)) return res.status(404).send('Not found');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(imgPath);
});

// ================= 商品备份与图片接口（全部按当前登录商家 + 门店隔离）=================
app.post('/api/upload', requireAuth, (req, res) => {
  try {
    const { backupName, goodsList, categories } = req.body;
    if (!backupName || !goodsList || !Array.isArray(goodsList)) {
      return res.status(400).json({ code: 1, message: '缺少 backupName 或 goodsList' });
    }
    const { backupsDir, metaFile } = req.storeCtx;
    const resolved = resolveBackupDirIn(backupsDir, backupName);
    if (!resolved) return res.status(400).json({ code: 1, message: '备份名称包含非法字符' });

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

    const meta = readJsonSafe(metaFile, {});
    if (!meta.activeBackup) {
      writeJsonAtomic(metaFile, { ...meta, activeBackup: resolved.safe });
    }

    res.json({ code: 0, message: '上传成功', data: { backupName: resolved.safe, count: goodsList.length } });
  } catch (error) {
    res.status(500).json({ code: 1, message: '服务器错误：' + error.message });
  }
});

app.post('/api/upload/image', requireAuth, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ code: 1, message: '图片上传失败：' + err.message });
    if (!req.file) return res.status(400).json({ code: 1, message: '没有收到图片文件' });
    res.json({ code: 0, message: '图片上传成功', data: { filename: req.file.filename } });
  });
});

app.get('/api/backups', requireAuth, (req, res) => {
  try {
    const { backupsDir, metaFile, store } = req.storeCtx;
    if (!fs.existsSync(backupsDir)) return res.json({ code: 0, data: [], activeBackup: '', storeId: store.id });
    const meta = readJsonSafe(metaFile, {});
    const dirs = fs
      .readdirSync(backupsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const jsonPath = path.join(backupsDir, d.name, 'backup.json');
        const imgDir = path.join(backupsDir, d.name, 'images');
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

    res.json({
      code: 0,
      data: dirs,
      storeId: store.id,
      activeBackup: meta.activeBackup || (dirs[0]?.name || ''),
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: '读取列表失败' });
  }
});

app.get('/api/download', requireAuth, (req, res) => {
  const { backupsDir } = req.storeCtx;
  const resolved = resolveBackupDirIn(backupsDir, req.query.name);
  if (!resolved) return res.status(400).json({ code: 1, message: '缺少或非法的备份名' });
  try {
    const jsonPath = path.join(resolved.full, 'backup.json');
    if (!fs.existsSync(jsonPath)) return res.status(404).json({ code: 1, message: '备份不存在' });
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
    const normalizedGoods = (data.goodsList || []).map((g) => {
      const img = g.image || g.imageFileName || '';
      const sampleImages = Array.isArray(g.sampleImages) ? g.sampleImages.filter(Boolean).slice(0, 4) : [];
      return { ...g, image: img, imageFileName: img, sampleImages };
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

app.post('/api/delbackup', requireAuth, (req, res) => {
  const { backupsDir, metaFile } = req.storeCtx;
  const resolved = resolveBackupDirIn(backupsDir, req.body.name);
  if (!resolved) return res.status(400).json({ code: 1, message: '缺少或非法的备份名' });
  const password = String(req.body.password ?? '');
  // 支持输入账号登录密码 或 全局删除密码
  if (!verifyPassword(password, req.user.passwordHash) && password !== DELETE_PASSWORD) {
    return res.status(403).json({ code: 1, message: '验证密码错误（请输入当前账号密码）' });
  }
  try {
    if (fs.existsSync(resolved.full)) {
      fs.rmSync(resolved.full, { recursive: true, force: true });
      const meta = readJsonSafe(metaFile, {});
      if (meta.activeBackup === resolved.safe) {
        writeJsonAtomic(metaFile, { ...meta, activeBackup: '' });
      }
      res.json({ code: 0, message: '删除成功' });
    } else {
      res.status(404).json({ code: 1, message: '备份不存在' });
    }
  } catch (error) {
    res.status(500).json({ code: 1, message: '删除失败' });
  }
});

app.post('/api/workspace/active', requireAuth, (req, res) => {
  const { backupsDir, metaFile } = req.storeCtx;
  const resolved = resolveBackupDirIn(backupsDir, req.body.name);
  if (!resolved) return res.status(400).json({ code: 1, message: '非法的备份名' });
  const meta = readJsonSafe(metaFile, {});
  writeJsonAtomic(metaFile, { ...meta, activeBackup: resolved.safe });
  res.json({ code: 0, message: '已切换默认工作库', data: { activeBackup: resolved.safe } });
});

app.get('/api/sales', requireAuth, (req, res) => {
  const sales = readJsonSafe(req.storeCtx.salesFile, []);
  res.json({ code: 0, data: Array.isArray(sales) ? sales.slice(0, 300) : [] });
});

app.post('/api/sales', requireAuth, (req, res) => {
  try {
    const record = req.body;
    if (!record || !Array.isArray(record.items) || record.items.length === 0) {
      return res.status(400).json({ code: 1, message: '缺少收银明细' });
    }
    const sales = readJsonSafe(req.storeCtx.salesFile, []);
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
    writeJsonAtomic(req.storeCtx.salesFile, next);
    res.json({ code: 0, message: '收银记录已保存', data: entry });
  } catch (error) {
    res.status(500).json({ code: 1, message: '保存收银记录失败' });
  }
});

// 免费在线多模态整图商品分析（魔搭 Qwen3.8-Flash-Next / 备用 Qwen3.8-27B）
app.post('/api/vision/analyze-batch', requireAuth, async (req, res) => {
  try {
    if (!MODELSCOPE_API_KEY) {
      return res.status(503).json({ code: 1, message: '服务端尚未配置 MODELSCOPE_API_KEY，当前仅支持端侧离线识别' });
    }
    const providerQueue = MODELSCOPE_VISION_MODELS.map((m) => ({
      provider: 'modelscope',
      url: MODELSCOPE_API_URL,
      apiKey: MODELSCOPE_API_KEY,
      model: m,
    }));
    const rawImg = String(req.body?.imageBase64 || '').trim();
    if (!rawImg) {
      return res.status(400).json({ code: 1, message: '缺少图片数据' });
    }
    if (rawImg.length > 8 * 1024 * 1024) {
      return res.status(413).json({ code: 1, message: '图片体积过大，请压缩后再试' });
    }
    const imageUrl = rawImg.startsWith('data:image/') ? rawImg : `data:image/jpeg;base64,${rawImg}`;
    const existingCategories = Array.isArray(req.body?.existingCategories)
      ? req.body.existingCategories.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 40)
      : [];

    const catHint = existingCategories.length
      ? `店铺现有分类：${existingCategories.join('、')}。若商品属于现有分类请优先复用；若属于全新商品品类，请给出简洁合理的中文新品类名（如：茶饮、日用百货、杯具、数码配件、办公文具等）。`
      : '请为每件商品给出简洁合理的中文分类名（如：饮料、零食、茶饮、日化、日用百货、杯具等）。';

    const prompt = `你是专业零售/便利店商品上架识别专家。请仔细观察照片，找出画面中所有真正需要上架的待售商品或日用品，严格遵守以下规则：
1. **严格忽略背景与办公设备**：笔记本电脑、显示器/屏幕、键盘、鼠标、电源适配器/充电器、网线/数据线、插线板、桌子、椅子、人手/人物，绝对不要列为商品。
2. **准确命名，严禁编造**：优先准确读取包装上真实印刷的品牌与品名（如「益达无糖口香糖」「嘉木东来 凤凰单丛茶」）；看不清文字的日用品用客观名称（如「黑色随行杯」「透明袋装抽纸」「橙色包装抽纸」「红绿包装零食袋」），绝不猜测不存在的品牌或口味。
3. **货架同款去重合并**：如果货架上并排摆放着多瓶/多盒完全相同的商品（如一排同口味可乐、同款豆浆），**每款只输出画面中最清晰、最完整正面的 1 件代表商品**，不要重复列出同款；单张图最多输出 35 件最具代表性的不同商品。
4. **分类建议**：${catHint}
5. **精准定位**：为每件商品输出 0~1000 归一化边界框 bbox_2d=[xmin, ymin, xmax, ymax]（紧贴商品外边缘，不要框进旁边的电脑或杂物）。
6. 仅输出严格 JSON（不要 Markdown 代码块或额外解释）：
{
  "scene": "一句话概括照片整体内容",
  "items": [
    {
      "name": "完整商品名称",
      "category": "建议分类名",
      "specs": [{"key": "规格或口味", "value": "真实可见的值"}],
      "bbox_2d": [xmin, ymin, xmax, ymax],
      "confidence": 0.95
    }
  ]
}`;

    // 截断 JSON 容错抢救解析：即使超密集货架触发 token 上限，也能提取前面已完整输出的商品
    function parseVisionJsonWithRescue(rawText) {
      const cleaned = String(rawText || '')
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
        if (ch === '"') {
          inStr = true;
        } else if (ch === '{') {
          if (depth === 0) objStart = i;
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0 && objStart >= 0) {
            try {
              const parsed = JSON.parse(body.slice(objStart, i + 1));
              if (parsed && typeof parsed === 'object' && parsed.name) {
                rescued.push(parsed);
              }
            } catch {}
            objStart = -1;
          }
        } else if (ch === ']' && depth === 0) {
          break;
        }
      }
      return rescued.length > 0 ? { scene, items: rescued } : null;
    }

    const DISTRACTOR_NAME_RE = /^(笔记本电脑|笔记本|台式电脑|电脑|显示器|电脑屏幕|屏幕|键盘|鼠标|插线板|排插|电源适配器|充电器|数据线|网线|桌子|办公桌|椅子|人手|人物|手臂|手指)$/;

    let lastErr = '';
    for (const target of providerQueue) {
      const { url, apiKey, model } = target;
      let attempt = 0;
      while (attempt < 2) {
        attempt++;
        const controller = new AbortController();
        const timeoutMs = 45000;
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const payload = {
            model,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'image_url', image_url: { url: imageUrl } },
                  { type: 'text', text: prompt },
                ],
              },
            ],
            temperature: 0.1,
            max_tokens: 4096,
            enable_thinking: false,
          };
          const resp = await fetch(url, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
          clearTimeout(timer);

          const text = await resp.text();
          if (resp.status === 429 && attempt < 2) {
            lastErr = `${model} HTTP 429`;
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          if (!resp.ok) {
            lastErr = `${model} HTTP ${resp.status}`;
            break;
          }
          const parsedResp = JSON.parse(text);
          const content = String(parsedResp?.choices?.[0]?.message?.content || '').trim();
          const resultObj = parseVisionJsonWithRescue(content);
          if (!resultObj) {
            lastErr = `${model} 返回内容非 JSON`;
            break;
          }

          const rawItems = Array.isArray(resultObj.items) ? resultObj.items : [];
          const seenNorm = new Set();
          const items = rawItems
            .map((it) => {
              const name = String(it?.name || '').trim();
              if (!name || DISTRACTOR_NAME_RE.test(name)) return null;
              const norm = name.toLowerCase().replace(/\s+/g, '');
              if (seenNorm.has(norm)) return null;
              seenNorm.add(norm);
              const b = Array.isArray(it?.bbox_2d) && it.bbox_2d.length === 4 ? it.bbox_2d.map(Number) : null;
              let box = { x: 0, y: 0, w: 1, h: 1 };
              if (b && b.every((n) => Number.isFinite(n))) {
                const xmin = Math.max(0, Math.min(1000, b[0])) / 1000;
                const ymin = Math.max(0, Math.min(1000, b[1])) / 1000;
                const xmax = Math.max(0, Math.min(1000, b[2])) / 1000;
                const ymax = Math.max(0, Math.min(1000, b[3])) / 1000;
                if (xmax > xmin + 0.02 && ymax > ymin + 0.02) {
                  box = { x: xmin, y: ymin, w: xmax - xmin, h: ymax - ymin };
                }
              }
              let specs = Array.isArray(it?.specs)
                ? it.specs
                    .map((s) => ({ key: String(s?.key || '').trim(), value: String(s?.value || '').trim() }))
                    .filter((s) => s.key && s.value)
                    .slice(0, 6)
                : [];
              if (specs.length === 0 && typeof it?.spec === 'string' && it.spec.trim()) {
                specs = [{ key: '规格', value: it.spec.trim() }];
              }
              return {
                name,
                category: String(it?.category || '').trim(),
                attrs: specs,
                box,
                confidence: Number(it?.confidence) || 0.9,
              };
            })
            .filter(Boolean)
            .map((it, idx) => ({ index: idx + 1, ...it }));

          return res.json({
            code: 0,
            data: {
              model,
              scene: String(resultObj.scene || '').trim(),
              items,
            },
          });
        } catch (err) {
          clearTimeout(timer);
          lastErr = `${model}: ${err?.name === 'AbortError' ? '请求超时' : err?.message || '调用失败'}`;
          break;
        }
      }
    }

    return res.status(502).json({ code: 1, message: `在线 AI 识别暂不可用（${lastErr || '服务繁忙'}），已保留本地离线结果` });
  } catch (error) {
    return res.status(500).json({ code: 1, message: '在线 AI 识别异常' });
  }
});

// ---------------- 单条调试会话上传/读取/清除（仅保留最新一条，每次覆盖清除上一次） ----------------
const DEBUG_SENSITIVE_KEY_RE = /password|passwd|secret|token|authorization|apikey|api_key|cookie|credential/i;
const DEBUG_MAX_BYTES = 3 * 1024 * 1024; // 3MB 上限

function sanitizeDebugPayload(val, depth = 0) {
  if (val === null || val === undefined) return val;
  if (depth > 8) return '[MaxDepth]';
  if (typeof val === 'string') {
    if (val.startsWith('data:image/')) {
      return `[IMAGE_BASE64_OMITTED:${val.length}]`;
    }
    return val.length > 4000 ? `${val.slice(0, 4000)}...(len=${val.length})` : val;
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 2000).map((item) => sanitizeDebugPayload(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).slice(0, 100)) {
      out[k] = DEBUG_SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : sanitizeDebugPayload(val[k], depth + 1);
    }
    return out;
  }
  return String(val);
}

app.post('/api/debug/session', requireAuth, (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ code: 1, message: '调试数据格式无效' });
    }
    const rawStr = JSON.stringify(body);
    if (Buffer.byteLength(rawStr, 'utf-8') > DEBUG_MAX_BYTES) {
      return res.status(413).json({ code: 1, message: '调试数据体积超过 3MB 上限' });
    }

    const sanitized = sanitizeDebugPayload(body, 0);
    // 仅允许顶层 debugThumbnail 保存 1 张轻量调试缩略图（<= 240KB JPEG/WebP），用于问题复现排错，下次上传自动覆盖清除
    if (
      typeof body.debugThumbnail === 'string' &&
      /^data:image\/(?:jpeg|jpg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(body.debugThumbnail) &&
      body.debugThumbnail.length <= 240 * 1024
    ) {
      sanitized.debugThumbnail = body.debugThumbnail;
    } else if (sanitized && typeof sanitized === 'object') {
      delete sanitized.debugThumbnail;
    }
    // 仅允许顶层 debugResultShot 保存 1 张调试模式自动截取的「识图结果带框长图」（<= 360KB JPEG/WebP），下次上传自动覆盖清除
    if (
      typeof body.debugResultShot === 'string' &&
      /^data:image\/(?:jpeg|jpg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(body.debugResultShot) &&
      body.debugResultShot.length <= 360 * 1024
    ) {
      sanitized.debugResultShot = body.debugResultShot;
    } else if (sanitized && typeof sanitized === 'object') {
      delete sanitized.debugResultShot;
    }
    const receivedAt = new Date().toISOString();
    const record = {
      ...sanitized,
      receivedAt,
      uploadedBy: req.user?.username || '',
      merchantId: req.user?.id || '',
      storeId: req.storeCtx?.storeId || '',
    };

    if (!fs.existsSync(DEBUG_DIR)) fs.mkdirSync(DEBUG_DIR, { recursive: true });
    const tmpName = `latest_session.${process.pid}.${Date.now()}.tmp`;
    const tmpPath = path.join(DEBUG_DIR, tmpName);
    const serialized = JSON.stringify(record, null, 2);
    fs.writeFileSync(tmpPath, serialized, 'utf-8');

    // 清除历史旧文件，确保目录内永远仅保留最新 1 条调试数据
    for (const f of fs.readdirSync(DEBUG_DIR)) {
      if (f !== tmpName) {
        try { fs.unlinkSync(path.join(DEBUG_DIR, f)); } catch {}
      }
    }
    fs.renameSync(tmpPath, DEBUG_LATEST_FILE);

    const sizeBytes = Buffer.byteLength(serialized, 'utf-8');
    const eventCount = Array.isArray(record.events) ? record.events.length : 0;
    return res.json({
      code: 0,
      data: {
        sessionId: record.sessionId || '',
        receivedAt,
        eventCount,
        sizeBytes,
      },
    });
  } catch (err) {
    console.error('[debug] save session failed:', err.message);
    return res.status(500).json({ code: 1, message: '保存调试数据失败' });
  }
});

app.get('/api/debug/session', requireAuth, (req, res) => {
  try {
    if (!fs.existsSync(DEBUG_LATEST_FILE)) {
      return res.json({ code: 0, data: null });
    }
    const data = JSON.parse(fs.readFileSync(DEBUG_LATEST_FILE, 'utf-8'));
    return res.json({ code: 0, data });
  } catch (err) {
    return res.status(500).json({ code: 1, message: '读取调试数据失败' });
  }
});

app.delete('/api/debug/session', requireAuth, (req, res) => {
  try {
    if (fs.existsSync(DEBUG_DIR)) {
      for (const f of fs.readdirSync(DEBUG_DIR)) {
        try { fs.unlinkSync(path.join(DEBUG_DIR, f)); } catch {}
      }
    }
    return res.json({ code: 0, message: '已清除调试数据' });
  } catch (err) {
    return res.status(500).json({ code: 1, message: '清除调试数据失败' });
  }
});

// 鉴权保护的图片读取（按当前登录商家 + 门店隔离，防止跨账号访问）
app.get('/api/images/:backupName/images/:filename', requireAuth, (req, res) => {
  const { backupsDir } = req.storeCtx;
  const resolved = resolveBackupDirIn(backupsDir, req.params.backupName);
  const safeFile = sanitizeName(req.params.filename);
  if (!resolved || !safeFile) return res.status(400).end();
  const imgPath = path.resolve(resolved.full, 'images', safeFile);
  const imgRoot = path.resolve(resolved.full, 'images') + path.sep;
  if (!imgPath.startsWith(imgRoot) || !fs.existsSync(imgPath)) {
    return res.status(404).end();
  }
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(imgPath);
});

// APK 公开下载
app.use('/downloads', express.static(DOWNLOADS_DIR));

// 静态托管新版 Web 应用
if (fs.existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/downloads/')) return next();
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexPath)) return res.sendFile(indexPath);
    next();
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log('========================================');
  console.log('东秀商品管理系统 v2.1 (多商家多门店版) 已启动');
  console.log(`端口: ${PORT}`);
  console.log(`旧主店备份目录: ${LEGACY_BACKUPS_DIR}`);
  console.log(`多商家数据目录: ${MERCHANTS_DIR}`);
  console.log(`短信模式: ${SMS_PROVIDER === 'webhook' && SMS_WEBHOOK_URL ? 'Webhook 真实短信' : '内置演示验证码'}`);
  console.log('========================================');
});
