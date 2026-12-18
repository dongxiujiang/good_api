<template>
  <van-config-provider :theme-vars="vantThemeVars">
    <PublicShopView
      v-if="publicShareCode"
      ref="publicShopRef"
      :share-code="publicShareCode"
      :can-go-back="canGoBackFromShop"
      @exit-preview="exitPublicShop"
    />
    <div v-else :class="['app-shell', store.isNative && 'is-native']">
      <!-- 初始化加载中 -->
      <div v-if="!store.ready" class="init-screen">
        <img src="/logo.svg" alt="" class="brand-logo" style="width: 56px; height: 56px" />
        <p class="muted-sm">正在加载东秀商品管理...</p>
      </div>

      <!-- 未登录（且非安卓离线试用） -->
      <LandingView v-else-if="!store.user && !store.offlineGuestMode" />

      <!-- 已登录（或安卓离线试用）工作台 -->
      <template v-else>
        <header class="top-bar">
          <div class="brand" @click="store.activeTab = 'goods'">
            <img src="/logo.svg" alt="" class="brand-logo" />
            <div class="brand-text">
              <div class="brand-title">{{ store.user?.merchantName || '东秀商品管理' }}</div>
              <div class="brand-sub">
                {{ currentStoreName }}
                <span v-if="store.activeBackup"> · {{ store.activeBackup }}</span>
              </div>
            </div>
          </div>

          <!-- 桌面端导航标签 -->
          <nav class="desktop-nav">
            <button :class="['nav-btn', store.activeTab === 'goods' && 'active']" @click="store.activeTab = 'goods'">
              <Package :size="16" />
              <span>商品库</span>
            </button>
            <button :class="['nav-btn', store.activeTab === 'add' && 'active']" @click="openAddPage({ mode: 'add' })">
              <PlusCircle :size="16" />
              <span>添加商品</span>
            </button>
            <button :class="['nav-btn', store.activeTab === 'settlement' && 'active']" @click="store.activeTab = 'settlement'">
              <ShoppingCart :size="16" />
              <span>收银结算</span>
            </button>
            <button :class="['nav-btn', store.activeTab === 'backup' && 'active']" @click="store.activeTab = 'backup'">
              <Settings :size="16" />
              <span>设置</span>
            </button>
          </nav>

          <!-- 右侧门店切换 + 账号设置 -->
          <div class="top-actions">
            <template v-if="store.user">
              <!-- 桌面端原生下拉 -->
              <select
                class="select-compact store-select desktop-only"
                :value="store.currentStoreId"
                title="切换当前门店"
                @change="onStoreSelect($event.target.value)"
              >
                <option v-for="s in store.user.stores" :key="s.id" :value="s.id">
                  {{ s.name }}
                </option>
              </select>
              <button class="btn-sm desktop-only" title="开设新分店或管理门店" @click="showStoreModal = true">
                <Store :size="14" />
                <span>门店</span>
              </button>
              <button class="btn-sm desktop-only" title="分享当前店铺给顾客查看" @click="showShareModal = true">
                <Share2 :size="14" />
                <span>分享</span>
              </button>

              <!-- 手机端紧凑门店切换按钮 -->
              <button class="btn-sm mobile-only store-pill-btn" @click="showStoreSheet = true">
                <Store :size="14" />
                <span class="store-pill-name">{{ currentStoreName }}</span>
                <ChevronDown :size="13" />
              </button>

              <button class="btn-sm account-btn" title="账号与密码设置" @click="showAccountModal = true">
                <User :size="14" />
                <span>{{ store.user.username }}</span>
              </button>
            </template>
            <template v-else>
              <button class="btn-sm btn-primary" @click="store.offlineGuestMode = false">登录云端</button>
            </template>
          </div>
        </header>

        <!-- 调试模式录制浮条 -->
        <div v-if="debugState.active" class="debug-recording-bar">
          <span>
            🔴 调试录制中 · 已记录 <strong>{{ debugState.eventCount }}</strong> 条
            <template v-if="debugState.errorCount > 0">（异常 {{ debugState.errorCount }}）</template>
          </span>
          <button
            type="button"
            class="debug-stop-btn"
            :disabled="debugState.uploading"
            @click="onQuickStopDebug()"
          >
            {{ debugState.uploading ? '上传中...' : '结束并上传' }}
          </button>
        </div>

        <!-- 离线模式轻提示条 -->
        <div v-if="store.user && !store.serverOnline" class="offline-banner">
          <span>当前离线，正在展示本地缓存商品（联网后自动同步）</span>
          <button type="button" class="offline-retry-btn" @click="onRetryOnline">重连</button>
        </div>

        <!-- 同步进度条 -->
        <div v-if="store.syncing" class="progress-banner">
          <div class="progress-info">
            <span>{{ store.progressText || '处理中...' }}</span>
            <strong>{{ store.progressPercent }}%</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" :style="{ width: `${store.progressPercent}%` }"></div>
          </div>
        </div>

        <!-- 主内容区 -->
        <main class="main-content">
          <GoodsView v-if="store.activeTab === 'goods'" />
          <AddEditView v-else-if="store.activeTab === 'add'" />
          <SettlementView v-else-if="store.activeTab === 'settlement'" />
          <BackupView v-else-if="store.activeTab === 'backup'" />
        </main>

        <!-- 移动端原生风格底部导航栏 -->
        <nav class="bottom-nav">
          <button :class="['bnav-item', store.activeTab === 'goods' && 'active']" @click="store.activeTab = 'goods'">
            <Package :size="21" :stroke-width="store.activeTab === 'goods' ? 2.3 : 1.8" />
            <span>商品</span>
          </button>
          <button :class="['bnav-item', store.activeTab === 'add' && 'active']" @click="openAddPage({ mode: 'add' })">
            <PlusCircle :size="21" :stroke-width="store.activeTab === 'add' ? 2.3 : 1.8" />
            <span>添加</span>
          </button>
          <button :class="['bnav-item', store.activeTab === 'settlement' && 'active']" @click="store.activeTab = 'settlement'">
            <ShoppingCart :size="21" :stroke-width="store.activeTab === 'settlement' ? 2.3 : 1.8" />
            <span>结算</span>
          </button>
          <button :class="['bnav-item', store.activeTab === 'backup' && 'active']" @click="store.activeTab = 'backup'">
            <Settings :size="21" :stroke-width="store.activeTab === 'backup' ? 2.3 : 1.8" />
            <span>设置</span>
          </button>
        </nav>

        <!-- 手机端门店切换 ActionSheet -->
        <van-action-sheet
          v-model:show="showStoreSheet"
          :actions="storeSheetActions"
          cancel-text="取消"
          title="切换或管理门店"
          close-on-click-action
          @select="onStoreSheetSelect"
        />

        <StoreModal :open="showStoreModal" @close="showStoreModal = false" />
        <ShareStoreModal :open="showShareModal" @close="showShareModal = false" />
        <AccountModal :open="showAccountModal" @close="showAccountModal = false" />
        <ImagePreview />
      </template>

      <!-- 全局 Toast -->
      <div v-if="store.toast.visible" :class="['toast', store.toast.type]">
        {{ store.toast.message }}
      </div>
    </div>
  </van-config-provider>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Package, PlusCircle, ShoppingCart, Settings, Store, User, ChevronDown, Share2 } from 'lucide-vue-next';
