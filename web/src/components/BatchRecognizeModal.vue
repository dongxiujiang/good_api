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
            type="button"
            class="btn-sm"
            @click="goToVlmSettings"
            title="前往设置管理离线大模型"
          >
            {{ currentModeBadge }}
          </button>
          <button
            v-if="photoPreview && !recognizing"
            type="button"
            class="btn-sm btn-primary"
            :disabled="aiAnalyzing || vlmBusy"
            @click="runAiWholeImageAnalysis()"
          >
            {{ aiAnalyzing ? 'AI精析中...' : '✨ 在线AI' }}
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
            支持在线 AI 与手机本地离线流水线（YOLOE-26s + PP-ShiTuV2 + PP-OCRv5 + MiniCPM-V / Qwen3.5 单品兜底）自由切换，自动识别品名、分类、抠图并留存多包装样本特征。
          </p>
          <div class="vlm-mode-bar">
            <button
              type="button"
              :class="['vlm-mode-pill', visionPrefs.defaultMode === 'online' && 'active']"
              @click="setDefaultMode('online')"
            >
              在线 AI
            </button>
            <button
              type="button"
              :class="['vlm-mode-pill', visionPrefs.defaultMode === 'offline-vlm' && 'active']"
              @click="setDefaultMode('offline-vlm')"
            >
              离线大模型{{ downloadedVlmShort ? `(${downloadedVlmShort})` : '' }}
            </button>
            <button
              type="button"
              :class="['vlm-mode-pill', visionPrefs.defaultMode === 'offline-fast' && 'active']"
              @click="setDefaultMode('offline-fast')"
            >
              极速框选
            </button>
          </div>
          <div class="batch-pick-actions">
            <button type="button" class="btn btn-primary" :disabled="pickingPhoto || recognizing" @click="pickPhoto('camera')">
              <Camera :size="16" />
              <span>{{ pickingPhoto ? '正在打开...' : '立即拍照' }}</span>
            </button>
            <button type="button" class="btn btn-outline" :disabled="pickingPhoto || recognizing" @click="pickPhoto('gallery')">
              <ImageIcon :size="16" />
              <span>{{ pickingPhoto ? '正在打开...' : '相册选图' }}</span>
            </button>
          </div>
        </div>

        <!-- 识别加载中 -->
        <div v-if="recognizing" class="batch-loading-box">
          <div class="batch-spinner"></div>
          <div class="batch-loading-title">{{ recognizingText }}</div>
          <p class="muted-sm">{{ recognizingSubtext }}</p>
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
                  :disabled="aiAnalyzing || vlmBusy || !photoPreview"
                  @click="runAiWholeImageAnalysis()"
                >
                  {{ aiAnalyzing ? '在线识别中...' : '✨ 在线AI' }}
                </button>
                <button
                  v-if="hasAnyDownloadedVlm"
                  type="button"
                  class="btn-sm"
                  :disabled="aiAnalyzing || vlmBusy || !photoPreview"
                  @click="runLocalVlmWholeImageAnalysis()"
                >
                  {{ vlmBusy ? (vlmProgressText || '离线精修中...') : '离线大模型' }}
                </button>
                <button type="button" class="btn-sm" @click="toggleSelectAll">
                  {{ allSelected ? '全不选' : '全选' }}
                </button>
                <button type="button" class="btn-sm" :disabled="pickingPhoto || recognizing" @click="pickPhoto('camera')">重拍</button>
                <button type="button" class="btn-sm" :disabled="pickingPhoto || recognizing" @click="pickPhoto('gallery')">换图</button>
              </div>
            </div>
            <div v-if="aiScene" class="batch-ai-scene">
              ✨ {{ aiModelUsed ? `[${aiModelUsed}] ` : '' }}整图理解：{{ aiScene }}
            </div>
            <div v-if="vlmBusy && vlmProgressText" class="batch-ai-scene" style="color: #1d4ed8; background: rgba(59, 130, 246, 0.1);">
              🤖 {{ vlmProgressText }}
            </div>
            <div v-if="vlmNotice" class="batch-ai-scene" style="color: #b45309; background: rgba(245, 158, 11, 0.12);">
              ⚠️ {{ vlmNotice }}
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

              <!-- 重复提醒 / 同单品多包装特征合并 / 条码 / 规格 -->
              <div v-if="item.duplicate || item.mergedVariantIndexes?.length || item.barcode || item.attrs?.length" class="batch-item-meta">
                <span v-if="item.mergedVariantIndexes?.length" class="batch-meta-pill" style="background:#dcfce7;color:#15803d;border-color:#86efac;">
                  ✨ 已合并 #{{ item.mergedVariantIndexes.join('、#') }} 包装特征（同一单品）
                </span>
                <span v-if="item.duplicate" class="batch-dup-tag">
                  ⚠️ {{ item.duplicate.mergedIntoIndex ? `${item.duplicate.reason}：${item.duplicate.goods.name}` : `店内已有（${item.duplicate.reason}：${item.duplicate.goods.name}）` }}
                </span>
                <button
                  v-if="item.duplicate && !item.duplicate.mergedIntoIndex && !item.featureAppended"
                  type="button"
                  class="btn-sm"
                  style="padding:2px 8px;font-size:11px;border-color:#10b981;color:#047857;"
                  @click.stop="appendVariantFeatureToExisting(item)"
                >
                  ＋保留新包装特征
                </button>
                <span v-if="item.featureAppended" class="batch-meta-pill" style="background:#dcfce7;color:#15803d;">
                  ✓ 新包装特征已追加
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

              <!-- 多角度视觉样本图（为后续视频识别拿取算价建底库） -->
              <div class="sample-angles-row" @click.stop>
                <div
                  v-for="(sImg, si) in (item.sampleBase64List || [])"
                  :key="si"
                  class="sample-angle-thumb"
                >
                  <img :src="sImg" alt="多角度样本" />
                  <button type="button" class="sample-angle-del" @click="removeSampleAngle(item, si)">×</button>
                </div>
                <button
                  v-if="(item.sampleBase64List || []).length < 4"
                  type="button"
                  class="sample-angle-add"
                  @click="triggerAddSampleAngle(item)"
                >
                  + 补拍多角度({{ (item.sampleBase64List || []).length }}/4)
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

      <!-- 离线大模型下载与默认引擎设置弹窗 -->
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
            <div class="crop-preview-box" role="button" tabindex="0" title="点击放大查看1:1封面" @click="cropPreviewZoomed = Boolean(cropEditor.preview)">
              <img v-if="cropEditor.preview" :src="cropEditor.preview" alt="封面预览" class="crop-live-preview" />
              <span class="crop-preview-label">1:1 封面 · 点图放大</span>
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

      <!-- 1:1 封面放大预览遮罩 -->
      <div v-if="cropPreviewZoomed && cropEditor.preview" class="crop-zoom-mask" @click="cropPreviewZoomed = false">
        <div class="crop-zoom-card" @click.stop="cropPreviewZoomed = false">
          <img :src="cropEditor.preview" alt="1:1 高清封面预览" class="crop-zoom-img" />
          <div class="crop-zoom-tip">点击任意处关闭预览</div>
        </div>
      </div>

      <input
        ref="sampleAngleInput"
        type="file"
        accept="image/*"
        style="display: none"
        @change="onSampleAnglePicked"
      />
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
  getVisionPrefs,
  saveVisionPrefs,
  getVlmModelsStatus,
  extractProductEmbedding,
  analyzeCropWithLocalOcrAndEmbedding,
  fuseVlmItemWithOcr,
  selectSuspectItemsForVlmRecheck,
  sanitizeOcrForPrompt,
  mergeSameSkuVariants,
  identifySingleItemWithLocalVlm,
  analyzeWholeImageWithLocalVlm,
  refineBatchPerItemWithLocalVlm,
  formatVlmShortName,
  formatVlmLabel,
} from '../utils/localVision.js';
import { upsertProductVectors, searchSimilarProduct } from '../utils/visualIndex.js';
import { attachDebugThumbnail, captureDebugResultShot, recordDebugEvent } from '../utils/debugRecorder.js';

