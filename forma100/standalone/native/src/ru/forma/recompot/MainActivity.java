package ru.forma.recompot;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.AtomicFile;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOST = "recompot.invalid";
    private static final String ORIGIN = "https://" + HOST;
    private static final int PICK_PHOTO = 1;
    private static final Set<String> SECTIONS = Set.of("today", "group", "day", "stats", "curator", "profile");
    private static final Map<String, String> TYPES = Map.of("/index.html", "text/html", "/style.css", "text/css",
        "/app.js", "application/javascript", "/core.js", "application/javascript",
        "/art/gym.webp", "image/webp", "/art/hood.webp", "image/webp",
        "/art/avatar_0.webp", "image/webp", "/art/avatar_1.webp", "image/webp", "/art/avatar_2.webp", "image/webp");
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private final Runnable refresh = () -> web.evaluateJavascript("window.refreshBoard?.()", null);
    private AtomicFile photoFile;
    private boolean ready;
    private LiveClient live;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        live = new LiveClient(this);
        photoFile = new AtomicFile(new File(getFilesDir(), "start-photo.jpg"));
        web = new WebView(this);
        web.setBackgroundColor(0xffF3F7F2);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new BoardBridge(), "AndroidBoard");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                String contentType = assetType(path);
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && contentType != null) {
                    try {
                        return new WebResourceResponse(contentType, contentType.startsWith("image/") ? null : "UTF-8", 200, "OK",
                            Map.of("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; connect-src 'none'; frame-src 'none'"),
                            getAssets().open(path.substring(1)));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Map.of(),
                    new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view, String url) {
                ready = true;
                showRequestedSection();
                deliverPhoto();
            }
        });
        setContentView(web);
        web.loadUrl(ORIGIN + "/index.html");
    }

    static String assetType(String path) {
        if (path == null) return null;
        if (path.matches("/art/member_[0-8]\\.webp")) return "image/webp";
        if (path.matches("/art/icon_(people|calendar|chart|dialog|crown|cutlery|target)\\.png")) return "image/png";
        return TYPES.get(path);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        showRequestedSection();
    }

    @Override protected void onResume() {
        super.onResume();
        if (ready) { main.post(refresh); web.evaluateJavascript("window.refreshLive?.()", null); }
    }

    @Override protected void onDestroy() {
        main.removeCallbacks(refresh);
        io.shutdown();
        web.destroy();
        super.onDestroy();
    }

    private void showRequestedSection() {
        String tab = getIntent().getStringExtra(BoardWidget.TAB);
        if (ready && tab != null && (SECTIONS.contains(tab) || tab.matches("member-[0-8]"))) {
            web.evaluateJavascript("window.showSection?.(" + JSONObject.quote(tab) + ")", null);
        }
    }

    private void deliverLive(JSONObject result) {
        runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("window.receiveLive?.(JSON.parse(" + JSONObject.quote(result.toString()) + "))", null); });
    }
    private void deliverProgram(String callback, JSONObject result) {
        runOnUiThread(() -> {
            if (!isDestroyed()) web.evaluateJavascript("window." + callback + "?.(JSON.parse(" +
                JSONObject.quote(result.toString()) + "))", null);
        });
    }
    private void programError(String callback, String date, String message) {
        try { deliverProgram(callback,new JSONObject().put("date",date).put("error",message)); }
        catch(Exception ignored) {}
    }
    private void liveError(String message) { try { deliverLive(new JSONObject().put("error",message)); } catch(Exception ignored){} }
    private void loginError(String message) {
        try { deliverLive(new JSONObject().put("loginResult",true).put("error",message)); }
        catch(Exception ignored) {}
    }
    public final class BoardBridge {
        @JavascriptInterface public void loginLive(String email,String password) {
            if(email==null||password==null||email.length()>320||password.length()>1024){
                loginError("Проверь email и пароль FORMA");
                return;
            }
            io.execute(()->{
                try {
                    synchronized(LiveClient.LOCK) {
                        JSONObject data=live.login(email,password);
                        deliverLive(data.put("loginResult",true));
                        RefreshJob.ensure(MainActivity.this);
                    }
                } catch(LiveClient.HttpError e) {
                    loginError(e.status==400||e.status==401?"Проверь email и пароль FORMA":
                        e.status==429?"Слишком много попыток входа. Попробуй позже.":"Сервис недоступен");
                } catch(Exception e) { loginError("Не удалось подключиться. Проверь интернет."); }
            });
        }
        @JavascriptInterface public void refreshLive() {
            io.execute(()->{try{synchronized(LiveClient.LOCK){JSONObject d=live.refresh();deliverLive(d);if(d.optBoolean("connected"))RefreshJob.ensure(MainActivity.this);}}catch(Exception e){liveError("Синхронизация недоступна. Данные могут быть устаревшими.");}});
        }
        @JavascriptInterface public void writeProgram(String payload) {
            if(payload==null||payload.length()>8500)return;
            io.execute(()->{
                try { synchronized(LiveClient.LOCK) { deliverProgram("receiveWrite",live.writeProgram(new JSONObject(payload))); } }
                catch(LiveClient.HttpError e) {
                    programError("receiveWrite",null,e.status==401?"Сессия истекла. Войди в FORMA.":e.status==400?"Проверь запись или обнови данные приложения.":"Сервер не подтвердил сохранение. Повтори отправку.");
                } catch(Exception e) { programError("receiveWrite",null,"Сервер не подтвердил сохранение. Повтори отправку."); }
            });
        }
        @JavascriptInterface public void readMeals(String date) {
            if(date==null||!date.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}"))return;
            io.execute(()->{
                try { synchronized(LiveClient.LOCK) { deliverProgram("receiveMeals",live.readMeals(date)); } }
                catch(LiveClient.HttpError e) {
                    String message=e.status==409?"Подключи FatSecret в FORMA.":e.status==400?"Доступны записи за последние 15 дней.":e.status==401?"Сессия истекла. Войди в FORMA.":"Не удалось получить продукты из FatSecret.";
                    programError("receiveMeals",date,message);
                } catch(Exception e) { programError("receiveMeals",date,"Не удалось получить продукты из FatSecret."); }
            });
        }
        @JavascriptInterface public void logoutLive() {
            io.execute(()->{synchronized(LiveClient.LOCK){live.logout();RefreshJob.cancel(MainActivity.this);BoardWidget.store(MainActivity.this,"{}");photoFile.delete();try{deliverLive(new JSONObject().put("loggedOut",true));}catch(Exception ignored){}}});
        }
        @JavascriptInterface public void sync(String payload) {
            if (payload != null && payload.length() <= 20000) BoardWidget.store(MainActivity.this, payload);
        }
        @JavascriptInterface public void pickPhoto() {
            runOnUiThread(() -> {
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")
                    .addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(pick, PICK_PHOTO);
            });
        }
        @JavascriptInterface public void deletePhoto() {
            io.execute(() -> {
                photoFile.delete();
                sendPhoto("");
            });
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_PHOTO && result == RESULT_OK && data != null && data.getData() != null) {
            Uri uri = data.getData();
            io.execute(() -> {
                try {
                    savePhoto(uri);
                    sendPhoto(readPhoto());
                } catch (IOException | RuntimeException failure) {
                    runOnUiThread(() -> Toast.makeText(this, "Не удалось сохранить фотографию", Toast.LENGTH_SHORT).show());
                }
            });
        }
    }

    private void savePhoto(Uri uri) throws IOException {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            BitmapFactory.decodeStream(input, null, bounds);
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw new IOException("Invalid image");
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inSampleSize = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / options.inSampleSize > 1536) options.inSampleSize *= 2;
        Bitmap image;
        try (InputStream input = getContentResolver().openInputStream(uri)) {
            image = BitmapFactory.decodeStream(input, null, options);
        }
        if (image == null) throw new IOException("Invalid image");
        FileOutputStream out = photoFile.startWrite();
        try {
            if (!image.compress(Bitmap.CompressFormat.JPEG, 86, out)) throw new IOException("JPEG encoding failed");
            photoFile.finishWrite(out);
        } catch (IOException | RuntimeException failure) {
            photoFile.failWrite(out);
            throw failure;
        } finally {
            image.recycle();
        }
    }

    private String readPhoto() throws IOException {
        return "data:image/jpeg;base64," + Base64.encodeToString(photoFile.readFully(), Base64.NO_WRAP);
    }

    private void deliverPhoto() {
        io.execute(() -> {
            try { sendPhoto(readPhoto()); } catch (IOException missing) { sendPhoto(""); }
        });
    }

    private void sendPhoto(String uri) {
        runOnUiThread(() -> {
            if (!isDestroyed()) web.evaluateJavascript("window.receivePhoto?.(" + JSONObject.quote(uri) + ")", null);
        });
    }
}
