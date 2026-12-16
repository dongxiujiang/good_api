<template>
  <div v-if="open" class="modal-backdrop" @click.self="$emit('close')">
    <div class="modal-card">
      <div class="modal-header">
        <h3>门店管理（单商家多店铺）</h3>
        <button class="icon-btn" @click="$emit('close')">✕</button>
      </div>
      <div class="modal-body">
        <!-- 新建分店 -->
        <div class="form-item">
          <label class="field-label">开设新分店</label>
          <div class="row-gap">
            <input v-model="newStoreName" type="text" maxlength="20" class="input" placeholder="例如：东秀二店" />
            <button class="btn btn-primary" style="white-space: nowrap" :disabled="busy" @click="onCreate">＋ 新建</button>
          </div>
          <label class="checkbox-label" style="margin-top: 8px">
            <input v-model="copyCurrent" type="checkbox" />
            <span>从当前门店（{{ currentStoreName }}）复制全部商品与图片</span>
          </label>
        </div>

        <!-- 门店列表 -->
        <div class="cat-list" style="margin-top: 16px">
          <div
            v-for="s in store.user?.stores || []"
            :key="s.id"
            :class="['cat-item', s.id === store.currentStoreId && 'active-store']"
          >
            <div class="flex-1">
              <div class="cat-name">
                {{ s.name }}
                <span v-if="s.id === store.currentStoreId" class="tag green" style="margin-left: 6px">当前</span>
              </div>
              <div class="muted-sm">{{ s.legacy ? '原有历史数据主店' : '独立分店空间' }}</div>
            </div>
            <div class="cat-actions">
              <button v-if="s.id !== store.currentStoreId" class="btn-sm btn-primary" @click="onSwitch(s.id)">切换</button>
              <button class="btn-sm" @click="shareTargetId = s.id">分享</button>
              <button class="btn-sm" @click="onRename(s)">改名</button>
              <button
                v-if="!s.legacy && (store.user?.stores?.length || 0) > 1"
                class="btn-sm btn-danger-outline"
                @click="onDelete(s)"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <ShareStoreModal :open="Boolean(shareTargetId)" :store-id="shareTargetId" @close="shareTargetId = ''" />
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import ShareStoreModal from './ShareStoreModal.vue';
import {
  store,
  getCurrentStore,
  switchStore,
  createNewStore,
  renameStoreById,
  deleteStoreById,
  showToast,
} from '../utils/store.js';

defineProps({ open: Boolean });
const emit = defineEmits(['close']);

const newStoreName = ref('');
const copyCurrent = ref(false);
const busy = ref(false);
const shareTargetId = ref('');

const currentStoreName = computed(() => getCurrentStore()?.name || '当前门店');

async function onCreate() {
  const name = newStoreName.value.trim();
  if (!name) return showToast('请输入门店名称', 'error');
  busy.value = true;
  try {
    await createNewStore({
      name,
      copyFromStoreId: copyCurrent.value ? store.currentStoreId : '',
    });
    newStoreName.value = '';
    copyCurrent.value = false;
    emit('close');
  } catch (err) {
    showToast(err.message || '创建失败', 'error');
  } finally {
    busy.value = false;
  }
}

async function onSwitch(id) {
  await switchStore(id);
  emit('close');
}

async function onRename(s) {
  const name = window.prompt('输入新的门店名称：', s.name);
  if (!name || !name.trim() || name.trim() === s.name) return;
  try {
    await renameStoreById(s.id, name.trim());
  } catch (err) {
    showToast(err.message || '改名失败', 'error');
  }
}

async function onDelete(s) {
  if (!window.confirm(`确定永久删除分店「${s.name}」及其所有商品和图片？此操作不可恢复。`)) return;
  try {
    await deleteStoreById(s.id);
  } catch (err) {
    showToast(err.message || '删除失败', 'error');
  }
}
</script>
