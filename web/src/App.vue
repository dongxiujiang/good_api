<template>
  <div class="app-shell">
    <!-- 顶部导航栏 -->
    <header class="top-bar">
      <div class="brand" @click="store.activeTab = 'goods'">
        <img src="/logo.png" alt="" class="brand-logo" />
        <div>
          <div class="brand-title">东秀商品管理</div>
          <div class="brand-sub">{{ store.activeBackup || '本地离线库' }}</div>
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

      <div class="top-status">
        <span :class="['dot', store.serverOnline ? 'online' : 'offline']"></span>
        <span class="status-text">{{ store.serverOnline ? '云端已连' : '离线模式' }}</span>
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

    <!-- 移动端底部导航栏（单手触控） -->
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

    <!-- 大图预览 -->
    <ImagePreview />

    <!-- 全局 Toast -->
    <div v-if="store.toast.visible" :class="['toast', store.toast.type]">
      {{ store.toast.message }}
    </div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { store, initStore, openAddPage } from './utils/store.js';
import GoodsView from './views/GoodsView.vue';
import AddEditView from './views/AddEditView.vue';
import SettlementView from './views/SettlementView.vue';
import BackupView from './views/BackupView.vue';
import ImagePreview from './components/ImagePreview.vue';

onMounted(() => {
  initStore();
  if (Capacitor.isNativePlatform()) {
    CapApp.addListener('backButton', ({ canGoBack }) => {
      if (store.previewImageUrl) {
        store.previewImageUrl = '';
      } else if (store.activeTab !== 'goods') {
        store.activeTab = 'goods';
      } else if (!canGoBack) {
        CapApp.exitApp();
      }
    });
  }
});
</script>
