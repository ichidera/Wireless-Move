package io.github.ichidera.wirelessmove;

import android.annotation.TargetApi;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Receives received-file bytes from the bundled web app in chunks and writes
 * them into the public Downloads collection (Android 10+) or the app's external
 * downloads folder (older releases).
 */
public final class DownloadBridge {
    private static final String DOWNLOAD_FOLDER = "Wireless Move";
    private static final int MAX_FILE_NAME_LENGTH = 160;

    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, PendingSave> pending = new HashMap<>();

    private static final class PendingSave {
        final Uri uri;
        final File file;
        final String displayName;
        final OutputStream stream;

        PendingSave(Uri uri, File file, String displayName, OutputStream stream) {
            this.uri = uri;
            this.file = file;
            this.displayName = displayName;
            this.stream = stream;
        }
    }

    public DownloadBridge(Context context) {
        this.context = context.getApplicationContext();
    }

    @JavascriptInterface
    public synchronized String beginSave(String name, String mimeType) {
        String displayName = sanitizeFileName(name);
        String type = (mimeType == null || mimeType.trim().isEmpty())
            ? "application/octet-stream"
            : mimeType.trim();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                return beginMediaStoreSave(displayName, type);
            }
            return beginLegacySave(displayName);
        } catch (Exception error) {
            return "";
        }
    }

    @JavascriptInterface
    public synchronized boolean appendSave(String token, String base64) {
        PendingSave save = pending.get(token);
        if (save == null) return false;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            save.stream.write(bytes);
            return true;
        } catch (Exception error) {
            pending.remove(token);
            cleanup(save, true);
            return false;
        }
    }

    @JavascriptInterface
    public synchronized String finishSave(String token) {
        PendingSave save = pending.remove(token);
        if (save == null) return "";
        try {
            save.stream.flush();
            save.stream.close();
            if (save.uri != null && !publishMediaStoreEntry(save.uri)) {
                cleanup(save, true);
                return "";
            }
        } catch (Exception error) {
            cleanup(save, true);
            return "";
        }

        String location;
        String toastText;
        if (save.uri != null) {
            location = "Downloads/" + DOWNLOAD_FOLDER + "/" + save.displayName;
            toastText = "Saved to Downloads/" + DOWNLOAD_FOLDER;
        } else {
            location = save.file.getAbsolutePath();
            toastText = "Saved to app downloads folder";
        }
        showToast(toastText);
        return location;
    }

    @JavascriptInterface
    public synchronized void cancelSave(String token) {
        PendingSave save = pending.remove(token);
        if (save != null) cleanup(save, true);
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private String beginMediaStoreSave(String displayName, String mimeType) throws IOException {
        ContentResolver resolver = context.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, displayName);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
        values.put(
            MediaStore.MediaColumns.RELATIVE_PATH,
            Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_FOLDER
        );
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) return "";

        OutputStream stream = resolver.openOutputStream(uri, "w");
        if (stream == null) {
            resolver.delete(uri, null, null);
            return "";
        }

        String token = UUID.randomUUID().toString();
        pending.put(token, new PendingSave(uri, null, displayName, stream));
        return token;
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private boolean publishMediaStoreEntry(Uri uri) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.IS_PENDING, 0);
        return context.getContentResolver().update(uri, values, null, null) > 0;
    }

    private String beginLegacySave(String displayName) throws IOException {
        File base = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (base == null) return "";
        File folder = new File(base, DOWNLOAD_FOLDER);
        if (!folder.exists() && !folder.mkdirs()) return "";

        File target = uniqueFile(folder, displayName);
        OutputStream stream = new FileOutputStream(target);
        String token = UUID.randomUUID().toString();
        pending.put(token, new PendingSave(null, target, displayName, stream));
        return token;
    }

    private void cleanup(PendingSave save, boolean deletePartial) {
        try {
            save.stream.close();
        } catch (IOException ignored) {
            // The stream may already be closed after a failed flush.
        }
        if (!deletePartial) return;
        try {
            if (save.uri != null) {
                context.getContentResolver().delete(save.uri, null, null);
            } else if (save.file != null) {
                //noinspection ResultOfMethodCallIgnored
                save.file.delete();
            }
        } catch (Exception ignored) {
            // Best-effort cleanup of a partial download.
        }
    }

    private void showToast(String message) {
        mainHandler.post(() -> Toast.makeText(context, message, Toast.LENGTH_SHORT).show());
    }

    private static File uniqueFile(File folder, String name) {
        File candidate = new File(folder, name);
        if (!candidate.exists()) return candidate;
        String stem = name;
        String extension = "";
        int dot = name.lastIndexOf('.');
        if (dot > 0) {
            stem = name.substring(0, dot);
            extension = name.substring(dot);
        }
        for (int index = 1; index < 1000; index += 1) {
            candidate = new File(folder, stem + " (" + index + ")" + extension);
            if (!candidate.exists()) return candidate;
        }
        return new File(folder, System.currentTimeMillis() + "-" + name);
    }

    private static String sanitizeFileName(String name) {
        if (name == null) return "wireless-move-file";
        StringBuilder out = new StringBuilder(name.length());
        for (int index = 0; index < name.length(); index += 1) {
            char character = name.charAt(index);
            boolean unsafe = character < 0x20
                || character == '/'
                || character == '\\'
                || character == ':'
                || character == '*'
                || character == '?'
                || character == '"'
                || character == '<'
                || character == '>'
                || character == '|';
            out.append(unsafe ? '_' : character);
        }
        String cleaned = out.toString().trim();
        if (cleaned.isEmpty()) cleaned = "wireless-move-file";
        if (cleaned.length() > MAX_FILE_NAME_LENGTH) {
            int dot = cleaned.lastIndexOf('.');
            String extension = dot > 0 && cleaned.length() - dot <= 16 ? cleaned.substring(dot) : "";
            cleaned = cleaned.substring(0, MAX_FILE_NAME_LENGTH - extension.length()) + extension;
        }
        return cleaned;
    }
}
