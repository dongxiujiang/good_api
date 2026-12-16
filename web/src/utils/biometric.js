import { Capacitor } from '@capacitor/core';
import { NativeBiometric } from '@capgo/capacitor-native-biometric';

const BIOMETRIC_SERVER = 'dongxiu.fun';
const BIOMETRIC_META_KEY = 'dx_biometric_meta_v1';

export function getBiometricMeta() {
  try {
    const raw = localStorage.getItem(BIOMETRIC_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveBiometricMeta(meta) {
  try {
    localStorage.setItem(BIOMETRIC_META_KEY, JSON.stringify(meta));
  } catch {}
}

export function clearBiometricMeta() {
  try {
    localStorage.removeItem(BIOMETRIC_META_KEY);
  } catch {}
}

export function updateBiometricUserSnapshot(user, currentStoreId = '') {
  const meta = getBiometricMeta();
  if (!meta || !user) return;
  const sameUser =
    (meta.userId && user.id && meta.userId === user.id) ||
    (meta.username && user.username && meta.username === user.username);
  if (!sameUser) return;
  saveBiometricMeta({
    ...meta,
    userId: user.id || meta.userId,
    username: user.username || meta.username,
    merchantName: user.merchantName || meta.merchantName,
    userSnapshot: user,
    currentStoreId: currentStoreId || meta.currentStoreId || '',
    updatedAt: Date.now(),
  });
}

export async function checkBiometricStatus() {
  if (!Capacitor.isNativePlatform()) {
    return { supported: false, saved: false, meta: null };
  }
  try {
    const avail = await NativeBiometric.isAvailable({ useFallback: true });
    if (!avail?.isAvailable) {
      return { supported: false, saved: false, meta: null };
    }
    let saved = false;
    try {
      const res = await NativeBiometric.isCredentialsSaved({ server: BIOMETRIC_SERVER });
      saved = Boolean(res?.isSaved);
    } catch {
      saved = Boolean(getBiometricMeta());
    }
    const meta = saved ? getBiometricMeta() : null;
    return {
      supported: true,
      saved: Boolean(saved && meta),
      biometryType: avail.biometryType,
      meta,
    };
  } catch {
    return { supported: false, saved: false, meta: null };
  }
}

export async function bindBiometricLogin({ account, password, user, currentStoreId = '' }) {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('仅安卓客户端支持指纹绑定');
  }
  if (!account || !password) {
    throw new Error('缺少账号或密码，无法绑定指纹');
  }
  const avail = await NativeBiometric.isAvailable({ useFallback: true });
  if (!avail?.isAvailable) {
    throw new Error('当前设备未开启指纹或生物识别锁屏');
  }
  await NativeBiometric.verifyIdentity({
    title: '绑定指纹快捷登录',
    subtitle: '东秀商品管理',
    description: '请验证指纹以绑定当前商家账号',
    negativeButtonText: '取消',
    useFallback: true,
    maxAttempts: 3,
  });
  await NativeBiometric.setCredentials({
    server: BIOMETRIC_SERVER,
    username: String(account).trim(),
    password: String(password),
  });
  saveBiometricMeta({
    account: String(account).trim(),
    userId: user?.id || '',
    username: user?.username || '',
    merchantName: user?.merchantName || '',
    userSnapshot: user || null,
    currentStoreId: currentStoreId || '',
    updatedAt: Date.now(),
  });
}

export async function unbindBiometricLogin() {
  clearBiometricMeta();
  if (!Capacitor.isNativePlatform()) return;
  try {
    await NativeBiometric.deleteCredentials({ server: BIOMETRIC_SERVER });
  } catch {}
}

export async function verifyAndReadBiometricCredentials() {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('仅安卓客户端支持指纹登录');
  }
  const avail = await NativeBiometric.isAvailable({ useFallback: true });
  if (!avail?.isAvailable) {
    throw new Error('当前设备暂不支持指纹识别');
  }
  await NativeBiometric.verifyIdentity({
    title: '指纹快捷登录',
    subtitle: '东秀商品管理',
    description: '请验证指纹进入门店工作台',
    negativeButtonText: '取消',
    useFallback: true,
    maxAttempts: 3,
  });
  const creds = await NativeBiometric.getCredentials({ server: BIOMETRIC_SERVER });
  const meta = getBiometricMeta();
  if (!creds?.username || !creds?.password) {
    throw new Error('未找到已绑定的指纹凭证，请使用密码登录后重新绑定');
  }
  return {
    account: creds.username,
    password: creds.password,
    meta,
  };
}
