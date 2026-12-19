<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h2 class="page-title">⚙️ 设置</h2>
        <p class="page-sub">
          离线视觉大模型管理、默认识别模式、云端备份与同步设置
        </p>
      </div>
      <div class="head-actions">
        <button class="btn btn-outline" @click="onRefresh">🔄 刷新状态</button>
      </div>
    </div>

    <!-- 识别模式与离线大模型管理 -->
    <div class="card section-card">
      <div class="row-between">
        <h3>AI 识别模式与离线大模型</h3>
        <span class="muted-sm">魔搭国内源 · 6线程加速 · 断点续传</span>
      </div>

      <!-- 模型存储目录（卸载不删 / 重装自动检测） -->
      <div v-if="isNativeApp" class="vlm-storage-bar">
        <template v-if="vlmStatus.persistentStorageGranted">
          <span class="vlm-storage-ok">✓ 卸载保留目录已就绪：<code>Download/DongxiuStore/vlm_models</code>（卸载重装不丢模型）</span>
          <button type="button" class="btn-sm" @click="onScanLocalModels">重新扫描</button>
        </template>
        <template v-else>
          <span class="vlm-storage-warn">
            建议开启「所有文件访问权限」，模型将存到公共目录 <code>Download/DongxiuStore/vlm_models</code>，卸载重装自动识别免重下。
          </span>
          <button type="button" class="btn-sm btn-primary" @click="onEnablePersistentStorage">
            开启卸载保留 &amp; 扫描已有模型
          </button>
        </template>
      </div>

      <div class="vlm-section-label" style="margin-top: 12px">拍照默认使用</div>
      <div class="vlm-mode-bar">
        <button
          type="button"
          :class="['vlm-mode-pill', visionPrefs.defaultMode === 'online' && 'active']"
          @click="setDefaultMode('online')"
        >
          在线 AI
        </button>
        <button
          type="button"
          :class="['vlm-mode-pill', visionPrefs.defaultMode === 'offline-vlm' && 'active']"
          @click="setDefaultMode('offline-vlm')"
        >
          离线大模型{{ downloadedVlmShort ? ` (${downloadedVlmShort})` : '' }}
        </button>
        <button
          type="button"
          :class="['vlm-mode-pill', visionPrefs.defaultMode === 'offline-fast' && 'active']"
          @click="setDefaultMode('offline-fast')"
        >
          极速框选
        </button>
      </div>

      <div class="vlm-section-label" style="margin-top: 14px">可选下载离线视觉大模型（MiniCPM-V / Qwen3.5 单品兜底）</div>
      <div v-if="!isNativeApp" class="vlm-warn-tip">
        离线视觉大模型仅支持在安卓客户端内下载与运行，网页端默认使用在线 AI。
      </div>
      <div v-else-if="!vlmStatus.nativeReady" class="vlm-warn-tip">
        当前 APK 尚未包含离线大模型引擎，请先更新到 v2.2.0 以上安卓客户端。
      </div>

      <div class="vlm-model-list">
        <div v-for="m in vlmStatus.models" :key="m.id" class="vlm-model-item">
          <div class="vlm-model-head">
            <div class="vlm-model-name">
              <span>{{ m.name }}</span>
              <span v-if="m.recommendTag" class="vlm-rec-tag">{{ m.recommendTag }}</span>
            </div>
            <span :class="['vlm-status-pill', m.downloaded ? 'ok' : (m.diskBytes > 0 ? 'warn' : 'idle')]">
              {{ m.downloaded ? `已下载 (${formatGb(m.diskBytes || m.approxBytes)})` : (m.diskBytes > 0 ? `残留未完成 (${formatGb(m.diskBytes)})` : '未下载') }}
            </span>
          </div>
          <div class="muted-sm" style="margin: 4px 0 8px">{{ m.subtitle }}</div>
          <div v-if="!m.downloaded && m.diskBytes > 0" class="muted-sm" style="color: #b45309; margin: -2px 0 8px">
            ⚠️ 检测到残留文件约 {{ formatGb(m.diskBytes) }}{{ m.incompleteReason ? `（${m.incompleteReason}）` : '' }}，可续传下载或点击清理释放空间
          </div>

          <div v-if="vlmProgress.active && vlmProgress.modelId === m.id" class="vlm-prog-wrap">
            <div class="vlm-prog-bar">
              <div class="vlm-prog-fill" :style="{ width: `${vlmProgress.percent}%` }"></div>
            </div>
            <div class="vlm-prog-text">
              <span>
                {{ vlmProgress.currentFile }} · {{ vlmProgress.percent }}%
                <template v-if="vlmProgress.speedBytesPerSec > 0">
                  · {{ formatSpeed(vlmProgress.speedBytesPerSec) }}
                  <template v-if="vlmProgress.threads > 1">（{{ vlmProgress.threads }}线程）</template>
                </template>
              </span>
              <button type="button" class="btn-sm" @click="onCancelVlmDownload">取消</button>
            </div>
          </div>

          <div v-else class="vlm-model-actions">
            <template v-if="m.downloaded">
              <button
                type="button"
                :class="['btn-sm', visionPrefs.preferredVlmModel === m.id ? 'btn-primary' : '']"
                @click="selectPreferredVlm(m.id)"
              >
                {{ visionPrefs.preferredVlmModel === m.id ? '✓ 当前默认离线模型' : '设为离线默认' }}
              </button>
              <button type="button" class="btn-sm btn-danger-outline" @click="onDeleteVlmModel(m.id)">删除模型</button>
            </template>
            <template v-else>
              <button
                type="button"
                class="btn-sm btn-primary"
                :disabled="vlmProgress.active || !isNativeApp"
                @click="onDownloadVlmModel(m.id)"
              >
                {{ m.diskBytes > 0 ? `继续下载（${formatGb(m.approxBytes)}）` : `下载模型（${formatGb(m.approxBytes)}）` }}
              </button>
              <button
                v-if="m.diskBytes > 0"
                type="button"
                class="btn-sm btn-danger-outline"
                :disabled="vlmProgress.active || !isNativeApp"
                @click="onDeleteVlmModel(m.id)"
              >
                清理残留 ({{ formatGb(m.diskBytes) }})
              </button>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- 调试模式（一开一关为一条完整记录，覆盖清除上一次） -->
    <div class="card section-card">
      <div class="row-between">
        <h3>🐞 调试模式（问题排查录制）</h3>
        <span :class="['status-pill', debugState.active ? 'offline' : 'online']" :style="debugState.active ? 'background:#fee2e2;color:#b91c1c' : ''">
          {{ debugState.active ? `● 录制中（${debugState.eventCount} 条）` : '未开启' }}
        </span>
      </div>
      <p class="muted-sm" style="margin: 6px 0 12px">
        开启后记录所有操作、识图耗时、离线大模型输出与异常日志（自动脱敏且不传原图）；关闭时自动上传服务器并<strong>覆盖清除上一次</strong>调试数据，仅保留最新 1 条。
      </p>
      <div class="row-gap wrap">
        <button
          v-if="!debugState.active"
          type="button"
          class="btn btn-primary"
          :disabled="debugState.uploading"
          @click="onToggleDebugMode()"
        >
          🔴 开启调试录制
        </button>
        <button
          v-else
          type="button"
          class="btn btn-danger-outline"
          :disabled="debugState.uploading"
          @click="onToggleDebugMode()"
        >
          {{ debugState.uploading ? '正在上传...' : '⏹ 关闭并上传本次调试数据' }}
        </button>
      </div>
      <div v-if="debugState.pendingSession && !debugState.active" class="vlm-storage-bar" style="margin-top: 10px">
        <span class="vlm-storage-warn">
          本地有 1 条未上传的调试记录（{{ debugState.pendingEventCount }} 条事件{{ debugState.lastError ? `，原因：${debugState.lastError}` : '' }}）
        </span>
        <button type="button" class="btn-sm btn-primary" :disabled="debugState.uploading" @click="onRetryDebugUpload()">
          重试上传
        </button>
        <button type="button" class="btn-sm" :disabled="debugState.uploading" @click="onDiscardPendingDebug()">
          丢弃
        </button>
      </div>
      <div v-if="debugState.lastUploadedAt" class="muted-sm" style="margin-top: 8px">
        最近一次已上传：{{ formatDebugTime(debugState.lastUploadedAt) }} · {{ debugState.lastUploadCount }} 条事件 · {{ (debugState.lastUploadSize / 1024).toFixed(1) }} KB
      </div>
    </div>

    <!-- 服务器连接与双模设置 -->
    <div class="card section-card">
      <div class="row-between">
        <h3>服务器与同步模式</h3>
        <span :class="['status-pill', store.serverOnline ? 'online' : 'offline']">
          {{ store.serverOnline ? '● 服务器在线' : '● 离线模式' }}
        </span>
      </div>
      <div class="form-grid" style="margin-top: 12px">
        <div class="form-item">
          <label class="field-label">后端服务器地址（网页同源留空即可，安卓填 https://dongxiu.fun）</label>
          <div class="row-gap">
            <input v-model="apiBaseInput" type="text" class="input" placeholder="https://dongxiu.fun" />
            <button class="btn btn-outline" @click="saveApiBase">保存并测试</button>
          </div>
        </div>
        <div class="form-item">
          <label class="field-label">保存策略</label>
          <label class="checkbox-label" style="margin-top: 8px">
            <input type="checkbox" :checked="store.autoCloudSave" @change="toggleAutoCloud" />
            <span>编辑商品后自动同步到当前云端工作库（网页端推荐开启，安卓离线可关闭）</span>
          </label>
        </div>
      </div>
    </div>

    <!-- 上传 / 新建云端备份 -->
    <div class="card section-card">
      <h3>上传当前数据到云端</h3>
      <p class="muted-sm" style="margin: 6px 0 12px">
        当前本地共有 <strong>{{ store.goodsList.length }}</strong> 件商品、<strong>{{ store.categories.length }}</strong> 个分类。可覆盖原备份名或输入新备份名另存。
      </p>
      <div class="row-gap wrap">
        <input
          v-model="backupNameInput"
          type="text"
          class="input"
          style="max-width: 320px"
          placeholder="输入备份名称（例如：店里库存_2026）"
        />
        <label class="checkbox-label">
          <input v-model="uploadImagesFlag" type="checkbox" />
          <span>同时上传本地新图片</span>
        </label>
        <button class="btn btn-primary" :disabled="store.syncing" @click="onUpload">
          ⬆️ 上传到云端
        </button>
      </div>
    </div>

    <!-- 云端备份列表（旧数据源全部保留可见） -->
    <div class="card section-card">
      <div class="row-between" style="margin-bottom: 12px">
        <h3>云端历史备份（{{ store.backups.length }}）</h3>
        <span class="muted-sm">点击“切换”直接在线管理，“合并”按 ID 合并到本地</span>
      </div>

      <div v-if="!store.serverOnline" class="muted-sm">未连接到服务器，请检查网络或服务器地址。</div>
      <div v-else-if="store.backups.length === 0" class="muted-sm">云端暂无备份记录。</div>

      <div v-else class="backup-list">
        <div v-for="b in store.backups" :key="b.name" :class="['backup-row', b.name === store.activeBackup && 'active']">
          <div class="flex-1">
            <div class="row-gap">
              <strong>{{ b.name }}</strong>
              <span v-if="b.name === store.activeBackup" class="tag green">当前工作库</span>
              <span v-if="b.isActive" class="tag">默认</span>
            </div>
            <div class="muted-sm">
              商品 {{ b.count }} 件 · 图片 {{ b.imageCount || 0 }} 张 · 更新时间 {{ b.time || '--' }}
            </div>
          </div>
          <div class="row-gap wrap">
            <button class="btn-sm btn-primary" :disabled="store.syncing" @click="onLoad(b.name, 'replace')">
              切换加载
            </button>
            <button class="btn-sm" :disabled="store.syncing" @click="onLoad(b.name, 'merge')">
              合并到本地
            </button>
            <button
              v-if="store.isNative"
              class="btn-sm"
              :disabled="store.syncing"
              title="下载商品并把图片离线缓存到手机"
              @click="onLoad(b.name, 'merge', true)"
            >
              离线缓存图文
            </button>
            <button class="btn-sm btn-danger-outline" :disabled="store.syncing" @click="onDelete(b.name)">
              删除
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- 离线 JSON 导入导出 & Android APK 下载 -->
    <div class="card section-card">
      <h3>离线文件与安卓客户端</h3>
      <div class="row-gap wrap" style="margin-top: 10px">
        <button class="btn btn-outline" @click="exportJson">⬇️ 导出本地 JSON 备份</button>
        <button class="btn btn-outline" @click="jsonInput?.click()">⬆️ 导入 JSON 备份</button>
        <button v-if="store.isNative" class="btn btn-outline" @click="onCheckUpdate">🔄 检查应用更新</button>
        <a
          v-if="!store.isNative && store.appInfo?.available"
          :href="apkDownloadUrl"
          download="DongxiuStore.apk"
          class="btn btn-primary"
        >
          📱 下载新版安卓 APK ({{ (store.appInfo.size / 1048576).toFixed(1) }} MB)
        </a>
      </div>
      <input ref="jsonInput" type="file" accept=".json,application/json" style="display: none" @change="onImportJson" />
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import {
  store,
  refreshServerState,
  loadBackupFromCloud,
  saveCurrentToCloud,
  deleteCloudBackup,
  updateSettings,
  showToast,
} from '../utils/store.js';
import { kvSet } from '../utils/db.js';
import { checkOtaUpdate } from '../utils/ota.js';
import {
  debugState,
  startDebugSession,
  stopAndUploadDebugSession,
  retryUploadPendingDebugSession,
  discardPendingDebugSession,
} from '../utils/debugRecorder.js';
import {
  getVisionPrefs,
  saveVisionPrefs,
  getVlmModelsStatus,
  downloadVlmModel,
  cancelVlmDownload,
  deleteVlmModel,
  requestPersistentModelStorage,
  formatVlmShortName,
  formatVlmLabel,
} from '../utils/localVision.js';

