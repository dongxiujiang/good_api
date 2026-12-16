<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h2 class="page-title">{{ isEdit ? '✏️ 编辑商品' : '➕ 添加商品' }}</h2>
        <p class="page-sub">
          填写商品名称后会自动保存（1 秒防抖）；毛利率按「(售价 - 进价) ÷ 售价」自动计算
        </p>
      </div>
      <div class="head-actions">
        <button class="btn btn-outline" @click="goBack">← 返回列表</button>
        <button class="btn btn-primary" @click="onManualSave">💾 保存并返回</button>
      </div>
    </div>

    <div class="card form-card">
      <!-- 图片区域 -->
      <div class="photo-section">
        <div class="photo-box" @click="onPreviewPhoto">
          <img v-if="previewSrc" :src="previewSrc" alt="商品图片" />
          <div v-else class="no-img">点击下方拍照或选图</div>
        </div>
        <div class="photo-actions">
          <button class="btn btn-outline" @click="takeNativeOrFilePhoto('camera')">📷 拍照</button>
          <button class="btn btn-outline" @click="takeNativeOrFilePhoto('gallery')">🖼️ 相册选择</button>
          <button v-if="previewSrc" class="btn btn-danger-outline" @click="onRemovePhoto">删除图片</button>
        </div>
        <input
          ref="cameraInput"
          type="file"
          accept="image/*"
          capture="environment"
          style="display: none"
          @change="onFilePicked"
        />
        <input
          ref="galleryInput"
          type="file"
          accept="image/*"
          style="display: none"
          @change="onFilePicked"
        />
      </div>

      <!-- 基本信息 -->
      <div class="form-grid">
        <div class="form-item">
          <label class="field-label">商品名称 <span class="req">*</span></label>
          <input
            v-model="form.name"
            type="text"
            class="input"
            placeholder="请输入商品名称（必填）"
          />
        </div>

        <div class="form-item">
          <label class="field-label">条形码 / 二维码</label>
          <div class="row-gap">
            <input
              v-model="form.code"
              type="text"
              class="input"
              placeholder="扫描或输入条码"
              @blur="checkDuplicateCode"
            />
            <button class="btn btn-outline" @click="scannerOpen = true">📷 扫码</button>
          </div>
          <div v-if="duplicateTip" class="warn-tip">{{ duplicateTip }}</div>
        </div>

        <div class="form-item">
          <label class="field-label">售价（元）</label>
          <input
            v-model="form.price"
            type="number"
            step="0.01"
            inputmode="decimal"
            class="input"
            placeholder="0.00"
          />
        </div>

        <div class="form-item">
          <label class="field-label">进价（元）</label>
          <input
            v-model="form.purchasePrice"
            type="number"
            step="0.01"
            inputmode="decimal"
            class="input"
            placeholder="0.00"
          />
        </div>

        <div class="form-item">
          <label class="field-label">库存数量</label>
          <input
            v-model="form.stock"
            type="number"
            step="1"
            inputmode="numeric"
            class="input"
            placeholder="例如：20"
          />
        </div>

        <div class="form-item">
          <label class="field-label">实时利润与毛利率</label>
          <div class="profit-preview">
            <span>利润：<strong :class="['profit-val', parseFloat(profitInfo.profit) < 0 && 'neg']">¥{{ profitInfo.profit || '0.00' }}</strong></span>
            <span>毛利率：<strong class="rate-pill">{{ formatProfitRate(profitInfo.profitRate) }}</strong></span>
          </div>
        </div>
      </div>

      <!-- 分类选择 -->
      <div class="form-item" style="margin-top: 14px">
        <label class="field-label">商品分类</label>
        <div class="cat-picker">
          <button
            v-for="cat in store.categories"
            :key="cat"
            type="button"
            :class="['cat-pill', form.category === cat && 'active']"
            @click="form.category = cat"
          >
            {{ cat }}
          </button>
          <button
            type="button"
            :class="['cat-pill', form.category === '' && 'active']"
            @click="form.category = ''"
          >
            未分类
          </button>
        </div>
      </div>

      <!-- 自定义属性 -->
      <div class="form-item" style="margin-top: 18px">
        <div class="row-between" style="margin-bottom: 8px">
          <label class="field-label" style="margin: 0">自定义属性（规格、产地、备注等）</label>
          <button type="button" class="btn-sm" @click="addAttr">＋ 添加属性</button>
        </div>
        <div v-if="form.customAttrs.length === 0" class="muted-sm">暂无自定义属性</div>
        <div v-for="(attr, idx) in form.customAttrs" :key="idx" class="attr-row">
          <input v-model="attr.key" type="text" class="input" placeholder="属性名（如：规格）" />
          <input v-model="attr.value" type="text" class="input" placeholder="属性值（如：500ml）" />
          <button type="button" class="icon-btn danger" @click="removeAttr(idx)">✕</button>
        </div>
      </div>

      <div class="form-footer">
        <span class="muted-sm">{{ autoSaveStatus }}</span>
        <div class="row-gap">
          <button class="btn btn-outline" @click="goBack">取消</button>
          <button class="btn btn-primary" @click="onManualSave">💾 保存并返回</button>
        </div>
      </div>
    </div>

    <BarcodeScanner
      :open="scannerOpen"
      title="扫描商品条码"
      @close="scannerOpen = false"
      @scanned="onCodeScanned"
    />
  </div>
