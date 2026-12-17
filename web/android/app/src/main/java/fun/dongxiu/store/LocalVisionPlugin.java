package fun.dongxiu.store;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "LocalVision")
public class LocalVisionPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService vlmDownloadExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService vlmInferExecutor = Executors.newSingleThreadExecutor();
    private OnnxVisionEngine onnxEngine;
    private LocalVlmEngine vlmEngine;
    private BarcodeScanner barcodeScanner;

    private synchronized LocalVlmEngine ensureVlmEngine() {
        if (vlmEngine == null) {
            vlmEngine = new LocalVlmEngine(getContext());
        }
        return vlmEngine;
    }

    private synchronized void ensureClients() {
        if (onnxEngine == null) {
            onnxEngine = new OnnxVisionEngine(getContext());
        }
        if (barcodeScanner == null) {
            barcodeScanner = BarcodeScanning.getClient();
        }
    }

    private Bitmap decodeBase64Bitmap(String rawBase64) {
        if (rawBase64 == null || rawBase64.isEmpty()) return null;
        int commaIdx = rawBase64.indexOf(',');
        String cleanBase64 = commaIdx >= 0 ? rawBase64.substring(commaIdx + 1) : rawBase64;
        byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    }

    private String bitmapToDataUrl(Bitmap src, int maxSide, int quality) {
        int w = src.getWidth();
        int h = src.getHeight();
        Bitmap outBmp = src;
        if (w > maxSide || h > maxSide) {
            float ratio = Math.min((float) maxSide / w, (float) maxSide / h);
            int nw = Math.max(1, Math.round(w * ratio));
            int nh = Math.max(1, Math.round(h * ratio));
            outBmp = Bitmap.createScaledBitmap(src, nw, nh, true);
        }
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            outBmp.compress(Bitmap.CompressFormat.JPEG, quality, baos);
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } finally {
            if (outBmp != src && !outBmp.isRecycled()) {
                outBmp.recycle();
            }
        }
    }

    private JSObject runSingleItemAnalysis(Bitmap bitmap, boolean includeLabelsAlways) throws Exception {
        JSObject item = new JSObject();
        item.put("imageWidth", bitmap.getWidth());
        item.put("imageHeight", bitmap.getHeight());

        // 1. PP-OCRv5 Mobile ONNX 文字识别
        List<OnnxVisionEngine.OcrLine> ocrLines = onnxEngine.recognizeText(bitmap);
        JSArray linesArr = new JSArray();
        StringBuilder fullText = new StringBuilder();
        for (OnnxVisionEngine.OcrLine line : ocrLines) {
            if (line.text == null || line.text.trim().isEmpty()) continue;
            if (fullText.length() > 0) fullText.append('\n');
            fullText.append(line.text.trim());

            JSObject lo = new JSObject();
            lo.put("text", line.text.trim());
            lo.put("confidence", line.confidence);
            lo.put("left", line.left);
            lo.put("top", line.top);
            lo.put("width", line.width);
            lo.put("height", line.height);
            lo.put("area", line.width * line.height);
            linesArr.put(lo);
        }
        item.put("lines", linesArr);
        item.put("fullText", fullText.toString());

        // 2. 条码识别
        InputImage inputImage = InputImage.fromBitmap(bitmap, 0);
        JSArray barcodesArr = new JSArray();
        try {
            List<Barcode> barcodes = Tasks.await(barcodeScanner.process(inputImage));
            if (barcodes != null) {
                for (Barcode b : barcodes) {
                    String raw = b.getRawValue();
                    if (raw != null && !raw.trim().isEmpty()) {
                        barcodesArr.put(raw.trim());
                    }
                }
            }
        } catch (Exception ignored) {}
        item.put("barcodes", barcodesArr);

        // 3. PP-ShiTuV2 商品 512 维视觉指纹向量
        JSArray embArr = new JSArray();
        try {
            float[] vec = onnxEngine.extractFeature(bitmap);
            if (vec != null) {
                for (float v : vec) {
                    embArr.put((double) v);
                }
            }
        } catch (Exception ignored) {}
        item.put("embedding", embArr);
        item.put("labels", new JSArray());
        return item;
    }

    /**
     * 单独提取一张商品图的 PP-ShiTuV2 512 维视觉指纹向量（用于多角度样本建库与视频帧检索）
     */
    @PluginMethod
    public void extractEmbedding(PluginCall call) {
        final String rawBase64 = call.getString("base64", "");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("缺少图片数据");
            return;
        }
        executor.execute(() -> {
            Bitmap bitmap = null;
            try {
                bitmap = decodeBase64Bitmap(rawBase64);
                if (bitmap == null) {
                    call.reject("无法解析图片内容");
                    return;
                }
                ensureClients();
                float[] vec = onnxEngine.extractFeature(bitmap);
                JSArray embArr = new JSArray();
                if (vec != null) {
                    for (float v : vec) {
                        embArr.put((double) v);
                    }
                }
                JSObject res = new JSObject();
                res.put("embedding", embArr);
                res.put("dim", embArr.length());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("提取商品指纹失败: " + e.getMessage());
            } finally {
                if (bitmap != null && !bitmap.isRecycled()) {
                    bitmap.recycle();
                }
            }
        });
    }

    /**
     * 单件商品离线识图（已升级为 PP-OCRv5 Mobile ONNX + 条码 + 视觉标签）
     */
    @PluginMethod
    public void analyzeImage(PluginCall call) {
        final String rawBase64 = call.getString("base64", "");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("缺少图片数据");
            return;
        }
        executor.execute(() -> {
            Bitmap bitmap = null;
            try {
                bitmap = decodeBase64Bitmap(rawBase64);
                if (bitmap == null) {
                    call.reject("无法解析图片内容");
                    return;
                }
                ensureClients();
                JSObject result = runSingleItemAnalysis(bitmap, true);
                result.put("engine", "ppocrv5-onnx");
                call.resolve(result);
            } catch (Exception e) {
                call.reject("本地识图失败: " + e.getMessage());
            } finally {
                if (bitmap != null && !bitmap.isRecycled()) {
                    bitmap.recycle();
                }
            }
        });
    }

    /**
     * 一拍多识：SKU-110K YOLO11n 框出图中所有商品 -> 逐框裁剪 -> PP-OCRv5 + 条码识别
     */
    @PluginMethod
    public void detectAndRecognizeAll(PluginCall call) {
        final String rawBase64 = call.getString("base64", "");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("缺少图片数据");
            return;
        }
        final float confThresh = call.getFloat("confThreshold", 0.25f);
        final int maxItems = Math.max(1, Math.min(100, call.getInt("maxItems", 80)));

        executor.execute(() -> {
            Bitmap bitmap = null;
            try {
                bitmap = decodeBase64Bitmap(rawBase64);
                if (bitmap == null) {
                    call.reject("无法解析图片内容");
                    return;
                }
                ensureClients();
                int imgW = bitmap.getWidth();
                int imgH = bitmap.getHeight();

                // 纯 SKU-110K 零售商品主体检测（已移除通用 COCO 与 ML Kit 杂物误框）
                List<OnnxVisionEngine.ProductBox> boxes =
                        onnxEngine.detectProducts(bitmap, confThresh, 0.45f, maxItems);
                String detectorMode = "sku110k";
                if (boxes.isEmpty()) {
                    boxes = onnxEngine.detectProducts(bitmap, 0.16f, 0.45f, maxItems);
                }

                boolean fallbackWholeImage = false;
                if (boxes.isEmpty()) {
                    boxes = new ArrayList<>();
                    boxes.add(new OnnxVisionEngine.ProductBox(0, 0, imgW, imgH, 1.0f));
                    fallbackWholeImage = true;
                    detectorMode = "whole-image";
                }

                JSArray itemsArr = new JSArray();
                for (int i = 0; i < boxes.size(); i++) {
                    OnnxVisionEngine.ProductBox b = boxes.get(i);
                    float bw = b.x2 - b.x1;
                    float bh = b.y2 - b.y1;
                    // 适当外扩 3% 避免边缘文字被切掉
                    int padX = Math.round(bw * 0.03f);
                    int padY = Math.round(bh * 0.03f);
                    int x1 = Math.max(0, Math.round(b.x1) - padX);
                    int y1 = Math.max(0, Math.round(b.y1) - padY);
                    int x2 = Math.min(imgW, Math.round(b.x2) + padX);
                    int y2 = Math.min(imgH, Math.round(b.y2) + padY);
                    int cw = x2 - x1;
                    int ch = y2 - y1;
                    if (cw < 16 || ch < 16) continue;

                    Bitmap crop = Bitmap.createBitmap(bitmap, x1, y1, cw, ch);
                    try {
                        JSObject itemObj = runSingleItemAnalysis(crop, false);
                        itemObj.put("index", itemsArr.length() + 1);
                        itemObj.put("confidence", b.confidence);

                        JSObject boxObj = new JSObject();
                        boxObj.put("x", b.x1 / imgW);
                        boxObj.put("y", b.y1 / imgH);
                        boxObj.put("w", bw / imgW);
                        boxObj.put("h", bh / imgH);
                        itemObj.put("box", boxObj);

                        itemObj.put("cropBase64", bitmapToDataUrl(crop, 480, 82));
                        itemsArr.put(itemObj);
                    } finally {
                        if (!crop.isRecycled()) crop.recycle();
                    }
                }

                JSObject result = new JSObject();
                result.put("imageWidth", imgW);
                result.put("imageHeight", imgH);
                result.put("engine", "sku110k+pp-shituv2+ppocrv5");
                result.put("detectorMode", detectorMode);
                result.put("fallbackWholeImage", fallbackWholeImage);
                result.put("items", itemsArr);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("多商品识图失败: " + e.getMessage());
            } finally {
                if (bitmap != null && !bitmap.isRecycled()) {
                    bitmap.recycle();
                }
            }
        });
    }

    @PluginMethod
    public void getVlmModelsStatus(PluginCall call) {
        try {
            call.resolve(ensureVlmEngine().getStatus());
        } catch (Exception e) {
            call.reject("读取离线大模型状态失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void requestPersistentStorage(PluginCall call) {
        try {
            LocalVlmEngine engine = ensureVlmEngine();
            if (engine.hasPersistentStorageAccess()) {
                JSObject res = new JSObject();
                res.put("granted", true);
                res.put("openedSettings", false);
                call.resolve(res);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    getContext().startActivity(intent);
                } catch (Exception e) {
                    Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(fallback);
                }
                JSObject res = new JSObject();
                res.put("granted", false);
                res.put("openedSettings", true);
                call.resolve(res);
                return;
            }
            JSObject res = new JSObject();
            res.put("granted", false);
            res.put("openedSettings", false);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("打开文件存储授权失败: " + e.getMessage());
        }
    }

    @PluginMethod
    public void downloadVlmModel(PluginCall call) {
        String modelId = call.getString("modelId", "qwen3-vl-4b");
        vlmDownloadExecutor.execute(() -> {
            try {
                LocalVlmEngine engine = ensureVlmEngine();
                engine.downloadModel(modelId, (id, done, total, percent, currentFile, status, speedBytesPerSec, threads) -> {
                    JSObject ev = new JSObject();
                    ev.put("modelId", id);
                    ev.put("downloadedBytes", done);
                    ev.put("totalBytes", total);
                    ev.put("percent", percent);
                    ev.put("currentFile", currentFile);
                    ev.put("status", status);
                    ev.put("speedBytesPerSec", speedBytesPerSec);
                    ev.put("threads", threads);
                    notifyListeners("vlmDownloadProgress", ev);
                });
                call.resolve(engine.getStatus());
            } catch (InterruptedException ie) {
                JSObject ev = new JSObject();
                ev.put("modelId", modelId);
                ev.put("status", "cancelled");
                notifyListeners("vlmDownloadProgress", ev);
                call.reject("已取消下载");
            } catch (Exception e) {
                JSObject ev = new JSObject();
                ev.put("modelId", modelId);
                ev.put("status", "error");
                ev.put("error", e.getMessage());
                notifyListeners("vlmDownloadProgress", ev);
                call.reject("下载离线模型失败: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void cancelVlmDownload(PluginCall call) {
        ensureVlmEngine().cancelDownload();
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void deleteVlmModel(PluginCall call) {
        String modelId = call.getString("modelId", "");
        vlmInferExecutor.execute(() -> {
            try {
                LocalVlmEngine engine = ensureVlmEngine();
                engine.deleteModel(modelId);
                call.resolve(engine.getStatus());
            } catch (Exception e) {
                call.reject("删除模型失败: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void releaseVlmModel(PluginCall call) {
        vlmInferExecutor.execute(() -> {
            ensureVlmEngine().releaseModel();
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void analyzeImageWithVlm(PluginCall call) {
        String imageBase64 = call.getString("imageBase64", "");
        String modelId = call.getString("modelId", "qwen3-vl-4b");
        String prompt = call.getString("prompt", "");
        int maxTokens = Math.min(3072, Math.max(512, call.getInt("maxTokens", 2048)));
        if (imageBase64 == null || imageBase64.isEmpty()) {
            call.reject("缺少 imageBase64 参数");
            return;
        }
        vlmInferExecutor.execute(() -> {
            Bitmap bitmap = null;
            try {
                long t0 = System.currentTimeMillis();
                bitmap = decodeBase64Bitmap(imageBase64);
                if (bitmap == null) {
                    call.reject("无法解析图片数据");
                    return;
                }
                String rawText = ensureVlmEngine().analyzeImage(modelId, bitmap, prompt, maxTokens);
                long elapsedMs = System.currentTimeMillis() - t0;
                JSObject res = new JSObject();
                res.put("rawText", rawText);
                res.put("modelId", modelId);
                res.put("elapsedMs", elapsedMs);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("离线大模型识图失败: " + e.getMessage());
            } finally {
                if (bitmap != null && !bitmap.isRecycled()) {
                    bitmap.recycle();
                }
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        try {
            if (onnxEngine != null) onnxEngine.close();
            if (vlmEngine != null) vlmEngine.releaseModel();
            if (barcodeScanner != null) barcodeScanner.close();
            if (imageLabeler != null) imageLabeler.close();
            if (objectDetector != null) objectDetector.close();
        } catch (Exception ignored) {}
        executor.shutdown();
        vlmDownloadExecutor.shutdown();
        vlmInferExecutor.shutdown();
    }
}
