<template>
  <div v-if="store.previewImageUrl" class="modal-backdrop preview-backdrop" @click="closeImagePreview">
    <div class="preview-wrap" @click.stop>
      <div class="preview-top">
        <span>{{ store.previewImageTitle || '商品图片' }}</span>
        <button class="icon-btn light" @click="closeImagePreview">✕</button>
      </div>
      <img :src="store.previewImageUrl" alt="预览大图" class="preview-img" />
    </div>
  </div>
</template>

<script setup>
import { store, closeImagePreview } from '../utils/store.js';
</script>
