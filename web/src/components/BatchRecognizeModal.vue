<template>
  <div v-if="open" class="modal-backdrop batch-vision-mask" @click.self="closeModal">
    <div class="batch-vision-sheet">
      <div class="batch-vision-header">
        <div class="batch-vision-title">
          <Sparkles :size="18" class="accent-icon" />
          <span>一拍多识 · 批量上架</span>
        </div>
        <div class="batch-header-actions">
          <button
            v-if="photoPreview && !recognizing"
            type="button"
            class="btn-sm btn-primary"
            :disabled="aiAnalyzing"
            @click="runAiWholeImageAnalysis"
          >
            {{ aiAnalyzing ? 'AI精析中...' : '✨ AI精析' }}
          </button>
          <button type="button" class="icon-close-btn" @click="closeModal" title="关闭">
            <X :size="18" />
          </button>
        </div>
      </div>

      <div class="batch-vision-body">
        <!-- 错误或旧版 APK 提示 -->
        <div v-if="errorMsg && !recognizing" class="batch-error-box">
          <div class="batch-error-title">{{ isOldApkError ? '需要更新安卓客户端（APK）' : '识别未完成' }}</div>
          <p class="muted-sm">{{ errorMsg }}</p>
          <div class="batch-pick-actions">
            <a
              v-if="isOldApkError"
              :href="apkDownloadUrl"
              target="_blank"
              rel="noopener"
              class="btn btn-primary"
            >
              下载新版 APK（内置多商品模型）
            </a>
            <button type="button" class="btn btn-outline" @click="pickPhoto('camera')">重新拍照</button>
            <button type="button" class="btn btn-outline" @click="pickPhoto('gallery')">相册选图</button>
          </div>
        </div>

        <!-- 尚未拍照或正在识别时的引导区 -->
        <div v-if="!photoPreview && !recognizing && !errorMsg" class="batch-empty-box">
          <Camera :size="40" class="accent-icon" />
          <h3>拍一排货架或一堆商品，一次全部识别</h3>
          <p class="muted-sm">
            内置 YOLO11n 货架检测 + PP-OCRv5 中文识别，自动框出每个商品、裁剪封面图并匹配对应分类。
            建议单次拍 3–12 件，包装文字清晰识别率最高。
          </p>
          <div class="batch-pick-actions">
            <button type="button" class="btn btn-primary" @click="pickPhoto('camera')">
              <Camera :size="16" />
              <span>立即拍照</span>
            </button>
            <button type="button" class="btn btn-outline" @click="pickPhoto('gallery')">
              <ImageIcon :size="16" />
              <span>相册选图</span>
            </button>
          </div>
        </div>

        <!-- 识别加载中 -->
        <div v-if="recognizing" class="batch-loading-box">
          <div class="batch-spinner"></div>
          <div class="batch-loading-title">正在离线框选并逐件识别商品...</div>
          <p class="muted-sm">首次启动 ONNX 模型需加载约 2–4 秒，后续识别更快</p>
        </div>

        <!-- 识别结果区：原图选框叠加 + 逐件编辑卡片 -->
        <template v-if="photoPreview && !recognizing">
          <div class="batch-stage-card">
            <div class="batch-stage-wrap">
              <img :src="photoPreview" alt="识别原图" class="batch-stage-img" />
              <button
                v-for="item in items"
                :key="item.index"
                type="button"
                :class="['batch-bbox', item.selected && 'selected', activeIndex === item.index && 'focused']"
                :style="boxStyle(item.box)"
                @click="toggleBox(item)"
              >
                <span class="batch-bbox-tag">#{{ item.index }}</span>
              </button>
            </div>
            <div class="batch-stage-bar">
              <span class="muted-sm">
                检出 <strong>{{ items.length }}</strong> 件 · 已选 <strong>{{ selectedCount }}</strong> 件
                <template v-if="detectorModeLabel">（{{ detectorModeLabel }}）</template>
              </span>
              <div class="batch-stage-btns">
                <button
                  type="button"
                  class="btn-sm btn-primary"
                  :disabled="aiAnalyzing || !photoPreview"
                  @click="runAiWholeImageAnalysis"
                >
                  {{ aiAnalyzing ? 'AI精析中...' : '✨ AI整图精析' }}
                </button>
                <button type="button" class="btn-sm" @click="toggleSelectAll">
                  {{ allSelected ? '全不选' : '全选' }}
                </button>
                <button type="button" class="btn-sm" @click="pickPhoto('camera')">重拍</button>
                <button type="button" class="btn-sm" @click="pickPhoto('gallery')">换图</button>
              </div>
            </div>
            <div v-if="aiScene" class="batch-ai-scene">
              ✨ {{ aiModelUsed ? `[${aiModelUsed}] ` : '' }}整图理解：{{ aiScene }}
            </div>
          </div>

          <!-- 批量新建/指定新品类快捷栏 -->
          <div v-if="items.length > 0" class="batch-category-bar">
            <input
              v-model="newBatchCategory"
              type="text"
              class="input batch-mini-input batch-new-cat-input"
              placeholder="输入新品类名（如：数码配件）批量归类"
              @keyup.enter="applyNewCategoryToSelected"
            />
            <button
              type="button"
              class="btn-sm btn-primary"
              :disabled="!newBatchCategory.trim() || selectedCount === 0"
              @click="applyNewCategoryToSelected"
            >
              ＋新建并应用({{ selectedCount }})
            </button>
            <button
              v-if="pendingSuggestedCategories.length > 0"
              type="button"
              class="btn-sm"
              @click="applyAllSuggestedCategories"
            >
              一键建推荐类({{ pendingSuggestedCategories.length }})
            </button>
          </div>

          <!-- 待上架商品卡片列表 -->
          <div class="batch-items-list">
            <div
              v-for="item in items"
              :key="item.index"
              :id="`batch-item-${item.index}`"
              :class="['batch-item-card', !item.selected && 'dimmed', activeIndex === item.index && 'focused']"
              @click="activeIndex = item.index"
            >
              <div class="batch-item-top">
                <label class="batch-check-label" @click.stop>
                  <input v-model="item.selected" type="checkbox" />
                  <span class="batch-item-no">#{{ item.index }}</span>
                </label>

                <button
                  type="button"
                  class="batch-crop-btn"
                  title="点击调整裁剪或换图"
                  @click.stop="openCropEditor(item)"
                >
                  <img
                    v-if="item.cropBase64"
                    :src="item.cropBase64"
                    alt="商品裁图"
                    class="batch-crop-thumb"
                  />
                  <span v-else class="batch-crop-empty">无图</span>
                  <span class="batch-crop-badge">裁剪</span>
                </button>

                <div class="batch-item-fields">
                  <input
                    v-model="item.name"
                    type="text"
                    class="input batch-name-input"
                    placeholder="商品名称（必填）"
                  />

                  <div class="batch-cat-row">
                    <select v-model="item.category" class="select-compact batch-cat-select">
                      <option value="">未分类</option>
                      <option v-for="cat in store.categories" :key="cat" :value="cat">{{ cat }}</option>
                    </select>
                    <button
                      v-if="item.suggestedCategory && !store.categories.includes(item.suggestedCategory)"
                      type="button"
                      class="btn-sm btn-primary"
                      @click.stop="createAndUseCategory(item)"
                    >
                      ＋新建「{{ item.suggestedCategory }}」
                    </button>
                  </div>

                  <div class="batch-price-row">
                    <input
                      v-model="item.price"
                      type="number"
                      step="0.01"
                      inputmode="decimal"
                      class="input batch-mini-input"
                      placeholder="售价 ¥"
                    />
                    <input
                      v-model="item.purchasePrice"
                      type="number"
                      step="0.01"
                      inputmode="decimal"
                      class="input batch-mini-input"
                      placeholder="进价 ¥"
                    />
                  </div>
                </div>
              </div>

              <!-- 重复提醒 / 条码 / 规格 -->
              <div v-if="item.duplicate || item.barcode || item.attrs?.length" class="batch-item-meta">
                <span v-if="item.duplicate" class="batch-dup-tag">
                  ⚠️ 店内已有（{{ item.duplicate.reason }}：{{ item.duplicate.goods.name }}）
                </span>
                <span v-if="item.barcode" class="batch-meta-pill">条码 {{ item.barcode }}</span>
                <span v-for="(a, ai) in item.attrs" :key="ai" class="batch-meta-pill">
                  {{ a.key }}: {{ a.value }}
                </span>
              </div>

              <!-- PP-OCRv5 候选词条 -->
              <div v-if="item.candidates?.length" class="vision-chips batch-chips">
                <button
                  v-for="(cand, ci) in item.candidates.slice(0, 6)"
                  :key="ci"
                  type="button"
                  :class="['vision-chip', item.name === cand && 'active']"
                  @click.stop="item.name = cand"
                >
                  {{ cand }}
                </button>
              </div>
            </div>
          </div>
        </template>
      </div>

      <!-- 底部提交栏 -->
      <div v-if="items.length > 0 && !recognizing" class="batch-vision-footer">
        <button type="button" class="btn btn-outline" :disabled="saving" @click="closeModal">取消</button>
        <button
          type="button"
          class="btn btn-primary batch-submit-btn"
          :disabled="saving || selectedCount === 0"
          @click="saveSelectedItems"
        >
          {{ saving ? `正在入库 (${savedProgress}/${selectedCount})...` : `一键加入对应分类（${selectedCount} 件）` }}
        </button>
      </div>

      <!-- 退出草稿二次确认弹窗 -->
      <div v-if="showExitConfirm" class="exit-confirm-mask" @click.self="showExitConfirm = false">
        <div class="exit-confirm-card">
          <div class="exit-confirm-title">离开拍照识别页？</div>
          <div class="exit-confirm-msg">选择「保存并返回」可在下次点「一拍多识」时继续编辑当前草稿。</div>
          <div class="exit-confirm-actions-col">
            <button type="button" class="btn btn-primary" @click="confirmSaveAndClose">保存并返回</button>
            <button type="button" class="btn exit-confirm-danger" @click="confirmDiscardAndClose">不保存返回</button>
            <button type="button" class="btn btn-outline" @click="showExitConfirm = false">继续编辑</button>
          </div>
        </div>
      </div>

      <!-- 手动调整封面裁剪弹窗 -->
      <div v-if="cropEditor.open" class="crop-editor-mask" @click.self="closeCropEditor">
        <div class="crop-editor-card">
          <div class="crop-editor-header">
            <span class="crop-editor-title">调整封面裁剪 #{{ cropEditor.item?.index }}</span>
            <button type="button" class="icon-btn" @click="closeCropEditor">
              <X :size="18" />
            </button>
          </div>
          <div class="crop-editor-tip">在原图上直接手指/鼠标框选商品区域，或点下方微调</div>

          <div class="crop-stage-wrap">
            <div class="crop-stage-inner">
              <img :src="photoPreview" alt="原图" class="crop-stage-img" draggable="false" />
              <div
                ref="cropStageRef"
                class="crop-drag-overlay"
                @pointerdown="onCropPointerDown"
                @pointermove="onCropPointerMove"
                @pointerup="onCropPointerUp"
                @pointercancel="onCropPointerUp"
              >
                <div class="crop-drag-box" :style="boxStyle(cropEditor.box)" />
              </div>
            </div>
          </div>

          <div class="crop-editor-preview-row">
            <div class="crop-preview-box">
              <img v-if="cropEditor.preview" :src="cropEditor.preview" alt="封面预览" class="crop-live-preview" />
              <span class="crop-preview-label">1:1 封面预览</span>
            </div>
            <div class="crop-editor-actions">
              <button type="button" class="btn-sm" @click="adjustCropPad(0.06)">扩大一圈</button>
              <button type="button" class="btn-sm" @click="adjustCropPad(-0.05)">收紧一圈</button>
              <button type="button" class="btn-sm" @click="resetCropBox">重置原框</button>
              <button type="button" class="btn-sm" @click="useWholeImageBox">使用整图</button>
              <button type="button" class="btn-sm btn-primary" @click="triggerSingleCoverPick">单独换图</button>
            </div>
          </div>

          <div class="crop-editor-footer">
            <button type="button" class="btn btn-outline" @click="closeCropEditor">取消</button>
            <button type="button" class="btn btn-primary" @click="applyCropEditor">应用此封面</button>
          </div>
        </div>
      </div>

      <input
        ref="singleCoverInput"
        type="file"
        accept="image/*"
        style="display: none"
        @change="onSingleCoverPicked"
      />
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
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Camera as CapCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Camera, Image as ImageIcon, Sparkles, X } from 'lucide-vue-next';
import { store, upsertGoods, saveCategoriesList, showToast } from '../utils/store.js';
import { api } from '../utils/api.js';
import {
  getBatchDraftScope,
  saveBatchDraft,
  loadBatchDraft,
  clearBatchDraft,
} from '../utils/batchDraft.js';
import {
  isLocalVisionSupported,
  recognizeAllGoodsLocally,
  dataUrlToBlob,
  compressDataUrl,
  cropImageByBox,
  formatSquareCover,
  computeBoxIoU,
  renderAnnotatedImage,
} from '../utils/localVision.js';

