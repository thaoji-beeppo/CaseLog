package com.septian.caselog;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.AEADBadTagException;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/**
 * Penyimpanan terenkripsi.
 * Data dikunci DEK acak. DEK dibungkus kunci dari PIN, lalu dibungkus lagi kunci Android Keystore,
 * jadi file data yang disalin ke perangkat lain tidak bisa dibuka walau PIN-nya ketahuan.
 */
final class Store {
    private static final String KS = "AndroidKeyStore";
    private static final String K_DEVICE = "caselog_device";
    private static final String K_AUTH = "caselog_auth";

    private final Context ctx;
    private final SharedPreferences sp;
    private volatile byte[] dek;

    Store(Context c) {
        ctx = c.getApplicationContext();
        sp = ctx.getSharedPreferences("lock", Context.MODE_PRIVATE);
    }

    boolean isSetup() { return sp.contains("pin"); }
    boolean isOpen() { return dek != null; }
    boolean hasAuth() { return sp.contains("auth"); }

    void lock() {
        byte[] d = dek;
        dek = null;
        if (d != null) Arrays.fill(d, (byte) 0);
    }

    long waitSeconds() {
        long left = sp.getLong("until", 0) - System.currentTimeMillis();
        // batas atas mencegah terkunci selamanya kalau jam HP pernah salah
        return left <= 0 ? 0 : Math.min(left, 900000L) / 1000 + 1;
    }

    void setup(String pin) throws Exception {
        if (isSetup()) throw new IllegalStateException("sudah ada");
        byte[] d = Crypto.random(32);
        wrapPin(pin, d);
        dek = d;
    }

    /** @return "ok", "wrong", "wait", atau "keystore" */
    String unlock(String pin) throws Exception {
        if (waitSeconds() > 0) return "wait";
        byte[] outer;
        try {
            outer = Crypto.open(deviceKey(), b64(sp.getString("pin", "")));
        } catch (Exception e) {
            return "keystore";
        }
        try {
            SecretKey k = Crypto.derive(pin, b64(sp.getString("salt", "")), sp.getInt("iter", Crypto.ITER));
            dek = Crypto.open(k, outer);
            sp.edit().remove("fails").remove("until").apply();
            return "ok";
        } catch (AEADBadTagException e) {
            int f = sp.getInt("fails", 0) + 1;
            SharedPreferences.Editor ed = sp.edit().putInt("fails", f);
            if (f >= 5) {
                long s = Math.min(900, 30L << Math.min(5, f - 5));
                ed.putLong("until", System.currentTimeMillis() + s * 1000);
            }
            ed.commit();
            return "wrong";
        }
    }

    String changePin(String oldPin, String newPin) throws Exception {
        String r = unlock(oldPin);
        if ("ok".equals(r)) wrapPin(newPin, dek);
        return r;
    }

    /** Hanya dipanggil setelah kunci HP terverifikasi (lihat MainActivity.resetUntil). */
    void resetPin(String newPin) throws Exception {
        byte[] d = dek;
        if (d == null) throw new IllegalStateException("terkunci");
        wrapPin(newPin, d);
    }

    private void wrapPin(String pin, byte[] d) throws Exception {
        byte[] salt = Crypto.random(16);
        byte[] w = Crypto.seal(deviceKey(), Crypto.seal(Crypto.derive(pin, salt, Crypto.ITER), d));
        boolean ok = sp.edit().putString("salt", b64(salt)).putInt("iter", Crypto.ITER)
                .putString("pin", b64(w)).commit();
        if (!ok) throw new IOException("gagal simpan kunci");
    }

    // ---- buka dengan kunci HP (sidik jari / PIN HP); dipanggil tepat setelah layar kunci HP sukses ----
    void authEnable() throws Exception {
        if (dek == null) throw new IllegalStateException("terkunci");
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        g.init(spec(K_AUTH).setUserAuthenticationRequired(true)
                .setUserAuthenticationValidityDurationSeconds(20).build());
        sp.edit().putString("auth", b64(Crypto.seal(g.generateKey(), dek))).commit();
    }

    void authDisable() {
        sp.edit().remove("auth").commit();
        try {
            keystore().deleteEntry(K_AUTH);
        } catch (Exception ignored) {
        }
    }

    void authUnlock() throws Exception {
        SecretKey k = (SecretKey) keystore().getKey(K_AUTH, null);
        dek = Crypto.open(k, b64(sp.getString("auth", "")));
        sp.edit().remove("fails").remove("until").apply();
    }

    private static KeyStore keystore() throws Exception {
        KeyStore ks = KeyStore.getInstance(KS);
        ks.load(null);
        return ks;
    }

    private static KeyGenParameterSpec.Builder spec(String alias) {
        return new KeyGenParameterSpec.Builder(alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256);
    }

    private SecretKey deviceKey() throws Exception {
        SecretKey k = (SecretKey) keystore().getKey(K_DEVICE, null);
        if (k != null) return k;
        if (isSetup()) throw new IllegalStateException("kunci perangkat hilang");
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        g.init(spec(K_DEVICE).build());
        return g.generateKey();
    }

    // ---- data & foto ----
    private SecretKey key() {
        byte[] d = dek;
        if (d == null) throw new IllegalStateException("terkunci");
        return Crypto.aes(d);
    }

    private File file(String name) {
        if (!name.matches("[a-z0-9_]{1,60}")) throw new IllegalArgumentException("nama");
        File dir = new File(ctx.getFilesDir(), "enc");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, name);
    }

    String read(String name) throws Exception {
        File f = file(name);
        if (!f.exists()) return "";
        InputStream in = new FileInputStream(f);
        try {
            return new String(Crypto.open(key(), readAll(in)), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    /** Tulis ke file sementara dulu, baru ganti nama: kalau HP mati di tengah jalan, data lama tetap utuh. */
    void write(String name, String text) throws Exception {
        byte[] blob = Crypto.seal(key(), text.getBytes(StandardCharsets.UTF_8));
        File f = file(name);
        File tmp = new File(f.getPath() + ".tmp");
        FileOutputStream o = new FileOutputStream(tmp);
        try {
            o.write(blob);
            o.getFD().sync();
        } finally {
            o.close();
        }
        if (!tmp.renameTo(f)) throw new IOException("rename");
    }

    void delete(String name) {
        //noinspection ResultOfMethodCallIgnored
        file(name).delete();
    }

    static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        int n;
        while ((n = in.read(b)) > 0) o.write(b, 0, n);
        return o.toByteArray();
    }

    static String b64(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }
    static byte[] b64(String s) { return Base64.decode(s, Base64.DEFAULT); }
}
