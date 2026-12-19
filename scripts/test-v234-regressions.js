/**
 * 东秀商品管理系统 全历史 Bug 回归自动化测试套件（覆盖 v2.3.0 ~ v2.3.4 全部遇到过的问题）
 *
 * 覆盖清单（14 项）：
 *  1. [v2.3.0] Java 编译残留引用回归（OnnxVisionEngine / LocalVisionPlugin 无旧版 COCO/ML Kit 死引用）
 *  2. [v2.3.0] 旧版整图 VLM 冗余函数清理回归（无 renderAnnotatedImage / analyzeBatchWithLocalVlm / refineBatchWithLocalVlm）
 *  3. [v2.3.0 + v2.3.2] PP-ShiTuV2 向量库单例连接 & 内存缓存回归（visualIndex.js）
 *  4. [v2.3.1] Qwen3.5 enable_thinking 作用域限定回归（仅 qwen3.5 生效，不误伤 Qwen3-VL）
 *  5. [v2.3.1] nativeLoadModel 详细错误透传 + use_mmap 自动回退 + 可用内存诊断回归
 *  6. [v2.3.2] Vue @click PointerEvent 误传 explicitModelId 回归（真机录屏根因）
 *  7. [v2.3.2] 全局禁止 store.activeStoreId 拼写错误回归（应为 store.currentStoreId）
 *  8. [v2.3.2] URL.createObjectURL 内存泄漏回归（setPreviewObjectUrl / revokeObjectURL）
 *  9. [v2.3.2] aiAnalyzing 与 vlmBusy 状态解耦 + 实时进度条 + 持久错误横幅回归
 * 10. [v2.3.2] 批量裁图原图单次解码缓存（loadImageCached）& VLM 输入 512px 缩放优化回归
 * 11. [v2.3.3 + v2.3.4] 调试录制器防递归上报、5 秒高频报错折叠去重与 finalMeta.storeId 补齐
 * 12. [v2.3.4] CapgoUpdater 统计上报彻底关闭回归（防止每秒报错刷屏 113 次）
 * 13. [v2.3.4] 离线 VLM 模型目录完整性诊断（inspectModelDir / incompleteReason / 10MB 下限 / 清理残留入口）
 * 14. [v2.3.4] 离线 VLM 防 OCR 错字提示词、JSON 容错抢救实测、裁剪预览放大、SKU-110K 阈值与版本号同步
 */

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'build') continue;
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function loadParseVlmJsonWithRescue() {
  const src = readText('web/src/utils/localVision.js');
  const start = src.indexOf('export function parseVlmJsonWithRescue(');
  assert(start >= 0, '未找到 parseVlmJsonWithRescue 导出函数');
  const end = src.indexOf('\nconst VLM_DISTRACTOR_RE', start);
  assert(end > start, '无法定位 parseVlmJsonWithRescue 结束位置');
  const fnSrc = src.slice(start, end).replace(/^export\s+/, '');
  return new Function(`${fnSrc}; return parseVlmJsonWithRescue;`)();
}

