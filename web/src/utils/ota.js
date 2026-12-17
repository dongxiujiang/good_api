import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { showConfirmDialog } from 'vant';
import { store, showToast } from './store.js';

const OTA_SHA_KEY = 'dx_ota_applied_sha';
let checking = false;

export async function initOta() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    // 必须尽早通知原生插件当前包加载成功，否则 10 秒后会自动回滚到上一可用版本
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    console.warn('[ota] notifyAppReady failed:', err?.message || err);
  }
  // 打开软件后立即在后台静默检查更新，不阻塞首屏渲染
  setTimeout(() => {
    checkOtaUpdate({ manual: false });
  }, 500);
}

export async function checkOtaUpdate({ manual = false } = {}) {
  if (!Capacitor.isNativePlatform()) {
    if (manual) showToast('网页端刷新页面即可获取最新版本', 'info');
    return;
  }
  if (!manual && store.batchRecognizeOpen) return;
  if (checking) return;
  checking = true;

  try {
    const base = String(store.apiBase || 'https://dongxiu.fun').replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const resp = await fetch(`${base}/api/app-ota/latest?_t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    const json = await resp.json().catch(() => null);
    const remote = json?.data;
    if (!json || json.code !== 0 || !remote?.available || !remote?.url) {
      if (manual) showToast('当前已是最新版本', 'success');
      return;
    }

    const currentInfo = await CapacitorUpdater.current().catch(() => null);
    const currentBundle = currentInfo?.bundle;
    const isBuiltin = !currentBundle || currentBundle.id === 'builtin';
    const builtinCommit = typeof __WEB_BUILD_COMMIT__ !== 'undefined' ? __WEB_BUILD_COMMIT__ : '';
    const appliedSha = localStorage.getItem(OTA_SHA_KEY) || '';

    // 如果当前是 builtin 且编译 commit 与远端一致，或已应用过同 sha256 的热更新包，则无需重复下载
    if (isBuiltin && builtinCommit && remote.commit && builtinCommit === remote.commit) {
      if (manual) showToast(`当前已是最新版本（v${remote.version}）`, 'success');
      return;
    }
    if (!isBuiltin && appliedSha && remote.sha256 && appliedSha === remote.sha256) {
      if (manual) showToast(`当前已是最新版本（v${remote.version}）`, 'success');
      return;
    }
    if (currentBundle?.version && currentBundle.version === remote.version) {
      if (manual) showToast(`当前已是最新版本（v${remote.version}）`, 'success');
      return;
    }

    if (manual) showToast(`发现新版本 v${remote.version}，正在下载...`, 'info');

    if (!remote.sha256) {
      if (manual) showToast('更新包缺少校验信息，请稍后重试', 'error');
      return;
    }

    const bundleUrl = remote.url.startsWith('http') ? remote.url : `${base}${remote.url}`;
    const bundle = await CapacitorUpdater.download({
      url: bundleUrl,
      version: remote.version,
      checksum: String(remote.sha256).toLowerCase(),
    });

    if (remote.sha256) {
      localStorage.setItem(OTA_SHA_KEY, remote.sha256);
    }

    // 打开软件时的自动检查：全程静默下载并生效，不弹确认框打断用户
    if (!manual) {
      if (!store.batchRecognizeOpen && store.activeTab !== 'add') {
        await CapacitorUpdater.set({ id: bundle.id });
      } else {
        await CapacitorUpdater.next({ id: bundle.id });
      }
      return;
    }

    const sizeMb = remote.size ? `${(remote.size / 1024).toFixed(0)} KB` : '';
    const msg = [
      `新版本 v${remote.version}${sizeMb ? ` (${sizeMb})` : ''} 已下载完成。`,
      remote.notes ? `更新说明：${remote.notes}` : '',
      '点击“立即更新”将重启应用生效；点击“稍后”将在下次打开时自动更新。',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await showConfirmDialog({
        title: '发现热更新',
        message: msg,
        confirmButtonText: '立即更新',
        cancelButtonText: '稍后',
        confirmButtonColor: '#059669',
      });
      await CapacitorUpdater.set({ id: bundle.id });
    } catch {
      // 用户选择“稍后”：设为下次冷启动自动生效，不打断当前收银/查价操作
      await CapacitorUpdater.next({ id: bundle.id });
      showToast('已就绪，将在下次打开应用时自动更新', 'success');
    }
  } catch (err) {
    if (manual) {
      showToast(`检查更新失败：${err?.message || '请检查网络连接'}`, 'error');
    }
  } finally {
    checking = false;
  }
}