import { store, initStore, openAddPage, getCurrentStore, switchStore, refreshServerState, showToast } from './utils/store.js';
import { initOta } from './utils/ota.js';
import { debugState, initDebugRecorder, recordDebugEvent, stopAndUploadDebugSession } from './utils/debugRecorder.js';
import PublicShopView from './views/PublicShopView.vue';
import LandingView from './views/LandingView.vue';
import GoodsView from './views/GoodsView.vue';
import AddEditView from './views/AddEditView.vue';
import SettlementView from './views/SettlementView.vue';
import BackupView from './views/BackupView.vue';
import ImagePreview from './components/ImagePreview.vue';
import StoreModal from './components/StoreModal.vue';
import ShareStoreModal from './components/ShareStoreModal.vue';
import AccountModal from './components/AccountModal.vue';

const showStoreModal = ref(false);
const showShareModal = ref(false);
const showAccountModal = ref(false);
const showStoreSheet = ref(false);
const publicShopRef = ref(null);

function parsePublicShareRoute() {
  if (typeof window === 'undefined') return { code: '', preview: false };
  const hash = window.location.hash || '';
  const m = hash.match(/^#\/shop\/([a-zA-Z0-9_-]{4,32})(?:\?(.*))?$/);
  if (m) {
    const qs = new URLSearchParams(m[2] || '');
    return { code: m[1], preview: qs.get('preview') === '1' };
  }
  const sp = new URLSearchParams(window.location.search);
  const code = sp.get('shop') || '';
  return /^[a-zA-Z0-9_-]{4,32}$/.test(code) ? { code, preview: sp.get('preview') === '1' } : { code: '', preview: false };
}

const initialRoute = parsePublicShareRoute();
const publicShareCode = ref(initialRoute.code);
const isPreviewShop = ref(initialRoute.preview);
const canGoBackFromShop = computed(() => Boolean(isPreviewShop.value || store.isNative));

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const next = parsePublicShareRoute();
    publicShareCode.value = next.code;
    isPreviewShop.value = next.preview;
    if (!next.code && !store.ready) {
      initStore();
      initOta();
    }
  });
}

