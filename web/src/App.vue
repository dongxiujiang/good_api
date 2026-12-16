<template>
  <div class="app-shell">
    <!-- 初始化加载中 -->
    <div v-if="!store.ready" class="init-screen">
      <img src="/logo.png" alt="" class="brand-logo" style="width: 48px; height: 48px" />
      <p class="muted-sm">正在加载东秀商品管理...</p>
    </div>

    <!-- 未登录（且非安卓离线试用）：默认展示软件介绍 + 下载 + 登录/注册页 -->
    <LandingView v-else-if="!store.user && !store.offlineGuestMode" />

    <!-- 已登录（或安卓离线试用）工作台 -->
    <template v-else>
      <header class="top-bar">
        <div class="brand" @click="store.activeTab = 'goods'">
          <img src="/logo.png" alt="" class="brand-logo" />
          <div>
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
            📦 商品库
          </button>
          <button :class="['nav-btn', store.activeTab === 'add' && 'active']" @click="openAddPage({ mode: 'add' })">
            ➕ 添加商品
          </button>
          <button :class="['nav-btn', store.activeTab === 'settlement' && 'active']" @click="store.activeTab = 'settlement'">
            🛒 收银结算
          </button>
          <button :class="['nav-btn', store.activeTab === 'backup' && 'active']" @click="store.activeTab = 'backup'">
            ☁️ 云备份
          </button>
        </nav>

        <!-- 右侧门店切换 + 账号设置 -->
        <div class="top-actions">
          <template v-if="store.user">
            <select
              class="select-compact store-select"
              :value="store.currentStoreId"
              title="切换当前门店"
              @change="onStoreSelect($event.target.value)"
            >
              <option v-for="s in store.user.stores" :key="s.id" :value="s.id">
                🏪 {{ s.name }}
              </option>
            </select>
            <button class="btn-sm" title="开设新分店或管理门店" @click="showStoreModal = true">门店</button>
            <button class="btn-sm" title="修改密码、更换手机号或退出" @click="showAccountModal = true">
              👤 {{ store.user.username }}
            </button>
          </template>
          <template v-else>
            <button class="btn-sm btn-primary" @click="store.offlineGuestMode = false">登录同步云端</button>
          </template>
        </div>
      </header>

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

      <!-- 移动端底部导航栏 -->
      <nav class="bottom-nav">
        <button :class="['bnav-item', store.activeTab === 'goods' && 'active']" @click="store.activeTab = 'goods'">
          <span class="bnav-icon">📦</span>
          <span>商品</span>
        </button>
        <button :class="['bnav-item', store.activeTab === 'add' && 'active']" @click="openAddPage({ mode: 'add' })">
          <span class="bnav-icon">➕</span>
          <span>添加</span>
        </button>
        <button :class="['bnav-item', store.activeTab === 'settlement' && 'active']" @click="store.activeTab = 'settlement'">
          <span class="bnav-icon">🛒</span>
          <span>结算</span>
        </button>
        <button :class="['bnav-item', store.activeTab === 'backup' && 'active']" @click="store.activeTab = 'backup'">
          <span class="bnav-icon">☁️</span>
          <span>云备份</span>
        </button>
      </nav>

      <StoreModal :open="showStoreModal" @close="showStoreModal = false" />
      <AccountModal :open="showAccountModal" @close="showAccountModal = false" />
      <ImagePreview />
    </template>

    <!-- 全局 Toast -->
    <div v-if="store.toast.visible" :class="['toast', store.toast.type]">
      {{ store.toast.message }}
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { store, initStore, openAddPage, getCurrentStore, switchStore } from './utils/store.js';
import LandingView from './views/LandingView.vue';
import GoodsView from './views/GoodsView.vue';
import AddEditView from './views/AddEditView.vue';
import SettlementView from './views/SettlementView.vue';
import BackupView from './views/BackupView.vue';
import ImagePreview from './components/ImagePreview.vue';
import StoreModal from './components/StoreModal.vue';
import AccountModal from './components/AccountModal.vue';

const showStoreModal = ref(false);
const showAccountModal = ref(false);

const currentStoreName = computed(() => {
  if (!store.user) return '纯本地离线模式';
  return getCurrentStore()?.name || '默认门店';
});

async function onStoreSelect(id) {
  await switchStore(id);
}

onMounted(() => {
  initStore();
  if (Capacitor.isNativePlatform()) {
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (store.previewImageUrl) {
        store.previewImageUrl = '';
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
