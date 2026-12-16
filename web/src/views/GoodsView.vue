<template>
  <div class="page">
    <!-- 顶部统计与快捷操作 -->
    <div class="page-head">
      <div class="page-head-info">
        <h2 class="page-title">
          <Package :size="20" class="desktop-only" />
          <span>商品库</span>
          <span class="count-pill">{{ store.goodsList.length }}</span>
        </h2>
        <p class="page-sub">
          <span v-if="store.activeBackup">数据源：<strong>{{ store.activeBackup }}</strong></span>
          <span v-else>本地离线模式</span>
        </p>
      </div>

      <!-- 桌面端操作组 -->
      <div class="head-actions desktop-only">
        <select
          v-if="store.backups.length > 0"
          class="select-compact"
          :value="store.activeBackup"
          title="切换云端备份数据源"
          @change="onSwitchBackup($event.target.value)"
        >
          <option value="" disabled>切换云端数据源</option>
          <option v-for="b in store.backups" :key="b.name" :value="b.name">
            {{ b.name }} ({{ b.count }})
          </option>
        </select>
        <button v-if="store.isNative" class="btn btn-outline" @click="showBatchRecognize = true" title="拍一张照片识别全部商品并批量上架">
          <Sparkles :size="15" />
          <span>一拍多识</span>
        </button>
        <button class="btn btn-outline" @click="triggerPhotoAdd" title="拍照直接添加新商品">
          <Camera :size="15" />
          <span>拍照添加</span>
        </button>
        <button class="btn btn-outline" @click="openScanner('add')" title="扫码快速添加或查找编辑">
          <ScanBarcode :size="15" />
          <span>扫码添加</span>
        </button>
        <button class="btn btn-primary" @click="openAddPage({ mode: 'add' })">
          <Plus :size="16" />
          <span>添加商品</span>
        </button>
      </div>

      <!-- 手机端紧凑操作组（数据源 + 更多抽屉） -->
      <div class="head-actions mobile-only">
        <select
          v-if="store.backups.length > 0"
          class="select-compact mobile-backup-select"
          :value="store.activeBackup"
          @change="onSwitchBackup($event.target.value)"
        >
          <option v-for="b in store.backups" :key="b.name" :value="b.name">
            {{ b.name }} ({{ b.count }})
          </option>
        </select>
        <button class="btn-sm more-btn" @click="showMoreSheet = true">
          <SlidersHorizontal :size="15" />
          <span>更多</span>
        </button>
      </div>
    </div>

    <!-- 隐藏拍照输入 -->
    <input
      ref="photoInput"
      type="file"
      accept="image/*"
      capture="environment"
      style="display: none"
      @change="onPhotoSelected"
    />

    <!-- 搜索栏与工具条 -->
    <div class="toolbar card">
      <div class="search-wrap">
        <div class="search-input-box">
          <Search :size="16" class="search-lead-icon" />
          <input
            v-model="searchKeyword"
            type="search"
            class="input search-input-clean"
            placeholder="搜商品名称或条码"
            @keyup.enter="onSearchEnter"
          />
          <button v-if="searchKeyword" class="icon-clear-btn" @click="searchKeyword = ''" title="清空">
            <X :size="15" />
          </button>
          <button class="icon-scan-btn" @click="openScanner('search')" title="扫码搜索">
            <ScanBarcode :size="18" />
          </button>
        </div>
      </div>
      <div class="toolbar-right desktop-only">
        <button class="btn-sm" @click="showCatModal = true">分类管理</button>
        <button class="btn-sm" @click="onRecalcAll" title="批量重新计算全部商品的利润和毛利率">重算毛利率</button>
        <button class="btn-sm" @click="onExportCsv" title="导出为 Excel 可打开的 CSV 文件">导出 CSV</button>
        <button class="btn-sm btn-danger-outline" @click="onDeleteCategoryGoods">批量删除</button>
        <div class="view-toggle">
          <button :class="['toggle-btn', viewMode === 'list' && 'active']" @click="viewMode = 'list'">列表</button>
          <button :class="['toggle-btn', viewMode === 'card' && 'active']" @click="viewMode = 'card'">卡片</button>
          <button :class="['toggle-btn', viewMode === 'table' && 'active']" @click="viewMode = 'table'">表格</button>
        </div>
      </div>
    </div>

    <!-- 分类标签栏 -->
    <div class="cat-tabs">
      <button
        :class="['cat-tab', currentCategory === 'all' && 'active']"
        @click="currentCategory = 'all'"
      >
        全部 <span>{{ store.goodsList.length }}</span>
      </button>
      <button
        v-for="cat in store.categories"
        :key="cat"
        :class="['cat-tab', currentCategory === cat && 'active']"
        @click="currentCategory = cat"
      >
        {{ cat }} <span>{{ countByCat(cat) }}</span>
      </button>
      <button
        v-if="uncategorizedCount > 0"
        :class="['cat-tab', currentCategory === '' && 'active']"
        @click="currentCategory = ''"
      >
        未分类 <span>{{ uncategorizedCount }}</span>
      </button>
    </div>

    <div v-if="searchKeyword.trim()" class="search-banner">
      搜索 “<strong>{{ searchKeyword.trim() }}</strong>” 找到 <strong>{{ displayList.length }}</strong> 件商品
    </div>

    <!-- 空状态 -->
    <div v-if="displayList.length === 0" class="empty-box card">
      <Package :size="40" class="empty-lucide" />
      <p v-if="store.goodsList.length === 0">暂无商品数据，请点击「添加商品」或前往「云备份」拉取旧数据。</p>
      <p v-else>当前分类或搜索条件下没有匹配的商品。</p>
      <div class="row-gap center">
        <button class="btn btn-primary" @click="openAddPage({ mode: 'add' })">添加商品</button>
        <button v-if="store.goodsList.length === 0" class="btn btn-outline" @click="store.activeTab = 'backup'">
          前往云备份导入
        </button>
      </div>
    </div>

    <!-- 桌面表格视图 -->
    <div v-else-if="viewMode === 'table'" class="card table-wrap desktop-only">
      <table class="goods-table">
        <thead>
          <tr>
            <th style="width: 64px">图片</th>
            <th>商品名称 / 条码</th>
            <th>分类</th>
            <th>售价</th>
            <th>进价</th>
            <th>利润 / 毛利率</th>
            <th>库存</th>
            <th style="width: 130px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in displayList" :key="item.id">
            <td>
              <div class="thumb-sm" @click="preview(item)">
                <img v-if="getImageSrc(item)" :src="getImageSrc(item)" loading="lazy" alt="" />
                <span v-else class="no-img">无图</span>
              </div>
            </td>
            <td>
              <div class="g-name" v-html="highlight(item.name || '未命名')"></div>
              <div class="g-code" v-html="highlight(item.code || '无条码')"></div>
              <div v-if="item.customAttrs?.length" class="attr-chips">
                <span v-for="(a, idx) in item.customAttrs" :key="idx" class="chip">{{ a.key }}: {{ a.value }}</span>
              </div>
            </td>
            <td><span class="tag">{{ item.category || '未分类' }}</span></td>
            <td class="price-cell">¥{{ formatMoney(item.price) }}</td>
            <td class="muted">¥{{ formatMoney(item.purchasePrice) }}</td>
            <td>
              <span :class="['profit-val', parseFloat(item.profit) < 0 && 'neg']">
                ¥{{ formatMoney(item.profit) }}
              </span>
              <span class="rate-pill">{{ formatProfitRate(item) }}</span>
            </td>
            <td>{{ item.stock !== '' && item.stock !== undefined ? item.stock : '--' }}</td>
            <td>
              <div class="row-gap">
                <button class="btn-sm" @click="editItem(item)">编辑</button>
                <button class="btn-sm btn-danger-outline" @click="removeItem(item)">删除</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 紧凑横向列表视图（手机默认 Q1=A，支持左滑编辑/删除） -->
    <div v-else-if="viewMode === 'list'" class="goods-compact-list">
      <van-swipe-cell v-for="item in displayList" :key="item.id" class="goods-swipe-item">
        <div class="goods-row-card" @click="editItem(item)">
          <div class="row-thumb" @click.stop="preview(item)">
            <img v-if="getImageSrc(item)" :src="getImageSrc(item)" loading="lazy" alt="" />
            <div v-else class="no-img-sm">无图</div>
          </div>
          <div class="row-body">
            <div class="row-top">
              <div class="g-name row-title" v-html="highlight(item.name || '未命名')"></div>
              <span class="tag row-cat">{{ item.category || '未分类' }}</span>
            </div>
            <div class="row-code" v-html="highlight(item.code || '无条码')"></div>
            <div class="row-bottom">
              <div class="row-prices">
                <strong class="price-cell">¥{{ formatMoney(item.price) }}</strong>
                <span class="row-cost">进 ¥{{ formatMoney(item.purchasePrice) }}</span>
              </div>
              <div class="row-profit">
                <span :class="['profit-val', parseFloat(item.profit) < 0 && 'neg']">
                  +¥{{ formatMoney(item.profit) }}
                </span>
                <span class="rate-pill">{{ formatProfitRate(item) }}</span>
              </div>
            </div>
          </div>
        </div>
        <template #right>
          <div class="swipe-actions">
            <van-button square type="primary" text="编辑" class="swipe-btn" @click="editItem(item)" />
            <van-button square type="danger" text="删除" class="swipe-btn" @click="removeItem(item)" />
          </div>
        </template>
      </van-swipe-cell>
    </div>

    <!-- 卡片视图（双列小卡片 / 桌面多列卡片） -->
    <div v-else class="goods-grid">
      <div v-for="item in displayList" :key="item.id" class="card goods-card">
        <div class="goods-thumb" @click="preview(item)">
          <img v-if="getImageSrc(item)" :src="getImageSrc(item)" loading="lazy" alt="" />
          <div v-else class="no-img">暂无图片</div>
          <span class="cat-badge">{{ item.category || '未分类' }}</span>
        </div>
        <div class="goods-info">
          <div class="g-name" v-html="highlight(item.name || '未命名')"></div>
          <div class="g-code" v-html="highlight(item.code || '无条码')"></div>

          <div class="metrics-grid">
            <div>
              <span class="m-label">售价</span>
              <strong class="price-cell">¥{{ formatMoney(item.price) }}</strong>
            </div>
            <div>
              <span class="m-label">进价</span>
              <span>¥{{ formatMoney(item.purchasePrice) }}</span>
            </div>
            <div>
              <span class="m-label">利润</span>
              <span :class="['profit-val', parseFloat(item.profit) < 0 && 'neg']">¥{{ formatMoney(item.profit) }}</span>
            </div>
            <div>
              <span class="m-label">毛利率</span>
              <span class="rate-pill">{{ formatProfitRate(item) }}</span>
            </div>
          </div>

          <div class="goods-meta">
            <span>库存：<strong>{{ item.stock !== '' && item.stock !== undefined ? item.stock : '--' }}</strong></span>
            <div v-if="item.customAttrs?.length" class="attr-chips">
              <span v-for="(a, idx) in item.customAttrs.slice(0, 3)" :key="idx" class="chip">
                {{ a.key }}:{{ a.value }}
              </span>
            </div>
          </div>

          <div class="card-footer">
            <button class="btn btn-outline flex-1" @click="editItem(item)">编辑</button>
            <button class="btn btn-danger-outline" @click="removeItem(item)">删除</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 手机端右下角快捷添加悬浮按钮 -->
    <button class="fab-add mobile-only" @click="showAddSheet = true" title="快捷添加商品">
      <Plus :size="24" />
    </button>

    <!-- 手机端“更多操作”底部抽屉 -->
    <van-action-sheet
      v-model:show="showMoreSheet"
      :actions="moreSheetActions"
      cancel-text="取消"
      title="商品库操作"
      close-on-click-action
      @select="onMoreSheetSelect"
    />

    <!-- 手机端快捷添加抽屉 -->
    <van-action-sheet
      v-model:show="showAddSheet"
      :actions="addSheetActions"
      cancel-text="取消"
      title="添加商品"
      close-on-click-action
      @select="onAddSheetSelect"
    />

    <CategoryModal :open="showCatModal" @close="showCatModal = false" />
    <BatchRecognizeModal :open="showBatchRecognize" @close="showBatchRecognize = false" />
    <BarcodeScanner
      :open="scannerOpen"
      :title="scannerMode === 'add' ? '扫码添加商品' : '扫码搜索商品'"
      @close="scannerOpen = false"
      @scanned="onScanned"
    />
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { Package, Camera, ScanBarcode, Plus, SlidersHorizontal, Search, X, Sparkles } from 'lucide-vue-next';
import {
  store,
  getImageSrc,
  openAddPage,
  openImagePreview,
  deleteGoodsById,
  deleteGoodsByCategory,
  recalculateAllProfits,
  findGoodsByCode,
  loadBackupFromCloud,
  showToast,
} from '../utils/store.js';
import { checkOtaUpdate } from '../utils/ota.js';
import { formatMoney, formatProfitRate, compressImageFile, exportGoodsToCsv } from '../utils/calc.js';
import CategoryModal from '../components/CategoryModal.vue';
import BatchRecognizeModal from '../components/BatchRecognizeModal.vue';
import BarcodeScanner from '../components/BarcodeScanner.vue';

