<template>
  <div v-if="open" class="modal-backdrop" @click.self="$emit('close')">
    <div class="modal-card">
      <div class="modal-header">
        <h3>分享店铺给顾客</h3>
        <button class="icon-btn" @click="$emit('close')">✕</button>
      </div>
      <div class="modal-body">
        <div class="share-store-banner">
          <div>
            <div class="share-store-title">{{ targetStore?.name || '当前门店' }}</div>
            <div class="muted-sm">顾客免登录即可浏览店内商品、售价与规格，自动隐藏进价、利润和毛利率。</div>
          </div>
          <label class="switch-pill">
            <input type="checkbox" :checked="Boolean(targetStore?.shareEnabled)" :disabled="busy" @change="onToggle($event.target.checked)" />
            <span>{{ targetStore?.shareEnabled ? '已开启' : '未开启' }}</span>
          </label>
        </div>

        <div v-if="targetStore?.shareEnabled && shareUrl" class="share-qr-box">
          <img v-if="qrDataUrl" :src="qrDataUrl" alt="店铺二维码" class="share-qr-img" />
          <div class="share-url-row">
            <input :value="shareUrl" readonly class="input" @focus="$event.target.select()" />
            <button class="btn btn-primary" style="white-space: nowrap" @click="copyLink">
              <Copy :size="15" />
              <span>复制链接</span>
            </button>
          </div>
          <div class="row-gap center" style="margin-top: 10px">
            <a :href="shareUrl" target="_blank" rel="noopener" class="btn btn-outline">
              <ExternalLink :size="15" />
              <span>打开顾客逛店页预览</span>
            </a>
          </div>
        </div>

        <div v-else class="empty-box" style="padding: 24px 12px">
          <p class="muted-sm">开启后将生成专属店铺链接和二维码，可随时关闭。</p>
          <button class="btn btn-primary" :disabled="busy" @click="onToggle(true)">
            {{ busy ? '开启中...' : '立即开启公开分享' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import QRCode from 'qrcode';
import { Copy, ExternalLink } from 'lucide-vue-next';
import { store, getCurrentStore, toggleStoreShare, showToast } from '../utils/store.js';

const props = defineProps({
  open: Boolean,
  storeId: { type: String, default: '' },
});
defineEmits(['close']);

const busy = ref(false);
const qrDataUrl = ref('');

const targetStore = computed(() => {
  const list = store.user?.stores || [];
  if (props.storeId) return list.find((s) => s.id === props.storeId) || getCurrentStore();
  return getCurrentStore();
});

const shareUrl = computed(() => {
  const code = targetStore.value?.shareCode;
  if (!code) return '';
  const origin =
    typeof window !== 'undefined' && /^https?:/.test(window.location.origin)
      ? window.location.origin
      : String(store.apiBase || 'https://dongxiu.fun').replace(/\/+$/, '');
  return `${origin}/#/shop/${code}`;
});

watch(
  [() => props.open, shareUrl, () => targetStore.value?.shareEnabled],
  async ([isOpen, url, enabled]) => {
    if (isOpen && enabled && url) {
      try {
        qrDataUrl.value = await QRCode.toDataURL(url, { width: 220, margin: 2 });
      } catch {
        qrDataUrl.value = '';
      }
    } else {
      qrDataUrl.value = '';
    }
  },
  { immediate: true }
);

async function onToggle(enabled) {
  if (!targetStore.value) return;
  busy.value = true;
  try {
    await toggleStoreShare(targetStore.value.id, enabled);
  } catch (err) {
    showToast(err.message || '操作失败', 'error');
  } finally {
    busy.value = false;
  }
}

async function copyLink() {
  if (!shareUrl.value) return;
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    showToast('分享链接已复制，可直接发给顾客', 'success');
  } catch {
    showToast('请长按输入框复制链接', 'info');
  }
}
</script>
