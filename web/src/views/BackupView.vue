<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h2 class="page-title">☁️ 云备份与设置</h2>
        <p class="page-sub">
          100% 兼容原有 <code>dongxiu.fun</code> 备份接口与图片目录，支持多备份切换与离线同步
        </p>
      </div>
      <div class="head-actions">
        <button class="btn btn-outline" @click="onRefresh">🔄 刷新云端状态</button>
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
import { ref, computed, watch } from 'vue';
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