const currentCategory = ref('all');
const searchKeyword = ref('');
const viewMode = ref(window.innerWidth >= 960 ? 'table' : 'list');
const showCatModal = ref(false);
const showBatchRecognize = ref(false);
const showMoreSheet = ref(false);
const showAddSheet = ref(false);
const scannerOpen = ref(false);
const scannerMode = ref('search');
const photoInput = ref(null);

const moreSheetActions = computed(() => [
  { name: viewMode.value === 'list' ? '切换为双列卡片视图' : '切换为紧凑列表视图', action: 'toggleView' },
  { name: '分类管理', action: 'category' },
  { name: '重算全部毛利率', action: 'recalc' },
  { name: '导出 CSV 商品清单', action: 'export' },
  ...(store.isNative ? [{ name: '检查应用热更新', action: 'ota', color: '#059669' }] : []),
  { name: '批量删除当前分类商品', action: 'batchDelete', color: '#dc2626' },
]);

const addSheetActions = computed(() => [
  ...(store.isNative
    ? [{ name: '拍照识别全部商品（批量上架）', subname: '一拍多识 · 自动裁图并归入对应分类', action: 'batchPhoto', color: '#059669' }]
    : []),
  { name: '扫码添加 / 查重', subname: '使用摄像头扫描商品条码', action: 'scan' },
  { name: '单件拍照建档', subname: '拍单件商品自动识别名称、条码与分类', action: 'photo' },
  { name: '手动填写商品信息', action: 'manual' },
]);