</template>

<script setup>
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import {
  store,
  upsertGoods,
  findGoodsByCode,
  getImageSrc,
  openImagePreview,
  showToast,
} from '../utils/store.js';
import { computeProfit, formatProfitRate, compressImageFile } from '../utils/calc.js';
import BarcodeScanner from '../components/BarcodeScanner.vue';

const form = reactive({
  id: '',
  code: '',
  name: '',
  price: '',
  purchasePrice: '',
  stock: '',
  category: '',
  customAttrs: [],
  image: '',
});

const pendingImageBlob = ref(null);
const pendingImageUrl = ref('');
const loaded = ref(false);
const autoSaveStatus = ref('输入商品名称后将自动保存');
const duplicateTip = ref('');
const scannerOpen = ref(false);
const cameraInput = ref(null);
const galleryInput = ref(null);

let autoSaveTimer = null;

const isEdit = computed(() => Boolean(form.id));
const profitInfo = computed(() => computeProfit(form.price, form.purchasePrice));

const previewSrc = computed(() => {
  if (pendingImageUrl.value) return pendingImageUrl.value;
  if (form.image) return getImageSrc({ image: form.image });
  return '';
});

function initForm() {
  loaded.value = false;
  clearTimeout(autoSaveTimer);
  if (pendingImageUrl.value) {
    URL.revokeObjectURL(pendingImageUrl.value);
    pendingImageUrl.value = '';
  }
  pendingImageBlob.value = null;
  duplicateTip.value = '';

  const ctx = store.editContext || { mode: 'add' };
  if (ctx.mode === 'edit' && ctx.id) {
    const found = store.goodsList.find((g) => g.id === ctx.id);
    if (found) {
      form.id = found.id;
      form.code = found.code || '';
      form.name = found.name || '';
      form.price = found.price ?? '';
      form.purchasePrice = found.purchasePrice ?? '';
      form.stock = found.stock ?? '';
      form.category = found.category || '';
      form.image = found.image || '';
      form.customAttrs = Array.isArray(found.customAttrs)
        ? found.customAttrs.map((a) => ({ key: a.key || '', value: a.value || '' }))
        : [];
      autoSaveStatus.value = '已加载商品数据';
    } else {
      showToast('未找到该商品', 'error');
      goBack();
      return;
    }
  } else {
    form.id = '';
    form.code = ctx.code || '';
    form.name = '';
    form.price = '';
    form.purchasePrice = '';
    form.stock = '';
    form.category = store.categories[0] || '';
    form.image = '';
    form.customAttrs = [];
    if (ctx.imageBlob) {
      pendingImageBlob.value = ctx.imageBlob;
      pendingImageUrl.value = URL.createObjectURL(ctx.imageBlob);
    }
    autoSaveStatus.value = '输入商品名称后将自动保存';
  }

  setTimeout(() => {
    loaded.value = true;
  }, 50);
}

