package fun.dongxiu.store;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.label.ImageLabel;
import com.google.mlkit.vision.label.ImageLabeler;
import com.google.mlkit.vision.label.ImageLabeling;
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "LocalVision")
public class LocalVisionPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private TextRecognizer textRecognizer;
    private BarcodeScanner barcodeScanner;
    private ImageLabeler imageLabeler;

    private synchronized void ensureClients() {
        if (textRecognizer == null) {
            textRecognizer = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build());
        }
        if (barcodeScanner == null) {
            barcodeScanner = BarcodeScanning.getClient();
        }
        if (imageLabeler == null) {
            ImageLabelerOptions opts = new ImageLabelerOptions.Builder()
                    .setConfidenceThreshold(0.55f)
                    .build();
            imageLabeler = ImageLabeling.getClient(opts);
        }
    }

    @PluginMethod
    public void analyzeImage(PluginCall call) {
        String rawBase64 = call.getString("base64", "");
        if (rawBase64 == null || rawBase64.isEmpty()) {
            call.reject("缺少图片数据");
            return;
        }
        int commaIdx = rawBase64.indexOf(',');
        final String cleanBase64 = commaIdx >= 0 ? rawBase64.substring(commaIdx + 1) : rawBase64;

        executor.execute(() -> {
            Bitmap bitmap = null;
            try {
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bitmap == null) {
                    call.reject("无法解析图片内容");
                    return;
                }
                ensureClients();
                final int imgWidth = bitmap.getWidth();
                final int imgHeight = bitmap.getHeight();
                final InputImage image = InputImage.fromBitmap(bitmap, 0);

                Task<Text> textTask = textRecognizer.process(image);
                Task<List<Barcode>> barcodeTask = barcodeScanner.process(image);
                Task<List<ImageLabel>> labelTask = imageLabeler.process(image);

                final Bitmap bmpRef = bitmap;
                Tasks.whenAllComplete(textTask, barcodeTask, labelTask).addOnCompleteListener(allTask -> {
                    try {
                        JSObject result = new JSObject();
                        result.put("imageWidth", imgWidth);
                        result.put("imageHeight", imgHeight);

                        JSArray linesArr = new JSArray();
                        StringBuilder fullText = new StringBuilder();
                        if (textTask.isSuccessful() && textTask.getResult() != null) {
                            Text textResult = textTask.getResult();
                            for (Text.TextBlock block : textResult.getTextBlocks()) {
                                for (Text.Line line : block.getLines()) {
                                    String t = line.getText() == null ? "" : line.getText().trim();
                                    if (t.isEmpty()) continue;
                                    if (fullText.length() > 0) fullText.append('\n');
                                    fullText.append(t);

                                    JSObject lineObj = new JSObject();
                                    lineObj.put("text", t);
                                    Rect box = line.getBoundingBox();
                                    if (box != null) {
                                        lineObj.put("left", box.left);
                                        lineObj.put("top", box.top);
                                        lineObj.put("width", box.width());
                                        lineObj.put("height", box.height());
                                        lineObj.put("area", box.width() * box.height());
                                    } else {
                                        lineObj.put("left", 0);
                                        lineObj.put("top", 0);
                                        lineObj.put("width", 0);
                                        lineObj.put("height", 0);
                                        lineObj.put("area", 0);
                                    }
                                    linesArr.put(lineObj);
                                }
                            }
                        }
                        result.put("lines", linesArr);
                        result.put("fullText", fullText.toString());

                        JSArray barcodesArr = new JSArray();
                        if (barcodeTask.isSuccessful() && barcodeTask.getResult() != null) {
                            for (Barcode b : barcodeTask.getResult()) {
                                String raw = b.getRawValue();
                                if (raw != null && !raw.trim().isEmpty()) {
                                    barcodesArr.put(raw.trim());
                                }
                            }
                        }
                        result.put("barcodes", barcodesArr);

                        JSArray labelsArr = new JSArray();
                        if (labelTask.isSuccessful() && labelTask.getResult() != null) {
                            for (ImageLabel l : labelTask.getResult()) {
                                JSObject lo = new JSObject();
                                lo.put("text", l.getText());
                                lo.put("confidence", l.getConfidence());
                                labelsArr.put(lo);
                            }
                        }
                        result.put("labels", labelsArr);

                        call.resolve(result);
                    } catch (Exception e) {
                        call.reject("本地识图处理失败: " + e.getMessage());
                    } finally {
                        if (!bmpRef.isRecycled()) {
                            bmpRef.recycle();
                        }
                    }
                });
            } catch (Exception e) {
                if (bitmap != null && !bitmap.isRecycled()) {
                    bitmap.recycle();
                }
                call.reject("本地识图初始化失败: " + e.getMessage());
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        try {
            if (textRecognizer != null) textRecognizer.close();
            if (barcodeScanner != null) barcodeScanner.close();
            if (imageLabeler != null) imageLabeler.close();
        } catch (Exception ignored) {}
        executor.shutdown();
    }
}
