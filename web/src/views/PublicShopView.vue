<template>
  <div class="public-shop-page">
    <header class="shop-header">
      <div class="shop-brand">
        <img src="/logo.svg" alt="" class="brand-logo" />
        <div>
          <div class="shop-title">{{ shopData?.storeName || '东秀门店' }}</div>
          <div class="shop-sub">
            {{ shopData?.merchantName || '线上商品橱窗' }}
            <span v-if="shopData"> · 共 {{ shopData.goodsList.length }} 件商品</span>
          </div>
        </div>
      </div>
      <span class="shop-badge">顾客浏览</span>
    </header>

    <div v-if="loading" class="init-screen">
      <img src="/logo.svg" alt="" class="brand-logo" style="width: 52px; height: 52px" />
      <p class="muted-sm">正在加载店铺商品...</p>
    </div>

    <div v-else-if="errorMsg" class="empty-box card" style="margin: 24px 16px">
      <Store :size="40" class="empty-lucide" />
      <p>{{ errorMsg }}</p>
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

      <div v-if="filteredList.length === 0" class="empty-box card">
        <Package :size="38" class="empty-lucide" />
        <p>没有找到匹配的在售商品</p>
      </div>

      <div v-else class="shop-grid">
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
import { Store, Search, X, Package } from 'lucide-vue-next';
import { api, getDefaultApiBase } from '../utils/api.js';
import { formatMoney } from '../utils/calc.js';

const props = defineProps({
  shareCode: { type: String, required: true },
});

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
