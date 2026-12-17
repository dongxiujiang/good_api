package fun.dongxiu.store;

import android.content.Context;
import android.graphics.Bitmap;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 端侧视觉大模型（MNN-LLM）管理与推理引擎。
 * 支持从魔搭（ModelScope）国内源按需下载 Qwen3-VL-2B / Qwen3-VL-4B，并在本地完全离线运行多模态识别。
 */
public class LocalVlmEngine {
    private static final String TAG = "LocalVlmEngine";

    private static volatile boolean nativeReady = false;
    private static volatile String nativeLoadError = null;

    static {
        try {
            System.loadLibrary("MNN");
            System.loadLibrary("MNN_Express");
            System.loadLibrary("MNNOpenCV");
            System.loadLibrary("llm");
            System.loadLibrary("mnn_vlm_jni");
            nativeReady = true;
        } catch (Throwable t) {
            nativeReady = false;
            nativeLoadError = t.getMessage();
            Log.e(TAG, "Failed to load MNN VLM native libs", t);
        }
    }

    public interface ProgressListener {
        void onProgress(String modelId, long downloadedBytes, long totalBytes, int percent, String currentFile, String status);
    }

    public static class ModelSpec {
        public final String id;
        public final String name;
        public final String repo;
        public final String subtitle;
        public final String recommendTag;
        public final long approxBytes;

        ModelSpec(String id, String name, String repo, String subtitle, String recommendTag, long approxBytes) {
            this.id = id;
            this.name = name;
            this.repo = repo;
            this.subtitle = subtitle;
            this.recommendTag = recommendTag;
            this.approxBytes = approxBytes;
        }
    }

    private static final List<String> FALLBACK_FILES = Arrays.asList(
            "config.json",
            "llm_config.json",
            "llm.mnn",
            "llm.mnn.json",
            "llm.mnn.weight",
            "tokenizer.txt",
            "visual.mnn",
            "visual.mnn.weight"
    );

    private static final Map<String, ModelSpec> MODELS = new LinkedHashMap<>();
    static {
        MODELS.put("qwen3-vl-2b", new ModelSpec(
                "qwen3-vl-2b",
                "Qwen3-VL-2B（轻量版）",
                "MNN/Qwen3-VL-2B-Instruct-MNN",
                "约 1.5 GB · 8GB 内存手机流畅运行，出结果更快",
                "轻量快",
                1480L * 1024L * 1024L
        ));
        MODELS.put("qwen3-vl-4b", new ModelSpec(
                "qwen3-vl-4b",
                "Qwen3-VL-4B（旗舰版）",
                "MNN/Qwen3-VL-4B-Instruct-MNN",
                "约 3.0 GB · 12GB+ 旗舰机推荐，中文包装与复杂货架最接近在线 AI",
                "小米15推荐",
                2960L * 1024L * 1024L
        ));
    }

    private final Context context;
    private final AtomicBoolean downloading = new AtomicBoolean(false);
    private final AtomicBoolean cancelRequested = new AtomicBoolean(false);
    private volatile String activeDownloadModelId = null;
    private volatile String loadedModelId = null;

    public LocalVlmEngine(Context context) {
        this.context = context.getApplicationContext();
    }

    private native boolean nativeLoadModel(String configPath, String tmpDir, int threads);
    private native String nativeAnalyzeImage(String imagePath, String prompt, int maxTokens);
    private native void nativeReleaseModel();

    public boolean isNativeReady() {
        return nativeReady;
    }

    public String getNativeLoadError() {
        return nativeLoadError;
    }

    private File getModelDir(String modelId) {
        return new File(new File(context.getFilesDir(), "vlm_models"), modelId);
    }

    private File getReadyMarker(String modelId) {
        return new File(getModelDir(modelId), ".ready");
    }

    public boolean isModelDownloaded(String modelId) {
        File dir = getModelDir(modelId);
        File marker = getReadyMarker(modelId);
        File cfg = new File(dir, "config.json");
        File w1 = new File(dir, "llm.mnn.weight");
        File w2 = new File(dir, "visual.mnn.weight");
        return marker.exists() && cfg.exists() && w1.exists() && w1.length() > 100_000_000L && w2.exists() && w2.length() > 50_000_000L;
    }

    private long getDirSize(File dir) {
        if (!dir.exists()) return 0L;
        long total = 0L;
        File[] files = dir.listFiles();
        if (files == null) return 0L;
        for (File f : files) {
            if (f.isDirectory()) total += getDirSize(f);
            else total += f.length();
        }
        return total;
    }

    public JSObject getStatus() {
        JSObject res = new JSObject();
        res.put("nativeReady", nativeReady);
        if (nativeLoadError != null) res.put("nativeLoadError", nativeLoadError);
        res.put("downloading", downloading.get());
        res.put("activeDownloadModelId", activeDownloadModelId != null ? activeDownloadModelId : "");
        res.put("loadedModelId", loadedModelId != null ? loadedModelId : "");

        JSArray list = new JSArray();
        for (ModelSpec spec : MODELS.values()) {
            JSObject item = new JSObject();
            boolean ready = isModelDownloaded(spec.id);
            item.put("id", spec.id);
            item.put("name", spec.name);
            item.put("repo", spec.repo);
            item.put("subtitle", spec.subtitle);
            item.put("recommendTag", spec.recommendTag);
            item.put("approxBytes", spec.approxBytes);
            item.put("downloaded", ready);
            item.put("diskBytes", getDirSize(getModelDir(spec.id)));
            list.put(item);
        }
        res.put("models", list);
        return res;
    }