const props = defineProps({
  open: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);

const cameraInput = ref(null);
const galleryInput = ref(null);
const singleCoverInput = ref(null);
const sampleAngleInput = ref(null);
const cropStageRef = ref(null);
let sampleAngleTarget = null;

const visionPrefs = ref(getVisionPrefs());
const vlmStatus = ref({
  nativeReady: false,
  downloading: false,
  activeDownloadModelId: '',
  loadedModelId: '',
  models: [],
});
const recognizingText = ref('正在识别商品...');
const recognizingSubtext = ref('首次启动模型需加载约 2–4 秒，后续识别更快');

const cropEditor = ref({
  open: false,
  item: null,
  box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  preview: '',
  customCover: false,
});
const cropPreviewZoomed = ref(false);
let cropDragState = null;

const photoPreview = ref('');
const pickingPhoto = ref(false);
const recognizing = ref(false);
const vlmBusy = ref(false);
const vlmProgressText = ref('');
let activeRunId = 0;
let activeObjectUrl = '';

function setPreviewObjectUrl(blob) {
  if (activeObjectUrl) {
    try { URL.revokeObjectURL(activeObjectUrl); } catch {}
    activeObjectUrl = '';
  }
  if (blob) {
    try {
      activeObjectUrl = URL.createObjectURL(blob);
      photoPreview.value = activeObjectUrl;
    } catch {}
  }
}

function clearPreviewObjectUrl() {
  if (activeObjectUrl) {
    try { URL.revokeObjectURL(activeObjectUrl); } catch {}
    activeObjectUrl = '';
  }
}
const aiAnalyzing = ref(false);
const aiScene = ref('');
const aiModelUsed = ref('');
const vlmNotice = ref('');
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
const hasAnyDownloadedVlm = computed(() => (vlmStatus.value.models || []).some((m) => m.downloaded));
const downloadedVlmShort = computed(() => {
  const list = vlmStatus.value.models || [];
  const pref = list.find((m) => m.id === visionPrefs.value.preferredVlmModel && m.downloaded);
  if (pref) return formatVlmShortName(pref.id);
  const any = list.find((m) => m.downloaded);
  if (any) return formatVlmShortName(any.id);
  return '';
});
const currentModeBadge = computed(() => {
  if (visionPrefs.value.defaultMode === 'offline-vlm') {
    return `离线${downloadedVlmShort.value || '大模型'}`;
  }
  if (visionPrefs.value.defaultMode === 'offline-fast') return '极速框选';
  return '在线AI';
});
const detectorModeLabel = computed(() => {
  if (aiModelUsed.value) return aiModelUsed.value;
  if (fallbackWholeImage.value || detectorMode.value === 'whole-image') return '整图兜底';
  if (detectorMode.value === 'yoloe26s-pf-sahi') return 'YOLOE-26s 通用商品检测 + 指纹检索';
  if (detectorMode.value === 'sku110k-sahi') return 'SKU-110K 多尺度商品检测 + 指纹检索';
  if (detectorMode.value === 'sku110k') return 'SKU-110K 零售商品检测 + 指纹检索';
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
  refreshVlmStatus();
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
      visionPrefs.value = getVisionPrefs();
      refreshVlmStatus();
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
    } else {
      resetState();
    }
  },
  { immediate: true }
);

