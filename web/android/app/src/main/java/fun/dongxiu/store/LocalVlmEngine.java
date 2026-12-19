package fun.dongxiu.store;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Environment;
import android.util.Log;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 端侧视觉大模型（MNN-LLM）管理与推理引擎。
 * - 默认优先存放在公共目录 Download/DongxiuStore/vlm_models（卸载软件不删除，重装自动检测复用）
 * - 大权重文件采用 6 线程分片并发加速下载，支持完整断点续传与实时网速回报
 */
public class LocalVlmEngine {
    private static final String TAG = "LocalVlmEngine";
    private static final int DOWNLOAD_THREADS = 6;
    private static final long MULTITHREAD_THRESHOLD = 4L * 1024L * 1024L; // >= 4MB 启用多线程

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
        void onProgress(
                String modelId,
                long downloadedBytes,
                long totalBytes,
                int percent,
                String currentFile,
                String status,
                long speedBytesPerSec,
                int threads
        );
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
        MODELS.put("minicpm-v-4.7-1b", new ModelSpec(
                "minicpm-v-4.7-1b",
                "MiniCPM-V-4.7-1B（超轻量快）",
                "MNN/MiniCPM-V-4.7-1B-MNN",
                "约 1.5 GB · 超轻量极速单品兜底，支持 4×/16× 视觉压缩，8GB 内存流畅运行",
                "超轻量快",
                1560L * 1024L * 1024L
        ));
        MODELS.put("qwen3.5-4b", new ModelSpec(
                "qwen3.5-4b",
                "Qwen3.5-4B（均衡推荐）",
                "MNN/Qwen3.5-4B-MNN",
                "约 2.85 GB · 新一代 4B 多模态，单品包装文字与品牌识别精度高、速度快",
                "推荐",
                2920L * 1024L * 1024L
        ));
        MODELS.put("qwen3.5-9b", new ModelSpec(
                "qwen3.5-9b",
                "Qwen3.5-9B（顶配版）",
                "MNN/Qwen3.5-9B-MNN",
                "约 6.8 GB · 最新一代 9B 顶配多模态（12GB 机建议清理后台后使用）",
                "顶配",
                7280L * 1024L * 1024L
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

    private native String nativeLoadModel(String configPath, String tmpDir, int threads, boolean disableThinking);
    private native String nativeAnalyzeImage(String imagePath, String prompt, int maxTokens);
    private native void nativeCancelInference();
    private native void nativeReleaseModel();

    public boolean isNativeReady() {
        return nativeReady;
    }

    public String getNativeLoadError() {
        return nativeLoadError;
    }

    public boolean hasPersistentStorageAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    public File getSharedModelsRoot() {
        File dl = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        return new File(new File(dl, "DongxiuStore"), "vlm_models");
    }

    private File getPrivateModelsRoot() {
        return new File(context.getFilesDir(), "vlm_models");
    }

    private File getSharedModelDir(String modelId) {
        return new File(getSharedModelsRoot(), modelId);
    }

    private File getPrivateModelDir(String modelId) {
        return new File(getPrivateModelsRoot(), modelId);
    }

    private File getDownloadModelDir(String modelId) {
        if (hasPersistentStorageAccess()) {
            File shared = getSharedModelDir(modelId);
            if (shared.exists() || shared.mkdirs()) {
                return shared;
            }
        }
        return getPrivateModelDir(modelId);
    }

    private String inspectModelDir(File dir) {
        if (dir == null || !dir.exists()) return "目录不存在";
        if (!dir.isDirectory() || !dir.canRead()) return "目录不可读";
        // 若仍有未完成的 .part 或 .chunks，说明尚未下完
        File[] children = dir.listFiles();
        if (children != null) {
            for (File f : children) {
                String n = f.getName();
                if (n.endsWith(".part") || n.endsWith(".chunks")) {
                    return "存在未完成的临时分片(" + n + ")";
                }
            }
        }
        File cfg = new File(dir, "config.json");
        File llmCfg = new File(dir, "llm_config.json");
        File llm = new File(dir, "llm.mnn");
        File tokTxt = new File(dir, "tokenizer.txt");
        File tokMtok = new File(dir, "tokenizer.mtok");
        File vis = new File(dir, "visual.mnn");
        File w1 = new File(dir, "llm.mnn.weight");
        File w2 = new File(dir, "visual.mnn.weight");
        if (!cfg.exists() || !cfg.canRead() || cfg.length() < 20L) return "缺少或损坏 config.json";
        if (!llmCfg.exists() || !llmCfg.canRead() || llmCfg.length() < 20L) return "缺少或损坏 llm_config.json";
        if (!llm.exists() || !llm.canRead()) return "缺少 llm.mnn";
        boolean hasTok = (tokTxt.exists() && tokTxt.canRead() && tokTxt.length() > 100L)
                || (tokMtok.exists() && tokMtok.canRead() && tokMtok.length() > 100L);
        if (!hasTok) return "缺少 tokenizer.txt / tokenizer.mtok";
        if (!vis.exists() || !vis.canRead()) return "缺少 visual.mnn";
        if (!w1.exists() || !w1.canRead() || w1.length() < 100_000_000L) {
            return "llm.mnn.weight 不完整(" + (w1.exists() ? (w1.length() / (1024 * 1024)) + "MB" : "缺失") + ")";
        }
        if (!w2.exists() || !w2.canRead() || w2.length() < 10_000_000L) {
            return "visual.mnn.weight 不完整(" + (w2.exists() ? (w2.length() / (1024 * 1024)) + "MB" : "缺失") + ")";
        }
        return null;
    }

    private boolean isModelDirComplete(File dir) {
        return inspectModelDir(dir) == null;
    }

    private File resolveExistingModelDir(String modelId) {
        File shared = getSharedModelDir(modelId);
        if (isModelDirComplete(shared)) return shared;
        File priv = getPrivateModelDir(modelId);
        if (isModelDirComplete(priv)) return priv;
        return null;
    }

    public boolean isModelDownloaded(String modelId) {
        return resolveExistingModelDir(modelId) != null;
    }

    private long getDirSize(File dir) {
        if (dir == null || !dir.exists()) return 0L;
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
        boolean persistentGranted = hasPersistentStorageAccess();
        res.put("nativeReady", nativeReady);
        if (nativeLoadError != null) res.put("nativeLoadError", nativeLoadError);
        res.put("downloading", downloading.get());
        res.put("activeDownloadModelId", activeDownloadModelId != null ? activeDownloadModelId : "");
        res.put("loadedModelId", loadedModelId != null ? loadedModelId : "");
        res.put("persistentStorageGranted", persistentGranted);
        res.put("modelStorageDir", persistentGranted
                ? getSharedModelsRoot().getAbsolutePath()
                : getPrivateModelsRoot().getAbsolutePath());
        res.put("sharedStorageDir", getSharedModelsRoot().getAbsolutePath());

        JSArray list = new JSArray();
        for (ModelSpec spec : MODELS.values()) {
            JSObject item = new JSObject();
            File existingDir = resolveExistingModelDir(spec.id);
            boolean ready = existingDir != null;
            boolean isPersistent = ready && existingDir.getAbsolutePath().startsWith(getSharedModelsRoot().getAbsolutePath());
            File sharedDir = getSharedModelDir(spec.id);
            File privDir = getPrivateModelDir(spec.id);
            long sharedSize = getDirSize(sharedDir);
            long privSize = getDirSize(privDir);
            long sizeBytes = ready ? getDirSize(existingDir) : Math.max(sharedSize, privSize);
            String incompleteReason = "";
            if (!ready && sizeBytes > 0L) {
                File partialDir = sharedSize >= privSize ? sharedDir : privDir;
                String r = inspectModelDir(partialDir);
                incompleteReason = r != null ? r : "文件不完整";
            }

            item.put("id", spec.id);
            item.put("name", spec.name);
            item.put("repo", spec.repo);
            item.put("subtitle", spec.subtitle);
            item.put("recommendTag", spec.recommendTag);
            item.put("approxBytes", spec.approxBytes);
            item.put("downloaded", ready);
            item.put("persistent", isPersistent);
            item.put("storagePath", ready ? existingDir.getAbsolutePath() : "");
            item.put("diskBytes", sizeBytes);
            item.put("hasPartialFiles", !ready && sizeBytes > 0L);
            item.put("incompleteReason", incompleteReason);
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
        boolean ok1 = deleteRecursive(getSharedModelDir(modelId));
        boolean ok2 = deleteRecursive(getPrivateModelDir(modelId));
        return ok1 || ok2;
    }

    private boolean deleteRecursive(File f) {
        if (f == null || !f.exists()) return true;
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

    private static class ProbeResult {
        final String finalUrl;
        final long totalSize;
        final boolean rangeSupported;
        ProbeResult(String finalUrl, long totalSize, boolean rangeSupported) {
            this.finalUrl = finalUrl;
            this.totalSize = totalSize;
            this.rangeSupported = rangeSupported;
        }
    }

    private HttpURLConnection openConnectionWithRedirects(String urlStr, String rangeHeader) throws Exception {
        String current = urlStr;
        for (int hops = 0; hops < 6; hops++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "DongxiuStore/2.2");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (rangeHeader != null && !rangeHeader.isEmpty()) {
                conn.setRequestProperty("Range", rangeHeader);
            }
            int code = conn.getResponseCode();
            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IllegalStateException("重定向缺少 Location");
                }
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("重定向次数过多");
    }

    private ProbeResult probeRangeSupport(String fileUrl, long knownSize) {
        HttpURLConnection conn = null;
        try {
            conn = openConnectionWithRedirects(fileUrl, "bytes=0-0");
            int code = conn.getResponseCode();
            String finalUrl = conn.getURL().toString();
            if (code == 206) {
                long total = knownSize;
                String cr = conn.getHeaderField("Content-Range");
                if (cr != null && cr.contains("/")) {
                    try {
                        total = Long.parseLong(cr.substring(cr.lastIndexOf('/') + 1).trim());
                    } catch (Exception ignored) {}
                }
                return new ProbeResult(finalUrl, total, total >= MULTITHREAD_THRESHOLD);
            }
            long cl = knownSize > 0 ? knownSize : conn.getContentLengthLong();
            return new ProbeResult(finalUrl, cl, false);
        } catch (Exception e) {
            Log.w(TAG, "Range probe failed, fallback to single-thread", e);
            return new ProbeResult(fileUrl, knownSize, false);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private List<RemoteFile> fetchModelScopeFiles(String repo) {
        List<RemoteFile> list = new ArrayList<>();
        HttpURLConnection conn = null;
        try {
            String apiUrl = "https://modelscope.cn/api/v1/models/" + repo + "/repo/files?Revision=master&Recursive=True";
            conn = openConnectionWithRedirects(apiUrl, null);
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

    private long[][] loadOrInitChunks(File partFile, File chunksFile, long fileSize, int numThreads) throws Exception {
        long[][] chunks = new long[numThreads][3]; // [start, end, current]
        if (partFile.exists() && partFile.length() == fileSize && chunksFile.exists()) {
            try (BufferedReader br = new BufferedReader(new FileReader(chunksFile))) {
                String header = br.readLine();
                if (header != null && header.trim().equals(fileSize + ":" + numThreads)) {
                    boolean valid = true;
                    for (int i = 0; i < numThreads; i++) {
                        String line = br.readLine();
                        if (line == null) { valid = false; break; }
                        String[] parts = line.trim().split(",");
                        if (parts.length != 3) { valid = false; break; }
                        long s = Long.parseLong(parts[0]);
                        long e = Long.parseLong(parts[1]);
                        long c = Long.parseLong(parts[2]);
                        if (c < s || c > e + 1) { valid = false; break; }
                        chunks[i][0] = s;
                        chunks[i][1] = e;
                        chunks[i][2] = c;
                    }
                    if (valid) return chunks;
                }
            } catch (Exception ignored) {}
        }

        try (RandomAccessFile raf = new RandomAccessFile(partFile, "rw")) {
            raf.setLength(fileSize);
        }
        long chunkSize = fileSize / numThreads;
        for (int i = 0; i < numThreads; i++) {
            long start = i * chunkSize;
            long end = (i == numThreads - 1) ? (fileSize - 1) : ((i + 1) * chunkSize - 1);
            chunks[i][0] = start;
            chunks[i][1] = end;
            chunks[i][2] = start;
        }
        saveChunksState(chunksFile, fileSize, chunks);
        return chunks;
    }

    private synchronized void saveChunksState(File chunksFile, long fileSize, long[][] chunks) {
        try {
            StringBuilder sb = new StringBuilder();
            sb.append(fileSize).append(':').append(chunks.length).append('\n');
            for (long[] c : chunks) {
                sb.append(c[0]).append(',').append(c[1]).append(',').append(c[2]).append('\n');
            }
            try (FileOutputStream fos = new FileOutputStream(chunksFile, false)) {
                fos.write(sb.toString().getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {}
    }

    private void downloadFileMultiThread(
            String modelId,
            String fileName,
            String resolvedUrl,
            long fileSize,
            File partFile,
            File chunksFile,
            long baseDoneBeforeFile,
            long modelTotalBytes,
            ProgressListener listener
    ) throws Exception {
        final long[][] chunks = loadOrInitChunks(partFile, chunksFile, fileSize, DOWNLOAD_THREADS);
        long alreadyDoneInFile = 0L;
        for (long[] c : chunks) {
            alreadyDoneInFile += Math.max(0L, c[2] - c[0]);
        }

        final AtomicLong fileDone = new AtomicLong(alreadyDoneInFile);
        final AtomicLong sessionBytes = new AtomicLong(0L);
        final long startMs = System.currentTimeMillis();
        final AtomicLong lastEmitMs = new AtomicLong(0L);
        final AtomicLong lastSaveMs = new AtomicLong(System.currentTimeMillis());
        final AtomicReference<Throwable> firstError = new AtomicReference<>(null);

        ExecutorService pool = Executors.newFixedThreadPool(DOWNLOAD_THREADS);
        List<Future<?>> futures = new ArrayList<>();

        try {
            for (int idx = 0; idx < DOWNLOAD_THREADS; idx++) {
                final int threadIdx = idx;
                futures.add(pool.submit(() -> {
                    long cur = chunks[threadIdx][2];
                    long end = chunks[threadIdx][1];
                    if (cur > end) return;

                    int retries = 0;
                    while (cur <= end && !cancelRequested.get() && firstError.get() == null) {
                        HttpURLConnection conn = null;
                        try {
                            conn = openConnectionWithRedirects(resolvedUrl, "bytes=" + cur + "-" + end);
                            int code = conn.getResponseCode();
                            if (code != 206 && code != 200) {
                                throw new IllegalStateException("分片下载失败（HTTP " + code + "）");
                            }
                            try (InputStream is = new BufferedInputStream(conn.getInputStream(), 65536);
                                 RandomAccessFile raf = new RandomAccessFile(partFile, "rw")) {
                                raf.seek(cur);
                                byte[] buf = new byte[65536];
                                int n;
                                while ((n = is.read(buf)) > 0) {
                                    if (cancelRequested.get() || firstError.get() != null) {
                                        break;
                                    }
                                    long remain = end - cur + 1;
                                    int toWrite = (int) Math.min(n, remain);
                                    if (toWrite <= 0) break;
                                    raf.write(buf, 0, toWrite);
                                    cur += toWrite;
                                    chunks[threadIdx][2] = cur;
                                    long curFileDone = fileDone.addAndGet(toWrite);
                                    long sess = sessionBytes.addAndGet(toWrite);

                                    long now = System.currentTimeMillis();
                                    long prevSave = lastSaveMs.get();
                                    if (now - prevSave >= 2000 && lastSaveMs.compareAndSet(prevSave, now)) {
                                        saveChunksState(chunksFile, fileSize, chunks);
                                    }
                                    long prevEmit = lastEmitMs.get();
                                    if (listener != null && (now - prevEmit >= 280) && lastEmitMs.compareAndSet(prevEmit, now)) {
                                        long totalNow = baseDoneBeforeFile + curFileDone;
                                        int pct = (int) Math.min(99, (totalNow * 100L) / Math.max(1L, modelTotalBytes));
                                        long elapsed = Math.max(200L, now - startMs);
                                        long speed = (sess * 1000L) / elapsed;
                                        listener.onProgress(modelId, totalNow, modelTotalBytes, pct, fileName, "downloading", speed, DOWNLOAD_THREADS);
                                    }
                                    if (cur > end) break;
                                }
                            }
                            retries = 0;
                        } catch (Throwable t) {
                            if (cancelRequested.get()) return;
                            retries++;
                            if (retries > 3) {
                                firstError.compareAndSet(null, t);
                                return;
                            }
                            try { Thread.sleep(600L * retries); } catch (InterruptedException ignored) { return; }
                        } finally {
                            if (conn != null) conn.disconnect();
                            chunks[threadIdx][2] = cur;
                        }
                    }
                }));
            }

            for (Future<?> f : futures) {
                try {
                    f.get();
                } catch (Exception ignored) {}
            }
        } finally {
            pool.shutdownNow();
            saveChunksState(chunksFile, fileSize, chunks);
        }

        if (cancelRequested.get()) {
            throw new InterruptedException("已取消下载");
        }
        Throwable err = firstError.get();
        if (err != null) {
            if (err instanceof Exception) throw (Exception) err;
            throw new RuntimeException(err);
        }
        if (chunksFile.exists()) chunksFile.delete();
    }

    private void downloadFileSingleThread(
            String modelId,
            String fileName,
            String fileUrl,
            long knownSize,
            File partFile,
            long baseDoneBeforeFile,
            long modelTotalBytes,
            ProgressListener listener
    ) throws Exception {
        long existingPart = partFile.exists() ? partFile.length() : 0L;
        if (knownSize > 0 && existingPart > knownSize) {
            partFile.delete();
            existingPart = 0L;
        }
        HttpURLConnection conn = null;
        try {
            String range = existingPart > 0 ? ("bytes=" + existingPart + "-") : null;
            conn = openConnectionWithRedirects(fileUrl, range);
            int code = conn.getResponseCode();
            boolean append = (code == 206 && existingPart > 0);
            if (code != 200 && code != 206) {
                throw new IllegalStateException("下载 " + fileName + " 失败（HTTP " + code + "）");
            }
            if (!append) existingPart = 0L;

            long fileBaseDone = baseDoneBeforeFile + existingPart;
            long sessionBytes = 0L;
            long startMs = System.currentTimeMillis();
            long lastEmitMs = 0L;
            try (InputStream is = new BufferedInputStream(conn.getInputStream(), 65536);
                 FileOutputStream fos = new FileOutputStream(partFile, append)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = is.read(buf)) > 0) {
                    if (cancelRequested.get()) {
                        throw new InterruptedException("已取消下载");
                    }
                    fos.write(buf, 0, n);
                    fileBaseDone += n;
                    sessionBytes += n;
                    long now = System.currentTimeMillis();
                    if (listener != null && (now - lastEmitMs >= 280)) {
                        lastEmitMs = now;
                        int pct = (int) Math.min(99, (fileBaseDone * 100L) / Math.max(1L, modelTotalBytes));
                        long elapsed = Math.max(200L, now - startMs);
                        long speed = (sessionBytes * 1000L) / elapsed;
                        listener.onProgress(modelId, fileBaseDone, modelTotalBytes, pct, fileName, "downloading", speed, 1);
                    }
                }
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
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
            File dir = getDownloadModelDir(modelId);
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IllegalStateException("无法创建模型目录：" + dir.getAbsolutePath());
            }
            File marker = new File(dir, ".ready");
            if (marker.exists()) marker.delete();

            if (listener != null) {
                listener.onProgress(modelId, 0L, spec.approxBytes, 0, "正在获取文件清单...", "fetching", 0L, DOWNLOAD_THREADS);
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
                        listener.onProgress(modelId, downloadedSoFar, totalBytes, pct, rf.path, "downloading", 0L, DOWNLOAD_THREADS);
                    }
                    continue;
                }

                File part = new File(dir, rf.path + ".part");
                File chunksFile = new File(dir, rf.path + ".chunks");
                String encodedPath = URLEncoder.encode(rf.path, "UTF-8").replace("+", "%20").replace("%2F", "/");
                String fileUrl = "https://modelscope.cn/models/" + spec.repo + "/resolve/master/" + encodedPath;

                if (rf.size >= MULTITHREAD_THRESHOLD) {
                    ProbeResult probe = probeRangeSupport(fileUrl, rf.size);
                    if (probe.rangeSupported && probe.totalSize >= MULTITHREAD_THRESHOLD) {
                        downloadFileMultiThread(
                                modelId,
                                rf.path,
                                probe.finalUrl,
                                probe.totalSize,
                                part,
                                chunksFile,
                                downloadedSoFar,
                                totalBytes,
                                listener
                        );
                    } else {
                        downloadFileSingleThread(
                                modelId,
                                rf.path,
                                probe.finalUrl,
                                probe.totalSize > 0 ? probe.totalSize : rf.size,
                                part,
                                downloadedSoFar,
                                totalBytes,
                                listener
                        );
                    }
                } else {
                    downloadFileSingleThread(
                            modelId,
                            rf.path,
                            fileUrl,
                            rf.size,
                            part,
                            downloadedSoFar,
                            totalBytes,
                            listener
                    );
                }

                if (target.exists()) target.delete();
                if (!part.renameTo(target)) {
                    throw new IllegalStateException("保存模型文件失败：" + rf.path);
                }
                downloadedSoFar += (rf.size > 0 ? rf.size : target.length());
            }

            sanitizeConfigJson(dir);

            try (FileOutputStream fos = new FileOutputStream(marker)) {
                fos.write(String.valueOf(System.currentTimeMillis()).getBytes(StandardCharsets.UTF_8));
            }
            if (listener != null) {
                listener.onProgress(modelId, totalBytes, totalBytes, 100, "下载完成", "completed", 0L, DOWNLOAD_THREADS);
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
            try (InputStream is = new BufferedInputStream(new FileInputStream(cfgFile))) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = is.read(buf)) > 0) baos.write(buf, 0, n);
            }
            JSONObject obj = new JSONObject(baos.toString("UTF-8"));
            boolean modified = false;
            String emb = obj.optString("embedding_file", "");
            if (!emb.isEmpty() && !new File(dir, emb).exists()) {
                obj.remove("embedding_file");
                modified = true;
            }
            JSONObject jinja = obj.optJSONObject("jinja");
            if (jinja != null) {
                JSONObject ctx = jinja.optJSONObject("context");
                if (ctx != null && ctx.optBoolean("enable_thinking", false)) {
                    ctx.put("enable_thinking", false);
                    modified = true;
                }
            }
            if (modified) {
                try (FileOutputStream fos = new FileOutputStream(cfgFile)) {
                    fos.write(obj.toString(2).getBytes(StandardCharsets.UTF_8));
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "sanitizeConfigJson skipped", e);
        }
    }

    public synchronized String analyzeImage(String modelId, Bitmap bitmap, String prompt, int maxTokens) throws Exception {
        return analyzeImage(modelId, bitmap, prompt, maxTokens, 512);
    }

    public synchronized String analyzeImage(String modelId, Bitmap bitmap, String prompt, int maxTokens, int maxSideHint) throws Exception {
        if (!nativeReady) {
            throw new IllegalStateException("离线大模型引擎未就绪：" + (nativeLoadError != null ? nativeLoadError : "请安装最新 APK"));
        }
        if (!MODELS.containsKey(modelId)) {
            throw new IllegalArgumentException("未知模型：" + modelId);
        }
        File modelDir = resolveExistingModelDir(modelId);
        if (modelDir == null) {
            throw new IllegalStateException("模型尚未下载完成，请先在「设置」中下载");
        }

        sanitizeConfigJson(modelDir);

        String[] reqFiles = new String[]{
                "config.json", "llm_config.json", "llm.mnn", "llm.mnn.weight",
                "visual.mnn", "visual.mnn.weight"
        };
        for (String rf : reqFiles) {
            File f = new File(modelDir, rf);
            if (!f.exists() || f.length() <= 0L) {
                throw new IllegalStateException("模型文件缺失或为空（" + rf + "），请到「设置」中删除后重新下载");
            }
            if (!f.canRead()) {
                throw new IllegalStateException("无权限读取模型文件（" + rf + "），请到「设置」中开启文件存储权限");
            }
        }
        File tokTxt = new File(modelDir, "tokenizer.txt");
        File tokMtok = new File(modelDir, "tokenizer.mtok");
        boolean hasTok = (tokTxt.exists() && tokTxt.canRead() && tokTxt.length() > 100L)
                || (tokMtok.exists() && tokMtok.canRead() && tokMtok.length() > 100L);
        if (!hasTok) {
            throw new IllegalStateException("模型分词器文件缺失（tokenizer.txt / tokenizer.mtok），请到「设置」中删除后重新下载");
        }

        File cfgFile = new File(modelDir, "config.json");
        File tmpDir = new File(context.getCacheDir(), "mnn_vlm_tmp");
        if (!tmpDir.exists() && !tmpDir.mkdirs()) {
            throw new IllegalStateException("无法创建推理缓存目录：" + tmpDir.getAbsolutePath());
        }

        if (!modelId.equals(loadedModelId)) {
            int cores = Runtime.getRuntime().availableProcessors();
            int threads = cores >= 8 ? 6 : Math.max(4, cores - 2);
            boolean disableThinking = modelId.startsWith("qwen3.5");
            String loadRes = nativeLoadModel(cfgFile.getAbsolutePath(), tmpDir.getAbsolutePath(), threads, disableThinking);
            if (!"OK".equals(loadRes)) {
                loadedModelId = null;
                long availMb = -1L;
                try {
                    ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
                    if (am != null) {
                        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                        am.getMemoryInfo(mi);
                        availMb = mi.availMem / (1024L * 1024L);
                    }
                } catch (Exception ignored) {}
                String detail = (loadRes != null && !loadRes.isEmpty()) ? loadRes : "unknown";
                throw new IllegalStateException(
                        "加载离线模型失败 [" + detail + "]（可用内存 " + availMb + "MB，存储授权="
                                + hasPersistentStorageAccess() + "，目录=" + modelDir.getName() + "）"
                );
            }
            loadedModelId = modelId;
        }

        File imgFile = new File(tmpDir, "input.jpg");
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        int maxSide = Math.min(896, Math.max(320, maxSideHint));
        Bitmap scaled = bitmap;
        if (w > maxSide || h > maxSide) {
            float ratio = Math.min((float) maxSide / w, (float) maxSide / h);
            scaled = Bitmap.createScaledBitmap(bitmap, Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)), true);
        }
        try (FileOutputStream fos = new FileOutputStream(imgFile)) {
            scaled.compress(Bitmap.CompressFormat.JPEG, 84, fos);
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

    public void cancelInference() {
        if (nativeReady) {
            nativeCancelInference();
        }
    }

    public synchronized void releaseModel() {
        if (nativeReady) {
            nativeReleaseModel();
        }
        loadedModelId = null;
    }
}