const tests = [
  {
    name: '1. [v2.3.0] Java 编译残留引用回归（无旧版 COCO / ML Kit ObjectDetection & ImageLabeling）',
    fn() {
      const pluginSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVisionPlugin.java');
      const onnxSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/OnnxVisionEngine.java');
      for (const forbidden of ['mlkit.vision.objects', 'mlkit.vision.label', 'objectDetector', 'imageLabeler']) {
        assert(!pluginSrc.includes(forbidden), `LocalVisionPlugin.java 不应残留旧引用: ${forbidden}`);
      }
      for (const forbidden of ['yolo11n_640.onnx', 'cocoSession']) {
        assert(!onnxSrc.includes(forbidden), `OnnxVisionEngine.java 不应残留旧引用: ${forbidden}`);
      }
      assert(onnxSrc.includes('yoloe-26s-pf-det.onnx'), '缺少 YOLOE-26s-pf 检测模型引用');
      assert(onnxSrc.includes('yoloe_pf_excluded_ids.txt'), '缺少 YOLOE 非商品背景类黑名单引用');
      assert(onnxSrc.includes('pp_shituv2_rec.onnx'), '缺少 PP-ShiTuV2 视觉特征模型引用');
    },
  },
  {
    name: '2. [v2.3.0] 旧版整图 VLM 冗余函数已彻底移除',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      for (const removed of ['function renderAnnotatedImage', 'function analyzeBatchWithLocalVlm', 'function refineBatchWithLocalVlm(']) {
        assert(!lvSrc.includes(removed), `localVision.js 不应残留已废弃函数: ${removed}`);
      }
      assert(lvSrc.includes('export async function identifySingleItemWithLocalVlm'), '缺少单品精修函数');
      assert(lvSrc.includes('export async function refineBatchPerItemWithLocalVlm'), '缺少逐件批量精修函数');
    },
  },
  {
    name: '3. [v2.3.0 + v2.3.2] PP-ShiTuV2 向量库单例 IDB 连接与内存缓存回归',
    fn() {
      const viSrc = readText('web/src/utils/visualIndex.js');
      assert(viSrc.includes('storeRecordsCache'), 'visualIndex.js 缺少 storeRecordsCache 内存缓存');
      assert(viSrc.includes('dbPromise') || viSrc.includes('cachedDb'), 'visualIndex.js 缺少单例 IndexedDB 连接复用');
    },
  },
  {
    name: '4. [v2.3.1] Qwen3.5 enable_thinking 作用域限定回归（不误伤 Qwen3-VL 2B/4B/8B）',
    fn() {
      const javaSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVlmEngine.java');
      const cppSrc = readText('web/android/app/src/main/cpp/mnn_vlm_jni.cpp');
      assert(javaSrc.includes('qwen3.5'), 'LocalVlmEngine.java 必须按 qwen3.5 判断 disableThinking');
      assert(cppSrc.includes('if (disableThinking)'), 'mnn_vlm_jni.cpp 中 enable_thinking 必须受 if (disableThinking) 保护');
    },
  },
  {
    name: '5. [v2.3.1] nativeLoadModel 详细错误透传 + use_mmap 自动回退 + 内存诊断回归',
    fn() {
      const cppSrc = readText('web/android/app/src/main/cpp/mnn_vlm_jni.cpp');
      const javaSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVlmEngine.java');
      assert(cppSrc.includes('use_mmap'), 'mnn_vlm_jni.cpp 缺少 use_mmap 回退逻辑');
      assert(cppSrc.includes('ERR:'), 'mnn_vlm_jni.cpp 必须返回 ERR: 详细错误字符串');
      assert(javaSrc.includes('private native String nativeLoadModel'), 'nativeLoadModel 返回类型必须为 String 而非 boolean');
      assert(javaSrc.includes('ActivityManager.MemoryInfo'), 'LocalVlmEngine.java 缺少可用内存诊断');
    },
  },
  {
    name: '6. [v2.3.2] Vue @click PointerEvent 误传 explicitModelId 回归（真机录屏根因）',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('@click="runLocalVlmWholeImageAnalysis()"'), '模板必须显式无参调用 runLocalVlmWholeImageAnalysis()');
      assert(!vueSrc.includes('@click="runLocalVlmWholeImageAnalysis"'), '禁止不带括号绑定，否则会传入 PointerEvent');
      assert(vueSrc.includes("typeof explicitModelId === 'string'"), '函数内必须校验 explicitModelId 为字符串');
    },
  },
  {
    name: '7. [v2.3.2] 全前端源码禁止出现 store.activeStoreId 拼写错误',
    fn() {
      const files = walkFiles(path.join(ROOT, 'web', 'src'), ['.js', '.vue']);
      for (const f of files) {
        const content = fs.readFileSync(f, 'utf8');
        assert(!content.includes('store.activeStoreId'), `${path.relative(ROOT, f)} 出现错误拼写 store.activeStoreId`);
      }
    },
  },
  {
    name: '8. [v2.3.2] URL.createObjectURL 内存泄漏防护回归',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('function setPreviewObjectUrl'), '缺少 setPreviewObjectUrl 管理函数');
      assert(vueSrc.includes('URL.revokeObjectURL'), '缺少 URL.revokeObjectURL 释放逻辑');
    },
  },
  {
    name: '9. [v2.3.2] aiAnalyzing 与 vlmBusy 状态解耦 + 实时进度条 + 持久错误横幅回归',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('const vlmBusy = ref(false)'), '缺少独立 vlmBusy 状态');
      assert(vueSrc.includes('vlmProgressText'), '缺少 vlmProgressText 实时进度提示');
      assert(vueSrc.includes('vlmNotice'), '缺少 vlmNotice 持久错误提示栏');
    },
  },
  {
    name: '10. [v2.3.2] 批量裁图单次解码缓存 & VLM 输入 512px 缩放优化回归',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const javaSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVlmEngine.java');
      assert(lvSrc.includes('function loadImageCached('), 'localVision.js 缺少 loadImageCached 原图单次解码缓存');
      assert(javaSrc.includes('512'), 'LocalVlmEngine.java 应将 VLM 输入图缩放至 512 匹配 ViT');
    },
  },
  {
    name: '11. [v2.3.3 + v2.3.4] 调试录制器防递归上报、5 秒高频报错折叠去重与 storeId 补齐',
    fn() {
      const src = readText('web/src/utils/debugRecorder.js');
      assert(src.includes('/api/debug/session'), 'debugRecorder.js 必须跳过自身上传接口防止递归死循环');
      assert(src.includes('repeatCount'), 'debugRecorder.js 缺少 repeatCount 去重折叠逻辑');
      assert(src.includes('now - prevTs <= 5000'), 'debugRecorder.js 缺少 5 秒去重窗口');
      assert(src.includes('mergedFinalMeta'), 'debugRecorder.js 未补齐 finalMeta.storeId');
      assert(src.includes('delete copy.lastTsMs'), 'debugRecorder.js 上传前未清理内部字段 lastTsMs');
    },
  },
  {
    name: '12. [v2.3.4] CapgoUpdater 统计上报已彻底关闭（防止每秒报错刷屏 113 次）',
    fn() {
      const cfg1 = JSON.parse(readText('web/capacitor.config.json'));
      const cfg2 = JSON.parse(readText('web/android/app/src/main/assets/capacitor.config.json'));
      for (const [label, cfg] of [['web/capacitor.config.json', cfg1], ['android assets/capacitor.config.json', cfg2]]) {
        assert.strictEqual(cfg.plugins?.CapacitorUpdater?.autoUpdate, false, `${label}: autoUpdate 必须为 false`);
        assert.strictEqual(cfg.plugins?.CapacitorUpdater?.statsUrl, '', `${label}: statsUrl 必须为空字符串以关闭统计上报`);
      }
    },
  },
  {
    name: '13. [v2.3.4] 离线 VLM 模型完整性诊断与 8.69GB 残留文件清理入口',
    fn() {
      const javaSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVlmEngine.java');
      assert(javaSrc.includes('private String inspectModelDir(File dir)'), '缺少 inspectModelDir 诊断方法');
      assert(javaSrc.includes('item.put("incompleteReason", incompleteReason)'), 'getStatus 未输出 incompleteReason');
      assert(javaSrc.includes('item.put("hasPartialFiles"'), 'getStatus 未输出 hasPartialFiles');
      assert(javaSrc.includes('w2.length() < 10_000_000L'), 'visual.mnn.weight 下限应放宽至 10MB');

      const vueSrc = readText('web/src/views/BackupView.vue');
      assert(vueSrc.includes('m.incompleteReason'), 'BackupView.vue 未展示模型不完整原因');
      assert(vueSrc.includes('清理残留'), 'BackupView.vue 缺少一键清理残余模型按钮');
    },
  },
  {
    name: '14. [v2.3.4] VLM 防 OCR 错字提示词、JSON 容错抢救、裁剪预览放大、SKU-110K 阈值与版本同步',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      assert(lvSrc.includes('严禁盲抄不通顺的 OCR 错字'), '单品提示词缺少防 OCR 错字误导指令');
      assert(lvSrc.includes('maxTokens: 110'), '单品 maxTokens 应控制在 110');

      const parseVlm = loadParseVlmJsonWithRescue();
      assert.strictEqual(parseVlm('```json {"ok": true, "name": "维他奶", "cat": "饮料", "spec": ""} ```').name, '维他奶');
      assert.strictEqual(parseVlm('```json {"ok":true,"name":"益达口香糖","cat":"零食","spec":""} ```').name, '益达口香糖');
      assert.strictEqual(parseVlm('{"ok":true,"name":"恩济堂枇杷秋梨膏","cat":"饮料","spec":""}').name, '恩济堂枇杷秋梨膏');
      assert.strictEqual(parseVlm('<think>分析中...</think>{"ok":true,"name":"康师傅冰红茶","cat":"饮料","spec":"500ml"}').spec, '500ml');
      assert.strictEqual(parseVlm('<think>未闭合思考被截断...'), null);
      assert.strictEqual(parseVlm('{"ok":true,"name":"农夫山泉矿泉水","cat":"饮').name, '农夫山泉矿泉水');
      assert.strictEqual(parseVlm('{"ok":false}').ok, false);

      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('cropPreviewZoomed') && vueSrc.includes('crop-zoom-mask'), '裁剪弹窗缺少 1:1 封面点击放大功能');

      const pluginSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVisionPlugin.java');
      const m = pluginSrc.match(/getFloat\("confThreshold",\s*([0-9.]+)f\)/);
      assert(m && parseFloat(m[1]) <= 0.22, 'SKU-110K confThreshold 应 <= 0.22 防漏检');

      assert(readText('web/android/app/build.gradle').includes('versionName "2.3.14"'), 'Gradle 版本号应为 2.3.14');
      assert(readText('scripts/pack-ota.js').includes("'2.3.14'"), 'OTA 脚本版本号应为 2.3.14');
    },
  },
  {
    name: '15. [v2.3.5] 前端 SKU-110K 阈值不再硬编码 0.25 覆盖原生（应 <= 0.20）',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      const m = vueSrc.match(/confThreshold:\s*([0-9.]+)/);
      assert(m, '未找到前端 confThreshold 配置');
      assert(parseFloat(m[1]) <= 0.20, `前端 confThreshold=${m[1]} 偏高，覆盖了原生 0.20 阈值`);
    },
  },
  {
    name: '16. [v2.3.5] 幽灵后台 VLM 任务串台与状态锁死防护（activeRunId + shouldAbort + resetState 清空 vlmBusy）',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('let activeRunId = 0'), '缺少 activeRunId 任务代际隔离');
      assert(vueSrc.includes('if (runId !== activeRunId) return;'), '异步回调后缺少 runId 过期丢弃检查');
      assert(vueSrc.includes('() => runId !== activeRunId'), '调用 refineBatchPerItemWithLocalVlm 未传入 shouldAbort 回调');
      const resetIdx = vueSrc.indexOf('function resetState()');
      const resetBody = vueSrc.slice(resetIdx, resetIdx + 600);
      assert(resetBody.includes('vlmBusy.value = false'), 'resetState 必须重置 vlmBusy，否则切在线 AI 会被锁死');
      assert(resetBody.includes('activeRunId += 1'), 'resetState 必须递增 activeRunId 中止旧任务');

      const lvSrc = readText('web/src/utils/localVision.js');
      assert(lvSrc.includes('shouldAbort = null') && lvSrc.includes('if (isAborted())'), 'refineBatchPerItemWithLocalVlm 缺少 shouldAbort 中断逻辑');
    },
  },
  {
    name: '17. [v2.3.5] pickPhoto 防连点重入锁（防止连点相册并发 3 次重复识图）',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('const pickingPhoto = ref(false)'), '缺少 pickingPhoto 防重入锁');
      assert(vueSrc.includes('if (pickingPhoto.value) return;'), 'pickPhoto 入口缺少防重入拦截');
      assert(vueSrc.includes(':disabled="pickingPhoto || recognizing"'), '拍照/相册/重拍/换图按钮缺少禁用防连点');
    },
  },
  {
    name: '18. [v2.3.5] 用户取消相机/相册（User cancelled photos app）不计入 errorCount',
    fn() {
      const drSrc = readText('web/src/utils/debugRecorder.js');
      assert(drSrc.includes('user cancelled photos app'), 'debugRecorder.js 应识别 User cancelled photos app');
      assert(drSrc.includes("'ui.cancel'"), '用户取消选图应记录为 info 级别 ui.cancel 而非 error');
    },
  },
  {
    name: '19. [v2.3.6] SAHI 2x2 重叠切片 + 整图多尺度 SKU-110K 防漏检回归',
    fn() {
      const onnxSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/OnnxVisionEngine.java');
      const pluginSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVisionPlugin.java');
      assert(onnxSrc.includes('detectProductsMultiScale'), 'OnnxVisionEngine.java 缺少 SAHI 多尺度切片检测方法');
      assert(onnxSrc.includes('origW * 0.60f'), 'SAHI 2x2 重叠切片比例（60% 宽/高，20% 重叠）缺失');
      assert(pluginSrc.includes('onnxEngine.detectProductsMultiScale'), 'LocalVisionPlugin.java 未调用 detectProductsMultiScale');
      assert(pluginSrc.includes('"yoloe26s-pf-sahi"'), 'detectorMode 应标记为 yoloe26s-pf-sahi 便于云端对比');
    },
  },
  {
    name: '20. [v2.3.6] 调试模式支持单槽轻量缩略图（debugThumbnail <= 240KB）与在线 AI 明细埋点',
    fn() {
      const srvSrc = readText('server.js');
      const drSrc = readText('web/src/utils/debugRecorder.js');
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(srvSrc.includes('body.debugThumbnail.length <= 240 * 1024'), 'server.js 缺少 debugThumbnail 体积上限保护');
      assert(drSrc.includes('export function attachDebugThumbnail'), 'debugRecorder.js 缺少 attachDebugThumbnail');
      assert(vueSrc.includes('attachDebugThumbnail(photoPreview.value)'), 'BatchRecognizeModal.vue 未在拍照/选图后附带调试缩略图');
      assert(vueSrc.includes("recordDebugEvent('vision.online'"), 'BatchRecognizeModal.vue 缺少在线 AI 识别明细埋点');
    },
  },
  {
    name: '21. [v2.3.7] SAHI 微小杂物过滤（杜绝误框键盘按键 0.1% 面积碎片）',
    fn() {
      const onnxSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/OnnxVisionEngine.java');
      assert(onnxSrc.includes('origW * 0.045f'), 'SAHI 切片最小单边过滤应提升至 4.5%');
      assert(onnxSrc.includes('< 0.0035f'), '缺少整图面积 < 0.35% 的微小按键/碎片过滤');
      assert(onnxSrc.includes('Math.max(0.32f, confThresh + 0.12f)'), 'SAHI 切片置信度阈值应 >= 0.32 防低分误报');
      assert(onnxSrc.includes('hasNormalProduct'), 'nmsAndSortBoxes 应保留正常商品并剔除微小碎片');
    },
  },
  {
    name: '22. [v2.3.7] 离线 VLM 支持整图高清分辨率（maxSide 可配）与 bbox_2d 归一化解析单元测试',
    fn() {
      const vlmSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVlmEngine.java');
      const pluginSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVisionPlugin.java');
      assert(vlmSrc.includes('int maxSideHint'), 'LocalVlmEngine.analyzeImage 应支持自定义 maxSideHint');
      assert(pluginSrc.includes('call.getInt("maxSide", 512)'), 'LocalVisionPlugin.analyzeImageWithVlm 应接收 maxSide 参数');

      // 直接加载 normalizeVlmBbox 做单元测试
      const lvSrc = readText('web/src/utils/localVision.js');
      const startIdx = lvSrc.indexOf('export function normalizeVlmBbox');
      const endIdx = lvSrc.indexOf('const VLM_LAZY_CATEGORY_RE', startIdx);
      assert(startIdx > 0 && endIdx > startIdx, '未找到 normalizeVlmBbox 导出函数');
      const fnCode = lvSrc.slice(startIdx, endIdx).replace('export function normalizeVlmBbox', 'function normalizeVlmBbox');
      const normalizeVlmBbox = new Function(`${fnCode}; return normalizeVlmBbox;`)();

      // Qwen 0~1000 bbox_2d 格式
      const b1 = normalizeVlmBbox([0, 0, 440, 645]);
      assert(b1 && Math.abs(b1.w - 0.44) < 1e-6 && Math.abs(b1.h - 0.645) < 1e-6, '0~1000 bbox_2d 转换错误');
      // 0~1 归一化格式
      const b2 = normalizeVlmBbox([0.552, 0.338, 0.67, 0.578]);
      assert(b2 && Math.abs(b2.x - 0.552) < 1e-6 && Math.abs(b2.w - 0.118) < 1e-6, '0~1 bbox_2d 转换错误');
      // {x,y,w,h} 对象格式
      const b3 = normalizeVlmBbox({ x: 0.432, y: 0.047, w: 0.13, h: 0.528 });
      assert(b3 && Math.abs(b3.y - 0.047) < 1e-6 && Math.abs(b3.h - 0.528) < 1e-6, '对象 box 转换错误');
      // 过小退化框（如键盘按键 0.015x0.015）必须丢弃
      assert.strictEqual(normalizeVlmBbox([540, 640, 555, 655]), null, '过小退化框应被丢弃');
      // 非法输入安全返回 null
      assert.strictEqual(normalizeVlmBbox(null), null);
      assert.strictEqual(normalizeVlmBbox(['bad', 0, 100, 100]), null);
    },
  },
  {
    name: '23. [v2.3.7] 离线大模型模式优先走「整图一步定位+识名」（摆脱 SKU-110K 漏检瓶颈）且防二次重入',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(lvSrc.includes('export async function analyzeWholeImageWithLocalVlm'), 'localVision.js 缺少 analyzeWholeImageWithLocalVlm');
      assert(lvSrc.includes("recordDebugEvent('vision.vlm.whole'"), '离线整图定位缺少 vision.vlm.whole 云端明细埋点');
      assert(vueSrc.includes('analyzeWholeImageWithLocalVlm'), 'BatchRecognizeModal.vue 未接入离线整图一步定位');
      assert(vueSrc.includes('let triedWholeVlm = false'), 'processImageBlob 缺少 triedWholeVlm 防回退重复调用保护');
      assert(vueSrc.includes("detectorMode.value === 'sku110k-sahi'"), 'detectorModeLabel 缺少 sku110k-sahi 标签展示');
    },
  },
  {
    name: '24. [v2.3.7] 在线 AI 与离线整图定位统一补提 PP-ShiTuV2 512 维视觉指纹与重复检索',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      const applyIdx = vueSrc.indexOf('async function applyVisionItems');
      const applyBody = vueSrc.slice(applyIdx, applyIdx + 4800);
      assert(applyBody.includes('extractProductEmbedding(cropBase64)'), 'applyVisionItems 应在安卓端为每件商品补提 PP-ShiTuV2 512 维指纹');
      assert(applyBody.includes('await searchSimilarProduct(store.currentStoreId'), 'applyVisionItems 应使用 await searchSimilarProduct(storeId, embedding) 检索已入库商品');
      assert(applyBody.includes('embedding,') && applyBody.includes('visualMatch,'), 'applyVisionItems 映射结果应包含 embedding 与 visualMatch');
    },
  },
  {
    name: '25. [v2.3.8] fuseVlmItemWithOcr 真实 4 件商品单元测试（反规格幻觉 + 品牌纠偏 + 消除偷懒分类「其他」）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const noiseStart = lvSrc.indexOf('const NOISE_PATTERNS =');
      const catEnd = lvSrc.indexOf('const VISUAL_LABEL_ZH =');
      const fuseStart = lvSrc.indexOf('const VLM_LAZY_CATEGORY_RE =');
      const fuseEnd = lvSrc.indexOf('/**\n * 从整图定位结果中筛选', fuseStart);
      assert(noiseStart > 0 && catEnd > noiseStart && fuseStart > 0 && fuseEnd > fuseStart, '未找到 fuseVlmItemWithOcr 源码片段');
      const code =
        lvSrc.slice(noiseStart, catEnd) +
        '\n' +
        lvSrc.slice(fuseStart, fuseEnd).replace('export function fuseVlmItemWithOcr', 'function fuseVlmItemWithOcr') +
        '\nreturn fuseVlmItemWithOcr;';
      const fuseVlmItemWithOcr = new Function(code)();

      // 1. 益达：VLM 乱编 10g -> OCR 真实「净含量56克」覆盖；且补全「无糖口香糖」
      const r1 = fuseVlmItemWithOcr(
        { name: '益达 口香糖', category: '零食', attrs: [{ key: '规格', value: '薄荷味 10g' }] },
        '新升级\n益\n约40粒\n无糖口香糖含木糖醇\n净含量56克',
        [{ text: '无糖口香糖含木糖醇', confidence: 0.96 }, { text: '净含量56克', confidence: 0.95 }],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(r1.name, '益达无糖口香糖', '应从 OCR 补全无糖修饰词');
      assert.strictEqual(r1.attrs[0]?.value, '56克', '应以 OCR 真实净含量 56克 覆盖 VLM 幻觉 10g');

      // 2. 凤凰单丛茶：VLM 看糊「木东方」+ 偷懒分类「其他」-> OCR「嘉木东来」纠偏 + 分类改为「茶饮」
      const r2 = fuseVlmItemWithOcr(
        { name: '木东方 凤凰单丛茶', category: '其他', attrs: [{ key: '规格', value: '净含量:100克' }] },
        '嘉木东来\n凤凰单丛茶\n乌龙茶',
        [{ text: '嘉木东来', confidence: 0.92 }, { text: '凤凰单丛茶', confidence: 0.95 }],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(r2.name, '嘉木东来 凤凰单丛茶', 'OCR 高置信度重叠品牌应纠偏「木东方」为「嘉木东来」');
      assert.strictEqual(r2.category, '茶饮', '应消除偷懒分类「其他」，归入「茶饮」');
      assert.strictEqual(r2.attrs.length, 0, 'OCR 有字但未见 100克 时应剔除 VLM 猜测规格');

      // 3. 枇杷秋梨膏：消除偷懒分类「其他」并剔除未在 OCR 出现的 100ml 幻觉规格
      const r3 = fuseVlmItemWithOcr(
        { name: '恩济堂 枇杷秋梨膏', category: '其他', attrs: [{ key: '规格', value: '100ml' }] },
        '恩济堂\n枇杷秋梨膏',
        [{ text: '恩济堂', confidence: 0.94 }, { text: '枇杷秋梨膏', confidence: 0.96 }],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(r3.category, '冲调饮品', '秋梨膏应归入「冲调饮品」而非「其他」');
      assert.strictEqual(r3.attrs.length, 0, 'OCR 未见 100ml 时应清空猜测规格');

      // 4. luckin coffee 英文品牌规范化为中文「瑞幸咖啡浓缩咖啡液」
      const r4 = fuseVlmItemWithOcr(
        { name: 'luckin coffee 浓缩液', category: '饮料', attrs: [] },
        'luckin coffee\n浓缩咖啡液',
        [{ text: '浓缩咖啡液', confidence: 0.93 }],
        ['饮料', '零食']
      );
      assert.strictEqual(r4.name, '瑞幸咖啡浓缩咖啡液', 'luckin coffee 应规范化为瑞幸咖啡浓缩咖啡液');
    },
  },
  {
    name: '26. [v2.3.12] 离线整图分辨率采用 Qwen3-VL/3.5 官方 32 倍数（576/512px）与 384px 单品特写，按空间 IoU 去重不误删异位商品',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      assert(lvSrc.includes("modelId === 'qwen3.5-9b' ? 576 : 512"), '9B 整图分辨率应为 576px（32 的整数倍）');
      assert(lvSrc.includes('maxTokens: 380'), '整图 maxTokens 应精简为 380 防重复生成');
      assert(lvSrc.includes('computeBoxIoU(box, kept.box) > 0.45'), '整图去重必须按空间 IoU > 0.45，不得按品名误删非重叠真实商品');
    },
  },
  {
    name: '27. [v2.3.8] applyVisionItems 接入原图高分辨率 PP-OCRv5 + PP-ShiTuV2 融合校对与云端埋点',
    fn() {
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('analyzeCropWithLocalOcrAndEmbedding'), 'BatchRecognizeModal.vue 应调用 analyzeCropWithLocalOcrAndEmbedding');
      assert(vueSrc.includes('fuseVlmItemWithOcr('), 'BatchRecognizeModal.vue 应调用 fuseVlmItemWithOcr 进行 OCR 融合校对');
      assert(vueSrc.includes("recordDebugEvent('vision.ocr.fuse'"), '应上报 vision.ocr.fuse 埋点以便对比校对前后变化');
    },
  },
  {
    name: '28. [v2.3.9] 高清 OCR 救援 VLM 幻觉短名（「茶里」->「凤凰单丛茶 高山鸭屎香」）与瑞幸浓缩咖啡液补全单元测试',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const noiseStart = lvSrc.indexOf('const NOISE_PATTERNS =');
      const catEnd = lvSrc.indexOf('const VISUAL_LABEL_ZH =');
      const fuseStart = lvSrc.indexOf('const VLM_LAZY_CATEGORY_RE =');
      const fuseEnd = lvSrc.indexOf('/**\n * 从整图定位结果中筛选', fuseStart);
      const code =
        lvSrc.slice(noiseStart, catEnd) +
        '\n' +
        lvSrc.slice(fuseStart, fuseEnd).replace('export function fuseVlmItemWithOcr', 'function fuseVlmItemWithOcr') +
        '\nreturn fuseVlmItemWithOcr;';
      const fuseVlmItemWithOcr = new Function(code)();

      // 真实日志 Event [9] 样本 1：VLM 误吐「茶里」+ 分类「冲调饮品」，OCR 读出「凤凰单从茶」「高山鸭屎香」「净含量：100克」
      const rTea = fuseVlmItemWithOcr(
        { name: '茶里', category: '冲调饮品', attrs: [] },
        '木东 EU DONC 0t 花香浓郁·醇爽回甘 凤凰单从茶 GAOSHAN YA SHIXIANG 高山鸭屎香 TEA 净含量：100克',
        [
          { text: '花香浓郁·醇爽回甘', confidence: 0.92 },
          { text: '凤凰单从茶', confidence: 0.96 },
          { text: '高山鸭屎香', confidence: 0.95 },
          { text: '净含量：100克', confidence: 0.97 },
        ],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(rTea.name, '凤凰单丛茶 高山鸭屎香', '应自动纠偏单从茶->单丛茶并用高清 OCR 救援「茶里」');
      assert.strictEqual(rTea.category, '茶饮', '救援后分类应同步修正为「茶饮」');
      assert.strictEqual(rTea.attrs[0]?.value, '100克', '应提取 OCR 真实净含量 100克');

      // 真实日志 Event [9] 样本 2：VLM 仅输出「luckin coffee」，OCR 读出「啡液 浓缩」
      const rCoffee = fuseVlmItemWithOcr(
        { name: 'luckin coffee', category: '冲调饮品', attrs: [] },
        'luckincoffee CONCENTRATE LIOUID COFFEE 啡液 浓缩 0糖0脂 生廊风味',
        [{ text: '啡液', confidence: 0.91 }, { text: '浓缩', confidence: 0.93 }],
        ['饮料', '零食']
      );
      assert.strictEqual(rCoffee.name, '瑞幸咖啡浓缩咖啡液', '应结合 OCR 浓缩+啡液补全为瑞幸咖啡浓缩咖啡液');
    },
  },
  {
    name: '29. [v2.3.10] 跨模态 OCR 纠偏（无空格错品牌「马谛诗枇杷秋梨膏」->「恩济堂 枇杷秋梨膏」与「蒙牛酸酸乳」+「无糖口香馆含不格器」->「无糖口香糖」）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const noiseStart = lvSrc.indexOf('const NOISE_PATTERNS =');
      const catEnd = lvSrc.indexOf('const VISUAL_LABEL_ZH =');
      const fuseStart = lvSrc.indexOf('const VLM_LAZY_CATEGORY_RE =');
      const fuseEnd = lvSrc.indexOf('/**\n * 从整图定位结果中筛选', fuseStart);
      const code =
        lvSrc.slice(noiseStart, catEnd) +
        '\n' +
        lvSrc.slice(fuseStart, fuseEnd).replace('export function fuseVlmItemWithOcr', 'function fuseVlmItemWithOcr') +
        '\nreturn fuseVlmItemWithOcr;';
      const fuseVlmItemWithOcr = new Function(code)();

      // 真实云端日志 Event [10] #2：VLM 无空格错品牌「马谛诗枇杷秋梨膏」，OCR 读出「恩济堂」「枇杷」「秋梨膏」
      const r2 = fuseVlmItemWithOcr(
        { name: '马谛诗枇杷秋梨膏', category: '冲调饮品', attrs: [] },
        'po 示 10发4 试与线 恩济堂 中国·北来 枇杷 秋梨膏 PIPA PIPAQIULIGAO',
        [
          { text: '恩济堂', confidence: 0.95 },
          { text: '枇杷', confidence: 0.94 },
          { text: '秋梨膏', confidence: 0.96 },
        ],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(r2.name, '恩济堂 枇杷秋梨膏', '应将无空格错品牌前缀「马谛诗」纠偏为 OCR 真实品牌「恩济堂」');
      assert.strictEqual(r2.category, '冲调饮品', '秋梨膏应保留冲调饮品分类');

      // 真实云端日志 Event [10] #3：VLM 误判「蒙牛酸酸乳」(5字)，OCR 读出「新升级 无糖口香馆含不格器」
      const r3 = fuseVlmItemWithOcr(
        { name: '蒙牛酸酸乳', category: '饮料', attrs: [] },
        '新升级 无糖口香馆含不格器',
        [
          { text: '新升级', confidence: 0.92 },
          { text: '无糖口香馆含不格器', confidence: 0.93 },
        ],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(r3.ocrContradiction, true, 'VLM「蒙牛酸酸乳」与 OCR「无糖口香糖含木糖醇」0字重叠，应标记 ocrContradiction');
      assert(r3.name.includes('无糖口香糖'), `应纠正口香馆->口香糖并救援品名，实际为: ${r3.name}`);
      assert.strictEqual(r3.category, '零食', '救援为口香糖后分类应同步纠偏为「零食」');
    },
  },
  {
    name: '30. [v2.3.10] 疑难小图精准筛选（仅对 #3/#4 触发 392px 单品特写复核，不拖慢已准确的大件商品）与埋点接入回归',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const selStart = lvSrc.indexOf('export function selectSuspectItemsForVlmRecheck');
      const selEnd = lvSrc.indexOf('/**\n * 检测离线整图 VLM', selStart);
      assert(selStart >= 0 && selEnd > selStart, '未找到 selectSuspectItemsForVlmRecheck');
      const selectSuspect = new Function(
        lvSrc.slice(selStart, selEnd).replace('export function ', 'function ') +
          '\nreturn selectSuspectItemsForVlmRecheck;'
      )();

      // 真实云端日志 Event [9]+[10] 的 5 件商品输入
      const sampleItems = [
        { index: 1, name: '凤凰单丛茶', rawVlmName: '凤凰单丛茶', box: { x: 0, y: 0, w: 0.435, h: 0.678 }, ocrText: '花香浓郁 凤凰单丛茶 高山鸭屎香', ocrContradiction: false },
        { index: 2, name: '恩济堂 枇杷秋梨膏', rawVlmName: '马谛诗枇杷秋梨膏', box: { x: 0.429, y: 0.054, w: 0.121, h: 0.438 }, ocrText: '恩济堂 枇杷 秋梨膏', ocrContradiction: false },
        { index: 3, name: '无糖口香糖含木糖醇', rawVlmName: '蒙牛酸酸乳', box: { x: 0.54, y: 0.333, w: 0.101, h: 0.261 }, ocrText: '新升级 无糖口香馆含不格器', ocrContradiction: true },
        { index: 4, name: '蒙牛酸酸乳', rawVlmName: '蒙牛酸酸乳', box: { x: 0.641, y: 0.333, w: 0.118, h: 0.261 }, ocrText: 'i送M', ocrContradiction: false },
        { index: 5, name: '瑞幸咖啡浓缩咖啡液', rawVlmName: 'luckin coffee浓缩咖啡液', box: { x: 0.778, y: 0.333, w: 0.221, h: 0.345 }, ocrText: 'luckincoffee 浓缩 咖啡液 生娜风味', ocrContradiction: false },
      ];
      const suspects = selectSuspect(sampleItems, 2);
      assert.strictEqual(suspects.length, 2, '应精准挑出 2 件疑难小图');
      assert.deepStrictEqual(suspects.map((s) => s.index), [2, 3], '应仅挑出 #3(idx=2) 与 #4(idx=3)，不重复复核已准确的 #1/#2/#5');
      assert(suspects[0].reasons.includes('ocr-contradiction'), '#3 应包含 ocr-contradiction 触发原因');
      assert(suspects[1].reasons.includes('dup-small-box') && suspects[1].reasons.includes('weak-ocr-small'), '#4 应包含 dup-small-box 与 weak-ocr-small');

      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('selectSuspectItemsForVlmRecheck(items.value, 2)'), 'BatchRecognizeModal.vue 应在整图识别后调用 selectSuspectItemsForVlmRecheck');
      assert(vueSrc.includes("recordDebugEvent('vision.vlm.recheck'"), 'BatchRecognizeModal.vue 应上报 vision.vlm.recheck 复核埋点');
    },
  },
  {
    name: '31. [v2.3.11] 调试模式自动截取「识图结果带框长图」（captureDebugResultShot + 服务端 debugResultShot <= 360KB 白名单）',
    fn() {
      const recSrc = readText('web/src/utils/debugRecorder.js');
      assert(recSrc.includes('export async function captureDebugResultShot('), 'debugRecorder.js 应导出 captureDebugResultShot');
      assert(recSrc.includes('currentSession.debugResultShot = shot'), '应将自动截取的结果长图保存到 currentSession.debugResultShot');
      assert(recSrc.includes("recordDebugEvent('debug.screenshot'"), '自动截屏后应记录 debug.screenshot 埋点');

      const srvSrc = readText('server.js');
      assert(srvSrc.includes('sanitized.debugResultShot = body.debugResultShot'), 'server.js 应支持顶层 debugResultShot 白名单');
      assert(srvSrc.includes('360 * 1024'), 'server.js 应对 debugResultShot 限制 <= 360KB');

      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('captureDebugResultShot({'), 'BatchRecognizeModal.vue 应在识图与复核完成后自动调用 captureDebugResultShot');
    },
  },
  {
    name: '32. [v2.3.12] 同品牌不同颜色/口味包装自动合并为同一单品并保留全部 512 维特征（含新包装追加入口）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const start = lvSrc.indexOf('export function sanitizeOcrForPrompt');
      const end = lvSrc.indexOf('/**\n * 离线多模态大模型「整图一步定位', start);
      assert(start >= 0 && end > start, '未找到 sanitizeOcrForPrompt / mergeSameSkuVariants 源码');
      const mod = new Function(
        lvSrc
          .slice(start, end)
          .replace(/export function /g, 'function ') +
          '\nreturn { sanitizeOcrForPrompt, normalizeCanonicalSkuName, mergeSameSkuVariants };'
      )();

      // 1. 过滤低质量乱码 OCR（「金i送V」必须被丢弃，不再污染 VLM 诱发「达咩」幻觉）
      assert.strictEqual(mod.sanitizeOcrForPrompt('金i送V'), '', '乱码 OCR「金i送V」应被过滤为空');
      assert.strictEqual(mod.sanitizeOcrForPrompt('i送M'), '', '乱码 OCR「i送M」应被过滤为空');
      assert.strictEqual(mod.sanitizeOcrForPrompt('新升级 益 无糖口香糖'), '新升级 益 无糖口香糖', '正常中文 OCR 应完整保留');

      // 2. 同品牌不同颜色/口味包装规范化为同一单品 key
      assert.strictEqual(
        mod.normalizeCanonicalSkuName('益达无糖口香糖(绿瓶)'),
        mod.normalizeCanonicalSkuName('益达无糖口香糖（紫瓶）'),
        '绿瓶与紫瓶应归一为同一单品'
      );

      // 3. 自动合并 #3(绿瓶) 与 #4(紫瓶) 为同一单品，同时保留两者的样本图与 512 维视觉特征
      const embGreen = new Array(512).fill(0.1);
      const embPurple = new Array(512).fill(0.2);
      const sampleList = [
        { index: 3, name: '益达无糖口香糖(绿瓶)', cropBase64: 'data:image/jpeg;base64,GREEN', sampleBase64List: [], embedding: embGreen },
        { index: 4, name: '益达无糖口香糖(紫瓶)', cropBase64: 'data:image/jpeg;base64,PURPLE', sampleBase64List: [], embedding: embPurple },
      ];
      mod.mergeSameSkuVariants(sampleList, []);
      assert.strictEqual(sampleList[0].selected, true, '主单品 #3 应默认勾选');
      assert.strictEqual(sampleList[1].selected, false, '同单品不同包装 #4 不应重复建档');
      assert.strictEqual(sampleList[1].duplicate.mergedIntoIndex, 3, '#4 应标注已并入 #3');
      assert.deepStrictEqual(sampleList[0].mergedVariantIndexes, [4], '#3 应记录合并来源 #4');
      assert.strictEqual(sampleList[0].mergedEmbeddings.length, 1, '#3 应完整保留 #4 的 512 维特征向量');
      assert.ok(sampleList[0].sampleBase64List.includes('data:image/jpeg;base64,PURPLE'), '#3 应保留 #4 的 1:1 包装样本图');

      // 4. BatchRecognizeModal.vue 必须入库 mergedEmbeddings 并提供已有商品「＋保留新包装特征」入口
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('it.mergedEmbeddings'), 'submitSelected 必须将 mergedEmbeddings 一并写入视觉指纹库');
      assert(vueSrc.includes('appendVariantFeatureToExisting'), '应支持为店内已有商品一键追加新包装特征（售价不变）');
    },
  },
  {
    name: '33. [v2.3.12] MNN 原生层切换确定性 Greedy 解码（temperature=0.0, topK=1）+ 相邻同尺寸防幻觉兜底回归',
    fn() {
      const cppSrc = readText('web/android/app/src/main/cpp/mnn_vlm_jni.cpp');
      assert(cppSrc.includes('\\"sampler_type\\":\\"greedy\\"'), 'mnn_vlm_jni.cpp 应启用 greedy 解码防随机采样幻觉');
      assert(cppSrc.includes('\\"precision\\":\\"normal\\"'), 'mnn_vlm_jni.cpp 应使用 precision=normal 防 Token 0 塌缩');
      assert(cppSrc.includes('\\"topK\\":1'), 'mnn_vlm_jni.cpp topK 应设为 1');

      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('siblingHint'), '特写复核应传入同排相邻同尺寸已确认单品参考 siblingHint');
    },
  },
  {
    name: '34. [v2.3.13] 无品牌通用名 OCR 自动补全品牌（「枇杷秋梨膏」->「恩济堂 枇杷秋梨膏」、「浓缩咖啡液」->「瑞幸咖啡 浓缩咖啡液」）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const noiseStart = lvSrc.indexOf('const NOISE_PATTERNS =');
      const catEnd = lvSrc.indexOf('const VISUAL_LABEL_ZH =');
      const fuseStart = lvSrc.indexOf('const VLM_LAZY_CATEGORY_RE =');
      const fuseEnd = lvSrc.indexOf('/**\n * 从整图定位结果中筛选', fuseStart);
      const fuseVlmItemWithOcr = new Function(
        lvSrc.slice(noiseStart, catEnd) +
          '\n' +
          lvSrc.slice(fuseStart, fuseEnd).replace('export function fuseVlmItemWithOcr', 'function fuseVlmItemWithOcr') +
          '\nreturn fuseVlmItemWithOcr;'
      )();

      // 真实云端日志 dbg_1797574920129_d1fpal Event [9] #2：诚实无品牌「枇杷秋梨膏」+ OCR「恩济堂」
      const r2 = fuseVlmItemWithOcr(
        { name: '枇杷秋梨膏', category: '冲调饮品', attrs: [] },
        '元告 0 RttN 示与 恩济堂 枇杷 秋梨膏 PIPA PIPAQIULIGAO 净含量：480克 L',
        [
          { text: '元告', confidence: 0.89 },
          { text: '恩济堂', confidence: 0.96 },
          { text: '枇杷', confidence: 0.95 },
          { text: '秋梨膏', confidence: 0.97 },
          { text: '净含量：480克', confidence: 0.98 },
        ],
        ['饮料', '零食', '其他']
      );
      assert.strictEqual(r2.name, '恩济堂 枇杷秋梨膏', '无品牌通用名「枇杷秋梨膏」应自动补全 OCR 品牌「恩济堂」');
      assert.strictEqual(r2.attrs[0]?.value, '480克', '应保留 OCR 真实规格 480克');

      // 真实云端日志 Event [9] #5：诚实无品牌「浓缩咖啡液」+ OCR「luckincoffe」
      const r5 = fuseVlmItemWithOcr(
        { name: '浓缩咖啡液', category: '饮料', attrs: [] },
        'luckincoffe CONCENTRATE LIQUID COFFEE 啡液 浓缩 啡 0糖0脂 量：25ml 生娜风味',
        [{ text: '浓缩', confidence: 0.95 }, { text: '量：25ml', confidence: 0.94 }],
        ['饮料', '零食']
      );
      assert.strictEqual(r5.name, '瑞幸咖啡 浓缩咖啡液', '无品牌通用名「浓缩咖啡液」应识别 OCR luckin 并补全「瑞幸咖啡」');
      assert.strictEqual(r5.attrs[0]?.value, '25ml', '应提取 OCR 规格 25ml');
    },
  },
  {
    name: '35. [v2.3.13] 密集货架 VLM 坐标塌缩检测（isDegenerateVlmBoxes）与复核顺序优先高 OCR 商品（#3 先于 #4）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const selStart = lvSrc.indexOf('export function selectSuspectItemsForVlmRecheck');
      const selEnd = lvSrc.indexOf('/**\n * 过滤掉低质量乱码 OCR', selStart);
      const mod = new Function(
        lvSrc.slice(selStart, selEnd).replace(/export function /g, 'function ') +
          '\nreturn { selectSuspectItemsForVlmRecheck, isDegenerateVlmBoxes };'
      )();

      // 1. 真实云端日志 Event [18] 冷柜 7 个等差步进微小假框，必须被识别为退化并切回 SKU-110K
      const coolerItems = Array.from({ length: 7 }, (_, k) => ({
        name: '瓶装饮料',
        category: '饮料',
        box: { x: 0.19 + k * 0.029, y: 0.355, w: 0.029, h: 0.035 },
      }));
      assert.strictEqual(mod.isDegenerateVlmBoxes(coolerItems), true, '冷柜 7 个微小等差步进假框必须判为退化');

      // 2. 真实云端日志 Event [8] 桌面 5 件正常商品不得误判为退化
      const deskItems = [
        { name: '凤凰单丛茶', box: { x: 0, y: 0, w: 0.446, h: 0.666 } },
        { name: '枇杷秋梨膏', box: { x: 0.436, y: 0.052, w: 0.11, h: 0.514 } },
        { name: '口香糖', box: { x: 0.546, y: 0.358, w: 0.1, h: 0.208 } },
        { name: '口香糖', box: { x: 0.646, y: 0.35, w: 0.11, h: 0.216 } },
        { name: '浓缩咖啡液', box: { x: 0.796, y: 0.375, w: 0.17, h: 0.325 } },
      ];
      assert.strictEqual(mod.isDegenerateVlmBoxes(deskItems), false, '正常 5 件桌面商品不得误判为退化');

      // 3. 复核顺序：#3（有中文 OCR）必须排在 #4（无中文 OCR「RIGU」）之前，以便把 #3 确认结果作为 siblingHint 传给 #4
      const recheckItems = [
        { index: 1, name: '凤凰单丛茶', rawVlmName: '凤凰单丛茶', box: { x: 0, y: 0, w: 0.446, h: 0.666 }, ocrText: '凤凰单丛茶' },
        { index: 2, name: '恩济堂 枇杷秋梨膏', rawVlmName: '枇杷秋梨膏', box: { x: 0.436, y: 0.052, w: 0.11, h: 0.514 }, ocrText: '恩济堂 枇杷 秋梨膏' },
        { index: 3, name: '无糖口香糖', rawVlmName: '口香糖', box: { x: 0.546, y: 0.358, w: 0.1, h: 0.208 }, ocrText: '新升级 益 无糖口香糖含不地器' },
        { index: 4, name: '口香糖', rawVlmName: '口香糖', box: { x: 0.646, y: 0.35, w: 0.11, h: 0.216 }, ocrText: 'RIGU' },
        { index: 5, name: '瑞幸咖啡 浓缩咖啡液', rawVlmName: '浓缩咖啡液', box: { x: 0.796, y: 0.375, w: 0.17, h: 0.325 }, ocrText: 'luckincoffe 浓缩 咖啡液' },
      ];
      const suspects = mod.selectSuspectItemsForVlmRecheck(recheckItems, 2);
      assert.deepStrictEqual(suspects.map((s) => s.index), [2, 3], '高 OCR 的 #3(idx=2) 必须先于弱 OCR 的 #4(idx=3) 复核');
    },
  },
  {
    name: '36. [v2.3.14] YOLOE-26s-pf 检测引擎接入（[1,6,8400] 多类解析 + 背景黑名单 + 55% 大框 / 0.72 IoA 清理）',
    fn() {
      const onnxSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/OnnxVisionEngine.java');
      const pluginSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVisionPlugin.java');
      const ciSrc = readText('.github/workflows/build-apk.yml');
      assert(onnxSrc.includes('yoloe-26s-pf-det.onnx'), 'OnnxVisionEngine 必须使用 yoloe-26s-pf-det.onnx');
      assert(onnxSrc.includes('excludedClassIds'), 'OnnxVisionEngine 必须加载非商品背景类黑名单');
      assert(onnxSrc.includes('rows.length >= 6'), 'OnnxVisionEngine 必须解析 [1,6,8400] classId 通道');
      assert(onnxSrc.includes('0.55f'), 'OnnxVisionEngine 必须剔除 >55% 面积背景大框');
      assert(onnxSrc.includes('0.72f'), 'OnnxVisionEngine 必须抑制 IoA > 0.72 嵌套子框');
      assert(pluginSrc.includes('yoloe26s-pf-sahi'), 'LocalVisionPlugin detectorMode 必须标记为 yoloe26s-pf-sahi');
      assert(ciSrc.includes('scripts/export-yoloe-pf-onnx.py'), 'build-apk.yml 必须调用 export-yoloe-pf-onnx.py 导出检测模型');
    },
  },
  {
    name: '37. [v2.3.14] MNN 原生层稳定性修复（precision=normal、移除 temperature=0.0、tokenizer.mtok 兼容、取消信号）',
    fn() {
      const cppSrc = readText('web/android/app/src/main/cpp/mnn_vlm_jni.cpp');
      const javaSrc = readText('web/android/app/src/main/java/fun/dongxiu/store/LocalVlmEngine.java');
      assert(!cppSrc.includes('\\"precision\\":\\"low\\"'), 'mnn_vlm_jni.cpp 禁止强制 precision=low（会导致 Token 0 塌缩输出 !!!!）');
      assert(!cppSrc.includes('\\"temperature\\":0.0'), 'mnn_vlm_jni.cpp 禁止强制 temperature=0.0');
      assert(cppSrc.includes('\\"precision\\":\\"normal\\"'), 'mnn_vlm_jni.cpp 必须使用 precision=normal');
      assert(cppSrc.includes('nativeCancelInference'), 'mnn_vlm_jni.cpp 必须提供 nativeCancelInference 取消接口');
      assert(javaSrc.includes('tokenizer.mtok'), 'LocalVlmEngine 必须兼容 tokenizer.mtok（支持 MiniCPM-V-4.7-1B 等新版模型）');
      assert(javaSrc.includes('minicpm-v-4.7-1b') && javaSrc.includes('qwen3.5-4b') && javaSrc.includes('qwen3.5-9b'), '模型列表必须包含 MiniCPM-V-4.7-1B / Qwen3.5-4B / Qwen3.5-9B');
      assert(!javaSrc.includes('MODELS.put("qwen3-vl-'), '必须下架实测全崩的旧版 Qwen3-VL-2B/4B/8B');
    },
  },
  {
    name: '38. [v2.3.14] 离线快路径优先（hasClearOcrIdentity 实测正/负例 + 指纹异步 await 参数顺序修复）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const vueSrc = readText('web/src/components/BatchRecognizeModal.vue');
      assert(vueSrc.includes('await searchSimilarProduct(store.currentStoreId'), 'BatchRecognizeModal 必须 await searchSimilarProduct 并按 (storeId, embedding) 传参');
      assert(!vueSrc.includes('searchSimilarProduct(embedding,'), '禁止把 embedding 与 storeId 参数传反');
      assert(vueSrc.includes('if (hasLocalBoxes)') && vueSrc.includes('refineBatchPerItemWithLocalVlm'), '已有 YOLOE 候选框时必须走快路径 + 单品按需兜底');

      const catStart = lvSrc.indexOf('const CATEGORY_KEYWORDS = [');
      const catEnd = lvSrc.indexOf('const VISUAL_LABEL_ZH =', catStart);
      const sanStart = lvSrc.indexOf('export function sanitizeOcrForPrompt');
      const sanEnd = lvSrc.indexOf('/**\n * 规范化单品基础品名', sanStart);
      const clrStart = lvSrc.indexOf('const GENERIC_PLACEHOLDER_NAME_RE =');
      const clrEnd = lvSrc.indexOf('/**\n * 批量逐件高清离线精修', clrStart);
      const hasClearOcrIdentity = new Function(
        lvSrc.slice(catStart, catEnd) + '\n' +
        lvSrc.slice(sanStart, sanEnd).replace('export function ', 'function ') + '\n' +
        lvSrc.slice(clrStart, clrEnd).replace('export function ', 'function ') + '\nreturn hasClearOcrIdentity;'
      )();

      assert.strictEqual(hasClearOcrIdentity({ name: '凤凰单丛茶', ocrText: '术东 凤凰单丛茶' }), true, '清晰中文品名应走 OCR 快路径免调 VLM');
      assert.strictEqual(hasClearOcrIdentity({ name: 'luckincoffee LIQUID COFFEE', ocrText: 'luckincoffee LIQUID COFFEE' }), true, '清晰英文品牌名应走 OCR 快路径免调 VLM');
      assert.strictEqual(hasClearOcrIdentity({ name: '包装商品', ocrText: 'RIGU' }), false, '通用占位名 + 乱码 OCR 必须交由 VLM 单品兜底');
      assert.strictEqual(hasClearOcrIdentity({ name: '口香糖', ocrText: '金i送V' }), false, '2字泛指词 + 噪点 OCR 不得误走快路径');
    },
  },
  {
    name: '39. [v2.3.14] 同单品多包装特征保留修复（逐件模式不再 continue 丢弃同名变体 + 单品向量上限提升至 16）',
    fn() {
      const lvSrc = readText('web/src/utils/localVision.js');
      const viSrc = readText('web/src/utils/visualIndex.js');
      const fnStart = lvSrc.indexOf('export async function refineBatchPerItemWithLocalVlm');
      const fnBody = lvSrc.slice(fnStart);
      assert(!fnBody.includes('seenNames.has(normKey)'), 'refineBatchPerItemWithLocalVlm 禁止用 seenNames 直接丢弃同名变体特征');
      assert(fnBody.includes('mergeSameSkuVariants(indexed, storeGoodsList)'), 'refineBatchPerItemWithLocalVlm 必须调用 mergeSameSkuVariants 保留全部变体切图与向量');
      assert(viSrc.includes('merged.slice(-16)'), 'visualIndex.js 单品向量保留上限必须提升至 16 条');
    },
  },
];

let passed = 0;
let failed = 0;
const t0 = Date.now();

for (const t of tests) {
  try {
    t.fn();
    console.log(`  ✓ ${t.name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${t.name}\n    -> ${err.message}`);
    failed++;
  }
}

console.log(`\n全历史回归测试完成：${passed}/${tests.length} 通过，${failed} 失败（耗时 ${Date.now() - t0}ms）`);
process.exit(failed > 0 ? 1 : 0);