function resetState() {
  activeRunId += 1;
  clearPreviewObjectUrl();
  photoPreview.value = '';
  pickingPhoto.value = false;
  recognizing.value = false;
  vlmBusy.value = false;
  vlmProgressText.value = '';
  aiAnalyzing.value = false;
  aiScene.value = '';
  aiModelUsed.value = '';
  vlmNotice.value = '';
  saving.value = false;
  savedProgress.value = 0;
  fallbackWholeImage.value = false;
  detectorMode.value = '';
  activeIndex.value = 0;
  items.value = [];
  errorMsg.value = '';
  isOldApkError.value = false;
  cropPreviewZoomed.value = false;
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
  if (pickingPhoto.value) return;
  errorMsg.value = '';
  isOldApkError.value = false;
  if (Capacitor.isNativePlatform()) {
    pickingPhoto.value = true;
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
        pickingPhoto.value = false;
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
    } finally {
      pickingPhoto.value = false;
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

async function refreshVlmStatus() {
  try {
    const st = await getVlmModelsStatus();
    if (st) vlmStatus.value = st;
  } catch {}
}

function goToVlmSettings() {
  const hasDraftContent =
    items.value.length > 0 || (typeof photoPreview.value === 'string' && photoPreview.value.startsWith('data:'));
  if (hasDraftContent) {
    flushSaveDraft();
  }
  emit('close');
  store.activeTab = 'backup';
}

function setDefaultMode(mode) {
  visionPrefs.value = saveVisionPrefs({ defaultMode: mode });
  if (mode === 'offline-vlm' && !hasAnyDownloadedVlm.value) {
    showToast('尚未下载离线大模型，请前往「设置」页下载 2B 或 4B 模型包', 'info', 3200);
  }
}

function getReadyVlmModelId() {
  const list = vlmStatus.value.models || [];
  const pref = list.find((m) => m.id === visionPrefs.value.preferredVlmModel && m.downloaded);
  if (pref) return pref.id;
  const any = list.find((m) => m.downloaded);
  return any ? any.id : '';
}

async function blobToDataUrl(fileOrBlob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(fileOrBlob);
  });
}

async function processImageBlob(fileOrBlob) {
  const runId = ++activeRunId;
  recognizing.value = true;
  vlmBusy.value = false;
  vlmProgressText.value = '';
  aiAnalyzing.value = false;
  recognizingText.value = '正在识别商品...';
  recognizingSubtext.value = '请稍候，正在分析画面中的商品';
  errorMsg.value = '';
  isOldApkError.value = false;
  items.value = [];
  fallbackWholeImage.value = false;
  detectorMode.value = '';
  aiScene.value = '';
  aiModelUsed.value = '';
  vlmNotice.value = '';
  await clearBatchDraft();
  await refreshVlmStatus();
  if (runId !== activeRunId) return;

  setPreviewObjectUrl(fileOrBlob);

  const mode = visionPrefs.value.defaultMode || 'online';

  if (!isLocalVisionSupported() || mode === 'online') {
    try {
      const dataUrl = await blobToDataUrl(fileOrBlob);
      if (runId !== activeRunId) return;
      clearPreviewObjectUrl();
      photoPreview.value = await compressDataUrl(dataUrl, 1600, 0.86);
      attachDebugThumbnail(photoPreview.value);
      if (runId !== activeRunId) return;
      if (store.token && navigator.onLine !== false) {
        recognizing.value = false;
        await runAiWholeImageAnalysis(runId);
        return;
      }
      const readyVlm = getReadyVlmModelId();
      if (readyVlm) {
        recognizing.value = false;
        showToast('当前离线，已自动切换本地离线大模型识别', 'info', 2600);
        await runLocalVlmWholeImageAnalysis(readyVlm, runId);
        return;
      }
      if (!isLocalVisionSupported()) {
        recognizing.value = false;
        showToast('请先登录并联网使用在线 AI', 'info');
        return;
      }
    } catch (err) {
      if (runId !== activeRunId) return;
      errorMsg.value = `图片读取失败：${err?.message || err}`;
      recognizing.value = false;
      return;
    }
  }

  let triedWholeVlm = false;
  if (mode === 'offline-vlm') {
    const readyVlm = getReadyVlmModelId();
    if (readyVlm) {
      triedWholeVlm = true;
      try {
        const dataUrl = await blobToDataUrl(fileOrBlob);
        if (runId !== activeRunId) return;
        clearPreviewObjectUrl();
        photoPreview.value = await compressDataUrl(dataUrl, 1600, 0.86);
        attachDebugThumbnail(photoPreview.value);
        if (runId !== activeRunId) return;
        recognizing.value = false;
        const foundCount = await runLocalVlmWholeImageAnalysis(readyVlm, runId);
        if (runId !== activeRunId) return;
        if (foundCount > 0) return;
        // 若离线整图未解析出有效商品，自动回退到 SKU-110K + OCR 兜底
        recognizing.value = true;
      } catch (err) {
        if (runId !== activeRunId) return;
        errorMsg.value = `图片读取失败：${err?.message || err}`;
        recognizing.value = false;
        return;
      }
    } else {
      showToast('尚未下载离线大模型，先用极速框选识别（可前往「设置」页下载 4B/8B/9B）', 'info', 3600);
    }
  }

  recognizingText.value = mode === 'offline-vlm'
    ? '第 1 步：高清框选商品并读取包装文字...'
    : '正在离线框选并逐件识别商品...';
  recognizingSubtext.value = mode === 'offline-vlm'
    ? '先用高清 YOLO + OCR 锁定每个商品，再交由离线大模型精修'
    : '极速本地模型约 0.5–2 秒完成';
  try {
    const res = await recognizeAllGoodsLocally(fileOrBlob, {
      storeCategories: store.categories,
      storeGoodsList: store.goodsList,
      storeId: store.currentStoreId || '',
      maxItems: 80,
      confThreshold: 0.18,
    });
    if (runId !== activeRunId) return;
    if (res.imageDataUrl) {
      clearPreviewObjectUrl();
      photoPreview.value = res.imageDataUrl;
      attachDebugThumbnail(photoPreview.value);
    }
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
        return { ...it, originalBox: origBox, cropBase64: cover, sampleBase64List: [] };
      })
    );
    if (runId !== activeRunId) return;
    items.value = enhancedItems;
    activeIndex.value = enhancedItems[0]?.index || 0;
    flushSaveDraft();
    recognizing.value = false;

    const readyVlm = mode === 'offline-vlm' && !triedWholeVlm ? getReadyVlmModelId() : '';
    if (readyVlm) {
      await runLocalVlmWholeImageAnalysis(readyVlm, runId);
      return;
    }

    await captureDebugResultShot({
      photoDataUrl: photoPreview.value,
      items: items.value,
      modelName: '本地极速检测',
      scene: '',
    });

    const namedCount = res.items.filter((i) => i.name).length;
    if (res.items.length > 0 && namedCount > 0) {
      showToast(`已识别出 ${res.items.length} 件商品（${namedCount} 件已提取品名）`, 'success');
    } else if (res.items.length > 0) {
      showToast('已检出区域，但未识别到清晰商品文字，请对准包装正面重拍', 'info', 3500);
    } else {
      showToast('未检测到商品，请靠近重拍', 'info');
    }
  } catch (err) {
    if (runId !== activeRunId) return;
    const msg = String(err?.message || err || '多商品识别失败');
    if (/not implemented|unimplemented/i.test(msg)) {
      isOldApkError.value = true;
      errorMsg.value = '当前手机里还是旧版 APK，请下载安装新版 APK 后再试。';
    } else {
      errorMsg.value = `多商品识别失败：${msg}`;
    }
    photoPreview.value = '';
    showToast(errorMsg.value, 'error', 4000);
  } finally {
    if (runId === activeRunId) {
      recognizing.value = false;
    }
  }
}