function onMoreSheetSelect(item) {
  if (item.action === 'toggleView') viewMode.value = viewMode.value === 'list' ? 'card' : 'list';
  else if (item.action === 'category') showCatModal.value = true;
  else if (item.action === 'recalc') onRecalcAll();
  else if (item.action === 'export') onExportCsv();
  else if (item.action === 'ota') checkOtaUpdate({ manual: true });
  else if (item.action === 'batchDelete') onDeleteCategoryGoods();
}

function onAddSheetSelect(item) {
  if (item.action === 'batchPhoto') showBatchRecognize.value = true;
  else if (item.action === 'scan') openScanner('add');
  else if (item.action === 'photo') triggerPhotoAdd();
  else if (item.action === 'manual') openAddPage({ mode: 'add' });
}

function countByCat(cat) {
  return store.goodsList.filter((g) => g.category === cat).length;
}

const uncategorizedCount = computed(
  () => store.goodsList.filter((g) => !g.category || !store.categories.includes(g.category)).length
);

const displayList = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase();
  if (kw) {
    return store.goodsList.filter(
      (g) =>
        String(g.name || '').toLowerCase().includes(kw) ||
        String(g.code || '').toLowerCase().includes(kw)
    );
  }
  if (currentCategory.value === 'all') return store.goodsList;
  if (currentCategory.value === '') {
    return store.goodsList.filter((g) => !g.category || !store.categories.includes(g.category));
  }
  return store.goodsList.filter((g) => g.category === currentCategory.value);
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function highlight(text) {
  const safe = escapeHtml(text);
  const kw = searchKeyword.value.trim();
  if (!kw) return safe;
  const escapedKw = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return safe.replace(new RegExp(`(${escapedKw})`, 'gi'), '<mark>$1</mark>');
}

