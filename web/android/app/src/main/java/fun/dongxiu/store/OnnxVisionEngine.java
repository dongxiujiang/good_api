package fun.dongxiu.store;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

/**
 * 纯端侧 ONNX Runtime 视觉引擎：
 * 1. SKU-110K YOLO11n (640x640) 多商品货架目标检测
 * 2. PP-OCRv5 Mobile ONNX (Det + Rec) 中文包装文字检测与识别
 */
public class OnnxVisionEngine {
    private static final String ASSET_DIR = "models";
    private static final String YOLO_MODEL = "sku110k-yolo11-n640.onnx";
    private static final String GENERAL_YOLO_MODEL = "yolo11n_640.onnx";
    private static final String DET_MODEL = "ppocrv5_det.onnx";
    private static final String REC_MODEL = "ppocrv5_rec.onnx";
    private static final String DICT_FILE = "ppocrv5_dict.txt";

    private static final int YOLO_SIZE = 640;
    private static final int DET_MAX_SIDE = 736;
    private static final int REC_HEIGHT = 48;
    private static final int REC_MAX_WIDTH = 640;

    private static final float[] IMAGENET_MEAN = new float[]{0.485f, 0.456f, 0.406f};
    private static final float[] IMAGENET_STD = new float[]{0.229f, 0.224f, 0.225f};

    public static class ProductBox {
        public float x1;
        public float y1;
        public float x2;
        public float y2;
        public float confidence;
        public int classId;

        public ProductBox(float x1, float y1, float x2, float y2, float confidence) {
            this(x1, y1, x2, y2, confidence, -1);
        }

        public ProductBox(float x1, float y1, float x2, float y2, float confidence, int classId) {
            this.x1 = x1;
            this.y1 = y1;
            this.x2 = x2;
            this.y2 = y2;
            this.confidence = confidence;
            this.classId = classId;
        }
    }

    public static class OcrLine {
        public String text;
        public float confidence;
        public int left;
        public int top;
        public int width;
        public int height;

        public OcrLine(String text, float confidence, int left, int top, int width, int height) {
            this.text = text;
            this.confidence = confidence;
            this.left = left;
            this.top = top;
            this.width = width;
            this.height = height;
        }
    }

    private final Context appContext;
    private OrtEnvironment env;
    private OrtSession yoloSession;
    private OrtSession generalYoloSession;
    private OrtSession detSession;
    private OrtSession recSession;
    private String yoloInputName;
    private String generalYoloInputName;
    private String detInputName;
    private String recInputName;
    private List<String> vocab;

    public OnnxVisionEngine(Context context) {
        this.appContext = context.getApplicationContext();
    }