const props = defineProps({
  open: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);

const cameraInput = ref(null);
const galleryInput = ref(null);
const singleCoverInput = ref(null);
const cropStageRef = ref(null);

const cropEditor = ref({
  open: false,
  item: null,
  box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  preview: '',
  customCover: false,
});
let cropDragState = null;

const photoPreview = ref('');
const recognizing = ref(false);
const aiAnalyzing = ref(false);
const aiScene = ref('');
const aiModelUsed = ref('');
const saving = ref(false);
const savedProgress = ref(0);
const fallbackWholeImage = ref(false);
const detectorMode = ref('');
const activeIndex = ref(0);
const items = ref([]);
const errorMsg = ref('');
const isOldApkError = ref(false);
const newBatchCategory = ref('');

const apkDownloadUrl = computed(() => {
  const base = (store.apiBase || 'https://dongxiu.fun').replace(/\/+$/, '');
  return `${base}/downloads/DongxiuStore.apk`;
});

const selectedCount = computed(() => items.value.filter((i) => i.selected).length);
const allSelected = computed(() => items.value.length > 0 && selectedCount.value === items.value.length);
const detectorModeLabel = computed(() => {
  if (aiModelUsed.value) return `在线AI精析 · ${aiModelUsed.value}`;
  if (fallbackWholeImage.value || detectorMode.value === 'whole-image') return '整图兜底';
  if (detectorMode.value === 'multi-fusion') return '多模型融合检测';
  if (detectorMode.value === 'yolo11n-general') return '通用多物体检测';
  if (detectorMode.value === 'sku110k-low') return '货架低阈值补检';
  if (detectorMode.value === 'mlkit-object') return '无类别多物体检测';
  return '';
});
const pendingSuggestedCategories = computed(() => {
  const set = new Set();
  for (const it of items.value) {
    if (it.selected && !it.category && it.suggestedCategory && !store.categories.includes(it.suggestedCategory)) {
      set.add(it.suggestedCategory);
    }
  }
  return Array.from(set);
});

let draftSaveTimer = null;
let capAppStateHandle = null;
const showExitConfirm = ref(false);

function buildDraftSnapshot() {
  if (!photoPreview.value || !photoPreview.value.startsWith('data:')) return null;
  return {
    scopeKey: getBatchDraftScope(store),
    photoPreview: photoPreview.value,
    items: items.value,
    aiScene: aiScene.value,
    aiModelUsed: aiModelUsed.value,
    detectorMode: detectorMode.value,
    fallbackWholeImage: fallbackWholeImage.value,
    activeIndex: activeIndex.value,
  };
}

function flushSaveDraft() {
  clearTimeout(draftSaveTimer);
  if (!props.open || saving.value) return;
  const snap = buildDraftSnapshot();
  if (snap) saveBatchDraft(snap);
}

function scheduleSaveDraft() {
  if (!props.open || saving.value || recognizing.value) return;
  clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    const snap = buildDraftSnapshot();
    if (snap) saveBatchDraft(snap);
  }, 320);
}