function openScanner(mode) {
  scannerMode.value = mode;
  scannerOpen.value = true;
}

function onScanned(code) {
  if (scannerMode.value === 'search') {
    searchKeyword.value = code;
    showToast(`已搜索条码：${code}`, 'info');
    return;
  }
  const existing = findGoodsByCode(code);
  if (existing) {
    if (window.confirm(`条码 ${code} 已存在（${existing.name}），是否直接前往编辑？`)) {
      openAddPage({ mode: 'edit', id: existing.id });
    }
  } else {
    openAddPage({ mode: 'add', code });
  }
}

function onSearchEnter() {
  const kw = searchKeyword.value.trim();
  if (!kw) return;
  const exact = findGoodsByCode(kw);
  if (exact) showToast(`已定位商品：${exact.name}`, 'success');
}

function triggerPhotoAdd() {
  photoInput.value?.click();
}

async function onPhotoSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const compressed = await compressImageFile(file);
    openAddPage({ mode: 'add', imageBlob: compressed });
  } catch (err) {
    showToast('图片处理失败：' + err.message, 'error');
  }
}

function editItem(item) {
  openAddPage({ mode: 'edit', id: item.id });
}

function preview(item) {
  const url = getImageSrc(item);
  if (url) openImagePreview(url, item.name);
}

