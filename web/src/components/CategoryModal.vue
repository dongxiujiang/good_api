<template>
  <div v-if="open" class="modal-backdrop" @click.self="$emit('close')">
    <div class="modal-card">
      <div class="modal-header">
        <h3>分类管理</h3>
        <button class="icon-btn" @click="$emit('close')">✕</button>
      </div>
      <div class="modal-body">
        <div class="row-gap">
          <input
            v-model="newName"
            class="input"
            maxlength="10"
            placeholder="输入新分类名（最多10字）"
            @keyup.enter="add"
          />
          <button class="btn btn-primary" @click="add">添加</button>
        </div>

        <div class="cat-list">
          <div v-for="(cat, idx) in store.categories" :key="cat" class="cat-item">
            <span class="cat-name">{{ cat }}</span>
            <span class="badge">{{ countOf(cat) }} 件</span>
            <div class="cat-actions">
              <button class="btn-sm" :disabled="idx === 0" title="上移" @click="move(idx, -1)">↑</button>
              <button class="btn-sm" :disabled="idx === store.categories.length - 1" title="下移" @click="move(idx, 1)">↓</button>
              <button class="btn-sm btn-danger-outline" @click="remove(cat, idx)">删除</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { store, saveCategoriesList, showToast } from '../utils/store.js';

defineProps({ open: Boolean });
defineEmits(['close']);

const newName = ref('');

function countOf(cat) {
  return store.goodsList.filter((g) => g.category === cat).length;
}

async function add() {
  const name = newName.value.trim();
  if (!name) return showToast('请输入分类名称', 'error');
  if (name.length > 10) return showToast('分类名称不能超过10个字', 'error');
  if (name.toLowerCase() === 'all' || name === '全部') return showToast('不能使用保留名称', 'error');
  if (store.categories.includes(name)) return showToast('该分类已存在', 'error');

  await saveCategoriesList([...store.categories, name]);
  newName.value = '';
  showToast(`已添加分类「${name}」`, 'success');
}

async function move(idx, delta) {
  const target = idx + delta;
  if (target < 0 || target >= store.categories.length) return;
  const list = [...store.categories];
  [list[idx], list[target]] = [list[target], list[idx]];
  await saveCategoriesList(list);
}

async function remove(name, idx) {
  const cnt = countOf(name);
  const ok = window.confirm(
    cnt > 0
      ? `分类「${name}」下有 ${cnt} 件商品，删除后这些商品将变为“未分类”，确定删除？`
      : `确定删除分类「${name}」？`
  );
  if (!ok) return;
  const list = store.categories.filter((_, i) => i !== idx);
  await saveCategoriesList(list, name);
  showToast(`已删除分类「${name}」`, 'success');
}
</script>