function onVisibilityOrHide() {
  if (document.hidden) flushSaveDraft();
}

function handleHardwareBack() {
  if (showExitConfirm.value) {
    showExitConfirm.value = false;
    return;
  }
  if (cropEditor.value.open) {
    closeCropEditor();
    return;
  }
  closeModal();
}

onMounted(() => {
  store.batchRecognizeBackHandler = handleHardwareBack;
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityOrHide);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushSaveDraft);
  }
  if (Capacitor.isNativePlatform()) {
    CapApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) flushSaveDraft();
    })
      .then((h) => {
        capAppStateHandle = h;
      })
      .catch(() => {});
  }
});

onBeforeUnmount(() => {
  clearTimeout(draftSaveTimer);
  if (store.batchRecognizeBackHandler === handleHardwareBack) {
    store.batchRecognizeBackHandler = null;
  }
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityOrHide);
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('pagehide', flushSaveDraft);
  }
  if (capAppStateHandle) {
    capAppStateHandle.remove?.();
    capAppStateHandle = null;
  }
});

watch(
  [photoPreview, items, aiScene, aiModelUsed, detectorMode, fallbackWholeImage, activeIndex],
  () => {
    scheduleSaveDraft();
  },
  { deep: true }
);

watch(
  () => props.open,
  async (val) => {
    if (val) {
      if (!photoPreview.value && items.value.length === 0 && !recognizing.value) {
        const draft = await loadBatchDraft(getBatchDraftScope(store));
        if (draft && props.open) {
          photoPreview.value = draft.photoPreview || '';
          items.value = Array.isArray(draft.items) ? draft.items : [];
          aiScene.value = draft.aiScene || '';
          aiModelUsed.value = draft.aiModelUsed || '';
          detectorMode.value = draft.detectorMode || '';
          fallbackWholeImage.value = Boolean(draft.fallbackWholeImage);
          activeIndex.value = Number(draft.activeIndex) || items.value[0]?.index || 0;
          if (items.value.length > 0) {
            showToast(`已自动恢复上次识别草稿（${items.value.length} 件）`, 'info', 2400);
          }
          return;
        }
      }
      setTimeout(() => {
        if (props.open && !photoPreview.value && !recognizing.value) {
          pickPhoto('camera');
        }
      }, 150);
    } else {
      resetState();
    }
  },
  { immediate: true }
);