const isNativeApp = Capacitor.isNativePlatform();
const visionPrefs = ref(getVisionPrefs());
const vlmStatus = ref({
  nativeReady: false,
  downloading: false,
  activeDownloadModelId: '',
  loadedModelId: '',
  persistentStorageGranted: false,
  modelStorageDir: '',
  models: [],
});
const vlmProgress = ref({
  active: false,
  modelId: '',
  percent: 0,
  currentFile: '',
  speedBytesPerSec: 0,
  threads: 6,
});
let appStateHandle = null;

function formatSpeed(bps) {
  const n = Number(bps) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB/s`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB/s`;
  return `${n} B/s`;
}

const downloadedVlmShort = computed(() => {
  const list = vlmStatus.value.models || [];
  const pref = list.find((m) => m.id === visionPrefs.value.preferredVlmModel && m.downloaded);
  if (pref) return formatVlmShortName(pref.id);
  const any = list.find((m) => m.downloaded);
  if (any) return formatVlmShortName(any.id);
  return '';
});

function formatGb(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 GB';
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function refreshVlmStatus() {
  try {
    const st = await getVlmModelsStatus();
    if (st) vlmStatus.value = st;
  } catch {}
}

function setDefaultMode(mode) {
  visionPrefs.value = saveVisionPrefs({ defaultMode: mode });
  const hasAny = (vlmStatus.value.models || []).some((m) => m.downloaded);
  if (mode === 'offline-vlm' && !hasAny) {
    showToast('已设为默认离线大模型，请在下方下载 2B 或 4B 模型包', 'info', 3000);
  } else {
    const label = mode === 'offline-vlm' ? '离线大模型' : mode === 'offline-fast' ? '极速框选' : '在线 AI';
    showToast(`已切换默认识别模式为「${label}」`, 'success');
  }
}

function selectPreferredVlm(modelId) {
  visionPrefs.value = saveVisionPrefs({ preferredVlmModel: modelId, defaultMode: 'offline-vlm' });
  showToast(`已设为默认离线模型：${formatVlmLabel(modelId)}`, 'success');
}

async function onScanLocalModels() {
  await refreshVlmStatus();
  const ready = (vlmStatus.value.models || []).filter((m) => m.downloaded);
  if (ready.length > 0) {
    showToast(`已检测到本地离线模型：${ready.map((m) => formatVlmShortName(m.id)).join(' / ')}`, 'success');
  } else {
    showToast('暂未扫描到已下载的离线模型', 'info');
  }
}

async function onEnablePersistentStorage() {
  const res = await requestPersistentModelStorage();
  if (res?.granted) {
    await onScanLocalModels();
  } else if (res?.openedSettings) {
    showToast('请在系统页面开启「允许管理所有文件」后返回本页，将自动识别已有模型', 'info', 4000);
  } else {
    showToast('当前系统无需额外授权', 'info');
    await refreshVlmStatus();
  }
}

async function onDownloadVlmModel(modelId) {
  if (vlmProgress.value.active) return;
  if (isNativeApp && !vlmStatus.value.persistentStorageGranted) {
    const goGrant = window.confirm(
      '尚未开启「卸载不删模型」公共目录权限。\n\n点「确定」去开启（推荐，模型存在 Download/DongxiuStore，以后卸载重装无需重下）；\n点「取消」直接下载到应用内部目录。'
    );
    if (goGrant) {
      await onEnablePersistentStorage();
      return;
    }
  }
  vlmProgress.value = { active: true, modelId, percent: 0, currentFile: '正在连接魔搭下载源...', speedBytesPerSec: 0, threads: 6 };
  try {
    const st = await downloadVlmModel(modelId, (ev) => {
      if (ev?.status === 'completed' || ev?.status === 'cancelled' || ev?.status === 'error') {
        vlmProgress.value.active = false;
      } else {
        vlmProgress.value = {
          active: true,
          modelId: ev?.modelId || modelId,
          percent: Number(ev?.percent || 0),
          currentFile: ev?.currentFile || '下载中...',
          speedBytesPerSec: Number(ev?.speedBytesPerSec || 0),
          threads: Number(ev?.threads || 6),
        };
      }
    });
    if (st) vlmStatus.value = st;
    visionPrefs.value = saveVisionPrefs({ preferredVlmModel: modelId, defaultMode: 'offline-vlm' });
    showToast('离线视觉大模型下载完成，已设为默认识别引擎', 'success', 3200);
  } catch (err) {
    showToast(err?.message || '下载未完成', 'info', 3000);
  } finally {
    vlmProgress.value.active = false;
    await refreshVlmStatus();
  }
}

async function onCancelVlmDownload() {
  try {
    await cancelVlmDownload();
  } catch {}
  vlmProgress.value.active = false;
}

async function onDeleteVlmModel(modelId) {
  if (!window.confirm('确定删除该离线模型并释放存储空间？')) return;
  try {
    const st = await deleteVlmModel(modelId);
    if (st) vlmStatus.value = st;
    showToast('已删除离线模型并释放存储空间', 'success');
  } catch (err) {
    showToast(err?.message || '删除失败', 'error');
  }
}

function onCheckUpdate() {
  checkOtaUpdate({ manual: true });
}

function formatDebugTime(iso) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso || '';
  }
}

