package com.septian.caselog;

import java.io.ByteArrayOutputStream;
import java.security.SecureRandom;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/** AES-256-GCM + PBKDF2. Murni Java, tanpa kelas Android, supaya bisa dites di laptop. */
final class Crypto {
    static final int ITER = 210000;
    private static final byte[] MAGIC = {'C', 'L', 'B', '1'};
    private static final SecureRandom RND = new SecureRandom();

    private Crypto() {}

    static byte[] random(int n) {
        byte[] b = new byte[n];
        RND.nextBytes(b);
        return b;
    }

    static SecretKey aes(byte[] raw) {
        return new SecretKeySpec(raw, "AES");
    }

    static SecretKey derive(String secret, byte[] salt, int iter) throws Exception {
        PBEKeySpec spec = new PBEKeySpec(secret.toCharArray(), salt, iter, 256);
        try {
            return aes(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded());
        } finally {
            spec.clearPassword();
        }
    }

    /** Hasil: [panjang iv 1 byte][iv][ciphertext+tag]. IV dibuat oleh Cipher (wajib untuk Android Keystore). */
    static byte[] seal(SecretKey key, byte[] plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key);
        byte[] ct = c.doFinal(plain);
        byte[] iv = c.getIV();
        ByteArrayOutputStream o = new ByteArrayOutputStream(1 + iv.length + ct.length);
        o.write(iv.length);
        o.write(iv);
        o.write(ct);
        return o.toByteArray();
    }

    static byte[] open(SecretKey key, byte[] blob) throws Exception {
        int n = blob[0];
        if (n < 12 || n > 16 || blob.length < 1 + n + 16) throw new IllegalArgumentException("format");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, blob, 1, n));
        return c.doFinal(blob, 1 + n, blob.length - 1 - n);
    }

    /** File backup: "CLB1" + salt 16 byte + seal(). Tidak tergantung HP, cukup password backup. */
    static byte[] backupSeal(String password, byte[] plain) throws Exception {
        byte[] salt = random(16);
        byte[] body = seal(derive(password, salt, ITER), plain);
        ByteArrayOutputStream o = new ByteArrayOutputStream(20 + body.length);
        o.write(MAGIC);
        o.write(salt);
        o.write(body);
        return o.toByteArray();
    }

    static byte[] backupOpen(String password, byte[] blob) throws Exception {
        if (blob.length < 49 || !Arrays.equals(Arrays.copyOf(blob, 4), MAGIC)) {
            throw new IllegalArgumentException("format");
        }
        byte[] salt = Arrays.copyOfRange(blob, 4, 20);
        return open(derive(password, salt, ITER), Arrays.copyOfRange(blob, 20, blob.length));
    }
}
