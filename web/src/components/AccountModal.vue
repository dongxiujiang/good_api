<template>
  <div v-if="open" class="modal-backdrop" @click.self="$emit('close')">
    <div class="modal-card">
      <div class="modal-header">
        <h3>商家账号设置</h3>
        <button class="icon-btn" @click="$emit('close')">✕</button>
      </div>
      <div class="modal-body">
        <div class="account-info-box">
          <div><strong>{{ store.user?.merchantName }}</strong></div>
          <div class="muted-sm">用户名：{{ store.user?.username }} · 手机号：{{ store.user?.phone }}</div>
        </div>

        <div class="auth-tabs" style="margin: 14px 0">
          <button :class="['auth-tab', tab === 'phone' && 'active']" @click="tab = 'phone'">更换手机号</button>
          <button :class="['auth-tab', tab === 'pwd' && 'active']" @click="tab = 'pwd'">修改密码</button>
        </div>

        <!-- 更换手机号 -->
        <form v-if="tab === 'phone'" class="auth-form" @submit.prevent="onChangePhone">
          <div class="form-item">
            <label class="field-label">当前登录密码</label>
            <input v-model="phoneForm.password" type="password" class="input" placeholder="验证当前账号密码" required />
          </div>
          <div class="form-item">
            <label class="field-label">新手机号</label>
            <div class="row-gap">
              <input v-model="phoneForm.newPhone" type="tel" maxlength="11" class="input" placeholder="输入 11 位新手机号" required />
              <button type="button" class="btn btn-outline" style="white-space: nowrap" :disabled="cooldown > 0" @click="onSendCode">
                {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
              </button>
            </div>
          </div>
          <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>
          <div class="form-item">
            <label class="field-label">新手机验证码</label>
            <input v-model="phoneForm.code" type="text" maxlength="6" class="input" placeholder="6 位数字验证码" required />
          </div>
          <button type="submit" class="btn btn-primary" style="width: 100%" :disabled="busy">确认更换手机号</button>
        </form>

        <!-- 修改密码 -->
        <form v-else class="auth-form" @submit.prevent="onChangePwd">
          <div class="form-item">
            <label class="field-label">原密码</label>
            <input v-model="pwdForm.oldPassword" type="password" class="input" placeholder="请输入原密码" required />
          </div>
          <div class="form-item">
            <label class="field-label">新密码（至少 6 位）</label>
            <input v-model="pwdForm.newPassword" type="password" minlength="6" class="input" placeholder="请输入新密码" required />
          </div>
          <button type="submit" class="btn btn-primary" style="width: 100%" :disabled="busy">确认修改密码</button>
        </form>

        <div class="form-footer" style="margin-top: 16px">
          <span class="muted-sm">退出后将返回介绍页</span>
          <button class="btn btn-danger-outline" @click="onLogout">退出登录</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onBeforeUnmount } from 'vue';
import { api } from '../utils/api.js';
import { store, logoutAccount, showToast } from '../utils/store.js';

defineProps({ open: Boolean });
const emit = defineEmits(['close']);

const tab = ref('phone');
const busy = ref(false);
const cooldown = ref(0);
const devCodeTip = ref('');
let timer = null;

const phoneForm = reactive({ password: '', newPhone: '', code: '' });
const pwdForm = reactive({ oldPassword: '', newPassword: '' });

async function onSendCode() {
  const p = phoneForm.newPhone.trim();
  if (!/^1[3-9]\d{9}$/.test(p)) return showToast('请输入正确的 11 位手机号', 'error');
  devCodeTip.value = '';
  try {
    const res = await api.sendCode(store.apiBase, { phone: p, purpose: 'change-phone' });
    if (res.data?.devMode && res.data?.devCode) {
      devCodeTip.value = `暂未接入短信通道 · 临时验证码：${res.data.devCode}`;
      phoneForm.code = res.data.devCode;
    }
    showToast(res.message || '验证码已发送', 'success');
    cooldown.value = 60;
    clearInterval(timer);
    timer = setInterval(() => {
      cooldown.value -= 1;
      if (cooldown.value <= 0) clearInterval(timer);
    }, 1000);
  } catch (err) {
    showToast(err.message || '发送失败', 'error');
  }
}

async function onChangePhone() {
  busy.value = true;
  try {
    const res = await api.changePhone(store.apiBase, store.token, {
      password: phoneForm.password,
      newPhone: phoneForm.newPhone.trim(),
      code: phoneForm.code.trim(),
    });
    if (res.data?.user) store.user = res.data.user;
    phoneForm.password = '';
    phoneForm.newPhone = '';
    phoneForm.code = '';
    devCodeTip.value = '';
    showToast('手机号已成功更换', 'success');
  } catch (err) {
    showToast(err.message || '更换失败', 'error');
  } finally {
    busy.value = false;
  }
}

async function onChangePwd() {
  busy.value = true;
  try {
    await api.changePassword(store.apiBase, store.token, {
      oldPassword: pwdForm.oldPassword,
      newPassword: pwdForm.newPassword,
    });
    pwdForm.oldPassword = '';
    pwdForm.newPassword = '';
    showToast('密码已更新', 'success');
  } catch (err) {
    showToast(err.message || '修改失败', 'error');
  } finally {
    busy.value = false;
  }
}

async function onLogout() {
  if (!window.confirm('确定退出当前商家账号？')) return;
  emit('close');
  await logoutAccount();
}

onBeforeUnmount(() => clearInterval(timer));
</script>