function exitPublicShop() {
  publicShareCode.value = '';
  isPreviewShop.value = false;
  if (typeof window !== 'undefined') {
    if (window.location.hash.startsWith('#/shop/')) {
      window.location.hash = '';
    }
  }
  if (!store.ready) {
    initStore();
    initOta();
  }
}

async function onRetryOnline() {
  await refreshServerState({ autoLoadWebBackup: false });
  if (store.serverOnline) {
    showToast('已重新连接云端服务', 'success');
  } else {
    showToast('仍处于离线状态，请检查网络', 'info');
  }
}

const vantThemeVars = {
  primaryColor: '#059669',
  successColor: '#059669',
};

const currentStoreName = computed(() => {
  if (!store.user) return '离线模式';
  return getCurrentStore()?.name || '默认门店';
});

const storeSheetActions = computed(() => {
  const list = (store.user?.stores || []).map((s) => ({
    name: s.name,
    subname: s.id === store.currentStoreId ? '当前门店' : '',
    color: s.id === store.currentStoreId ? '#059669' : '#111827',
    storeId: s.id,
  }));
  list.push({ name: '分享当前店铺（顾客查看商品）', color: '#059669', action: 'share' });
  list.push({ name: '开设新分店 / 管理门店', color: '#2563eb', action: 'manage' });
  return list;
});

async function onStoreSelect(id) {
  await switchStore(id);
}

async function onStoreSheetSelect(item) {
  if (item.action === 'share') {
    showShareModal.value = true;
    return;
  }
  if (item.action === 'manage') {
    showStoreModal.value = true;
    return;
  }
  if (item.storeId && item.storeId !== store.currentStoreId) {
    await switchStore(item.storeId);
  }
}

async function onQuickStopDebug() {
  const res = await stopAndUploadDebugSession({
    apiBase: store.apiBase,
    token: store.token,
    storeId: store.currentStoreId,
    finalMeta: { activeTab: store.activeTab, goodsCount: store.goodsList.length },
  });
  if (res.ok) {
    showToast(`调试记录已上传服务器（${res.data?.eventCount || 0} 条，已覆盖旧记录）`, 'success', 3400);
  } else {
    showToast(`调试上传失败：${res.error || '请稍后在设置页重试'}`, 'error', 4000);
  }
}

watch(
  () => store.activeTab,
  (next, prev) => {
    recordDebugEvent('nav.tab', `切换页面: ${prev || ''} -> ${next}`);
  }
);

onMounted(() => {
  initDebugRecorder();
  if (!publicShareCode.value) {
    initStore();
    initOta();
  }
  if (Capacitor.isNativePlatform()) {
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (publicShareCode.value) {
        if (publicShopRef.value?.closeImagePreviewIfOpen?.()) return;
        exitPublicShop();
        return;
      }
      if (store.previewImageUrl) {
        store.previewImageUrl = '';
      } else if (store.batchRecognizeOpen) {
        if (typeof store.batchRecognizeBackHandler === 'function') {
          store.batchRecognizeBackHandler();
        } else {
          store.batchRecognizeOpen = false;
        }
      } else if (showShareModal.value) {
        showShareModal.value = false;
      } else if (showStoreSheet.value) {
        showStoreSheet.value = false;
      } else if (showStoreModal.value) {
        showStoreModal.value = false;
      } else if (showAccountModal.value) {
        showAccountModal.value = false;
      } else if (store.activeTab !== 'goods') {
        store.activeTab = 'goods';
      } else if (!canGoBack) {
        CapApp.exitApp();
      }
    });
  }
});
</script>