function resetState() {
  photoPreview.value = '';
  recognizing.value = false;
  aiAnalyzing.value = false;
  aiScene.value = '';
  aiModelUsed.value = '';
  saving.value = false;
  savedProgress.value = 0;
  fallbackWholeImage.value = false;
  detectorMode.value = '';
  activeIndex.value = 0;
  items.value = [];
  errorMsg.value = '';
  isOldApkError.value = false;
  cropEditor.value = {
    open: false,
    item: null,
    box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
    preview: '',
    customCover: false,
  };
  cropDragState = null;
  showExitConfirm.value = false;
}

async function closeModal() {
  if (saving.value) return;
  const hasDraftContent =
    items.value.length > 0 || (typeof photoPreview.value === 'string' && photoPreview.value.startsWith('data:'));
  if (hasDraftContent) {
    showExitConfirm.value = true;
    return;
  }
  clearTimeout(draftSaveTimer);
  await clearBatchDraft();
  emit('close');
}

async function confirmSaveAndClose() {
  showExitConfirm.value = false;
  clearTimeout(draftSaveTimer);
  const snap = buildDraftSnapshot();
  if (snap) {
    await saveBatchDraft(snap);
    showToast('已保存识别草稿，下次点「一拍多识」可继续编辑', 'info', 2400);
  }
  emit('close');
}