async function onToggleDebugMode() {
  if (!debugState.active) {
    startDebugSession({
      activeTab: store.activeTab,
      storeId: store.currentStoreId,
      goodsCount: store.goodsList.length,
      visionPrefs: visionPrefs.value,
      vlmStatus: vlmStatus.value,
    });
    showToast('调试模式已开启，现在去操作复现问题，完成后点「结束并上传」', 'info', 3400);
    return;
  }
  const res = await stopAndUploadDebugSession({
    apiBase: store.apiBase,
    token: store.token,
    storeId: store.currentStoreId,
    finalMeta: {
      activeTab: store.activeTab,
      storeId: store.currentStoreId,
      goodsCount: store.goodsList.length,
      visionPrefs: visionPrefs.value,
      vlmStatus: vlmStatus.value,
    },
  });
  if (res.ok) {
    showToast(`调试记录已上传服务器（${res.data?.eventCount || 0} 条，已覆盖旧记录）`, 'success', 3400);
  } else {
    showToast(`上传失败：${res.error || '请检查网络后重试'}`, 'error', 4000);
  }
}

async function onRetryDebugUpload() {
  const res = await retryUploadPendingDebugSession({
    apiBase: store.apiBase,
    token: store.token,
    storeId: store.currentStoreId,
  });
  if (res.ok) {
    showToast(`调试记录补传成功（${res.data?.eventCount || 0} 条）`, 'success', 3200);
  } else {
    showToast(`补传失败：${res.error || '请稍后再试'}`, 'error', 3600);
  }
}