onMounted(initForm);
watch(() => store.editContext, initForm);

watch(
  form,
  () => {
    if (!loaded.value) return;
    if (!form.name.trim()) {
      autoSaveStatus.value = '请先输入商品名称';
      return;
    }
    autoSaveStatus.value = '有改动，即将自动保存...';
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      doSave({ silent: true });
    }, 1000);
  },
  { deep: true }
);

async function doSave({ silent = false } = {}) {
  if (!form.name.trim()) {
    if (!silent) showToast('请先输入商品名称', 'error');
    return false;
  }
  const saved = await upsertGoods({ ...form }, pendingImageBlob.value);
  form.id = saved.id;
  form.image = saved.image;
  if (pendingImageBlob.value) {
    pendingImageBlob.value = null;
    if (pendingImageUrl.value) {
      URL.revokeObjectURL(pendingImageUrl.value);
      pendingImageUrl.value = '';
    }
  }
  autoSaveStatus.value = `已保存（${new Date().toLocaleTimeString()}）`;
  if (!silent) showToast('保存成功', 'success');
  return true;
}

async function onManualSave() {
  clearTimeout(autoSaveTimer);
  const ok = await doSave({ silent: false });
  if (ok) {
    goBack();
  }
}

function goBack() {
  clearTimeout(autoSaveTimer);
  store.editContext = null;
  store.activeTab = 'goods';
}

function checkDuplicateCode() {
  const c = form.code.trim();
  if (!c) {
    duplicateTip.value = '';
    return;
  }
  const dup = findGoodsByCode(c, form.id || null);
  duplicateTip.value = dup ? `提示：条码与现有商品「${dup.name}」重复` : '';
}

function onCodeScanned(code) {
  form.code = code;
  checkDuplicateCode();
}

async function takeNativeOrFilePhoto(mode) {
  if (Capacitor.isNativePlatform()) {
    try {
      const photo = await Camera.getPhoto({
        quality: 82,
        allowEditing: false,
        resultType: CameraResultType.Uri,
        source: mode === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      });
      if (photo.webPath) {
        const resp = await fetch(photo.webPath);
        const blob = await resp.blob();
        await applyNewImageBlob(blob);
      }
      return;
    } catch (err) {
      if (String(err?.message || '').toLowerCase().includes('cancel')) return;
    }
  }
  if (mode === 'camera') cameraInput.value?.click();
  else galleryInput.value?.click();
}

async function onFilePicked(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  await applyNewImageBlob(file);
}

async function applyNewImageBlob(fileOrBlob) {
  try {
    const compressed = await compressImageFile(fileOrBlob);
    if (pendingImageUrl.value) URL.revokeObjectURL(pendingImageUrl.value);
    pendingImageBlob.value = compressed;
    pendingImageUrl.value = URL.createObjectURL(compressed);
    if (form.name.trim()) {
      await doSave({ silent: true });
    }
    showToast('图片已压缩并就绪', 'success');
  } catch (err) {
    showToast('图片处理失败：' + err.message, 'error');
  }
}

function onRemovePhoto() {
  if (!window.confirm('确定移除当前商品图片？')) return;
  if (pendingImageUrl.value) {
    URL.revokeObjectURL(pendingImageUrl.value);
    pendingImageUrl.value = '';
  }
  pendingImageBlob.value = null;
  form.image = '';
}

function onPreviewPhoto() {
  if (previewSrc.value) openImagePreview(previewSrc.value, form.name || '商品图片');
}

function addAttr() {
  form.customAttrs.push({ key: '', value: '' });
}

function removeAttr(idx) {
  form.customAttrs.splice(idx, 1);
}

onBeforeUnmount(() => {
  clearTimeout(autoSaveTimer);
  if (pendingImageUrl.value) URL.revokeObjectURL(pendingImageUrl.value);
});
</script>