async function applyVisionItems(data, prevLocalItems = []) {
  aiScene.value = data.scene || '';
  aiModelUsed.value = data.model || 'AI识别';
  fallbackWholeImage.value = false;

  const aiItems = Array.isArray(data.items) ? data.items : [];
  if (aiItems.length === 0) {
    showToast('AI 整图分析未发现待上架商品，已保留当前结果', 'info', 3000);
    return 0;
  }

  const seenNames = new Map();
  const mapped = [];
  const fuseLogs = [];
  for (let i = 0; i < aiItems.length; i++) {
    const it = aiItems[i];
    const origName = String(it.name || '').trim();
    const origCat = String(it.category || '').trim();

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
    let barcode = bestLocal?.barcode || '';
    let ocrFullText = bestLocal?.ocrText || '';
    let ocrLines = [];
    let embedding = Array.isArray(bestLocal?.embedding) && bestLocal.embedding.length >= 64
      ? bestLocal.embedding
      : [];

    if (isLocalVisionSupported() && finalBox) {
      const tightOcrCrop = await cropImageByBox(photoPreview.value, finalBox, 0.06, 960, false);
      const localCropRes = await analyzeCropWithLocalOcrAndEmbedding(tightOcrCrop || cropBase64);
      if (localCropRes.fullText) ocrFullText = localCropRes.fullText;
      if (localCropRes.lines.length > 0) ocrLines = localCropRes.lines;
      if (!barcode && localCropRes.barcodes.length > 0) barcode = localCropRes.barcodes[0];
      if (embedding.length < 64 && localCropRes.embedding.length >= 64) {
        embedding = localCropRes.embedding;
      }
    }
    if (embedding.length < 64 && cropBase64 && isLocalVisionSupported()) {
      const extracted = await extractProductEmbedding(cropBase64);
      if (Array.isArray(extracted) && extracted.length >= 64) {
        embedding = extracted;
      }
    }

    const rawAttrsBefore = Array.isArray(it.attrs) ? it.attrs : (Array.isArray(it.specs) ? it.specs : []);
    const fused = fuseVlmItemWithOcr(
      { name: origName, category: origCat, attrs: rawAttrsBefore },
      ocrFullText,
      ocrLines,
      store.categories
    );
    const name = fused.name || origName;
    const rawCat = fused.category || origCat;
    const matchedCat = store.categories.find((c) => c === rawCat) || '';
    const suggestedCat = matchedCat ? '' : rawCat;

    fuseLogs.push({
      i: i + 1,
      rawName: origName,
      fusedName: name,
      rawCat: origCat,
      fusedCat: rawCat,
      specBefore: rawAttrsBefore.map((s) => s?.value || '').filter(Boolean).join(' '),
      specAfter: fused.attrs.map((s) => s.value).filter(Boolean).join(' '),
      ocrText: ocrFullText.replace(/\s+/g, ' ').trim().slice(0, 96),
      ocrContradiction: Boolean(fused.ocrContradiction),
      rescuedByOcr: Boolean(fused.rescuedByOcr),
      embDim: embedding.length,
    });

    const visualMatch = embedding.length >= 64
      ? await searchSimilarProduct(store.currentStoreId || '', embedding, 0.72)
      : null;

    const normName = name.toLowerCase().replace(/\s+/g, '');
    let duplicate = null;
    if (normName.length >= 2) {
      const inStore = store.goodsList.find(
        (g) => String(g.name || '').toLowerCase().replace(/\s+/g, '') === normName
      );
      if (inStore) {
        duplicate = { reason: '同品名', goods: inStore };
      } else if (visualMatch && visualMatch.name) {
        duplicate = {
          reason: `指纹命中 ${Math.round(visualMatch.score * 100)}%`,
          goods: { name: visualMatch.name, price: visualMatch.price },
        };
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
      sampleBase64List: [],
      embedding,
      visualMatch,
      name,
      rawVlmName: origName,
      ocrContradiction: Boolean(fused.ocrContradiction),
      ocrLines,
      candidates: fused.candidates.length ? fused.candidates : [name],
      category: matchedCat,
      suggestedCategory: suggestedCat,
      categorySource: matchedCat ? 'ai-exact' : 'ai-suggest',
      barcode,
      attrs: fused.attrs,
      ocrText: ocrFullText.replace(/\s+/g, ' ').trim().slice(0, 140),
      price: visualMatch?.price ? String(visualMatch.price) : '',
      purchasePrice: '',
      selected: !duplicate && Boolean(name),
      duplicate,
      rawLineCount: Math.max(1, ocrLines.length),
    });
  }
  if (fuseLogs.length > 0) {
    recordDebugEvent('vision.ocr.fuse', `高清 OCR 与指纹融合校对完成：${fuseLogs.length} 件`, {
      model: aiModelUsed.value,
      items: fuseLogs.slice(0, 15),
    });
  }
  mergeSameSkuVariants(mapped, store.goodsList);
  items.value = mapped;
  activeIndex.value = mapped[0]?.index || 0;
  flushSaveDraft();
  await captureDebugResultShot({
    photoDataUrl: photoPreview.value,
    items: mapped,
    modelName: aiModelUsed.value,
    scene: aiScene.value,
  });
  return mapped.length;
}

