package io.github.d13g0arj.doclibre;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.print.PdfPrinter;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Puente entre la app web y el sistema de archivos de Android (Storage Access Framework):
 * abrir documentos con permiso de escritura, volver a guardarlos en el mismo lugar,
 * "Guardar como", archivos recibidos con "Abrir con..." y exportar la vista a PDF.
 */
@CapacitorPlugin(name = "Archivos")
public class ArchivosPlugin extends Plugin {

    private JSObject archivoPendiente = null;

    @Override
    public void load() {
        limpiarCache();
        Intent intent = getActivity().getIntent();
        JSObject recibido = procesarIntent(intent);
        if (recibido != null) {
            archivoPendiente = recibido;
            // Evita volver a abrirlo si la actividad se recrea.
            intent.setAction(Intent.ACTION_MAIN);
            intent.setData(null);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        JSObject recibido = procesarIntent(intent);
        if (recibido != null) {
            archivoPendiente = recibido;
            notifyListeners("archivoRecibido", recibido, true);
        }
    }

    private JSObject procesarIntent(Intent intent) {
        if (intent == null) return null;
        String accion = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(accion) || Intent.ACTION_EDIT.equals(accion)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(accion)) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        }
        if (uri == null) return null;
        boolean escribible = (intent.getFlags() & Intent.FLAG_GRANT_WRITE_URI_PERMISSION) != 0;
        try {
            JSObject info = copiarACache(uri);
            info.put("escribible", escribible && puedeEscribir(uri));
            return info;
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("error", "No se pudo leer el archivo recibido: " + e.getMessage());
            return err;
        }
    }

    @PluginMethod
    public void archivoInicial(PluginCall call) {
        JSObject ret = new JSObject();
        if (archivoPendiente != null) {
            ret.put("archivo", archivoPendiente);
            archivoPendiente = null;
        }
        call.resolve(ret);
    }

    // ---------- Abrir ----------

    @PluginMethod
    public void abrir(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        JSArray tipos = call.getArray("tipos", new JSArray());
        List<String> lista = new ArrayList<>();
        try {
            for (int i = 0; i < tipos.length(); i++) lista.add(tipos.getString(i));
        } catch (JSONException ignored) {
        }
        if (!lista.isEmpty()) intent.putExtra(Intent.EXTRA_MIME_TYPES, lista.toArray(new String[0]));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "resultadoAbrir");
    }

    @ActivityCallback
    private void resultadoAbrir(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Cancelado", "CANCELADO");
            return;
        }
        Uri uri = result.getData().getData();
        boolean escribible = persistirPermiso(uri, result.getData().getFlags());
        ejecutar(call, () -> {
            JSObject info = copiarACache(uri);
            info.put("escribible", escribible);
            return info;
        });
    }

    /** Vuelve a leer un documento (por ejemplo desde Recientes). */
    @PluginMethod
    public void leer(PluginCall call) {
        String uriTexto = call.getString("uri");
        if (uriTexto == null) {
            call.reject("Falta la uri");
            return;
        }
        Uri uri = Uri.parse(uriTexto);
        ejecutar(call, () -> {
            JSObject info = copiarACache(uri);
            info.put("escribible", puedeEscribir(uri));
            return info;
        });
    }

    // ---------- Guardar ----------

    /** Escribe el archivo local `ruta` sobre el documento original `uri`. */
    @PluginMethod
    public void escribir(PluginCall call) {
        String uriTexto = call.getString("uri");
        String ruta = call.getString("ruta");
        if (uriTexto == null || ruta == null) {
            call.reject("Faltan datos");
            return;
        }
        Uri uri = Uri.parse(uriTexto);
        ejecutar(call, () -> {
            File origen = rutaLocal(ruta);
            // Antes de tocar el original se guarda una copia: si la escritura se corta
            // (sin espacio, tarjeta retirada...) se vuelve a dejar como estaba.
            File respaldo = respaldar(uri);
            try {
                copiarDeArchivo(origen, uri);
                long escrito = contarBytes(uri);
                if (escrito >= 0 && escrito != origen.length()) {
                    throw new Exception("solo se escribieron " + escrito + " de " + origen.length() + " bytes");
                }
            } catch (SecurityException e) {
                throw e;
            } catch (Exception e) {
                boolean restaurado = false;
                if (respaldo != null) {
                    try {
                        copiarDeArchivo(respaldo, uri);
                        restaurado = true;
                    } catch (Exception ignored) {
                    }
                }
                throw new Exception((restaurado ? "No se pudo guardar; el archivo original quedó como estaba" : "No se pudo guardar")
                        + " (" + (e.getMessage() == null ? e.toString() : e.getMessage()) + ")");
            }
            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            return ret;
        });
    }

    /** Copia el contenido actual de `uri` a cache/respaldo. Devuelve null si no se puede leer. */
    private File respaldar(Uri uri) {
        try {
            File carpeta = new File(getContext().getCacheDir(), "respaldo");
            if (!carpeta.exists() && !carpeta.mkdirs()) return null;
            File destino = new File(carpeta, System.currentTimeMillis() + "_" + nombreDe(uri).replaceAll("[\\\\/:*?\"<>|]", "_"));
            try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                 OutputStream out = new FileOutputStream(destino)) {
                if (in == null) return null;
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            return destino.length() > 0 ? destino : null;
        } catch (Exception e) {
            return null;
        }
    }

    /** Bytes que tiene ahora el documento, o -1 si no se puede leer. */
    private long contarBytes(Uri uri) {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) return -1;
            byte[] buf = new byte[64 * 1024];
            long total = 0;
            int n;
            while ((n = in.read(buf)) > 0) total += n;
            return total;
        } catch (Exception e) {
            return -1;
        }
    }

    /**
     * Borra los temporales viejos: copias de lo abierto, lo exportado, lo compartido
     * y los respaldos. Se hace al arrancar, cuando no hay ningún documento abierto.
     */
    private void limpiarCache() {
        final File cache = getContext().getCacheDir();
        new Thread(() -> {
            long dia = 24L * 60 * 60 * 1000;
            limpiarViejos(new File(cache, "abiertos"), dia);
            limpiarViejos(new File(cache, "salida"), dia);
            limpiarViejos(new File(cache, "compartir"), dia);
            limpiarViejos(new File(cache, "respaldo"), 7 * dia);
        }).start();
    }

    // ---------- Compartir ----------

    /**
     * Comparte un archivo local con WhatsApp, Gmail, Bluetooth, Drive, etc.
     * Lo copia a cache/compartir/<marca>/<nombre> para que la otra app vea el nombre
     * real (sin prefijos) y le pasa el tipo MIME exacto.
     */
    @PluginMethod
    public void compartir(PluginCall call) {
        String ruta = call.getString("ruta");
        String nombre = call.getString("nombre");
        String mime = call.getString("mime");
        if (ruta == null || nombre == null) {
            call.reject("Faltan datos");
            return;
        }
        ejecutar(call, () -> {
            File base = new File(getContext().getCacheDir(), "compartir");
            limpiarViejos(base, 24L * 60 * 60 * 1000);
            File carpeta = new File(base, String.valueOf(System.currentTimeMillis()));
            if (!carpeta.mkdirs() && !carpeta.isDirectory()) throw new Exception("No se pudo preparar el archivo");
            File destino = new File(carpeta, nombre.replaceAll("[\\\\/:*?\"<>|]", "_"));
            try (InputStream in = new FileInputStream(rutaLocal(ruta)); OutputStream out = new FileOutputStream(destino)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", destino);
            String tipo = (mime == null || mime.isEmpty()) ? mimeDe(uri, destino.getName()) : mime;

            Intent envio = new Intent(Intent.ACTION_SEND);
            envio.setType(tipo);
            envio.putExtra(Intent.EXTRA_STREAM, uri);
            envio.putExtra(Intent.EXTRA_SUBJECT, destino.getName());
            envio.putExtra(Intent.EXTRA_TITLE, destino.getName());
            envio.setClipData(ClipData.newUri(getContext().getContentResolver(), destino.getName(), uri));
            envio.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent selector = Intent.createChooser(envio, "Compartir " + destino.getName());
            selector.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            new Handler(Looper.getMainLooper()).post(() -> getActivity().startActivity(selector));
            return new JSObject();
        });
    }

    /** Borra lo que lleve en `base` más de `edadMaxima` milisegundos. */
    private void limpiarViejos(File base, long edadMaxima) {
        File[] hijos = base.listFiles();
        if (hijos == null) return;
        long limite = System.currentTimeMillis() - edadMaxima;
        for (File h : hijos) {
            if (h.lastModified() < limite) borrar(h);
        }
    }

    private void borrar(File f) {
        File[] hijos = f.listFiles();
        if (hijos != null) for (File h : hijos) borrar(h);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private File archivoGuardarComo;

    @PluginMethod
    public void guardarComo(PluginCall call) {
        String nombre = call.getString("nombre", "documento");
        String mime = call.getString("mime", "application/octet-stream");
        String ruta = call.getString("ruta");
        if (ruta == null) {
            call.reject("Falta la ruta");
            return;
        }
        archivoGuardarComo = rutaLocal(ruta);
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, nombre);
        startActivityForResult(call, intent, "resultadoGuardarComo");
    }

    @ActivityCallback
    private void resultadoGuardarComo(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("Cancelado", "CANCELADO");
            return;
        }
        Uri uri = result.getData().getData();
        boolean escribible = persistirPermiso(uri, result.getData().getFlags()
                | Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        final File origen = archivoGuardarComo;
        ejecutar(call, () -> {
            copiarDeArchivo(origen, uri);
            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            ret.put("nombre", nombreDe(uri));
            ret.put("escribible", escribible);
            return ret;
        });
    }

    // ---------- Exportar la vista a PDF ----------

    /**
     * Imprime el WebView a un PDF en `ruta` sin mostrar dialogos.
     * anchoPulgadas / altoPulgadas fijan el tamano de pagina.
     */
    @PluginMethod
    public void vistaAPdf(PluginCall call) {
        String ruta = call.getString("ruta");
        double ancho = call.getDouble("anchoPulgadas", 8.5);
        double alto = call.getDouble("altoPulgadas", 11.0);
        String nombre = call.getString("nombre", "documento");
        if (ruta == null) {
            call.reject("Falta la ruta");
            return;
        }
        final File salida = rutaLocal(ruta);
        getActivity().runOnUiThread(() -> {
            try {
                File padre = salida.getParentFile();
                if (padre != null && !padre.exists()) padre.mkdirs();
                WebView webView = getBridge().getWebView();
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(nombre);
                PrintAttributes atributos = new PrintAttributes.Builder()
                        .setMediaSize(tamano(ancho, alto))
                        .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 600, 600))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build();
                PdfPrinter.imprimir(adapter, atributos, salida, new PdfPrinter.Resultado() {
                    @Override
                    public void listo(File archivo) {
                        JSObject ret = new JSObject();
                        ret.put("ruta", archivo.getAbsolutePath());
                        call.resolve(ret);
                    }

                    @Override
                    public void error(String mensaje) {
                        call.reject(mensaje);
                    }
                });
            } catch (Throwable t) {
                call.reject("Este telefono no permite exportar directo: " + t.getMessage(), "NO_SOPORTADO");
            }
        });
    }

    /** Abre el dialogo de impresion del sistema (permite "Guardar como PDF" o imprimir). */
    @PluginMethod
    public void imprimir(PluginCall call) {
        String nombre = call.getString("nombre", "documento");
        double ancho = call.getDouble("anchoPulgadas", 8.5);
        double alto = call.getDouble("altoPulgadas", 11.0);
        getActivity().runOnUiThread(() -> {
            try {
                PrintManager pm = (PrintManager) getContext().getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = getBridge().getWebView().createPrintDocumentAdapter(nombre);
                PrintAttributes atributos = new PrintAttributes.Builder()
                        .setMediaSize(tamano(ancho, alto))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .build();
                pm.print(nombre, adapter, atributos);
                call.resolve();
            } catch (Throwable t) {
                call.reject(t.getMessage());
            }
        });
    }

    private PrintAttributes.MediaSize tamano(double anchoPulgadas, double altoPulgadas) {
        int w = (int) Math.round(anchoPulgadas * 1000);
        int h = (int) Math.round(altoPulgadas * 1000);
        if (Math.abs(w - 8500) < 30 && Math.abs(h - 11000) < 30) return PrintAttributes.MediaSize.NA_LETTER;
        if (Math.abs(w - 8268) < 30 && Math.abs(h - 11693) < 30) return PrintAttributes.MediaSize.ISO_A4;
        if (Math.abs(w - 8500) < 30 && Math.abs(h - 14000) < 30) return PrintAttributes.MediaSize.NA_LEGAL;
        if (Math.abs(w - 11000) < 30 && Math.abs(h - 8500) < 30) return PrintAttributes.MediaSize.NA_LETTER.asLandscape();
        if (Math.abs(w - 11693) < 30 && Math.abs(h - 8268) < 30) return PrintAttributes.MediaSize.ISO_A4.asLandscape();
        PrintAttributes.MediaSize m = new PrintAttributes.MediaSize("doclibre_" + w + "x" + h, "Documento", w, h);
        return w > h ? m.asLandscape() : m;
    }

    // ---------- Utilidades ----------

    private interface Tarea {
        JSObject correr() throws Exception;
    }

    private void ejecutar(PluginCall call, Tarea tarea) {
        new Thread(() -> {
            try {
                JSObject r = tarea.correr();
                new Handler(Looper.getMainLooper()).post(() -> call.resolve(r));
            } catch (SecurityException e) {
                call.reject("Ya no hay permiso para este archivo. Vuelve a abrirlo desde el selector.", "SIN_PERMISO");
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? e.toString() : e.getMessage());
            }
        }).start();
    }

    private boolean persistirPermiso(Uri uri, int flags) {
        ContentResolver cr = getContext().getContentResolver();
        try {
            cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            return true;
        } catch (Exception e) {
            try {
                cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
            }
            return puedeEscribir(uri);
        }
    }

    private boolean puedeEscribir(Uri uri) {
        if ("file".equals(uri.getScheme())) return new File(uri.getPath()).canWrite();
        int r = getContext().checkCallingOrSelfUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        return r == android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private File rutaLocal(String ruta) {
        if (ruta.startsWith("file://")) return new File(Uri.parse(ruta).getPath());
        return new File(ruta);
    }

    private String nombreDe(Uri uri) {
        String nombre = null;
        if ("content".equals(uri.getScheme())) {
            try (Cursor c = getContext().getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) nombre = c.getString(0);
            } catch (Exception ignored) {
            }
        }
        if (nombre == null) nombre = uri.getLastPathSegment();
        if (nombre == null) nombre = "archivo";
        int barra = nombre.lastIndexOf('/');
        if (barra >= 0) nombre = nombre.substring(barra + 1);
        return nombre;
    }

    private String mimeDe(Uri uri, String nombre) {
        String mime = getContext().getContentResolver().getType(uri);
        if (mime == null || mime.equals("application/octet-stream")) {
            int punto = nombre.lastIndexOf('.');
            if (punto >= 0) {
                String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(nombre.substring(punto + 1).toLowerCase());
                if (m != null) mime = m;
            }
        }
        return mime == null ? "application/octet-stream" : mime;
    }

    private JSObject copiarACache(Uri uri) throws Exception {
        String nombre = nombreDe(uri);
        File carpeta = new File(getContext().getCacheDir(), "abiertos");
        if (!carpeta.exists()) carpeta.mkdirs();
        String seguro = nombre.replaceAll("[\\\\/:*?\"<>|]", "_");
        File destino = new File(carpeta, System.currentTimeMillis() + "_" + seguro);
        long tamano = 0;
        try (InputStream in = getContext().getContentResolver().openInputStream(uri);
             OutputStream out = new FileOutputStream(destino)) {
            if (in == null) throw new Exception("No se pudo abrir el archivo");
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                tamano += n;
            }
        }
        JSObject info = new JSObject();
        info.put("uri", uri.toString());
        info.put("nombre", nombre);
        info.put("mime", mimeDe(uri, nombre));
        info.put("ruta", destino.getAbsolutePath());
        info.put("tamano", tamano);
        return info;
    }

    private void copiarDeArchivo(File origen, Uri destino) throws Exception {
        OutputStream out;
        try {
            out = getContext().getContentResolver().openOutputStream(destino, "wt");
        } catch (Exception e) {
            out = getContext().getContentResolver().openOutputStream(destino, "w");
        }
        if (out == null) throw new Exception("No se pudo escribir en el destino");
        try (InputStream in = new FileInputStream(origen); OutputStream o = out) {
            byte[] buf = new byte[64 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
        }
    }
}
