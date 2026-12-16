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

        <!-- 安卓端指纹快捷登录管理 -->
        <div v-if="store.isNative && bio.supported" class="biometric-box">
          <div class="biometric-box-head">
            <div class="biometric-box-title">
              <Fingerprint :size="16" />
              <span>指纹快捷登录</span>
            </div>
            <span :class="['bio-pill', bio.saved ? 'on' : 'off']">
              {{ bio.saved ? '已绑定' : '未绑定' }}
            </span>
          </div>
          <template v-if="bio.saved">
            <div class="muted-sm" style="margin: 6px 0 8px">
              已绑定账号：{{ bio.meta?.username || bio.meta?.account }}（断网时也可刷指纹进入离线模式）
            </div>
            <button type="button" class="btn btn-outline btn-sm" :disabled="bioBusy" @click="onUnbindBiometric">
              解除指纹绑定
            </button>
          </template>
          <template v-else>
            <div class="muted-sm" style="margin: 6px 0 8px">
              输入当前登录密码并验证指纹后，下次可一键指纹登录或离线解锁。
            </div>
            <div class="row-gap">
              <input
                v-model="bioPassword"
                type="password"
                class="input"
                placeholder="输入当前登录密码"
              />
              <button
                type="button"
                class="btn btn-primary"
                style="white-space: nowrap"
                :disabled="bioBusy || !bioPassword"
                @click="onBindBiometric"
              >
                {{ bioBusy ? '绑定中...' : '绑定指纹' }}
              </button>
            </div>
          </template>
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
import { ref, reactive, watch, onBeforeUnmount } from 'vue';
import { Fingerprint } from 'lucide-vue-next';
import { api } from '../utils/api.js';
import { store, logoutAccount, showToast } from '../utils/store.js';
import { checkBiometricStatus, bindBiometricLogin, unbindBiometricLogin } from '../utils/biometric.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const props = defineProps({ open: Boolean });
const emit = defineEmits(['close']);

const bio = reactive({ supported: false, saved: false, meta: null });
const bioPassword = ref('');
const bioBusy = ref(false);

async function refreshBiometric() {
  if (!store.isNative) return;
  const st = await checkBiometricStatus();
  bio.supported = st.supported;
  bio.saved = st.saved;
  bio.meta = st.meta;
}

watch(
  () => props.open,
  (val) => {
    if (val) {
      bioPassword.value = '';
      refreshBiometric();
    }
  },
  { immediate: true }
);

async function onBindBiometric() {
  if (!bioPassword.value) return;
  bioBusy.value = true;
  try {
    const account = store.lastAccount || store.user?.email || store.user?.username || '';
    // 先验证密码是否正确（有网时校验）
    if (store.serverOnline) {
      await api.login(store.apiBase, { account, password: bioPassword.value });
    }
    await bindBiometricLogin({
      account,
      password: bioPassword.value,
      user: store.user,
      currentStoreId: store.currentStoreId,
    });
    bioPassword.value = '';
    await refreshBiometric();
    showToast('已成功绑定指纹快捷登录', 'success');
  } catch (err) {
    const msg = err?.message || '指纹绑定失败';
    if (!/cancel|取消/i.test(msg)) showToast(msg, 'error');
  } finally {
    bioBusy.value = false;
  }
}

async function onUnbindBiometric() {
  bioBusy.value = true;
  try {
    await unbindBiometricLogin();
    await refreshBiometric();
    showToast('已解除指纹绑定', 'info');
  } finally {
    bioBusy.value = false;
  }
}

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