async function removeItem(item) {
  if (!window.confirm(`确定删除商品「${item.name || '未命名'}」？`)) return;
  await deleteGoodsById(item.id);
  showToast('已删除商品', 'success');
}

async function onRecalcAll() {
  if (!window.confirm(`将为全部 ${store.goodsList.length} 件商品重新计算利润和毛利率，确定继续？`)) return;
  await recalculateAllProfits();
}

async function onDeleteCategoryGoods() {
  const label = currentCategory.value === 'all' ? '全部' : (currentCategory.value || '未分类');
  const count = displayList.value.length;
  if (count === 0) return showToast('当前列表没有可删除的商品', 'info');
  if (!window.confirm(`警告：即将批量删除「${label}」下的 ${count} 件商品，是否继续？`)) return;
  await deleteGoodsByCategory(currentCategory.value);
}

function onExportCsv() {
  if (displayList.value.length === 0) return showToast('没有可导出的商品', 'info');
  const suffix = store.activeBackup ? `_${store.activeBackup}` : '';
  exportGoodsToCsv(displayList.value, `商品清单${suffix}_${new Date().toISOString().slice(0, 10)}.csv`);
  showToast(`已导出 ${displayList.value.length} 件商品 CSV`, 'success');
}

async function onSwitchBackup(name) {
  if (!name || name === store.activeBackup) return;
  await loadBackupFromCloud(name, { mode: 'replace', downloadImages: store.isNative, setAsActive: !store.isNative });
}
</script>