async function runLocalVlmWholeImageAnalysis(explicitModelId = '', inheritedRunId = null) {
  if (!photoPreview.value || aiAnalyzing.value || vlmBusy.value) return 0;
  const runId = typeof inheritedRunId === 'number' ? inheritedRunId : ++activeRunId;
  const safeExplicit = typeof explicitModelId === 'string' ? explicitModelId.trim() : '';
  if (!safeExplicit && (!vlmStatus.value.models || vlmStatus.value.models.length === 0)) {
    await refreshVlmStatus();
  }
  if (runId !== activeRunId) return 0;
  const targetModel = safeExplicit || getReadyVlmModelId();
  if (!targetModel) {
    showToast('请先前往「设置」页下载离线大模型', 'info', 3000);
    goToVlmSettings();
    return 0;
  }
  vlmBusy.value = true;
  vlmProgressText.value = `正在用离线 ${formatVlmShortName(targetModel)} 整图定位并识别全部商品...`;
  vlmNotice.value = '';
  const hasLocalBoxes = items.value.length > 0 && !fallbackWholeImage.value;
  recognizing.value = !hasLocalBoxes;
  recognizingText.value = `正在用离线 ${formatVlmLabel(targetModel)} 整图定位并识名...`;
  recognizingSubtext.value = '一次推理同时找出全部商品坐标、品名与分类（自动排除键盘/桌面杂物），随后自动提取 512 维视觉指纹';
  try {
    const prevLocalItems = [...items.value];
    // 快路径优先：已有 YOLOE-26s 切出的单品框时，直接走「PP-ShiTuV2 指纹秒认 + PP-OCRv5 直出 + 仅弱 OCR 单品按需调 VLM 兜底」，不再让 VLM 整图画框
    if (hasLocalBoxes) {
      const msgInit = `正在执行快路径识别（指纹库 + 高清 OCR + ${formatVlmShortName(targetModel)} 单品按需兜底）...`;
      vlmProgressText.value = msgInit;
      recognizingText.value = msgInit;
      const res = await refineBatchPerItemWithLocalVlm(
        prevLocalItems,
        store.categories,
        targetModel,
        store.currentStoreId || '',
        (cur, total) => {
          if (runId !== activeRunId) return;
          const msg = `正在校验单品 ${cur}/${total}（指纹/OCR 优先，弱字项交由 ${formatVlmShortName(targetModel)}）...`;
          recognizingText.value = msg;
          vlmProgressText.value = msg;
        },
        () => runId !== activeRunId,
        store.goodsList
      );
      if (runId !== activeRunId || res?.aborted) return 0;
      aiModelUsed.value = res.model || '快路径 + 单品兜底';
      const mapped = (res.items || []).map((it, idx) => {
        const rawCat = String(it.rawCategory || it.category || '').trim();
        const matchedCat = store.categories.find((c) => c === rawCat) || '';
        const suggestedCat = matchedCat ? '' : rawCat;
        return {
          ...it,
          index: idx + 1,
          category: matchedCat,
          suggestedCategory: suggestedCat,
        };
      });
      mergeSameSkuVariants(mapped, store.goodsList);
      items.value = mapped;
      activeIndex.value = mapped[0]?.index || 0;
      flushSaveDraft();
      const sec = res.elapsedMs ? `（VLM 耗时 ${(res.elapsedMs / 1000).toFixed(1)}s）` : '（纯快路径 <1s）';
      showToast(
        `${aiModelUsed.value} 完成：${mapped.length} 件（指纹 ${res.visualHitCount || 0} / OCR ${res.ocrFastHitCount || 0} / VLM ${res.refinedCount || 0}）${sec}`,
        'success'
      );
      await captureDebugResultShot({
        photoDataUrl: photoPreview.value,
        items: mapped,
        modelName: aiModelUsed.value,
        scene: aiScene.value,
        summaryText: `快路径完成：指纹 ${res.visualHitCount || 0} / OCR ${res.ocrFastHitCount || 0} / VLM ${res.refinedCount || 0}`,
      });
      return mapped.length;
    }

    // 仅当通用检测未切出候选框时，才回退到离线 VLM 整图定位
    const wholeImg = await compressDataUrl(photoPreview.value, 1024, 0.86);
    if (runId !== activeRunId) return 0;
    const wholeRes = await analyzeWholeImageWithLocalVlm(
      wholeImg,
      store.categories,
      targetModel
    );
    if (runId !== activeRunId) return 0;
    if (wholeRes.applied && wholeRes.items.length > 0) {
      const count = await applyVisionItems(wholeRes, prevLocalItems);
      if (runId !== activeRunId) return 0;

      // 针对疑难小图（OCR 与整图 VLM 冲突 / 同名小框 / 极小弱 OCR 框）自动追加最多 2 件单品 384px 高清特写复核
      const suspects = selectSuspectItemsForVlmRecheck(items.value, 2);
      let recheckFixed = 0;
      let recheckMs = 0;
      const recheckLogs = [];
      const verifiedSiblings = [];
      if (suspects.length > 0 && photoPreview.value) {
        for (let sIdx = 0; sIdx < suspects.length; sIdx++) {
          if (runId !== activeRunId) return 0;
          const { index: itemIdx, reasons } = suspects[sIdx];
          const targetItem = items.value[itemIdx];
          if (!targetItem || !targetItem.box) continue;
          const stepMsg = `正在对疑难小图 #${targetItem.index} 做高清特写复核（${sIdx + 1}/${suspects.length}）...`;
          vlmProgressText.value = stepMsg;
          recognizingText.value = stepMsg;
          const beforeName = targetItem.name;
          const beforeCat = targetItem.category || targetItem.suggestedCategory || '';

          // 查找同排相邻且同尺寸的已确认同源商品（例如同被整图猜为「蒙牛酸酸乳」的两瓶益达）作为防瞎猜参考
          const matchedSibling = verifiedSiblings.find((sib) => {
            if (!sib.box || !targetItem.box) return false;
            const sameRaw = sib.rawVlmName && targetItem.rawVlmName && sib.rawVlmName === targetItem.rawVlmName;
            const sameRow = Math.abs(sib.box.y - targetItem.box.y) < 0.08 && Math.abs(sib.box.h - targetItem.box.h) < 0.08;
            const hGap = Math.min(
              Math.abs(targetItem.box.x - (sib.box.x + sib.box.w)),
              Math.abs(sib.box.x - (targetItem.box.x + targetItem.box.w))
            );
            return sameRaw && sameRow && hGap < 0.14;
          });
          const siblingHint = matchedSibling?.name || '';

          const recheckCrop = await cropImageByBox(photoPreview.value, targetItem.box, 0.08, 640, false);
          if (runId !== activeRunId) return 0;
          const singleRes = await identifySingleItemWithLocalVlm(
            recheckCrop || targetItem.cropBase64,
            targetItem.ocrText || '',
            targetItem.barcode || '',
            store.categories,
            targetModel,
            384,
            siblingHint
          );
          if (runId !== activeRunId) return 0;
          recheckMs += Number(singleRes?.elapsedMs || 0);
          let afterName = beforeName;
          let afterCat = beforeCat;
          if (singleRes?.applied && !singleRes.ok) {
            if (siblingHint) {
              // 倾斜/反光小瓶单看返回 ok:false，但紧邻同排同尺寸已确认单品（如两瓶益达）时，归入该单品并保留其外观特征
              targetItem.name = siblingHint;
              if (matchedSibling?.cat) {
                const sibMatchedCat = store.categories.find((c) => c === matchedSibling.cat) || '';
                targetItem.category = sibMatchedCat;
                targetItem.suggestedCategory = sibMatchedCat ? '' : matchedSibling.cat;
              }
              afterName = siblingHint;
              afterCat = matchedSibling?.cat || beforeCat;
              recheckFixed++;
            } else if (Number(targetItem.box?.w || 1) < 0.08 && !sanitizeOcrForPrompt(targetItem.ocrText || '')) {
              // 无相邻参考且极小无字框被特写明确否决（如冷柜边框假框），标记剔除
              targetItem._dropAfterRecheck = true;
            }
          } else if (singleRes?.applied && singleRes.ok && singleRes.name) {
            const singleSpecs = singleRes.spec ? [{ key: '规格', value: singleRes.spec }] : [];
            const refused = fuseVlmItemWithOcr(
              { name: singleRes.name, category: singleRes.cat || beforeCat, attrs: singleSpecs },
              targetItem.ocrText || '',
              Array.isArray(targetItem.ocrLines) ? targetItem.ocrLines : [],
              store.categories
            );
            let nextName = refused.name || singleRes.name;
            const nextRawCat = refused.category || singleRes.cat || beforeCat;
            // 反幻觉兜底：若 OCR 无有效文字、模型只吐出 <=2 字无依据词（如「达咩」）或仅通用词（如「口香糖」），且同排相邻同尺寸已确认同品类单品，则直接归入该单品并保留其外观特征
            const cleanOcrHint = sanitizeOcrForPrompt(targetItem.ocrText || '');
            const isGenericSubOfSibling = siblingHint && nextName && siblingHint.includes(nextName) && siblingHint.length > nextName.length;
            if (
              siblingHint &&
              (isGenericSubOfSibling || (nextName.replace(/\s+/g, '').length <= 2 && !cleanOcrHint)) &&
              (!matchedSibling.cat || matchedSibling.cat === nextRawCat)
            ) {
              nextName = siblingHint;
            }
            const nextMatchedCat = store.categories.find((c) => c === nextRawCat) || '';
            const nextSuggestedCat = nextMatchedCat ? '' : nextRawCat;
            const mergedCands = [
              nextName,
              ...(refused.candidates || []),
              ...(targetItem.candidates || []),
            ].filter((v, idx, arr) => v && arr.indexOf(v) === idx).slice(0, 6);

            targetItem.name = nextName;
            targetItem.category = nextMatchedCat;
            targetItem.suggestedCategory = nextSuggestedCat;
            targetItem.categorySource = nextMatchedCat ? 'ai-exact' : 'ai-suggest';
            targetItem.attrs = refused.attrs.length > 0 ? refused.attrs : targetItem.attrs;
            targetItem.candidates = mergedCands;
            targetItem.ocrContradiction = false;
            afterName = nextName;
            afterCat = nextRawCat;
            if (afterName.replace(/\s+/g, '').length >= 3) {
              verifiedSiblings.push({
                name: afterName,
                cat: afterCat,
                rawVlmName: targetItem.rawVlmName,
                box: targetItem.box,
              });
            }
            if (afterName !== beforeName || afterCat !== beforeCat) {
              recheckFixed++;
            }
          }
          recheckLogs.push({
            i: targetItem.index,
            reasons,
            siblingHint,
            beforeName,
            afterName,
            beforeCat,
            afterCat,
            elapsedMs: Number(singleRes?.elapsedMs || 0),
            applied: Boolean(singleRes?.applied),
          });
        }

        // 剔除特写复核明确否决的非商品假框
        if (items.value.some((it) => it._dropAfterRecheck)) {
          items.value = items.value.filter((it) => !it._dropAfterRecheck).map((it, idx) => ({ ...it, index: idx + 1 }));
        }
        // 复核完成后按「同品牌不同颜色/口味包装视为同一单品并保留全部视觉特征」重算合并与勾选状态
        mergeSameSkuVariants(items.value, store.goodsList);
        recordDebugEvent('vision.vlm.recheck', `疑难小图特写复核完成：复核 ${recheckLogs.length} 件，纠偏 ${recheckFixed} 件`, {
          modelId: targetModel,
          maxSide: 384,
          elapsedMs: recheckMs,
          items: recheckLogs,
        });
        flushSaveDraft();
        await captureDebugResultShot({
          photoDataUrl: photoPreview.value,
          items: items.value,
          modelName: aiModelUsed.value,
          scene: aiScene.value,
          summaryText: `整图+特写复核完成（纠偏 ${recheckFixed} 件，总耗时 ${(((wholeRes.elapsedMs || 0) + recheckMs) / 1000).toFixed(1)}s）`,
        });
      }

      const totalSec = (wholeRes.elapsedMs || 0) + recheckMs;
      const sec = totalSec ? `（${(totalSec / 1000).toFixed(1)}s）` : '';
      const fixTip = recheckFixed > 0 ? `，特写纠偏 ${recheckFixed} 件` : '';
      showToast(`${wholeRes.model} 完成：识别出 ${count} 件商品${fixTip}${sec}`, 'success');
      return count;
    }

    if (hasLocalBoxes) {
      showToast(`整图定位未命中，切换逐件精修（共 ${Math.min(prevLocalItems.length, 12)} 件）...`, 'info', 2600);
      const res = await refineBatchPerItemWithLocalVlm(
        prevLocalItems,
        store.categories,
        targetModel,
        store.currentStoreId || '',
        (cur, total) => {
          if (runId !== activeRunId) return;
          const msg = `正在用 ${formatVlmShortName(targetModel)} 逐件高清精修 ${cur}/${total}...`;
          recognizingText.value = msg;
          vlmProgressText.value = msg;
        },
        () => runId !== activeRunId
      );
      if (runId !== activeRunId || res?.aborted) return 0;
      aiModelUsed.value = res.model || '单品高清精修';
      const mapped = (res.items || []).map((it, idx) => {
        const rawCat = String(it.rawCategory || it.category || '').trim();
        const matchedCat = store.categories.find((c) => c === rawCat) || '';
        const suggestedCat = matchedCat ? '' : rawCat;
        const dupObj = it.duplicate || (
          it.name &&
          store.goodsList.some((g) => String(g.name || '').trim().toLowerCase() === it.name.toLowerCase())
            ? { reason: '同品名', goods: { name: it.name } }
            : null
        );
        return {
          ...it,
          index: idx + 1,
          category: matchedCat,
          suggestedCategory: suggestedCat,
          duplicate: dupObj,
          selected: !dupObj && Boolean(it.name),
        };
      });
      if (!res.vlmApplied) {
        const preview = res.rawPreview ? `（返回片段：${res.rawPreview}）` : '';
        vlmNotice.value = `离线大模型输出未命中格式，已保留原始框选与识字结果${preview}`;
        showToast(vlmNotice.value, 'info', 4200);
        return 0;
      } else if (mapped.length > 0) {
        items.value = mapped;
        activeIndex.value = mapped[0]?.index || 0;
        flushSaveDraft();
        await captureDebugResultShot({
          photoDataUrl: photoPreview.value,
          items: mapped,
          modelName: aiModelUsed.value,
          scene: aiScene.value,
        });
        const sec = res.elapsedMs ? `（${(res.elapsedMs / 1000).toFixed(1)}s）` : '';
        const hitTip = res.visualHitCount > 0 ? `，指纹秒认 ${res.visualHitCount} 件` : '';
        showToast(`${res.model} 完成：保留 ${mapped.length} 件商品${hitTip}${sec}`, 'success');
        return mapped.length;
      } else {
        vlmNotice.value = '离线大模型判断当前画面中未发现实体零售商品，已保留原始框选供手动核对';
        showToast(vlmNotice.value, 'info', 3600);
        return 0;
      }
    } else {
      const preview = wholeRes.rawPreview ? `（${wholeRes.rawPreview}）` : '';
      vlmNotice.value = `离线大模型整图未检出有效商品，已自动回退本地检测${preview}`;
      showToast(vlmNotice.value, 'info', 3600);
      return 0;
    }
  } catch (err) {
    if (runId !== activeRunId) return 0;
    vlmNotice.value = `离线大模型运行失败：${err?.message || '可能是手机剩余内存不足，建议先清理后台或改用 4B/8B 模型'}`;
    showToast(vlmNotice.value, 'error', 4200);
    return 0;
  } finally {
    if (runId === activeRunId) {
      vlmBusy.value = false;
      vlmProgressText.value = '';
      recognizing.value = false;
    }
  }
}