function onDiscardPendingDebug() {
  discardPendingDebugSession();
  showToast('已丢弃本地未上传的调试记录', 'info');
}

onMounted(() => {
  refreshVlmStatus();
  if (isNativeApp) {
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) refreshVlmStatus();
    })
      .then((h) => {
        appStateHandle = h;
      })
      .catch(() => {});
  }
});

onBeforeUnmount(() => {
  if (appStateHandle) {
    appStateHandle.remove?.();
    appStateHandle = null;
  }
});

const apiBaseInput = ref(store.apiBase);
const backupNameInput = ref(store.activeBackup || `backup_${new Date().toISOString().slice(0, 10)}`);
const uploadImagesFlag = ref(true);
const jsonInput = ref(null);

watch(
  () => store.activeBackup,
  (val) => {
    if (val) backupNameInput.value = val;
  }
);

const apkDownloadUrl = computed(() => {
  const b = String(store.apiBase || '').replace(/\/+$/, '');
  return `${b}${store.appInfo?.url || '/downloads/DongxiuStore.apk'}`;
});

async function onRefresh() {
  await refreshServerState({ autoLoadWebBackup: false });
  showToast(store.serverOnline ? '已连接服务器并刷新列表' : '无法连接到服务器', store.serverOnline ? 'success' : 'error');
}

