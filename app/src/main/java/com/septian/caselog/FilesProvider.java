package com.septian.caselog;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/** Pengganti FileProvider: hanya melayani cache/share (baca) dan cache/camera (tulis foto kamera). */
public class FilesProvider extends ContentProvider {
    static final String AUTH = "com.septian.caselog.files";

    static File dir(Context c, String kind) {
        File d = new File(c.getCacheDir(), kind);
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    static Uri uri(String kind, File f) {
        return new Uri.Builder().scheme("content").authority(AUTH)
                .appendPath(kind).appendPath(f.getName()).build();
    }

    private File resolve(Uri u) throws FileNotFoundException {
        List<String> p = u.getPathSegments();
        if (p.size() != 2) throw new FileNotFoundException();
        String kind = p.get(0);
        String name = p.get(1);
        if (!("share".equals(kind) || "camera".equals(kind))
                || name.contains("/") || name.contains("\\") || name.startsWith(".")) {
            throw new FileNotFoundException();
        }
        return new File(dir(getContext(), kind), name);
    }

    @Override public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = resolve(uri);
        boolean cam = "camera".equals(uri.getPathSegments().get(0));
        if (mode.contains("w")) {
            if (!cam) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_WRITE
                    | ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE);
        }
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] proj, String sel, String[] args, String sort) {
        File f;
        try {
            f = resolve(uri);
        } catch (FileNotFoundException e) {
            return null;
        }
        String[] cols = proj != null ? proj : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor c = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = f.getName();
            else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = f.length();
        }
        c.addRow(row);
        return c;
    }

    @Override
    public String getType(Uri uri) {
        String p = String.valueOf(uri.getLastPathSegment());
        if (p.endsWith(".pdf")) return "application/pdf";
        if (p.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (p.endsWith(".jpg")) return "image/jpeg";
        if (p.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