    private File ensureModelFile(String filename) throws Exception {
        File outDir = new File(appContext.getFilesDir(), "onnx_models_v1");
        if (!outDir.exists() && !outDir.mkdirs()) {
            throw new IllegalStateException("无法创建模型缓存目录");
        }
        File outFile = new File(outDir, filename);
        String assetPath = ASSET_DIR + "/" + filename;

        long assetLen = -1;
        try {
            assetLen = appContext.getAssets().openFd(assetPath).getLength();
        } catch (Exception ignored) {
            // 压缩资产无法 openFd 时按文件是否存在校验
        }
        if (outFile.exists() && outFile.length() > 1024 && (assetLen < 0 || outFile.length() == assetLen)) {
            return outFile;
        }
        File tmpFile = new File(outDir, filename + ".tmp");
        try (InputStream is = appContext.getAssets().open(assetPath);
             FileOutputStream fos = new FileOutputStream(tmpFile)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = is.read(buf)) > 0) {
                fos.write(buf, 0, n);
            }
            fos.flush();
        }
        if (outFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            outFile.delete();
        }
        if (!tmpFile.renameTo(outFile)) {
            throw new IllegalStateException("模型文件落盘失败: " + filename);
        }
        return outFile;
    }

    private synchronized void ensureEnv() {
        if (env == null) {
            env = OrtEnvironment.getEnvironment();
        }
    }

    private OrtSession.SessionOptions buildSessionOptions() throws Exception {
        OrtSession.SessionOptions opts = new OrtSession.SessionOptions();
        int threads = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors() / 2));
        opts.setIntraOpNumThreads(threads);
        opts.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.BASIC_OPT);
        return opts;
    }

    private synchronized void ensureYolo() throws Exception {
        ensureEnv();
        if (yoloSession == null) {
            File f = ensureModelFile(YOLO_MODEL);
            try (OrtSession.SessionOptions opts = buildSessionOptions()) {
                yoloSession = env.createSession(f.getAbsolutePath(), opts);
                yoloInputName = yoloSession.getInputNames().iterator().next();
            }
        }
    }

    private synchronized void ensureGeneralYolo() throws Exception {
        ensureEnv();
        if (generalYoloSession == null) {
            File f = ensureModelFile(GENERAL_YOLO_MODEL);
            try (OrtSession.SessionOptions opts = buildSessionOptions()) {
                generalYoloSession = env.createSession(f.getAbsolutePath(), opts);
                generalYoloInputName = generalYoloSession.getInputNames().iterator().next();
            }
        }
    }

    private synchronized void ensureOcr() throws Exception {
        ensureEnv();
        if (vocab == null) {
            List<String> chars = new ArrayList<>(18400);
            chars.add(""); // index 0 = CTC blank
            try (InputStream is = appContext.getAssets().open(ASSET_DIR + "/" + DICT_FILE);
                 BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    chars.add(line);
                }
            }
            chars.add(" "); // 尾随空格 token (18384)
            vocab = chars;
        }
        if (detSession == null) {
            File f = ensureModelFile(DET_MODEL);
            try (OrtSession.SessionOptions opts = buildSessionOptions()) {
                detSession = env.createSession(f.getAbsolutePath(), opts);
                detInputName = detSession.getInputNames().iterator().next();
            }
        }
        if (recSession == null) {
            File f = ensureModelFile(REC_MODEL);
            try (OrtSession.SessionOptions opts = buildSessionOptions()) {
                recSession = env.createSession(f.getAbsolutePath(), opts);
                recInputName = recSession.getInputNames().iterator().next();
            }
        }
    }

    private static class YoloInput {
        final float[] data;
        final float scale;
        final int padX;
        final int padY;
        final int origW;
        final int origH;

        YoloInput(float[] data, float scale, int padX, int padY, int origW, int origH) {
            this.data = data;
            this.scale = scale;
            this.padX = padX;
            this.padY = padY;
            this.origW = origW;
            this.origH = origH;
        }
    }

    private YoloInput prepareYoloInput(Bitmap src) {
        int origW = src.getWidth();
        int origH = src.getHeight();
        float scale = Math.min((float) YOLO_SIZE / origW, (float) YOLO_SIZE / origH);
        int newW = Math.max(1, Math.round(origW * scale));
        int newH = Math.max(1, Math.round(origH * scale));
        int padX = (YOLO_SIZE - newW) / 2;
        int padY = (YOLO_SIZE - newH) / 2;

        Bitmap letterbox = Bitmap.createBitmap(YOLO_SIZE, YOLO_SIZE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(letterbox);
        canvas.drawColor(Color.rgb(114, 114, 114));
        Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
        canvas.drawBitmap(src, null, new Rect(padX, padY, padX + newW, padY + newH), paint);

        int[] pixels = new int[YOLO_SIZE * YOLO_SIZE];
        letterbox.getPixels(pixels, 0, YOLO_SIZE, 0, 0, YOLO_SIZE, YOLO_SIZE);
        letterbox.recycle();

        int planeSize = YOLO_SIZE * YOLO_SIZE;
        float[] inputData = new float[3 * planeSize];
        for (int i = 0; i < planeSize; i++) {
            int p = pixels[i];
            inputData[i] = ((p >> 16) & 0xFF) / 255.0f;
            inputData[planeSize + i] = ((p >> 8) & 0xFF) / 255.0f;
            inputData[2 * planeSize + i] = (p & 0xFF) / 255.0f;
        }
        return new YoloInput(inputData, scale, padX, padY, origW, origH);
    }

    private static boolean isIgnoredGeneralClass(int clsIdx) {
        // 过滤人物与大背景家具，避免拍桌面散放物品时把整张桌子/背景框成单个大框
        return clsIdx == 0   // person
                || clsIdx == 13 // bench
                || clsIdx == 56 // chair
                || clsIdx == 57 // couch
                || clsIdx == 59 // bed
                || clsIdx == 60 // dining table
                || clsIdx == 61; // toilet
    }

    /**
     * 使用 SKU-110K YOLO11n 检测图中所有零售商品外框
     */
    public List<ProductBox> detectProducts(Bitmap src, float confThresh, float iouThresh, int maxBoxes) throws Exception {
        ensureYolo();
        YoloInput inp = prepareYoloInput(src);

        List<ProductBox> candidates = new ArrayList<>();
        try (OnnxTensor inputTensor = OnnxTensor.createTensor(
                env, FloatBuffer.wrap(inp.data), new long[]{1, 3, YOLO_SIZE, YOLO_SIZE});
             OrtSession.Result result = yoloSession.run(Collections.singletonMap(yoloInputName, inputTensor))) {
            float[][][] out = (float[][][]) result.get(0).getValue(); // [1, 5, 8400]
            float[][] rows = out[0];
            int numAnchors = rows[0].length;
            float minSide = Math.max(18f, Math.min(inp.origW, inp.origH) * 0.022f);

            for (int i = 0; i < numAnchors; i++) {
                float conf = rows[4][i];
                if (conf < confThresh) continue;
                float cx = rows[0][i];
                float cy = rows[1][i];
                float bw = rows[2][i];
                float bh = rows[3][i];

                float x1 = (cx - bw * 0.5f - inp.padX) / inp.scale;
                float y1 = (cy - bh * 0.5f - inp.padY) / inp.scale;
                float x2 = (cx + bw * 0.5f - inp.padX) / inp.scale;
                float y2 = (cy + bh * 0.5f - inp.padY) / inp.scale;

                x1 = Math.max(0f, Math.min(inp.origW - 1f, x1));
                y1 = Math.max(0f, Math.min(inp.origH - 1f, y1));
                x2 = Math.max(0f, Math.min(inp.origW, x2));
                y2 = Math.max(0f, Math.min(inp.origH, y2));

                if ((x2 - x1) < minSide || (y2 - y1) < minSide) continue;
                candidates.add(new ProductBox(x1, y1, x2, y2, conf));
            }
        }

        return nmsAndSortBoxes(candidates, iouThresh, maxBoxes, inp.origW, inp.origH, false);
    }

    /**
     * 使用通用 COCO 80 类 YOLO11n 检测散放桌面/地面物品（非货架场景兜底）
     */
    public List<ProductBox> detectGeneralObjects(Bitmap src, float confThresh, float iouThresh, int maxBoxes) throws Exception {
        ensureGeneralYolo();
        YoloInput inp = prepareYoloInput(src);

        List<ProductBox> candidates = new ArrayList<>();
        try (OnnxTensor inputTensor = OnnxTensor.createTensor(
                env, FloatBuffer.wrap(inp.data), new long[]{1, 3, YOLO_SIZE, YOLO_SIZE});
             OrtSession.Result result = generalYoloSession.run(Collections.singletonMap(generalYoloInputName, inputTensor))) {
            float[][][] out = (float[][][]) result.get(0).getValue(); // [1, 84, 8400]
            float[][] rows = out[0];
            int numClasses = rows.length - 4;
            int numAnchors = rows[0].length;
            float minSide = Math.max(20f, Math.min(inp.origW, inp.origH) * 0.025f);

            for (int i = 0; i < numAnchors; i++) {
                int bestCls = -1;
                float bestConf = confThresh;
                for (int c = 0; c < numClasses; c++) {
                    float sc = rows[4 + c][i];
                    if (sc >= bestConf) {
                        bestConf = sc;
                        bestCls = c;
                    }
                }
                if (bestCls < 0) continue;

                float cx = rows[0][i];
                float cy = rows[1][i];
                float bw = rows[2][i];
                float bh = rows[3][i];

                float x1 = (cx - bw * 0.5f - inp.padX) / inp.scale;
                float y1 = (cy - bh * 0.5f - inp.padY) / inp.scale;
                float x2 = (cx + bw * 0.5f - inp.padX) / inp.scale;
                float y2 = (cy + bh * 0.5f - inp.padY) / inp.scale;

                x1 = Math.max(0f, Math.min(inp.origW - 1f, x1));
                y1 = Math.max(0f, Math.min(inp.origH - 1f, y1));
                x2 = Math.max(0f, Math.min(inp.origW, x2));
                y2 = Math.max(0f, Math.min(inp.origH, y2));

                if ((x2 - x1) < minSide || (y2 - y1) < minSide) continue;
                candidates.add(new ProductBox(x1, y1, x2, y2, bestConf, bestCls));
            }
        }

        return nmsAndSortBoxes(candidates, iouThresh, maxBoxes, inp.origW, inp.origH, true);
    }

    /**
     * 场景自适应融合 + 背景/办公设备干扰过滤：
     * 1. 仅当 SKU-110K 高置信度框 (>=0.45) 达到 >=5 个时判定为货架场景；非货架杂乱桌面将 SKU 门槛提升到 0.55，消除 90% 杂物误框。
     * 2. 自动剔除落在人、桌子、椅子、沙发、床以及电脑/屏幕/键盘/鼠标内部的低置信度 SKU 碎片框。
     */
    public List<ProductBox> filterKeyboardNoise(
            List<ProductBox> skuBoxes,
            List<ProductBox> generalBoxes,
            int origW,
            int origH
    ) {
        List<ProductBox> officeDevices = new ArrayList<>();
        List<ProductBox> bgMasks = new ArrayList<>();
        List<ProductBox> foregroundGeneral = new ArrayList<>();
        if (generalBoxes != null) {
            for (ProductBox b : generalBoxes) {
                if (isIgnoredGeneralClass(b.classId)) {
                    bgMasks.add(b);
                } else if (b.classId == 62 || b.classId == 63 || b.classId == 64 || b.classId == 65 || b.classId == 66) {
                    officeDevices.add(b);
                } else {
                    foregroundGeneral.add(b);
                }
            }
        }

        int highConfSku = 0;
        if (skuBoxes != null) {
            for (ProductBox sb : skuBoxes) {
                if (sb.confidence >= 0.45f) highConfSku++;
            }
        }
        boolean isShelfScene = highConfSku >= 5;
        float skuMinConf = isShelfScene ? 0.25f : 0.55f;

        List<ProductBox> cleanedSku = new ArrayList<>();
        if (skuBoxes != null) {
            for (ProductBox sb : skuBoxes) {
                if (sb.confidence < skuMinConf) continue;
                boolean isNoise = false;
                float cx = (sb.x1 + sb.x2) * 0.5f;
                float cy = (sb.y1 + sb.y2) * 0.5f;
                float sArea = Math.max(1f, (sb.x2 - sb.x1) * (sb.y2 - sb.y1));
                for (ProductBox od : officeDevices) {
                    float odArea = Math.max(1f, (od.x2 - od.x1) * (od.y2 - od.y1));
                    boolean centerInside = cx >= od.x1 && cx <= od.x2 && cy >= od.y1 && cy <= od.y2;
                    if ((centerInside && (sArea / odArea) < 0.28f) || computeIoU(sb, od) > 0.45f || computeIoAMin(sb, od) > 0.70f) {
                        isNoise = true;
                        break;
                    }
                }
                if (!isNoise && !isShelfScene) {
                    for (ProductBox bg : bgMasks) {
                        if (computeIoAMin(sb, bg) > 0.65f) {
                            isNoise = true;
                            break;
                        }
                    }
                }
                if (!isNoise) {
                    cleanedSku.add(sb);
                }
            }
        }

        List<ProductBox> combined = new ArrayList<>(cleanedSku);
        combined.addAll(foregroundGeneral);

        if (combined.isEmpty() && !officeDevices.isEmpty()) {
            combined.addAll(officeDevices);
        }
        return combined;
    }

    public List<ProductBox> mergeAndSortBoxes(
            List<ProductBox> primary,
            List<ProductBox> secondary,
            float iouThresh,
            int maxBoxes,
            int origW,
            int origH
    ) {
        List<ProductBox> combined = new ArrayList<>();
        if (primary != null) combined.addAll(primary);
        if (secondary != null) combined.addAll(secondary);
        return nmsAndSortBoxes(combined, iouThresh, maxBoxes, origW, origH, true);
    }

    private List<ProductBox> nmsAndSortBoxes(
            List<ProductBox> candidates,
            float iouThresh,
            int maxBoxes,
            int origW,
            int origH,
            boolean dropGiantContainer
    ) {
        Collections.sort(candidates, (a, b) -> Float.compare(b.confidence, a.confidence));
        List<ProductBox> kept = new ArrayList<>();
        for (ProductBox box : candidates) {
            boolean suppressed = false;
            for (ProductBox k : kept) {
                if (computeIoU(box, k) > iouThresh || (dropGiantContainer && computeIoAMin(box, k) > 0.65f)) {
                    suppressed = true;
                    break;
                }
            }
            if (!suppressed) {
                kept.add(box);
                if (kept.size() >= maxBoxes) break;
            }
        }

        // 若存在多个有效目标，剔除占满整张图 (>82% 面积) 的背景大框
        if (dropGiantContainer && kept.size() >= 2) {
            float imgArea = Math.max(1f, (float) origW * origH);
            List<ProductBox> filtered = new ArrayList<>(kept.size());
            for (ProductBox b : kept) {
                float area = (b.x2 - b.x1) * (b.y2 - b.y1);
                if (area / imgArea <= 0.82f) {
                    filtered.add(b);
                }
            }
            if (!filtered.isEmpty()) {
                kept = filtered;
            }
        }

        // 按货架/画面阅读顺序排序：先按行（Y 中心分桶），同行内从左到右
        final float rowBucket = Math.max(40f, origH * 0.12f);
        Collections.sort(kept, (a, b) -> {
            int rowA = (int) (((a.y1 + a.y2) * 0.5f) / rowBucket);
            int rowB = (int) (((b.y1 + b.y2) * 0.5f) / rowBucket);
            if (rowA != rowB) return Integer.compare(rowA, rowB);
            return Float.compare(a.x1, b.x1);
        });

        return kept;
    }

    private static float computeIoU(ProductBox a, ProductBox b) {
        float xx1 = Math.max(a.x1, b.x1);
        float yy1 = Math.max(a.y1, b.y1);
        float xx2 = Math.min(a.x2, b.x2);
        float yy2 = Math.min(a.y2, b.y2);
        float w = Math.max(0f, xx2 - xx1);
        float h = Math.max(0f, yy2 - yy1);
        float inter = w * h;
        if (inter <= 0f) return 0f;
        float areaA = Math.max(1f, (a.x2 - a.x1) * (a.y2 - a.y1));
        float areaB = Math.max(1f, (b.x2 - b.x1) * (b.y2 - b.y1));
        return inter / (areaA + areaB - inter);
    }

    private static float computeIoAMin(ProductBox a, ProductBox b) {
        float xx1 = Math.max(a.x1, b.x1);
        float yy1 = Math.max(a.y1, b.y1);
        float xx2 = Math.min(a.x2, b.x2);
        float yy2 = Math.min(a.y2, b.y2);
        float w = Math.max(0f, xx2 - xx1);
        float h = Math.max(0f, yy2 - yy1);
        float inter = w * h;
        if (inter <= 0f) return 0f;
        float areaA = Math.max(1f, (a.x2 - a.x1) * (a.y2 - a.y1));
        float areaB = Math.max(1f, (b.x2 - b.x1) * (b.y2 - b.y1));
        return inter / Math.min(areaA, areaB);
    }

    /**
     * 使用 PP-OCRv5 Mobile ONNX (Det + Rec) 识别图像中的中文/英文文字行
     */
    public List<OcrLine> recognizeText(Bitmap src) throws Exception {
        ensureOcr();
        List<Rect> boxes = detectTextBoxes(src);
        List<OcrLine> lines = new ArrayList<>();
        if (boxes.isEmpty()) {
            return lines;
        }

        int imgW = src.getWidth();
        int imgH = src.getHeight();
        int limit = Math.min(boxes.size(), 32);

        for (int i = 0; i < limit; i++) {
            Rect r = boxes.get(i);
            int x1 = Math.max(0, Math.min(imgW - 1, r.left));
            int y1 = Math.max(0, Math.min(imgH - 1, r.top));
            int x2 = Math.max(x1 + 1, Math.min(imgW, r.right));
            int y2 = Math.max(y1 + 1, Math.min(imgH, r.bottom));
            int cw = x2 - x1;
            int ch = y2 - y1;
            if (cw < 6 || ch < 6) continue;

            Bitmap crop = Bitmap.createBitmap(src, x1, y1, cw, ch);
            try {
                RecResult rec;
                // 瓶装饮料/烟盒常见的竖排中文（高宽比 > 1.35）：优先逆时针旋转 90° 识别完整竖排字
                if (ch > cw * 1.35f) {
                    Bitmap rotated = rotateBitmap(crop, -90f);
                    try {
                        rec = recognizeLineBitmap(rotated);
                    } finally {
                        if (!rotated.isRecycled()) rotated.recycle();
                    }
                    if (rec.text.isEmpty() || rec.score < 0.55f) {
                        RecResult upRec = recognizeLineBitmap(crop);
                        if (!upRec.text.isEmpty() && (upRec.text.length() > rec.text.length() || upRec.score > rec.score + 0.08f)) {
                            rec = upRec;
                        }
                    }
                } else {
                    rec = recognizeLineBitmap(crop);
                }
                if (!rec.text.isEmpty() && rec.score >= 0.42f) {
                    lines.add(new OcrLine(rec.text, rec.score, x1, y1, cw, ch));
                }
            } finally {
                if (!crop.isRecycled()) crop.recycle();
            }
        }
        return lines;
    }

    private List<Rect> detectTextBoxes(Bitmap src) throws Exception {
        int origW = src.getWidth();
        int origH = src.getHeight();
        float ratio = 1.0f;
        int maxSide = Math.max(origW, origH);
        // 货架单瓶裁剪图往往较小，放大到至少 320px 再进 DBNet，避免小图被压成 32px 丢字
        if (maxSide < 320) {
            ratio = 320f / Math.max(1, maxSide);
        } else if (maxSide > DET_MAX_SIDE) {
            ratio = (float) DET_MAX_SIDE / maxSide;
        }
        int targetW = Math.max(64, Math.round((origW * ratio) / 32f) * 32);
        int targetH = Math.max(64, Math.round((origH * ratio) / 32f) * 32);

        Bitmap resized = Bitmap.createScaledBitmap(src, targetW, targetH, true);
        int[] pixels = new int[targetW * targetH];
        resized.getPixels(pixels, 0, targetW, 0, 0, targetW, targetH);
        if (resized != src && !resized.isRecycled()) {
            resized.recycle();
        }

        int planeSize = targetW * targetH;
        float[] inputData = new float[3 * planeSize];
        for (int i = 0; i < planeSize; i++) {
            int p = pixels[i];
            float r = ((p >> 16) & 0xFF) / 255.0f;
            float g = ((p >> 8) & 0xFF) / 255.0f;
            float b = (p & 0xFF) / 255.0f;
            inputData[i] = (r - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
            inputData[planeSize + i] = (g - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
            inputData[2 * planeSize + i] = (b - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
        }

        float[][] probMap;
        try (OnnxTensor inputTensor = OnnxTensor.createTensor(
                env, FloatBuffer.wrap(inputData), new long[]{1, 3, targetH, targetW});
             OrtSession.Result result = detSession.run(Collections.singletonMap(detInputName, inputTensor))) {
            float[][][][] out = (float[][][][]) result.get(0).getValue(); // [1, 1, H, W]
            probMap = out[0][0];
        }

        return extractBoxesFromProbMap(probMap, targetW, targetH, origW, origH);
    }

    /**
     * 纯 Java 连通域提取 DBNet 文本框并做近似 unclip 扩展
     */
    private List<Rect> extractBoxesFromProbMap(float[][] prob, int mapW, int mapH, int origW, int origH) {
        final float thresh = 0.30f;
        final float boxThresh = 0.48f;
        boolean[] visited = new boolean[mapW * mapH];
        int[] queue = new int[mapW * mapH];

        float scaleX = (float) origW / mapW;
        float scaleY = (float) origH / mapH;
        List<Rect> rects = new ArrayList<>();

        for (int y = 0; y < mapH; y++) {
            float[] row = prob[y];
            for (int x = 0; x < mapW; x++) {
                int idx = y * mapW + x;
                if (visited[idx] || row[x] < thresh) continue;

                int head = 0;
                int tail = 0;
                queue[tail++] = idx;
                visited[idx] = true;

                int minX = x, maxX = x, minY = y, maxY = y;
                float sumProb = 0f;
                int count = 0;

                while (head < tail) {
                    int cur = queue[head++];
                    int cy = cur / mapW;
                    int cx = cur - cy * mapW;
                    sumProb += prob[cy][cx];
                    count++;
                    if (cx < minX) minX = cx;
                    if (cx > maxX) maxX = cx;
                    if (cy < minY) minY = cy;
                    if (cy > maxY) maxY = cy;

                    if (cx > 0) {
                        int n = cur - 1;
                        if (!visited[n] && prob[cy][cx - 1] >= thresh) {
                            visited[n] = true;
                            queue[tail++] = n;
                        }
                    }
                    if (cx + 1 < mapW) {
                        int n = cur + 1;
                        if (!visited[n] && prob[cy][cx + 1] >= thresh) {
                            visited[n] = true;
                            queue[tail++] = n;
                        }
                    }
                    if (cy > 0) {
                        int n = cur - mapW;
                        if (!visited[n] && prob[cy - 1][cx] >= thresh) {
                            visited[n] = true;
                            queue[tail++] = n;
                        }
                    }
                    if (cy + 1 < mapH) {
                        int n = cur + mapW;
                        if (!visited[n] && prob[cy + 1][cx] >= thresh) {
                            visited[n] = true;
                            queue[tail++] = n;
                        }
                    }
                }

                if (count < 8) continue;
                float meanProb = sumProb / count;
                if (meanProb < boxThresh) continue;

                int bw = maxX - minX + 1;
                int bh = maxY - minY + 1;
                if (bw < 3 || bh < 3) continue;

                // DBNet unclip 近似外扩
                float shortSide = Math.min(bw, bh);
                float padX = Math.max(3f, shortSide * 0.42f);
                float padY = Math.max(2f, shortSide * 0.34f);

                int ox1 = Math.max(0, Math.round((minX - padX) * scaleX));
                int oy1 = Math.max(0, Math.round((minY - padY) * scaleY));
                int ox2 = Math.min(origW, Math.round((maxX + 1 + padX) * scaleX));
                int oy2 = Math.min(origH, Math.round((maxY + 1 + padY) * scaleY));

                if ((ox2 - ox1) >= 8 && (oy2 - oy1) >= 6) {
                    rects.add(new Rect(ox1, oy1, ox2, oy2));
                }
            }
        }

        Collections.sort(rects, new Comparator<Rect>() {
            @Override
            public int compare(Rect a, Rect b) {
                int dy = Math.abs(a.top - b.top);
                int avgH = Math.max(12, (a.height() + b.height()) / 2);
                if (dy > avgH * 0.5f) {
                    return Integer.compare(a.top, b.top);
                }
                return Integer.compare(a.left, b.left);
            }
        });

        return rects;
    }

    private static class RecResult {
        final String text;
        final float score;

        RecResult(String text, float score) {
            this.text = text;
            this.score = score;
        }
    }

    private RecResult recognizeLineBitmap(Bitmap crop) throws Exception {
        int cw = Math.max(1, crop.getWidth());
        int ch = Math.max(1, crop.getHeight());
        int targetW = Math.max(16, Math.min(REC_MAX_WIDTH, Math.round(cw * ((float) REC_HEIGHT / ch))));

        Bitmap resized = Bitmap.createScaledBitmap(crop, targetW, REC_HEIGHT, true);
        int[] pixels = new int[targetW * REC_HEIGHT];
        resized.getPixels(pixels, 0, targetW, 0, 0, targetW, REC_HEIGHT);
        if (resized != crop && !resized.isRecycled()) {
            resized.recycle();
        }

        int planeSize = targetW * REC_HEIGHT;
        float[] inputData = new float[3 * planeSize];
        for (int i = 0; i < planeSize; i++) {
            int p = pixels[i];
            inputData[i] = (((p >> 16) & 0xFF) / 255.0f - 0.5f) / 0.5f;
            inputData[planeSize + i] = (((p >> 8) & 0xFF) / 255.0f - 0.5f) / 0.5f;
            inputData[2 * planeSize + i] = ((p & 0xFF) / 255.0f - 0.5f) / 0.5f;
        }

        try (OnnxTensor inputTensor = OnnxTensor.createTensor(
                env, FloatBuffer.wrap(inputData), new long[]{1, 3, REC_HEIGHT, targetW});
             OrtSession.Result result = recSession.run(Collections.singletonMap(recInputName, inputTensor))) {
            float[][][] out = (float[][][]) result.get(0).getValue(); // [1, T, 18385]
            float[][] seq = out[0];
            StringBuilder sb = new StringBuilder();
            int prevIdx = 0;
            float scoreSum = 0f;
            int charCount = 0;
            int vocabSize = vocab.size();

            for (float[] step : seq) {
                int bestIdx = 0;
                float bestVal = step[0];
                int len = Math.min(step.length, vocabSize);
                for (int c = 1; c < len; c++) {
                    if (step[c] > bestVal) {
                        bestVal = step[c];
                        bestIdx = c;
                    }
                }
                if (bestIdx != 0 && bestIdx != prevIdx) {
                    String chStr = vocab.get(bestIdx);
                    if (chStr != null && !chStr.isEmpty()) {
                        sb.append(chStr);
                        scoreSum += bestVal;
                        charCount++;
                    }
                }
                prevIdx = bestIdx;
            }
            String text = sb.toString().trim();
            float avgScore = charCount > 0 ? (scoreSum / charCount) : 0f;
            return new RecResult(text, avgScore);
        }
    }

    private static Bitmap rotateBitmap(Bitmap src, float degrees) {
        Matrix m = new Matrix();
        m.postRotate(degrees);
        return Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
    }

    public synchronized void close() {
        try { if (yoloSession != null) yoloSession.close(); } catch (Exception ignored) {}
        try { if (generalYoloSession != null) generalYoloSession.close(); } catch (Exception ignored) {}
        try { if (detSession != null) detSession.close(); } catch (Exception ignored) {}
        try { if (recSession != null) recSession.close(); } catch (Exception ignored) {}
        yoloSession = null;
        generalYoloSession = null;
        detSession = null;
        recSession = null;
    }
}