    public void cancelDownload() {
        cancelRequested.set(true);
    }

    public boolean deleteModel(String modelId) {
        if (modelId == null || !MODELS.containsKey(modelId)) return false;
        if (modelId.equals(loadedModelId)) {
            releaseModel();
        }
        File dir = getModelDir(modelId);
        return deleteRecursive(dir);
    }

    private boolean deleteRecursive(File f) {
        if (!f.exists()) return true;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        return f.delete();
    }

    private static class RemoteFile {
        final String path;
        final long size;
        RemoteFile(String path, long size) {
            this.path = path;
            this.size = size;
        }
    }

    private List<RemoteFile> fetchModelScopeFiles(String repo) {
        List<RemoteFile> list = new ArrayList<>();
        HttpURLConnection conn = null;
        try {
            String apiUrl = "https://modelscope.cn/api/v1/models/" + repo + "/repo/files?Revision=master&Recursive=True";
            conn = (HttpURLConnection) new URL(apiUrl).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("User-Agent", "DongxiuStore/2.2");
            if (conn.getResponseCode() == 200) {
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                try (InputStream is = conn.getInputStream()) {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
                }
                JSONObject root = new JSONObject(baos.toString("UTF-8"));
                JSONObject data = root.optJSONObject("Data");
                JSONArray files = data != null ? data.optJSONArray("Files") : null;
                if (files != null) {
                    for (int i = 0; i < files.length(); i++) {
                        JSONObject fo = files.optJSONObject(i);
                        if (fo == null) continue;
                        if (!"blob".equals(fo.optString("Type"))) continue;
                        String p = fo.optString("Path", "");
                        if (p.isEmpty() || p.startsWith(".") || p.equalsIgnoreCase("README.md")) continue;
                        list.add(new RemoteFile(p, fo.optLong("Size", 0L)));
                    }
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "ModelScope file list query failed, using fallback list", e);
        } finally {
            if (conn != null) conn.disconnect();
        }

        if (list.isEmpty()) {
            for (String p : FALLBACK_FILES) {
                list.add(new RemoteFile(p, 0L));
            }
        }
        return list;
    }

    public void downloadModel(String modelId, ProgressListener listener) throws Exception {
        ModelSpec spec = MODELS.get(modelId);
        if (spec == null) {
            throw new IllegalArgumentException("未知模型：" + modelId);
        }
        if (!downloading.compareAndSet(false, true)) {
            throw new IllegalStateException("已有模型正在下载中，请稍候或先取消");
        }
        cancelRequested.set(false);
        activeDownloadModelId = modelId;

        try {
            File dir = getModelDir(modelId);
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IllegalStateException("无法创建模型目录");
            }
            File marker = getReadyMarker(modelId);
            if (marker.exists()) marker.delete();

            if (listener != null) {
                listener.onProgress(modelId, 0L, spec.approxBytes, 0, "正在获取文件清单...", "fetching");
            }

            List<RemoteFile> files = fetchModelScopeFiles(spec.repo);
            long totalBytes = 0L;
            for (RemoteFile rf : files) totalBytes += rf.size;
            if (totalBytes <= 0L) totalBytes = spec.approxBytes;

            long downloadedSoFar = 0L;
            for (RemoteFile rf : files) {
                if (cancelRequested.get()) {
                    throw new InterruptedException("已取消下载");
                }
                File target = new File(dir, rf.path);
                File parent = target.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();

                if (target.exists() && rf.size > 0 && target.length() == rf.size) {
                    downloadedSoFar += rf.size;
                    int pct = (int) Math.min(99, (downloadedSoFar * 100L) / Math.max(1L, totalBytes));
                    if (listener != null) {
                        listener.onProgress(modelId, downloadedSoFar, totalBytes, pct, rf.path, "downloading");
                    }
                    continue;
                }

                File part = new File(dir, rf.path + ".part");
                long existingPart = part.exists() ? part.length() : 0L;
                if (rf.size > 0 && existingPart > rf.size) {
                    part.delete();
                    existingPart = 0L;
                }

                String encodedPath = URLEncoder.encode(rf.path, "UTF-8").replace("+", "%20").replace("%2F", "/");
                String fileUrl = "https://modelscope.cn/models/" + spec.repo + "/resolve/master/" + encodedPath;

                HttpURLConnection conn = null;
                try {
                    conn = (HttpURLConnection) new URL(fileUrl).openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "DongxiuStore/2.2");
                    if (existingPart > 0) {
                        conn.setRequestProperty("Range", "bytes=" + existingPart + "-");
                    }
                    int code = conn.getResponseCode();
                    boolean append = (code == 206 && existingPart > 0);
                    if (code != 200 && code != 206) {
                        throw new IllegalStateException("下载 " + rf.path + " 失败（HTTP " + code + "）");
                    }
                    if (!append) existingPart = 0L;

                    long fileBaseDone = downloadedSoFar + existingPart;
                    long lastEmitMs = 0L;
                    try (InputStream is = new BufferedInputStream(conn.getInputStream(), 65536);
                         FileOutputStream fos = new FileOutputStream(part, append)) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = is.read(buf)) > 0) {
                            if (cancelRequested.get()) {
                                throw new InterruptedException("已取消下载");
                            }
                            fos.write(buf, 0, n);
                            fileBaseDone += n;
                            long now = System.currentTimeMillis();
                            if (listener != null && (now - lastEmitMs >= 250)) {
                                lastEmitMs = now;
                                int pct = (int) Math.min(99, (fileBaseDone * 100L) / Math.max(1L, totalBytes));
                                listener.onProgress(modelId, fileBaseDone, totalBytes, pct, rf.path, "downloading");
                            }
                        }
                    }