async function confirmDiscardAndClose() {
  showExitConfirm.value = false;
  clearTimeout(draftSaveTimer);
  await clearBatchDraft();
  emit('close');
}

async function pickPhoto(source) {
  errorMsg.value = '';
  isOldApkError.value = false;
  if (Capacitor.isNativePlatform()) {
    try {
      const photo = await CapCamera.getPhoto({
        quality: 88,
        allowEditing: false,
        resultType: CameraResultType.Uri,
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      });
      if (photo.webPath) {
        const resp = await fetch(photo.webPath);
        const blob = await resp.blob();
        await processImageBlob(blob);
      } else {
        errorMsg.value = '未获取到拍摄的照片，请重试或改用相册选图';
      }
      return;
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (msg.toLowerCase().includes('cancel') || msg.includes('User cancelled')) return;
      errorMsg.value = `调用${source === 'camera' ? '摄像头' : '相册'}失败：${msg || '请检查相机权限'}`;
      showToast(errorMsg.value, 'error', 3600);
      return;
    }
  }
  if (source === 'camera') cameraInput.value?.click();
  else galleryInput.value?.click();
}

async function onFilePicked(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  await processImageBlob(file);
}

async function processImageBlob(fileOrBlob) {
  recognizing.value = true;
  errorMsg.value = '';
  isOldApkError.value = false;
  items.value = [];
  fallbackWholeImage.value = false;
  detectorMode.value = '';
  aiScene.value = '';
  aiModelUsed.value = '';
  await clearBatchDraft();
  try {
    photoPreview.value = URL.createObjectURL(fileOrBlob);
  } catch {}
  if (!isLocalVisionSupported()) {
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(fileOrBlob);
      });
      photoPreview.value = await compressDataUrl(dataUrl, 1600, 0.86);
      recognizing.value = false;
      await runAiWholeImageAnalysis();
    } catch (err) {
      errorMsg.value = `图片读取失败：${err?.message || err}`;
      recognizing.value = false;
    }
    return;
  }
  try {
    const res = await recognizeAllGoodsLocally(fileOrBlob, {
      storeCategories: store.categories,
      storeGoodsList: store.goodsList,
      maxItems: 45,
      confThreshold: 0.25,
    });
    photoPreview.value = res.imageDataUrl || photoPreview.value;
    fallbackWholeImage.value = res.fallbackWholeImage;
    detectorMode.value = res.detectorMode || '';
    const enhancedItems = await Promise.all(
      (res.items || []).map(async (it) => {
        const origBox = it.box ? { ...it.box } : null;
        let cover = it.cropBase64 || '';
        if (photoPreview.value && origBox) {
          const fresh = await cropImageByBox(photoPreview.value, origBox, 0.14, 600, true);
          if (fresh) cover = fresh;
        }
        return { ...it, originalBox: origBox, cropBase64: cover };
      })
    );
    items.value = enhancedItems;
    activeIndex.value = enhancedItems[0]?.index || 0;
    flushSaveDraft();
    const namedCount = res.items.filter((i) => i.name).length;
    if (res.items.length > 0 && namedCount > 0) {
      showToast(`已识别出 ${res.items.length} 件商品（${namedCount} 件已提取品名）`, 'success');
    } else if (res.items.length > 0) {
      showToast('已检出区域，但未识别到清晰商品文字，请对准包装正面重拍', 'info', 3500);
    } else {
      showToast('未检测到商品，请靠近重拍', 'info');
    }
  } catch (err) {
    const msg = String(err?.message || err || '多商品识别失败');
    if (/not implemented|unimplemented/i.test(msg)) {
      isOldApkError.value = true;
      errorMsg.value = '当前手机里还是旧版 APK，尚未内置 YOLO11n + PP-OCRv5 多商品离线模型，请下载安装新版 APK（约 79.5 MB）后再试。';
    } else {
      errorMsg.value = `多商品识别失败：${msg}`;
    }
    photoPreview.value = '';
    showToast(errorMsg.value, 'error', 4000);
  } finally {
    recognizing.value = false;
  }
}