async function saveApiBase() {
  await updateSettings({ apiBase: apiBaseInput.value.trim().replace(/\/+$/, '') });
  await onRefresh();
}

async function toggleAutoCloud(e) {
  await updateSettings({ autoCloudSave: e.target.checked });
  showToast(e.target.checked ? '已开启自动同步到当前云端工作库' : '已切换为手动同步模式', 'info');
}

async function onUpload() {
  const name = backupNameInput.value.trim();
  if (!name) return showToast('请输入备份名称', 'error');
  await saveCurrentToCloud({ backupName: name, uploadImages: uploadImagesFlag.value });
}

async function onLoad(name, mode, downloadImages = false) {
  if (mode === 'replace' && store.goodsList.length > 0 && store.activeBackup !== name) {
    if (!window.confirm(`切换到「${name}」将替换当前界面显示的商品列表，确定继续？`)) return;
  }
  await loadBackupFromCloud(name, {
    mode,
    downloadImages,
    setAsActive: mode === 'replace' && !store.isNative,
  });
}

async function onDelete(name) {
  if (!window.confirm(`确定要从服务器永久删除备份「${name}」及其所有图片？`)) return;
  const pwd = window.prompt('请输入删除密码（默认 dongxiu）：', '');
  if (pwd === null) return;
  try {
    await deleteCloudBackup(name, pwd);
  } catch (err) {
    showToast(err.message || '删除失败', 'error');
  }
}

