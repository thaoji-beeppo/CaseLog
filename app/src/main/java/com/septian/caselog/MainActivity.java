package com.septian.caselog;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Catatan: tanpa lambda, karena APK dibuild dengan dx (lihat build_apk.sh). */
public class MainActivity extends Activity {
    private static final String HOME = "file:///android_asset/index.html";
    private static final int REQ_FILE = 1, REQ_SAVE = 2, REQ_AUTH_ON = 3, REQ_AUTH_OPEN = 4, REQ_AUTH_RESET = 5;
    private static final long CLIP_CLEAR_MS = 45000;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private Store store;
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private File cameraFile;
    private byte[] pendingSave;
    private volatile String shared;
    private long stoppedAt = 0;
    /** PIN boleh diganti tanpa PIN lama hanya sampai waktu ini, tepat setelah kunci HP terverifikasi. */
    private volatile long resetUntil = 0;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Isi aplikasi tidak bisa di-screenshot dan tidak tampil di daftar aplikasi terakhir.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        WebView.setWebContentsDebuggingEnabled(false);
        store = new Store(this);
        clean("share", 0);
        clean("camera", 0);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#F3F5F4"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSaveFormData(false);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                return true; // aplikasi satu halaman, tidak ada link yang boleh dibuka
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                return choose(cb, p);
            }
        });
        setContentView(web);
        takeIntent(getIntent());
        web.loadUrl(HOME);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        takeIntent(i);
        if (shared != null) event("shared", "");
    }

    private void takeIntent(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction())) return;
        if ((i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        CharSequence t = i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (t != null && t.length() > 0) {
            shared = t.length() > 100000 ? t.subSequence(0, 100000).toString() : t.toString();
        }
    }

    // ---------- kunci otomatis ----------
    @Override
    protected void onStop() {
        super.onStop();
        stoppedAt = SystemClock.elapsedRealtime();
    }

    @Override
    protected void onStart() {
        super.onStart();
        long limit = getSharedPreferences("app", MODE_PRIVATE).getInt("autolock", 2) * 60000L;
        if (stoppedAt > 0 && store.isOpen() && SystemClock.elapsedRealtime() - stoppedAt >= limit) {
            resetUntil = 0;
            store.lock();
            event("lock", "");
        }
        stoppedAt = 0;
    }

    @Override
    protected void onDestroy() {
        store.lock();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.__back?window.__back():'exit'", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String v) {
                if (v == null || v.contains("exit") || "null".equals(v)) moveTaskToBack(true);
            }
        });
    }

    private void event(String type, String data) {
        final String js = "window.__native&&window.__native(" + JSONObject.quote(type) + ","
                + JSONObject.quote(data) + ")";
        ui.post(new Runnable() {
            @Override
            public void run() {
                if (web != null) web.evaluateJavascript(js, null);
            }
        });
    }

    // ---------- file ----------
    private void clean(String kind, long olderThanMs) {
        File[] fs = FilesProvider.dir(this, kind).listFiles();
        if (fs == null) return;
        for (File f : fs) {
            if (System.currentTimeMillis() - f.lastModified() >= olderThanMs) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private boolean choose(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCb != null) fileCb.onReceiveValue(null);
        fileCb = cb;
        cameraFile = null;
        boolean image = false;
        String[] acc = p.getAcceptTypes();
        if (acc != null) for (String a : acc) if (a != null && a.startsWith("image")) image = true;

        Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        pick.setType(image ? "image/*" : "*/*");
        Intent chooser = Intent.createChooser(pick, image ? "Pilih foto" : "Pilih file backup");
        if (image) {
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            cameraFile = new File(FilesProvider.dir(this, "camera"), "foto_" + System.currentTimeMillis() + ".jpg");
            Uri u = FilesProvider.uri("camera", cameraFile);
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            cam.putExtra(MediaStore.EXTRA_OUTPUT, u);
            cam.setClipData(ClipData.newRawUri("", u));
            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
        }
        try {
            startActivityForResult(chooser, REQ_FILE);
            return true;
        } catch (Exception e) {
            fileCb = null;
            return false;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE) {
            if (fileCb == null) return;
            Uri[] out = null;
            if (res == RESULT_OK) {
                if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0
                        && data.getClipData().getItemAt(0).getUri() != null) {
                    ClipData cd = data.getClipData();
                    out = new Uri[cd.getItemCount()];
                    for (int i = 0; i < out.length; i++) out[i] = cd.getItemAt(i).getUri();
                } else if (data != null && data.getData() != null) {
                    out = new Uri[]{data.getData()};
                } else if (cameraFile != null && cameraFile.length() > 0) {
                    out = new Uri[]{FilesProvider.uri("camera", cameraFile)};
                }
            }
            fileCb.onReceiveValue(out);
            fileCb = null;
        } else if (req == REQ_SAVE) {
            byte[] b = pendingSave;
            pendingSave = null;
            if (res != RESULT_OK || data == null || data.getData() == null || b == null) return;
            try {
                OutputStream o = getContentResolver().openOutputStream(data.getData());
                try {
                    o.write(b);
                } finally {
                    o.close();
                }
                event("saved", "ok");
            } catch (Exception e) {
                event("saved", "err");
            }
        } else if (req == REQ_AUTH_ON) {
            boolean ok = false;
            if (res == RESULT_OK) {
                try {
                    store.authEnable();
                    ok = true;
                } catch (Exception e) {
                    store.authDisable();
                }
            }
            event("authOn", ok ? "ok" : "err");
        } else if (req == REQ_AUTH_OPEN || req == REQ_AUTH_RESET) {
            String r = "cancel";
            if (res == RESULT_OK) {
                try {
                    store.authUnlock();
                    if (req == REQ_AUTH_RESET) resetUntil = SystemClock.elapsedRealtime() + 300000;
                    r = "ok";
                } catch (Exception e) {
                    r = "err";
                }
            }
            event(req == REQ_AUTH_RESET ? "authReset" : "authOpen", r);
        }
    }

    @SuppressWarnings("deprecation")
    private void confirmDevice(final int req, final String desc) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                Intent i = km.createConfirmDeviceCredentialIntent("CaseLog", desc);
                try {
                    startActivityForResult(i, req);
                } catch (Exception e) {
                    event(req == REQ_AUTH_ON ? "authOn" : req == REQ_AUTH_RESET ? "authReset" : "authOpen", "err");
                }
            }
        });
    }

    private void start(final Intent i, final int req) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    if (req == 0) startActivity(i);
                    else startActivityForResult(i, req);
                } catch (Exception e) {
                    event("saved", "err");
                }
            }
        });
    }

    private final Runnable clearClip = new Runnable() {
        @Override
        public void run() {
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("", ""));
            } catch (Exception ignored) {
            }
        }
    };

    /** Semua fungsi yang bisa dipanggil halaman. Kunci enkripsi tidak pernah dikirim ke halaman. */
    private class Bridge {
        @JavascriptInterface
        public String state() {
            try {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                return new JSONObject().put("setup", store.isSetup()).put("open", store.isOpen())
                        .put("auth", store.hasAuth()).put("authAvail", km.isDeviceSecure())
                        .put("wait", store.waitSeconds())
                        .put("ver", getPackageManager().getPackageInfo(getPackageName(), 0).versionName)
                        .put("autolock", getSharedPreferences("app", MODE_PRIVATE).getInt("autolock", 2))
                        .toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public String setup(String pin) {
            try {
                if (pin.length() < 6) return "err";
                store.setup(pin);
                return "ok";
            } catch (Exception e) {
                return "err";
            }
        }

        @JavascriptInterface
        public String unlock(String pin) {
            try {
                return store.unlock(pin);
            } catch (Exception e) {
                return "err";
            }
        }

        @JavascriptInterface
        public String changePin(String a, String b) {
            try {
                return b.length() < 6 ? "err" : store.changePin(a, b);
            } catch (Exception e) {
                return "err";
            }
        }

        @JavascriptInterface
        public void lock() {
            resetUntil = 0;
            store.lock();
        }

        @JavascriptInterface
        public void authOn() { confirmDevice(REQ_AUTH_ON, "Aktifkan buka pakai kunci HP"); }

        @JavascriptInterface
        public void authOff() { if (store.isOpen()) store.authDisable(); }

        @JavascriptInterface
        public void authOpen() { confirmDevice(REQ_AUTH_OPEN, "Buka CaseLog"); }

        @JavascriptInterface
        public void authReset() { if (store.hasAuth()) confirmDevice(REQ_AUTH_RESET, "Verifikasi untuk membuat PIN baru"); }

        @JavascriptInterface
        public String resetPin(String pin) {
            try {
                if (pin.length() < 6 || SystemClock.elapsedRealtime() > resetUntil) return "err";
                store.resetPin(pin);
                resetUntil = 0;
                return "ok";
            } catch (Exception e) {
                return "err";
            }
        }

        @JavascriptInterface
        public void setAutolock(int min) {
            getSharedPreferences("app", MODE_PRIVATE).edit().putInt("autolock", Math.max(0, Math.min(30, min))).apply();
        }

        /** Mengembalikan "!err" kalau gagal, supaya data rusak tidak dikira data kosong. */
        @JavascriptInterface
        public String read(String name) {
            try {
                return store.read(name);
            } catch (Exception e) {
                return "!err";
            }
        }

        @JavascriptInterface
        public String write(String name, String text) {
            try {
                store.write(name, text);
                return "ok";
            } catch (Exception e) {
                return "err";
            }
        }

        @JavascriptInterface
        public void remove(String name) {
            if (store.isOpen() && name.startsWith("p_")) store.delete(name);
        }

        @JavascriptInterface
        public void copy(final String text, final boolean secret) {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    ClipData c = ClipData.newPlainText("CaseLog", text);
                    if (secret) {
                        try { // Android 13+: isi clipboard tidak ditampilkan di layar
                            PersistableBundle b = new PersistableBundle();
                            PersistableBundle.class.getMethod("putBoolean", String.class, boolean.class)
                                    .invoke(b, "android.content.extra.IS_SENSITIVE", true);
                            ClipDescription.class.getMethod("setExtras", PersistableBundle.class)
                                    .invoke(c.getDescription(), b);
                        } catch (Exception ignored) {
                        }
                    }
                    cm.setPrimaryClip(c);
                    ui.removeCallbacks(clearClip);
                    if (secret) ui.postDelayed(clearClip, CLIP_CLEAR_MS);
                }
            });
        }

        @JavascriptInterface
        public void shareText(String title, String text) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text);
            start(Intent.createChooser(i, "Bagikan"), 0);
        }

        @JavascriptInterface
        public String shareFile(String name, String mime, String b64) {
            try {
                clean("share", 3600000L);
                File f = new File(FilesProvider.dir(MainActivity.this, "share"), safe(name));
                FileOutputStream o = new FileOutputStream(f);
                try {
                    o.write(Store.b64(b64));
                } finally {
                    o.close();
                }
                Uri u = FilesProvider.uri("share", f);
                Intent i = new Intent(Intent.ACTION_SEND).setType(mime)
                        .putExtra(Intent.EXTRA_STREAM, u).putExtra(Intent.EXTRA_SUBJECT, name);
                i.setClipData(ClipData.newRawUri("", u));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent ch = Intent.createChooser(i, "Bagikan");
                ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                start(ch, 0);
                return "ok";
            } catch (Exception e) {
                return "err";
            }
        }

        @JavascriptInterface
        public void saveFile(String name, String mime, String b64) {
            pendingSave = Store.b64(b64);
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE, safe(name));
            start(i, REQ_SAVE);
        }

        @JavascriptInterface
        public String backupMake(String pw, String json) {
            try {
                return Store.b64(Crypto.backupSeal(pw, json.getBytes(StandardCharsets.UTF_8)));
            } catch (Exception e) {
                return "!err";
            }
        }

        @JavascriptInterface
        public String backupOpen(String pw, String b64) {
            try {
                return new String(Crypto.backupOpen(pw, Store.b64(b64)), StandardCharsets.UTF_8);
            } catch (Exception e) {
                return "!err";
            }
        }

        @JavascriptInterface
        public String takeShared() {
            if (!store.isOpen()) return "";
            String t = shared;
            shared = null;
            return t == null ? "" : t;
        }

        private String safe(String n) {
            String s = n.replaceAll("[^A-Za-z0-9 ._-]", "").trim();
            while (s.startsWith(".")) s = s.substring(1);
            return s.isEmpty() ? "caselog" : s;
        }
    }
}