async function runAiWholeImageAnalysis() {
  if (!photoPreview.value || aiAnalyzing.value) return;
  if (!store.token) {
    showToast('请先登录账号后再使用在线 AI 整图精析', 'info');
    return;
  }
  aiAnalyzing.value = true;
  try {
    const prevLocalItems = [...items.value];
    const compressed = await compressDataUrl(photoPreview.value, 1280, 0.86);
    const resp = await api.analyzeBatchVision(
      store.apiBase,
      { token: store.token, storeId: store.activeStoreId },
      { imageBase64: compressed, existingCategories: store.categories }
    );
    const data = resp?.data || {};
    aiScene.value = data.scene || '';
    aiModelUsed.value = data.model || 'Qwen3.8-Flash';
    fallbackWholeImage.value = false;

    const aiItems = Array.isArray(data.items) ? data.items : [];
    if (aiItems.length === 0) {
      showToast('AI 整图分析未发现待上架商品，已保留本地识别结果', 'info', 3000);
      return;
    }

    const seenNames = new Map();
    const mapped = [];
    for (let i = 0; i < aiItems.length; i++) {
      const it = aiItems[i];
      const name = String(it.name || '').trim();
      const rawCat = String(it.category || '').trim();
      const matchedCat = store.categories.find((c) => c === rawCat) || '';
      const suggestedCat = matchedCat ? '' : rawCat;

      // 优先采用 Qwen3.8 的精准 bbox_2d 坐标裁剪，若与本地框重合度高则继承本地条码
      let bestLocal = null;
      let bestIoU = 0.3;
      for (const loc of prevLocalItems) {
        const sc = computeBoxIoU(it.box, loc.box);
        if (sc > bestIoU) {
          bestIoU = sc;
          bestLocal = loc;
        }
      }
      const finalBox = it.box;
      const cropBase64 = await cropImageByBox(photoPreview.value, finalBox, 0.14, 600, true);
      const barcode = bestLocal?.barcode || '';

      const normName = name.toLowerCase().replace(/\s+/g, '');
      let duplicate = null;
      if (normName.length >= 2) {
        const inStore = store.goodsList.find(
          (g) => String(g.name || '').toLowerCase().replace(/\s+/g, '') === normName
        );
        if (inStore) {
          duplicate = { reason: '同品名', goods: inStore };
        } else if (seenNames.has(normName)) {
          duplicate = { reason: '同图重复', goods: { name: `#${seenNames.get(normName)}` } };
        } else {
          seenNames.set(normName, i + 1);
        }
      }

      mapped.push({
        index: i + 1,
        confidence: Number(it.confidence) || 0.92,
        box: finalBox,
        originalBox: finalBox ? { ...finalBox } : null,
        cropBase64,
        name,
        candidates: [name],
        category: matchedCat,
        suggestedCategory: suggestedCat,
        categorySource: matchedCat ? 'ai-exact' : 'ai-suggest',
        barcode,
        attrs: Array.isArray(it.attrs) ? it.attrs : [],
        price: '',
        purchasePrice: '',
        selected: !duplicate && Boolean(name),
        duplicate,
        rawLineCount: 1,
      });
    }
    items.value = mapped;
    activeIndex.value = mapped[0]?.index || 0;
    flushSaveDraft();
    showToast(`AI 整图精析完成：识别出 ${mapped.length} 件商品`, 'success');
  } catch (err) {
    showToast(err?.message || '在线 AI 整图精析暂不可用，已保留本地离线结果', 'error', 3600);
  } finally {
    aiAnalyzing.value = false;
  }
}