function exportJson() {
  const payload = {
    backupName: store.activeBackup || 'local',
    exportedAt: new Date().toLocaleString(),
    goodsList: store.goodsList,
    categories: store.categories,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `dongxiu_store_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  showToast('已导出 JSON 备份', 'success');
}

async function onImportJson(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.goodsList) ? parsed.goodsList : null;
    if (!list) throw new Error('JSON 中缺少 goodsList 数组');
    const map = new Map(store.goodsList.map((g) => [g.id, g]));
    for (const item of list) {
      if (item && item.id) map.set(item.id, item);
    }
    store.goodsList = Array.from(map.values());
    if (Array.isArray(parsed.categories) && parsed.categories.length) {
      store.categories = Array.from(new Set([...store.categories, ...parsed.categories]));
    }
    await kvSet('goods_data', store.goodsList);
    await kvSet('categories', store.categories);
    showToast(`已导入并合并 ${list.length} 件商品`, 'success');
  } catch (err) {
    showToast('导入失败：' + err.message, 'error');
  }
}
</script>

<style scoped>
.vlm-section-label {
  font-size: 13px;
  font-weight: 600;
  color: #334155;
  margin-bottom: 8px;
}
.vlm-mode-bar {
  display: inline-flex;
  gap: 6px;
  background: #f1f5f9;
  padding: 4px;
  border-radius: 10px;
  flex-wrap: wrap;
}
.vlm-mode-pill {
  border: none;
  background: transparent;
  padding: 6px 12px;
  border-radius: 8px;
  font-size: 13px;
  color: #475569;
  cursor: pointer;
}
.vlm-mode-pill.active {
  background: #059669;
  color: #fff;
  font-weight: 600;
}
.vlm-storage-bar {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
}
.vlm-storage-ok {
  color: #15803d;
}
.vlm-storage-warn {
  color: #92400e;
}
.vlm-warn-tip {
  background: #fef3c7;
  color: #92400e;
  font-size: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  margin-bottom: 10px;
}
.vlm-model-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.vlm-model-item {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 12px;
}
.vlm-model-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.vlm-model-name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 14px;
}
.vlm-rec-tag {
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 999px;
}
.vlm-status-pill {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
}
.vlm-status-pill.ok {
  background: #dcfce7;
  color: #15803d;
}
.vlm-status-pill.idle {
  background: #f1f5f9;
  color: #64748b;
}
.vlm-model-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.vlm-prog-wrap {
  margin-top: 6px;
}
.vlm-prog-bar {
  height: 7px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
  margin-bottom: 6px;
}
.vlm-prog-fill {
  height: 100%;
  background: #059669;
  transition: width 0.2s ease;
}
.vlm-prog-text {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: #475569;
}
</style>