                    if (target.exists()) target.delete();
                    if (!part.renameTo(target)) {
                        throw new IllegalStateException("保存模型文件失败：" + rf.path);
                    }
                    downloadedSoFar += (rf.size > 0 ? rf.size : target.length());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }

            // 修复部分 ModelScope 4B config.json 引用可选但不存在的 embedding_file 字段问题
            sanitizeConfigJson(dir);

            try (FileOutputStream fos = new FileOutputStream(marker)) {
                fos.write(String.valueOf(System.currentTimeMillis()).getBytes(StandardCharsets.UTF_8));
            }
            if (listener != null) {
                listener.onProgress(modelId, totalBytes, totalBytes, 100, "下载完成", "completed");
            }
        } finally {
            downloading.set(false);
            activeDownloadModelId = null;
        }
    }

    private void sanitizeConfigJson(File dir) {
        try {
            File cfgFile = new File(dir, "config.json");
            if (!cfgFile.exists()) return;
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (InputStream is = new BufferedInputStream(new java.io.FileInputStream(cfgFile))) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
            }
            JSONObject obj = new JSONObject(baos.toString("UTF-8"));
            String emb = obj.optString("embedding_file", "");
            if (!emb.isEmpty() && !new File(dir, emb).exists()) {
                obj.remove("embedding_file");
                try (FileOutputStream fos = new FileOutputStream(cfgFile)) {
                    fos.write(obj.toString(2).getBytes(StandardCharsets.UTF_8));
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "sanitizeConfigJson skipped", e);
        }
    }

    public synchronized String analyzeImage(String modelId, Bitmap bitmap, String prompt, int maxTokens) throws Exception {
        if (!nativeReady) {
            throw new IllegalStateException("离线大模型引擎未就绪：" + (nativeLoadError != null ? nativeLoadError : "请安装最新 APK"));
        }
        if (!MODELS.containsKey(modelId)) {
            throw new IllegalArgumentException("未知模型：" + modelId);
        }
        if (!isModelDownloaded(modelId)) {
            throw new IllegalStateException("模型尚未下载完成，请先在「离线大模型管理」中下载");
        }

        File modelDir = getModelDir(modelId);
        File cfgFile = new File(modelDir, "config.json");
        File tmpDir = new File(context.getCacheDir(), "mnn_vlm_tmp");
        if (!tmpDir.exists()) tmpDir.mkdirs();

        if (!modelId.equals(loadedModelId)) {
            int threads = Math.min(6, Math.max(4, Runtime.getRuntime().availableProcessors() / 2));
            boolean ok = nativeLoadModel(cfgFile.getAbsolutePath(), tmpDir.getAbsolutePath(), threads);
            if (!ok) {
                loadedModelId = null;
                throw new IllegalStateException("加载离线模型失败，可能是手机剩余内存不足，请尝试切换到 2B 轻量版");
            }
            loadedModelId = modelId;
        }

        // 将图片缩放到最长边 1024px 存入临时 JPEG 供 MNN 视觉编码器读取
        File imgFile = new File(tmpDir, "input.jpg");
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        int maxSide = 1024;
        Bitmap scaled = bitmap;
        if (w > maxSide || h > maxSide) {
            float ratio = Math.min((float) maxSide / w, (float) maxSide / h);
            scaled = Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), true);
        }
        try (FileOutputStream fos = new FileOutputStream(imgFile)) {
            scaled.compress(Bitmap.CompressFormat.JPEG, 88, fos);
        } finally {
            if (scaled != bitmap && !scaled.isRecycled()) {
                scaled.recycle();
            }
        }

        String raw = nativeAnalyzeImage(imgFile.getAbsolutePath(), prompt, maxTokens);
        if (raw == null || raw.startsWith("__ERR__:")) {
            throw new IllegalStateException("离线模型推理失败：" + (raw != null ? raw.substring(8) : "空响应"));
        }
        return raw;
    }

    public synchronized void releaseModel() {
        if (nativeReady) {
            nativeReleaseModel();
        }
        loadedModelId = null;
    }
}
