<template>
  <div v-if="open" class="modal-backdrop" @click.self="close">
    <div class="modal-card scanner-modal">
      <div class="modal-header">
        <h3>{{ title || '摄像头扫码' }}</h3>
        <button class="icon-btn" @click="close">✕</button>
      </div>
      <div class="scanner-body">
        <div :id="readerId" class="scanner-box"></div>
        <p v-if="errorMsg" class="scanner-error">{{ errorMsg }}</p>
        <p v-else class="scanner-tip">
          {{ continuous ? '连续扫码中：对准条码自动加入，扫完点关闭' : '将商品条形码或二维码置于框内自动识别' }}
        </p>
        <div v-if="lastCode" class="scanner-last">最近识别：<strong>{{ lastCode }}</strong></div>
        <div class="scanner-manual">
          <input
            v-model="manualCode"
            type="text"
            class="input"
            placeholder="或直接用扫码枪/手动输入条码后回车"
            @keyup.enter="submitManual"
          />
          <button class="btn btn-primary" @click="submitManual">确定</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onBeforeUnmount, nextTick } from 'vue';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';

const props = defineProps({
  open: Boolean,
  title: String,
  continuous: { type: Boolean, default: false },
});

const emit = defineEmits(['close', 'scanned']);
const readerId = `qr-reader-${Math.random().toString(36).slice(2, 8)}`;
const errorMsg = ref('');
const manualCode = ref('');
const lastCode = ref('');

let scanner = null;
let lastScanAt = 0;
let lastScanValue = '';

async function startScanner() {
  errorMsg.value = '';
  lastCode.value = '';
  await nextTick();
  try {
    scanner = new Html5Qrcode(readerId, {
      formatsToSupport: [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.QR_CODE,
      ],
      verbose: false,
    });
    await scanner.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: { width: 260, height: 150 } },
      (decodedText) => {
        const now = Date.now();
        if (decodedText === lastScanValue && now - lastScanAt < 1800) return;
        lastScanValue = decodedText;
        lastScanAt = now;
        lastCode.value = decodedText;
        emit('scanned', decodedText.trim());
        if (!props.continuous) {
          close();
        }
      },
      () => {}
    );
  } catch (err) {
    errorMsg.value = '无法启动摄像头（请确认已授予相机权限或使用 HTTPS 访问），可直接用下方输入框/扫码枪录入。';
  }
}

async function stopScanner() {
  if (!scanner) return;
  try {
    if (scanner.isScanning) await scanner.stop();
    await scanner.clear();
  } catch {}
  scanner = null;
}

function submitManual() {
  const c = manualCode.value.trim();
  if (!c) return;
  lastCode.value = c;
  manualCode.value = '';
  emit('scanned', c);
  if (!props.continuous) close();
}

async function close() {
  await stopScanner();
  emit('close');
}

watch(
  () => props.open,
  async (val) => {
    if (val) {
      await startScanner();
    } else {
      await stopScanner();
    }
  }
);

onBeforeUnmount(() => {
  stopScanner();
});
</script>
