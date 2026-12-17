<template>
  <!-- 原生安卓端：极简原生登录页，不显示网页官网宣传 -->
  <div v-if="store.isNative" class="native-auth-page">
    <div class="native-auth-brand">
      <img src="/logo.svg" alt="东秀商品管理" class="native-auth-logo" />
      <h1 class="native-auth-title">东秀商品管理</h1>
      <p class="native-auth-sub">门店商品 · 扫码收银 · 多端云同步</p>
    </div>

    <div id="auth-card" class="card auth-card native-auth-card">
      <div class="auth-tabs">
        <button :class="['auth-tab', authMode === 'login' && 'active']" @click="switchMode('login')">
          商家登录
        </button>
        <button :class="['auth-tab', authMode === 'register' && 'active']" @click="switchMode('register')">
          邮箱注册
        </button>
        <button :class="['auth-tab', authMode === 'reset' && 'active']" @click="switchMode('reset')">
          忘记密码
        </button>
      </div>

      <!-- 登录表单 -->
      <form v-if="authMode === 'login'" class="auth-form" @submit.prevent="onLogin">
        <div class="form-item">
          <label class="field-label">邮箱 / 手机号 / 用户名</label>
          <input
            v-model="loginForm.account"
            name="username"
            type="text"
            class="input"
            placeholder="请输入邮箱、手机号或用户名"
            autocomplete="username"
            enterkeyhint="next"
            required
            @input="onLoginFieldInput('account', $event)"
            @change="onLoginFieldChange"
            @animationstart="onLoginAutoFill"
          />
        </div>
        <div class="form-item">
          <label class="field-label">登录密码</label>
          <input
            v-model="loginForm.password"
            name="password"
            type="password"
            class="input"
            placeholder="请输入密码"
            autocomplete="current-password"
            enterkeyhint="go"
            required
            @input="onLoginFieldInput('password', $event)"
            @change="onLoginFieldChange"
            @animationstart="onLoginAutoFill"
          />
        </div>
        <label v-if="biometric.supported" class="biometric-check">
          <input v-model="bindBiometricOnLogin" type="checkbox" />
          <span>登录后绑定指纹快捷登录（断网也可刷指纹查看缓存商品）</span>
        </label>
        <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" :disabled="submitting">
          {{ submitting ? '登录中...' : '登录进入门店' }}
        </button>
        <button
          v-if="biometric.supported && biometric.saved"
          type="button"
          class="btn btn-outline btn-lg biometric-btn"
          style="width: 100%"
          :disabled="submitting"
          @click="onBiometricLogin"
        >
          <Fingerprint :size="18" />
          <span>指纹快捷登录{{ biometricLabel ? `（${biometricLabel}）` : '' }}</span>
        </button>
      </form>

      <!-- 邮箱注册表单 -->
      <form v-else-if="authMode === 'register'" class="auth-form" @submit.prevent="onRegister">
        <div class="form-item">
          <label class="field-label">商家 / 店铺名称</label>
          <input
            v-model="regForm.merchantName"
            type="text"
            class="input"
            placeholder="例如：顺鑫便利店"
            maxlength="20"
            required
          />
        </div>
        <div class="form-item">
          <label class="field-label">邮箱地址 <span class="req">*</span></label>
          <div class="row-gap">
            <input
              v-model="regForm.email"
              type="email"
              class="input"
              placeholder="请输入常用邮箱（如 QQ 邮箱）"
              autocomplete="email"
              required
            />
            <button
              type="button"
              class="btn btn-outline"
              style="white-space: nowrap"
              :disabled="cooldown > 0 || sendingCode"
              @click="onSendCode('register')"
            >
              {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
            </button>
          </div>
        </div>

        <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>

        <div class="form-item">
          <label class="field-label">邮箱验证码 <span class="req">*</span></label>
          <input
            v-model="regForm.code"
            type="text"
            maxlength="6"
            inputmode="numeric"
            class="input"
            placeholder="请输入 6 位邮箱验证码"
            required
          />
        </div>

        <div class="form-item">
          <label class="field-label">登录密码（至少 6 位） <span class="req">*</span></label>
          <input
            v-model="regForm.password"
            type="password"
            class="input"
            placeholder="请设置登录密码"
            minlength="6"
            autocomplete="new-password"
            required
          />
        </div>

        <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" :disabled="submitting">
          {{ submitting ? '注册中...' : '立即注册并创建门店' }}
        </button>
      </form>

      <!-- 忘记密码 -->
      <form v-else class="auth-form" @submit.prevent="onResetPassword">
        <div class="form-item">
          <label class="field-label">绑定邮箱 <span class="req">*</span></label>
          <div class="row-gap">
            <input
              v-model="resetForm.email"
              type="email"
              class="input"
              placeholder="请输入已绑定的邮箱地址"
              autocomplete="email"
              required
            />
            <button
              type="button"
              class="btn btn-outline"
              style="white-space: nowrap"
              :disabled="cooldown > 0 || sendingCode"
              @click="onSendCode('reset-password')"
            >
              {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
            </button>
          </div>
        </div>

        <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>

        <div class="form-item">
          <label class="field-label">邮箱验证码 <span class="req">*</span></label>
          <input
            v-model="resetForm.code"
            type="text"
            maxlength="6"
            inputmode="numeric"
            class="input"
            placeholder="请输入 6 位邮箱验证码"
            required
          />
        </div>

        <div class="form-item">
          <label class="field-label">设置新密码（至少 6 位） <span class="req">*</span></label>
          <input
            v-model="resetForm.newPassword"
            type="password"
            class="input"
            placeholder="请输入新登录密码"
            minlength="6"
            autocomplete="new-password"
            required
          />
        </div>

        <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" :disabled="submitting">
          {{ submitting ? '重置中...' : '确认重置密码' }}
        </button>
      </form>
    </div>

    <div class="native-auth-footer">
      <button class="btn-text-link" @click="enterOfflineGuestMode">
        <WifiOff :size="15" />
        <span>先本地离线使用</span>
      </button>
      <span class="muted-sm">v{{ store.appInfo?.version || '2.1.0' }}</span>
    </div>
  </div>

  <!-- 网页端：官网介绍 + 下载 + 登录卡片 -->
  <div v-else class="landing-page">
    <header class="landing-header">
      <div class="brand">
        <img src="/logo.svg" alt="东秀商品管理" class="brand-logo" />
        <div>
          <div class="brand-title">东秀商品管理</div>
          <div class="brand-sub">多商家 · 多门店 · 网页与安卓双端同步</div>
        </div>
      </div>
      <div class="row-gap">
        <button class="btn btn-outline" @click="openAuth('login')">商家登录</button>
        <button class="btn btn-primary" @click="openAuth('register')">邮箱注册</button>
      </div>
    </header>

    <section class="hero-section">
      <div class="hero-content">
        <span class="hero-badge">v{{ store.appInfo?.version || '2.1.0' }} · 网页端 + 原生 Android</span>
        <h1 class="hero-title">轻量、好用的门店商品管理与扫码收银工具</h1>
        <p class="hero-desc">
          一套系统同时覆盖电脑网页与安卓手机：拍照建档、条码连续扫码收银、自动计算利润与毛利率、单商家多门店独立管理、多商家数据物理隔离，断网也能正常收银查价。
        </p>
        <div class="hero-actions">
          <a
            v-if="store.appInfo?.available"
            :href="apkUrl"
            download="DongxiuStore.apk"
            class="btn btn-primary btn-lg"
          >
            <Smartphone :size="18" />
            <span>下载新版安卓 APK（{{ (store.appInfo.size / 1048576).toFixed(1) }} MB）</span>
          </a>
          <button class="btn btn-outline btn-lg" @click="openAuth('login')">
            <Lock :size="17" />
            <span>登录网页工作台</span>
          </button>
        </div>
        <p v-if="store.appInfo?.available" class="muted-sm" style="margin-top: 10px">
          Android 6.0 及以上可用 · 更新时间：{{ store.appInfo.updatedAt }}
        </p>
      </div>

      <div id="auth-card" class="card auth-card">
        <div class="auth-tabs">
          <button :class="['auth-tab', authMode === 'login' && 'active']" @click="switchMode('login')">
            商家登录
          </button>
          <button :class="['auth-tab', authMode === 'register' && 'active']" @click="switchMode('register')">
            邮箱注册
          </button>
          <button :class="['auth-tab', authMode === 'reset' && 'active']" @click="switchMode('reset')">
            忘记密码
          </button>
        </div>

        <form v-if="authMode === 'login'" class="auth-form" @submit.prevent="onLogin">
          <div class="form-item">
            <label class="field-label">邮箱 / 手机号 / 用户名</label>
            <input
              v-model="loginForm.account"
              name="username"
              type="text"
              class="input"
              placeholder="请输入邮箱、手机号或用户名"
              autocomplete="username"
              enterkeyhint="next"
              required
              @input="onLoginFieldInput('account', $event)"
              @change="onLoginFieldChange"
              @animationstart="onLoginAutoFill"
            />
          </div>
          <div class="form-item">
            <label class="field-label">登录密码</label>
            <input
              v-model="loginForm.password"
              name="password"
              type="password"
              class="input"
              placeholder="请输入密码"
              autocomplete="current-password"
              enterkeyhint="go"
              required
              @input="onLoginFieldInput('password', $event)"
              @change="onLoginFieldChange"
              @animationstart="onLoginAutoFill"
            />
          </div>
          <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" :disabled="submitting">
            {{ submitting ? '登录中...' : '登录进入门店' }}
          </button>
          <p class="muted-sm" style="text-align: center; margin: 6px 0 0">
            不同商家账号数据完全隔离，登录后自动加载您旗下的门店与商品
          </p>
        </form>

        <form v-else-if="authMode === 'register'" class="auth-form" @submit.prevent="onRegister">
          <div class="form-item">
            <label class="field-label">商家 / 店铺名称</label>
            <input
              v-model="regForm.merchantName"
              type="text"
              class="input"
              placeholder="例如：顺鑫便利店"
              maxlength="20"
              required
            />
          </div>
          <div class="form-item">
            <label class="field-label">邮箱地址 <span class="req">*</span></label>
            <div class="row-gap">
              <input
                v-model="regForm.email"
                type="email"
                class="input"
                placeholder="请输入常用邮箱（如 QQ 邮箱）"
                autocomplete="email"
                required
              />
              <button
                type="button"
                class="btn btn-outline"
                style="white-space: nowrap"
                :disabled="cooldown > 0 || sendingCode"
                @click="onSendCode('register')"
              >
                {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
              </button>
            </div>
          </div>

          <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>

          <div class="form-item">
            <label class="field-label">邮箱验证码 <span class="req">*</span></label>
            <input
              v-model="regForm.code"
              type="text"
              maxlength="6"
              inputmode="numeric"
              class="input"
              placeholder="请输入 6 位邮箱验证码"
              required
            />
          </div>

          <div class="form-item">
            <label class="field-label">登录密码（至少 6 位） <span class="req">*</span></label>
            <input
              v-model="regForm.password"
              type="password"
              class="input"
              placeholder="请设置登录密码"
              minlength="6"
              autocomplete="new-password"
              required
            />
          </div>

          <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" :disabled="submitting">
            {{ submitting ? '注册中...' : '立即注册并创建空白门店' }}
          </button>
          <p class="muted-sm" style="text-align: center; margin: 6px 0 0">
            新注册商家默认分配独立空白门店，不与其他账号共享或同步数据
          </p>
        </form>

        <form v-else class="auth-form" @submit.prevent="onResetPassword">
          <div class="form-item">
            <label class="field-label">绑定邮箱 <span class="req">*</span></label>
            <div class="row-gap">
              <input
                v-model="resetForm.email"
                type="email"
                class="input"
                placeholder="请输入已绑定的邮箱地址"
                autocomplete="email"
                required
              />
              <button
                type="button"
                class="btn btn-outline"
                style="white-space: nowrap"
                :disabled="cooldown > 0 || sendingCode"
                @click="onSendCode('reset-password')"
              >
                {{ cooldown > 0 ? `${cooldown}s` : '获取验证码' }}
              </button>
            </div>
          </div>

          <div v-if="devCodeTip" class="dev-code-box">{{ devCodeTip }}</div>

          <div class="form-item">
            <label class="field-label">邮箱验证码 <span class="req">*</span></label>
            <input
              v-model="resetForm.code"
              type="text"
              maxlength="6"
              inputmode="numeric"
              class="input"
              placeholder="请输入 6 位邮箱验证码"
              required
            />
          </div>

          <div class="form-item">
            <label class="field-label">设置新密码（至少 6 位） <span class="req">*</span></label>
            <input
              v-model="resetForm.newPassword"
              type="password"
              class="input"
              placeholder="请输入新登录密码"
              minlength="6"
              autocomplete="new-password"
              required
            />
          </div>

          <button type="submit" class="btn btn-primary btn-lg" style="width: 100%" :disabled="submitting">
            {{ submitting ? '重置中...' : '确认重置密码' }}
          </button>
          <p class="muted-sm" style="text-align: center; margin: 6px 0 0">
            重置后请使用邮箱、手机号或用户名配合新密码登录
          </p>
        </form>
      </div>
    </section>

    <section class="features-section">
      <h2 class="section-heading">核心能力</h2>
      <div class="features-grid">
        <div class="card feature-item">
          <div class="f-icon-wrap"><Store :size="22" /></div>
          <h3>多商家隔离 &amp; 单商家多门店</h3>
          <p>每个商家拥有独立账号与物理隔离的数据空间；同一商家可一键开设多家分店，支持空白建店或复制总店商品。</p>
        </div>
        <div class="card feature-item">
          <div class="f-icon-wrap"><Camera :size="22" /></div>
          <h3>拍照建档 &amp; 自动算毛利</h3>
          <p>手机拍照自动压缩上传、扫码查重防漏录，自动计算单品利润与毛利率，支持自定义规格属性与分类排序。</p>
        </div>
        <div class="card feature-item">
          <div class="f-icon-wrap"><ShoppingCart :size="22" /></div>
          <h3>连续扫码收银 &amp; 流水统计</h3>
          <p>支持手机摄像头连续扫码和电脑 USB 扫码枪录入，可临时改价、自动扣减库存，并实时统计当日营业额与毛利。</p>
        </div>
        <div class="card feature-item">
          <div class="f-icon-wrap"><Cloud :size="22" /></div>
          <h3>离线可用 &amp; 多版本云备份</h3>
          <p>安卓端支持本地离线缓存图文，断网照常查价收银；网页端支持一键切换历史备份、导出 Excel/CSV 清单。</p>
        </div>
      </div>
    </section>

    <footer class="landing-footer">
      东秀商品管理系统 · 网页端与安卓客户端由同一云端服务驱动
    </footer>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, watch, onBeforeUnmount } from 'vue';
import { Smartphone, Lock, WifiOff, Store, Camera, ShoppingCart, Cloud, Fingerprint } from 'lucide-vue-next';
import { api } from '../utils/api.js';
import {
  store,
  loginWithAccount,
  loginWithBiometric,
  registerWithEmail,
  enterOfflineGuestMode,
  showToast,
} from '../utils/store.js';
import { checkBiometricStatus, bindBiometricLogin } from '../utils/biometric.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const authMode = ref('login');
const submitting = ref(false);
const sendingCode = ref(false);
const cooldown = ref(0);
const devCodeTip = ref('');
let timer = null;

const loginForm = reactive({ account: store.lastAccount || '', password: '' });
const prevLoginLen = { account: (store.lastAccount || '').length, password: 0 };
const blurTimers = [];

function dismissKeyboard() {
  const blurNow = () => {
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
      el.blur();
    }
  };
  blurNow();
  // Android Autofill / 系统密码管理器回填后会异步重新聚焦输入框，延迟多次失焦以彻底收起软键盘
  for (const ms of [60, 180, 360]) {
    blurTimers.push(setTimeout(blurNow, ms));
  }
}

function onLoginFieldInput(field, event) {
  const val = String(event?.target?.value ?? '');
  const prev = prevLoginLen[field] || 0;
  prevLoginLen[field] = val.length;
  const inputType = event?.inputType;
  const isAutofillLike = !inputType || inputType === 'insertReplacementText' || val.length - prev >= 3;
  if (isAutofillLike && loginForm.account.trim() && loginForm.password) {
    dismissKeyboard();
  }
}

function onLoginFieldChange() {
  if (loginForm.account.trim() && loginForm.password) {
    dismissKeyboard();
  }
}

function onLoginAutoFill(event) {
  if (event?.animationName === 'onAutoFillStart') {
    if (loginForm.account.trim() && loginForm.password) {
      dismissKeyboard();
    } else {
      // 密码框可能比账号框晚几十毫秒填入，短延迟后再检查一次
      blurTimers.push(
        setTimeout(() => {
          if (loginForm.account.trim() && loginForm.password) dismissKeyboard();
        }, 80)
      );
    }
  }
}
const regForm = reactive({ merchantName: '', email: '', code: '', password: '' });
const resetForm = reactive({ email: '', code: '', newPassword: '' });
const biometric = reactive({ supported: false, saved: false, meta: null });
const bindBiometricOnLogin = ref(true);

const biometricLabel = computed(() => biometric.meta?.username || biometric.meta?.account || '');

watch(
  () => store.lastAccount,
  (val) => {
    if (val && !loginForm.account) {
      loginForm.account = val;
    }
  }
);

onMounted(async () => {
  if (store.lastAccount && !loginForm.account) {
    loginForm.account = store.lastAccount;
  }
  if (store.isNative) {
    const status = await checkBiometricStatus();
    biometric.supported = status.supported;
    biometric.saved = status.saved;
    biometric.meta = status.meta;
    bindBiometricOnLogin.value = !status.saved;
    if (!loginForm.account && status.meta?.account) {
      loginForm.account = status.meta.account;
    }
  }
});

const apkUrl = computed(() => {
  const b = String(store.apiBase || '').replace(/\/+$/, '');
  return `${b}${store.appInfo?.url || '/downloads/DongxiuStore.apk'}`;
});

function switchMode(mode) {
  authMode.value = mode;
  devCodeTip.value = '';
}

function openAuth(mode) {
  switchMode(mode);
  document.getElementById('auth-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function onSendCode(purpose) {
  const targetEmail = (purpose === 'register' ? regForm.email : resetForm.email).trim().toLowerCase();
  if (!EMAIL_RE.test(targetEmail)) {
    return showToast('请输入正确的邮箱地址', 'error');
  }
  sendingCode.value = true;
  devCodeTip.value = '';
  try {
    const res = await api.sendCode(store.apiBase, { email: targetEmail, purpose });
    if (res.data?.devMode && res.data?.devCode) {
      devCodeTip.value = `暂未配置邮件授权码 · 本次临时验证码：${res.data.devCode}（5分钟内有效）`;
      if (purpose === 'register') regForm.code = res.data.devCode;
      else resetForm.code = res.data.devCode;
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
  } finally {
    sendingCode.value = false;
  }
}

async function onLogin() {
  dismissKeyboard();
  submitting.value = true;
  try {
    const account = loginForm.account.trim();
    const password = loginForm.password;
    await loginWithAccount({ account, password });
    if (store.isNative && biometric.supported && bindBiometricOnLogin.value) {
      try {
        await bindBiometricLogin({
          account,
          password,
          user: store.user,
          currentStoreId: store.currentStoreId,
        });
        biometric.saved = true;
        showToast('已绑定指纹快捷登录', 'success');
      } catch {
        // 用户取消指纹绑定不影响已成功登录
      }
    }
  } catch (err) {
    showToast(err.message || '登录失败', 'error');
  } finally {
    submitting.value = false;
  }
}

async function onBiometricLogin() {
  submitting.value = true;
  try {
    await loginWithBiometric();
  } catch (err) {
    const msg = err?.message || '指纹验证未通过';
    if (!/cancel|取消/i.test(msg)) {
      showToast(msg, 'error');
    }
  } finally {
    submitting.value = false;
  }
}

async function onRegister() {
  submitting.value = true;
  try {
    await registerWithEmail({
      merchantName: regForm.merchantName.trim(),
      email: regForm.email.trim().toLowerCase(),
      code: regForm.code.trim(),
      password: regForm.password,
    });
  } catch (err) {
    showToast(err.message || '注册失败', 'error');
  } finally {
    submitting.value = false;
  }
}

async function onResetPassword() {
  submitting.value = true;
  try {
    const email = resetForm.email.trim().toLowerCase();
    await api.resetPassword(store.apiBase, {
      email,
      code: resetForm.code.trim(),
      newPassword: resetForm.newPassword,
    });
    showToast('密码已重置，请使用新密码登录', 'success');
    loginForm.account = email;
    loginForm.password = '';
    resetForm.code = '';
    resetForm.newPassword = '';
    switchMode('login');
  } catch (err) {
    showToast(err.message || '重置失败', 'error');
  } finally {
    submitting.value = false;
  }
}

onBeforeUnmount(() => {
  clearInterval(timer);
  while (blurTimers.length) clearTimeout(blurTimers.pop());
});
</script>