async function runAiWholeImageAnalysis(inheritedRunId = null) {
  if (!photoPreview.value || aiAnalyzing.value || vlmBusy.value) return;
  const runId = typeof inheritedRunId === 'number' ? inheritedRunId : ++activeRunId;
  if (!store.token) {
    showToast('请先登录账号后再使用在线 AI 整图精析', 'info');
    return;
  }
  aiAnalyzing.value = true;
  try {
    const prevLocalItems = [...items.value];
    const compressed = await compressDataUrl(photoPreview.value, 1280, 0.86);
    if (runId !== activeRunId) return;
    const resp = await api.analyzeBatchVision(
      store.apiBase,
      { token: store.token, storeId: store.currentStoreId },
      { imageBase64: compressed, existingCategories: store.categories }
    );
    if (runId !== activeRunId) return;
    const data = resp?.data || {};
    data.model = data.model ? `在线AI · ${data.model}` : '在线AI · Qwen3.8-Flash';
    recordDebugEvent('vision.online', `在线 AI 识别完成：${(data.items || []).length} 件`, {
      model: data.model,
      scene: data.scene || '',
      items: (data.items || []).slice(0, 20).map((it, idx) => ({
        i: idx + 1,
        name: it.name || '',
        category: it.category || '',
        box: it.box || null,
      })),
    });
    const cnt = await applyVisionItems(data, prevLocalItems);
    if (runId !== activeRunId) return;
    if (cnt > 0) {
      showToast(`在线 AI 精析完成：识别出 ${cnt} 件商品`, 'success');
    }
  } catch (err) {
    if (runId !== activeRunId) return;
    showToast(err?.message || '在线 AI 整图精析暂不可用，已保留当前结果', 'error', 3600);
  } finally {
    if (runId === activeRunId) {
      aiAnalyzing.value = false;
    }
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

function triggerAddSampleAngle(item) {
  sampleAngleTarget = item;
  sampleAngleInput.value?.click();
}

async function onSampleAnglePicked(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !sampleAngleTarget) return;
  try {
    const raw = await blobToDataUrl(file);
    const formatted = await formatSquareCover(raw, 600);
    if (!Array.isArray(sampleAngleTarget.sampleBase64List)) {
      sampleAngleTarget.sampleBase64List = [];
    }
    if (sampleAngleTarget.sampleBase64List.length < 4) {
      sampleAngleTarget.sampleBase64List.push(formatted || raw);
      flushSaveDraft();
    }
  } catch {
    showToast('读取多角度样本图失败', 'error');
  } finally {
    sampleAngleTarget = null;
  }
}

function removeSampleAngle(item, idx) {
  if (!Array.isArray(item.sampleBase64List)) return;
  item.sampleBase64List.splice(idx, 1);
  flushSaveDraft();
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
      const sampleBlobs = Array.isArray(it.sampleBase64List)
        ? it.sampleBase64List.map((s) => (s ? dataUrlToBlob(s) : null)).filter(Boolean)
        : [];
      const savedGoods = await upsertGoods(
        {
          name: String(it.name || '').trim(),
          code: String(it.barcode || '').trim(),
          price: it.price,
          purchasePrice: it.purchasePrice,
          stock: '',
          category: cat,
          customAttrs: Array.isArray(it.attrs) ? it.attrs : [],
        },
        cropBlob,
        sampleBlobs
      );
      // 自动沉淀 PP-ShiTuV2 多角度商品视觉指纹到本地库，供后续以图搜图与视频拿取计价复用
      try {
        const vectors = [];
        if (Array.isArray(it.embedding) && it.embedding.length >= 64) {
          vectors.push(it.embedding);
        } else if (it.cropBase64) {
          const coverVec = await extractProductEmbedding(it.cropBase64);
          if (coverVec) vectors.push(coverVec);
        }
        if (Array.isArray(it.mergedEmbeddings)) {
          for (const mVec of it.mergedEmbeddings) {
            if (Array.isArray(mVec) && mVec.length >= 64) {
              vectors.push(mVec);
            }
          }
        }
        if (Array.isArray(it.sampleBase64List)) {
          for (const sampleImg of it.sampleBase64List) {
            if (!sampleImg) continue;
            const sVec = await extractProductEmbedding(sampleImg);
            if (sVec) vectors.push(sVec);
          }
        }
        if (vectors.length > 0) {
          await upsertProductVectors(
            store.currentStoreId || '',
            {
              id: savedGoods?.id || '',
              name: String(it.name || '').trim(),
              category: cat,
              code: String(it.barcode || '').trim(),
              price: Number(it.price) || 0,
            },
            vectors
          );
        }
      } catch {}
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

async function appendVariantFeatureToExisting(item) {
  if (!item || !item.duplicate || item.duplicate.mergedIntoIndex) return;
  try {
    let vec = Array.isArray(item.embedding) && item.embedding.length >= 64 ? item.embedding : null;
    if (!vec && item.cropBase64 && isLocalVisionSupported()) {
      vec = await extractProductEmbedding(item.cropBase64);
    }
    if (!vec) {
      showToast('未提取到新包装视觉特征，请重拍清晰正面', 'error');
      return;
    }
    const target = item.duplicate.goods || {};
    await upsertProductVectors(
      store.currentStoreId || '',
      {
        id: target.id || '',
        name: String(target.name || item.name || '').trim(),
        category: String(target.category || item.category || '').trim(),
        code: String(target.code || item.barcode || '').trim(),
        price: Number(target.price) || 0,
      },
      [vec]
    );
    item.featureAppended = true;
    showToast(`已将新包装视觉特征追加到「${target.name || item.name}」（售价不变）`, 'success', 2800);
  } catch (err) {
    showToast(`追加包装特征失败：${err?.message || '未知错误'}`, 'error');
  }
}
</script>

<style scoped>
.vlm-mode-bar {
  display: inline-flex;
  gap: 6px;
  background: rgba(15, 23, 42, 0.06);
  padding: 4px;
  border-radius: 10px;
  margin: 10px 0 14px;
}
.vlm-mode-pill {
  border: none;
  background: transparent;
  padding: 6px 12px;
  border-radius: 7px;
  font-size: 13px;
  color: #475569;
  cursor: pointer;
}
.vlm-mode-pill.active {
  background: #2563eb;
  color: #fff;
  font-weight: 600;
}
.vlm-manage-link {
  margin-top: 12px;
  background: transparent;
  border: none;
  color: #2563eb;
  font-size: 13px;
  text-decoration: underline;
  cursor: pointer;
}
.vlm-manager-card {
  background: #fff;
  border-radius: 16px;
  width: min(92vw, 440px);
  max-height: 85vh;
  overflow-y: auto;
  padding: 16px;
  box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
}
.vlm-section-label {
  font-size: 13px;
  font-weight: 600;
  color: #334155;
  margin-bottom: 6px;
}
.vlm-warn-tip {
  background: #fef3c7;
  color: #92400e;
  font-size: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  margin-bottom: 10px;
}
.vlm-model-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.vlm-model-item {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 12px;
}
.vlm-model-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.vlm-model-name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 14px;
}
.vlm-rec-tag {
  background: #dbeafe;
  color: #1d4ed8;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 999px;
}
.vlm-status-pill {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
}
.vlm-status-pill.ok {
  background: #dcfce7;
  color: #15803d;
}
.vlm-status-pill.idle {
  background: #f1f5f9;
  color: #64748b;
}
.vlm-model-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.vlm-prog-wrap {
  margin-top: 6px;
}
.vlm-prog-bar {
  height: 7px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
  margin-bottom: 6px;
}
.vlm-prog-fill {
  height: 100%;
  background: #2563eb;
  transition: width 0.2s ease;
}
.vlm-prog-text {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: #475569;
}
.sample-angles-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
}
.sample-angle-thumb {
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid #e2e8f0;
}
.sample-angle-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.sample-angle-del {
  position: absolute;
  top: 0;
  right: 0;
  width: 16px;
  height: 16px;
  border: none;
  background: rgba(15, 23, 42, 0.7);
  color: #fff;
  font-size: 11px;
  line-height: 16px;
  padding: 0;
  cursor: pointer;
}
.sample-angle-add {
  border: 1px dashed #94a3b8;
  background: #f8fafc;
  color: #475569;
  font-size: 12px;
  padding: 5px 10px;
  border-radius: 8px;
  cursor: pointer;
}
.crop-preview-box {
  cursor: pointer;
}
.crop-zoom-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(15, 23, 42, 0.82);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}
.crop-zoom-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  max-width: 92vw;
}
.crop-zoom-img {
  width: min(86vw, 420px);
  height: min(86vw, 420px);
  object-fit: contain;
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
}
.crop-zoom-tip {
  color: #e2e8f0;
  font-size: 13px;
}
</style>
