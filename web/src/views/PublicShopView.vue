<template>
  <div class="public-shop-page">
    <header class="shop-header">
      <div class="shop-brand">
        <button
          v-if="canGoBack"
          type="button"
          class="shop-back-btn"
          title="返回门店管理"
          @click="emit('exit-preview')"
        >
          <ArrowLeft :size="18" />
          <span>返回</span>
        </button>
        <img v-else src="/logo.svg" alt="" class="brand-logo" />
        <div class="shop-brand-text">
          <div class="shop-title">{{ shopData?.storeName || '东秀门店' }}</div>
          <div class="shop-sub">
            {{ shopData?.merchantName || '线上商品橱窗' }}
            <span v-if="shopData"> · 共 {{ shopData.goodsList.length }} 件商品</span>
          </div>
        </div>
      </div>
      <span class="shop-badge">{{ canGoBack ? '顾客预览' : '顾客浏览' }}</span>
    </header>

    <div v-if="loading" class="init-screen">
      <img src="/logo.svg" alt="" class="brand-logo" style="width: 52px; height: 52px" />
      <p class="muted-sm">正在加载店铺商品...</p>
    </div>

    <div v-else-if="errorMsg" class="empty-box card" style="margin: 24px 16px">
      <Store :size="40" class="empty-lucide" />
      <p>{{ errorMsg }}</p>
      <button v-if="canGoBack" class="btn btn-outline" @click="emit('exit-preview')">返回门店管理</button>
    </div>

    <main v-else class="shop-main">
      <div class="toolbar card" style="margin-bottom: 10px">
        <div class="search-input-box">
          <Search :size="16" class="search-lead-icon" />
          <input
            v-model="keyword"
            type="search"
            class="input search-input-clean"
            placeholder="搜索商品名称或条码"
          />
          <button v-if="keyword" class="icon-clear-btn" @click="keyword = ''">
            <X :size="15" />
          </button>
        </div>
      </div>

      <div class="cat-tabs">
        <button :class="['cat-tab', category === 'all' && 'active']" @click="category = 'all'">
          全部 <span>{{ shopData.goodsList.length }}</span>
        </button>
        <button
          v-for="cat in allCategories"
          :key="cat"
          :class="['cat-tab', category === cat && 'active']"
          @click="category = cat"
        >
          {{ cat }} <span>{{ countByCat(cat) }}</span>
        </button>
      </div>

      <div v-if="keyword.trim()" class="search-banner">
        搜索 “<strong>{{ keyword.trim() }}</strong>” 找到 <strong>{{ filteredList.length }}</strong> 件商品
      </div>

      <div v-if="filteredList.length === 0" class="empty-box card">
        <Package :size="38" class="empty-lucide" />
        <p>没有找到匹配的在售商品</p>
      </div>

      <template v-else>
        <!-- 移动端紧凑横向列表（与商家端商品列表一致，自动隐藏进价与利润） -->
        <div class="goods-compact-list shop-mobile-list">
          <div v-for="item in filteredList" :key="item.id" class="goods-row-card shop-row-card">
            <div class="row-thumb" @click="preview(item)">
              <img v-if="item.image" :src="imgUrl(item.image)" loading="lazy" alt="" />
              <div v-else class="no-img-sm">无图</div>
            </div>
            <div class="row-body">
              <div class="row-top">
                <div class="g-name row-title">{{ item.name }}</div>
                <span v-if="item.category" class="tag row-cat">{{ item.category }}</span>
              </div>
              <div v-if="item.code" class="row-code">{{ item.code }}</div>
              <div v-if="item.customAttrs?.length" class="attr-chips" style="margin: 2px 0">
                <span v-for="(a, idx) in item.customAttrs.slice(0, 2)" :key="idx" class="chip">
                  {{ a.key }}: {{ a.value }}
                </span>
              </div>
              <div class="row-bottom">
                <div class="row-prices">
                  <strong class="price-cell">¥{{ formatMoney(item.price) }}</strong>
                </div>
                <span v-if="item.stock !== '' && item.stock !== undefined" class="muted-sm">
                  库存 {{ item.stock }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- 桌面端多列商品卡片 -->
        <div class="shop-grid shop-desktop-grid">
          <div v-for="item in filteredList" :key="item.id" class="card shop-card">
            <div class="shop-thumb" @click="preview(item)">
              <img v-if="item.image" :src="imgUrl(item.image)" loading="lazy" alt="" />
              <div v-else class="no-img">暂无图片</div>
              <span v-if="item.category" class="cat-badge">{{ item.category }}</span>
            </div>
            <div class="shop-card-body">
              <div class="g-name shop-item-name">{{ item.name }}</div>
              <div v-if="item.code" class="g-code">{{ item.code }}</div>
              <div v-if="item.customAttrs?.length" class="attr-chips" style="margin: 4px 0">
                <span v-for="(a, idx) in item.customAttrs.slice(0, 2)" :key="idx" class="chip">
                  {{ a.key }}: {{ a.value }}
                </span>
              </div>
              <div class="shop-price-row">
                <strong class="shop-price">¥{{ formatMoney(item.price) }}</strong>
                <span v-if="item.stock !== '' && item.stock !== undefined" class="muted-sm">
                  库存 {{ item.stock }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </template>
    </main>

    <footer class="shop-footer">
      东秀商品管理 · 线上商品橱窗
      <span v-if="shopData?.updatedAt"> · 更新于 {{ shopData.updatedAt }}</span>
    </footer>

    <div v-if="previewUrl" class="modal-backdrop" @click="previewUrl = ''">
      <div class="preview-box" @click.stop>
        <img :src="previewUrl" :alt="previewTitle" />
        <div class="preview-title">{{ previewTitle }}</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { Store, Search, X, Package, ArrowLeft } from 'lucide-vue-next';
import { api, getDefaultApiBase } from '../utils/api.js';
import { formatMoney } from '../utils/calc.js';

const props = defineProps({
  shareCode: { type: String, required: true },
  canGoBack: { type: Boolean, default: false },
});
const emit = defineEmits(['exit-preview']);

const loading = ref(true);
const errorMsg = ref('');
const shopData = ref(null);
const keyword = ref('');
const category = ref('all');
const previewUrl = ref('');
const previewTitle = ref('');

const apiBase = getDefaultApiBase();

const allCategories = computed(() => {
  const list = shopData.value?.goodsList || [];
  const cats = new Set(shopData.value?.categories || []);
  list.forEach((g) => {
    if (g.category) cats.add(g.category);
  });
  return Array.from(cats).filter((c) => list.some((g) => g.category === c));
});

function countByCat(cat) {
  return (shopData.value?.goodsList || []).filter((g) => g.category === cat).length;
}

const filteredList = computed(() => {
  const list = shopData.value?.goodsList || [];
  const kw = keyword.value.trim().toLowerCase();
  return list.filter((g) => {
    if (category.value !== 'all' && g.category !== category.value) return false;
    if (!kw) return true;
    return String(g.name || '').toLowerCase().includes(kw) || String(g.code || '').toLowerCase().includes(kw);
  });
});

function imgUrl(filename) {
  return api.publicImageUrl(apiBase, props.shareCode, filename);
}

function preview(item) {
  if (!item.image) return;
  previewUrl.value = imgUrl(item.image);
  previewTitle.value = item.name;
}

function closeImagePreviewIfOpen() {
  if (previewUrl.value) {
    previewUrl.value = '';
    return true;
  }
  return false;
}

defineExpose({ closeImagePreviewIfOpen });

async function loadShop() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await api.getPublicStore(apiBase, props.shareCode);
    shopData.value = res.data;
  } catch (err) {
    errorMsg.value = err.message || '店铺不存在或已关闭分享';
  } finally {
    loading.value = false;
  }
}

onMounted(loadShop);
watch(() => props.shareCode, loadShop);
</script>
