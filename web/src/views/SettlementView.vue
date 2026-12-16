<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h2 class="page-title">🛒 收银结算</h2>
        <p class="page-sub">
          今日收银 <strong>{{ todayStats.count }}</strong> 笔 · 营业额 <strong>¥{{ todayStats.amount.toFixed(2) }}</strong> · 预估毛利 <strong>¥{{ todayStats.profit.toFixed(2) }}</strong>
        </p>
      </div>
      <div class="head-actions">
        <button class="btn btn-primary" @click="scannerOpen = true">📷 连续扫码</button>
        <button class="btn btn-outline" @click="showHistory = !showHistory">
          {{ showHistory ? '返回收银台' : `收银流水 (${store.sales.length})` }}
        </button>
      </div>
    </div>

    <!-- 收银流水视图 -->
    <div v-if="showHistory" class="card sales-history">
      <div class="row-between" style="margin-bottom: 12px">
        <h3>历史收银流水</h3>
        <button v-if="store.sales.length > 0" class="btn-sm btn-danger-outline" @click="onClearSales">清空本地流水</button>
      </div>
      <div v-if="store.sales.length === 0" class="muted-sm">暂无收银记录</div>
      <div v-for="sale in store.sales" :key="sale.id" class="sale-record">
        <div class="row-between">
          <strong>{{ sale.time }}</strong>
          <span class="price-cell">¥{{ formatMoney(sale.totalPrice) }}（{{ sale.totalQuantity }} 件）</span>
        </div>
        <div class="sale-sub">
          预估毛利 ¥{{ formatMoney(sale.totalProfit) }} · {{ sale.deductedStock ? '已扣减库存' : '未扣库存' }}
        </div>
        <div class="sale-items">
          <span v-for="(it, idx) in sale.items" :key="idx" class="chip">
            {{ it.name }} ×{{ it.quantity }} (¥{{ formatMoney(it.price) }})
          </span>
        </div>
      </div>
    </div>

    <!-- 收银台主视图 -->
    <template v-else>
      <!-- 搜索与扫码枪输入 -->
      <div class="card toolbar">
        <div class="search-wrap">
          <input
            ref="searchInputRef"
            v-model="searchKeyword"
            type="search"
            class="input search-input"
            placeholder="输入商品名/条码，或用 USB 扫码枪直接扫描回车加入购物车"
            @keyup.enter="onEnterAdd"
          />
          <button v-if="searchKeyword" class="btn-sm" @click="searchKeyword = ''">清空</button>
          <button class="btn btn-outline" @click="scannerOpen = true">📷 扫码</button>
        </div>
      </div>

      <!-- 搜索候选结果 -->
      <div v-if="searchKeyword.trim()" class="card search-results">
        <div v-if="searchResults.length === 0" class="muted-sm">未找到匹配商品</div>
        <div
          v-for="item in searchResults.slice(0, 12)"
          :key="item.id"
          class="result-row"
          @click="addToCart(item)"
        >
          <div class="thumb-sm">
            <img v-if="getImageSrc(item)" :src="getImageSrc(item)" alt="" />
            <span v-else class="no-img">无图</span>
          </div>
          <div class="flex-1">
            <div class="g-name">{{ item.name }}</div>
            <div class="g-code">{{ item.code || '无条码' }} · 库存 {{ item.stock || '--' }}</div>
          </div>
          <strong class="price-cell">¥{{ formatMoney(item.price) }}</strong>
          <button class="btn-sm btn-primary">＋ 加入</button>
        </div>
      </div>

      <!-- 购物车列表 -->
      <div class="card cart-card">
        <div class="row-between" style="margin-bottom: 12px">
          <h3>当前购物车（{{ totalQuantity }} 件）</h3>
          <button v-if="cart.length > 0" class="btn-sm btn-danger-outline" @click="clearCart">清空购物车</button>
        </div>

        <div v-if="cart.length === 0" class="empty-box" style="padding: 28px 0">
          <div class="empty-icon">🛒</div>
          <p>扫描商品条码或在上方搜索商品加入购物车</p>
        </div>

        <div v-else class="cart-list">
          <div v-for="(item, idx) in cart" :key="item.id" class="cart-row">
            <div class="thumb-sm">
              <img v-if="getImageSrc(item)" :src="getImageSrc(item)" alt="" />
              <span v-else class="no-img">无图</span>
            </div>
            <div class="flex-1">
              <div class="g-name">{{ item.name }}</div>
              <div class="cart-price-line">
                <button class="price-edit-btn" title="点击修改本单单价" @click="editItemPrice(idx)">
                  ¥{{ formatMoney(item.price) }} ✎
                </button>
                <span class="muted-sm">小计 ¥{{ formatMoney((parseFloat(item.price) || 0) * item.quantity) }}</span>
              </div>
            </div>
            <div class="qty-ctrl">
              <button class="qty-btn" @click="changeQty(idx, -1)">−</button>
              <span class="qty-num">{{ item.quantity }}</span>
              <button class="qty-btn" @click="changeQty(idx, 1)">＋</button>
            </div>
            <button class="icon-btn danger" title="移除" @click="removeCartItem(idx)">✕</button>
          </div>
        </div>
      </div>

      <!-- 底部结算栏 -->
      <div class="card checkout-bar">
        <label class="checkbox-label">
          <input type="checkbox" :checked="store.deductStockOnSale" @change="toggleDeductStock" />
          <span>结算后自动扣减库存</span>
        </label>
        <div class="checkout-right">
          <div class="checkout-summary">
            <div>合计（{{ totalQuantity }} 件）：<strong class="total-price">¥{{ totalPrice }}</strong></div>
            <div class="muted-sm">预估本单毛利：¥{{ totalProfit }}</div>
          </div>
          <button class="btn btn-primary btn-lg" :disabled="cart.length === 0" @click="confirmCheckout">
            确认收款结算
          </button>
        </div>
      </div>
    </template>

    <BarcodeScanner
      :open="scannerOpen"
      title="连续扫码收银"
      :continuous="true"
      @close="scannerOpen = false"
      @scanned="onScannedCode"
    />
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import {
  store,
  findGoodsByCode,
  getImageSrc,
  recordSale,
  clearSalesHistory,
  updateSettings,
  showToast,
} from '../utils/store.js';
import { formatMoney } from '../utils/calc.js';
import BarcodeScanner from '../components/BarcodeScanner.vue';