function boxStyle(box) {
  const x = Math.max(0, Math.min(1, Number(box?.x) || 0)) * 100;
  const y = Math.max(0, Math.min(1, Number(box?.y) || 0)) * 100;
  const w = Math.max(0.02, Math.min(1, Number(box?.w) || 0.1)) * 100;
  const h = Math.max(0.02, Math.min(1, Number(box?.h) || 0.1)) * 100;
  return {
    left: `${x}%`,
    top: `${y}%`,
    width: `${w}%`,
    height: `${h}%`,
  };
}

function toggleBox(item) {
  item.selected = !item.selected;
  activeIndex.value = item.index;
  const el = document.getElementById(`batch-item-${item.index}`);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function toggleSelectAll() {
  const target = !allSelected.value;
  for (const it of items.value) {
    it.selected = target;
  }
}

function clampBox(b) {
  const x = Math.max(0, Math.min(0.95, Number(b?.x) || 0));
  const y = Math.max(0, Math.min(0.95, Number(b?.y) || 0));
  const w = Math.max(0.05, Math.min(1 - x, Number(b?.w) || 0.2));
  const h = Math.max(0.05, Math.min(1 - y, Number(b?.h) || 0.2));
  return { x, y, w, h };
}

async function refreshCropPreview(padRatio = 0.04) {
  if (!photoPreview.value || !cropEditor.value.open) return;
  const preview = await cropImageByBox(photoPreview.value, cropEditor.value.box, padRatio, 600, true);
  if (preview) {
    cropEditor.value.preview = preview;
    cropEditor.value.customCover = false;
  }
}

async function openCropEditor(item) {
  if (!item) return;
  const startBox = clampBox(item.box || item.originalBox || { x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  cropEditor.value = {
    open: true,
    item,
    box: startBox,
    preview: item.cropBase64 || '',
    customCover: false,
  };
  if (photoPreview.value) {
    await refreshCropPreview(0.08);
  }
}

function closeCropEditor() {
  cropEditor.value.open = false;
  cropEditor.value.item = null;
  cropDragState = null;
}

function getRelPoint(e) {
  const el = cropStageRef.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
  };
}

function onCropPointerDown(e) {
  const pt = getRelPoint(e);
  if (!pt) return;
  try {
    e.currentTarget?.setPointerCapture?.(e.pointerId);
  } catch {}
  cropDragState = { startX: pt.x, startY: pt.y, pointerId: e.pointerId };
}

function onCropPointerMove(e) {
  if (!cropDragState) return;
  const pt = getRelPoint(e);
  if (!pt) return;
  const x1 = Math.min(cropDragState.startX, pt.x);
  const y1 = Math.min(cropDragState.startY, pt.y);
  const x2 = Math.max(cropDragState.startX, pt.x);
  const y2 = Math.max(cropDragState.startY, pt.y);
  if (x2 - x1 < 0.03 || y2 - y1 < 0.03) return;
  cropEditor.value.box = clampBox({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
}

async function onCropPointerUp() {
  if (!cropDragState) return;
  cropDragState = null;
  await refreshCropPreview(0.02);
}

async function adjustCropPad(delta) {
  const b = cropEditor.value.box;
  const dw = Math.max(0.03, b.w * Math.abs(delta));
  const dh = Math.max(0.03, b.h * Math.abs(delta));
  const sign = delta >= 0 ? 1 : -1;
  const nextX = b.x - sign * dw;
  const nextY = b.y - sign * dh;
  const nextW = b.w + sign * dw * 2;
  const nextH = b.h + sign * dh * 2;
  cropEditor.value.box = clampBox({
    x: Math.max(0, nextX),
    y: Math.max(0, nextY),
    w: Math.max(0.06, nextW),
    h: Math.max(0.06, nextH),
  });
  await refreshCropPreview(0.02);
}

async function resetCropBox() {
  const orig = cropEditor.value.item?.originalBox || cropEditor.value.item?.box || { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  cropEditor.value.box = clampBox(orig);
  await refreshCropPreview(0.14);
}

async function useWholeImageBox() {
  cropEditor.value.box = { x: 0, y: 0, w: 1, h: 1 };
  await refreshCropPreview(0);
}

function triggerSingleCoverPick() {
  singleCoverInput.value?.click();
}

async function onSingleCoverPicked(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const reader = new FileReader();
    const dataUrl = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.readAsDataURL(file);
    });
    const formatted = await formatSquareCover(dataUrl, 600, true);
    if (formatted) {
      cropEditor.value.preview = formatted;
      cropEditor.value.customCover = true;
      showToast('已生成 1:1 封面预览，点击「应用此封面」生效', 'success');
    }
  } catch (err) {
    showToast(err?.message || '换图失败', 'error');
  }
}

function applyCropEditor() {
  const target = cropEditor.value.item;
  if (!target) return closeCropEditor();
  if (!cropEditor.value.customCover) {
    target.box = { ...cropEditor.value.box };
  }
  if (cropEditor.value.preview) {
    target.cropBase64 = cropEditor.value.preview;
  }
  flushSaveDraft();
  showToast(`已更新 #${target.index} 商品封面`, 'success');
  closeCropEditor();
}

async function createAndUseCategory(item) {
  const cat = String(item.suggestedCategory || '').trim();
  if (!cat) return;
  if (!store.categories.includes(cat)) {
    await saveCategoriesList([...store.categories, cat]);
  }
  item.category = cat;
  showToast(`已新建并选中分类「${cat}」`, 'success');
}

async function applyNewCategoryToSelected() {
  const cat = String(newBatchCategory.value || '').trim();
  if (!cat) return;
  const chosen = items.value.filter((i) => i.selected);
  if (chosen.length === 0) {
    showToast('请先勾选至少 1 件商品', 'info');
    return;
  }
  if (!store.categories.includes(cat)) {
    await saveCategoriesList([...store.categories, cat]);
  }
  for (const it of chosen) {
    it.category = cat;
  }
  newBatchCategory.value = '';
  showToast(`已将 ${chosen.length} 件商品归入「${cat}」`, 'success');
}

async function applyAllSuggestedCategories() {
  const toCreate = pendingSuggestedCategories.value;
  if (toCreate.length === 0) return;
  const merged = [...store.categories];
  for (const c of toCreate) {
    if (!merged.includes(c)) merged.push(c);
  }
  await saveCategoriesList(merged);
  let count = 0;
  for (const it of items.value) {
    if (it.selected && !it.category && it.suggestedCategory && merged.includes(it.suggestedCategory)) {
      it.category = it.suggestedCategory;
      count += 1;
    }
  }
  showToast(`已新建 ${toCreate.length} 个分类并应用到 ${count} 件商品`, 'success');
}

async function saveSelectedItems() {
  const chosen = items.value.filter((i) => i.selected);
  if (chosen.length === 0) return;

  const unnamed = chosen.filter((i) => !String(i.name || '').trim());
  if (unnamed.length > 0) {
    showToast(`还有 ${unnamed.length} 件已选商品未填名称（如 #${unnamed[0].index}）`, 'error');
    activeIndex.value = unnamed[0].index;
    const el = document.getElementById(`batch-item-${unnamed[0].index}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  saving.value = true;
  savedProgress.value = 0;
  try {
    for (const it of chosen) {
      const cat = String(it.category || '').trim();
      if (cat && !store.categories.includes(cat)) {
        await saveCategoriesList([...store.categories, cat]);
      }
      const cropBlob = it.cropBase64 ? dataUrlToBlob(it.cropBase64) : null;
      await upsertGoods(
        {
          name: String(it.name || '').trim(),
          code: String(it.barcode || '').trim(),
          price: it.price,
          purchasePrice: it.purchasePrice,
          stock: '',
          category: cat,
          customAttrs: Array.isArray(it.attrs) ? it.attrs : [],
        },
        cropBlob
      );
      savedProgress.value += 1;
    }
    showToast(`已成功批量上架 ${chosen.length} 件商品到对应分类`, 'success', 3200);
    clearTimeout(draftSaveTimer);
    await clearBatchDraft();
    emit('close');
  } catch (err) {
    showToast('批量入库失败：' + (err?.message || '未知错误'), 'error');
  } finally {
    saving.value = false;
  }
}
</script>
