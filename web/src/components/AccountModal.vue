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
          <div class="muted-sm">
            用户名：{{ store.user?.username }}
            <template v-if="store.user?.email"> · 邮箱：{{ store.user?.email }}</template>
            <template v-else> · 邮箱：未绑定</template>
            <template v-if="store.user?.phone"> · 手机：{{ store.user?.phone }}</template>
          </div>
        </div>

        <div class="auth-tabs" style="margin: 14px 0">
          <button :class="['auth-tab', tab === 'email' && 'active']" @click="switchTab('email')">绑定 / 更换邮箱</button>
          <button :class="['auth-tab', tab === 'pwd' && 'active']" @click="switchTab('pwd')">修改密码</button>
        </div>

        <!-- 绑定 / 更换邮箱 -->
        <form v-if="tab === 'email'" class="auth-form" @submit.prevent="onChangeEmail">
          <div class="form-item">
            <label class="field-label">当前登录密码</label>
            <input v-model="emailForm.password" type="password" class="input" placeholder="验证当前账号密码" required />
          </div>
          <div class="form-item">
            <label class="field-label">新邮箱地址</label>
            <div class="row-gap">
              <input v-model="emailForm.newEmail" type="email" class="input" placeholder="输入新邮箱地址" required />
              <button type="button" class="btn btn-outline" style="white-space: nowrap" :disabled="cooldown > 0" @click="onSendEmailCode('change-email')">
                {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
              </button>
            </div>
          </div>
          <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>
          <div class="form-item">
            <label class="field-label">新邮箱验证码</label>
            <input v-model="emailForm.code" type="text" maxlength="6" inputmode="numeric" class="input" placeholder="6 位数字验证码" required />
          </div>
          <button type="submit" class="btn btn-primary" style="width: 100%" :disabled="busy">确认绑定 / 更换邮箱</button>
        </form>

        <!-- 修改密码（支持原密码 / 邮箱验证码两种方式） -->
        <form v-else class="auth-form" @submit.prevent="onChangePwd">
          <div class="row-gap" style="margin-bottom: 4px">
            <button
              type="button"
              :class="['btn', pwdMode === 'old' ? 'btn-primary' : 'btn-outline']"
              style="flex: 1"
              @click="pwdMode = 'old'; devCodeTip = ''"
            >
              原密码验证
            </button>
            <button
              type="button"
              :class="['btn', pwdMode === 'code' ? 'btn-primary' : 'btn-outline']"
              style="flex: 1"
              @click="pwdMode = 'code'; devCodeTip = ''"
            >
              邮箱验证码验证
            </button>
          </div>

          <template v-if="pwdMode === 'old'">
            <div class="form-item">
              <label class="field-label">原密码</label>
              <input v-model="pwdForm.oldPassword" type="password" class="input" placeholder="请输入原密码" required />
            </div>
          </template>
          <template v-else>
            <div class="form-item">
              <label class="field-label">已绑定邮箱</label>
              <div class="row-gap">
                <input :value="store.user?.email || '请先绑定邮箱'" type="text" class="input" disabled />
                <button
                  type="button"
                  class="btn btn-outline"
                  style="white-space: nowrap"
                  :disabled="cooldown > 0 || !store.user?.email"
                  @click="onSendEmailCode('reset-password')"
                >
                  {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
                </button>
              </div>
            </div>
            <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>
            <div class="form-item">
              <label class="field-label">邮箱验证码</label>
              <input v-model="pwdForm.code" type="text" maxlength="6" inputmode="numeric" class="input" placeholder="请输入 6 位邮箱验证码" required />
            </div>
          </template>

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

defineProps({ open: Boolean });
const emit = defineEmits(['close']);

const tab = ref('email');
const pwdMode = ref('old');
const busy = ref(false);
const cooldown = ref(0);
const devCodeTip = ref('');
let timer = null;

const emailForm = reactive({ password: '', newEmail: '', code: '' });
const pwdForm = reactive({ oldPassword: '', code: '', newPassword: '' });

function switchTab(next) {
  tab.value = next;
  devCodeTip.value = '';
}

async function onSendEmailCode(purpose) {
  const email = (purpose === 'change-email' ? emailForm.newEmail : store.user?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return showToast('请输入正确的邮箱地址', 'error');
  devCodeTip.value = '';
  try {
    const res = await api.sendCode(store.apiBase, { email, purpose });
    if (res.data?.devMode && res.data?.devCode) {
      devCodeTip.value = `暂未配置邮件授权码 · 临时验证码：${res.data.devCode}`;
      if (purpose === 'change-email') emailForm.code = res.data.devCode;
      else pwdForm.code = res.data.devCode;
    }
    showToast(res.message || '验证码已发送至邮箱', 'success');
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

async function onChangeEmail() {
  busy.value = true;
  try {
    const res = await api.changeEmail(store.apiBase, store.token, {
      password: emailForm.password,
      newEmail: emailForm.newEmail.trim().toLowerCase(),
      code: emailForm.code.trim(),
    });
    if (res.data?.user) store.user = res.data.user;
    emailForm.password = '';
    emailForm.newEmail = '';
    emailForm.code = '';
    devCodeTip.value = '';
    showToast('邮箱已成功绑定 / 更换', 'success');
  } catch (err) {
    showToast(err.message || '操作失败', 'error');
  } finally {
    busy.value = false;
  }
}

async function onChangePwd() {
  busy.value = true;
  try {
    const payload =
      pwdMode.value === 'code'
        ? { code: pwdForm.code.trim(), newPassword: pwdForm.newPassword }
        : { oldPassword: pwdForm.oldPassword, newPassword: pwdForm.newPassword };
    await api.changePassword(store.apiBase, store.token, payload);
    pwdForm.oldPassword = '';
    pwdForm.code = '';
    pwdForm.newPassword = '';
    devCodeTip.value = '';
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