const cart = ref([]);
const searchKeyword = ref('');
const scannerOpen = ref(false);
const showHistory = ref(false);

const searchResults = computed(() => {
  const kw = searchKeyword.value.trim().toLowerCase();
  if (!kw) return [];
  return store.goodsList.filter(
    (g) =>
      String(g.name || '').toLowerCase().includes(kw) ||
      String(g.code || '').toLowerCase().includes(kw)
  );
});

const totalQuantity = computed(() => cart.value.reduce((s, it) => s + it.quantity, 0));
const totalPrice = computed(() =>
  cart.value.reduce((s, it) => s + (parseFloat(it.price) || 0) * it.quantity, 0).toFixed(2)
);
const totalProfit = computed(() =>
  cart.value
    .reduce((s, it) => s + ((parseFloat(it.price) || 0) - (parseFloat(it.purchasePrice) || 0)) * it.quantity, 0)
    .toFixed(2)
);

const todayStats = computed(() => {
  const todayStr = new Date().toDateString();
  let count = 0;
  let amount = 0;
  let profit = 0;
  for (const s of store.sales) {
    if (s.createdAt && new Date(s.createdAt).toDateString() === todayStr) {
      count += 1;
      amount += Number(s.totalPrice) || 0;
      profit += Number(s.totalProfit) || 0;
    }
  }
  return { count, amount, profit };
});

function addToCart(goods) {
  const existing = cart.value.find((it) => it.id === goods.id);
  if (existing) {
    existing.quantity += 1;
  } else {
    cart.value.push({
      ...goods,
      price: formatMoney(goods.price),
      quantity: 1,
    });
  }
  searchKeyword.value = '';
  showToast(`已加入：${goods.name}`, 'success', 1400);
}

function onScannedCode(code) {
  const found = findGoodsByCode(code);
  if (!found) {
    showToast(`未找到条码：${code}`, 'error');
    return;
  }
  addToCart(found);
}

function onEnterAdd() {
  const kw = searchKeyword.value.trim();
  if (!kw) return;
  const exact = findGoodsByCode(kw);
  if (exact) {
    addToCart(exact);
    return;
  }
  if (searchResults.value.length === 1) {
    addToCart(searchResults.value[0]);
  }
}

function changeQty(idx, delta) {
  const next = cart.value[idx].quantity + delta;
  if (next <= 0) {
    cart.value.splice(idx, 1);
  } else {
    cart.value[idx].quantity = next;
  }
}

function removeCartItem(idx) {
  if (!window.confirm(`从购物车移除「${cart.value[idx].name}」？`)) return;
  cart.value.splice(idx, 1);
}

function editItemPrice(idx) {
  const item = cart.value[idx];
  const val = window.prompt(`修改「${item.name}」的本单单价（元）：`, formatMoney(item.price));
  if (val === null) return;
  const num = parseFloat(val);
  if (!Number.isFinite(num) || num < 0) return showToast('请输入有效价格', 'error');
  item.price = num.toFixed(2);
}

function clearCart() {
  if (!window.confirm('确定清空当前购物车？')) return;
  cart.value = [];
}

async function toggleDeductStock(e) {
  await updateSettings({ deductStockOnSale: e.target.checked });
}

async function confirmCheckout() {
  if (cart.value.length === 0) return;
  const entry = await recordSale(cart.value, { deductStock: store.deductStockOnSale });
  cart.value = [];
  showToast(`收款成功 ¥${formatMoney(entry.totalPrice)}（${entry.totalQuantity} 件）`, 'success');
}

async function onClearSales() {
  if (!window.confirm('确定清空本地收银流水记录？')) return;
  await clearSalesHistory();
  showToast('已清空本地流水', 'success');
}
</script>
