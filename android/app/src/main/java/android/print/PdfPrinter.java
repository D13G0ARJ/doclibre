package android.print;

import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

import java.io.File;

/**
 * Escribe la salida de un PrintDocumentAdapter (por ejemplo el de un WebView)
 * directamente a un archivo PDF, sin abrir el dialogo de impresion.
 *
 * Vive en el paquete android.print porque los constructores de los callbacks
 * no son visibles fuera de el en el SDK publico.
 */
public class PdfPrinter {

    public interface Resultado {
        void listo(File archivo);
        void error(String mensaje);
    }

    public static void imprimir(final PrintDocumentAdapter adapter, final PrintAttributes atributos,
                                final File salida, final Resultado resultado) {
        adapter.onStart();
        adapter.onLayout(null, atributos, null, new PrintDocumentAdapter.LayoutResultCallback() {
            @Override
            public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                try {
                    final ParcelFileDescriptor pfd = ParcelFileDescriptor.open(salida,
                            ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE
                                    | ParcelFileDescriptor.MODE_READ_WRITE);
                    adapter.onWrite(new PageRange[]{PageRange.ALL_PAGES}, pfd, new CancellationSignal(),
                            new PrintDocumentAdapter.WriteResultCallback() {
                                @Override
                                public void onWriteFinished(PageRange[] pages) {
                                    cerrar(pfd);
                                    adapter.onFinish();
                                    resultado.listo(salida);
                                }

                                @Override
                                public void onWriteFailed(CharSequence error) {
                                    cerrar(pfd);
                                    adapter.onFinish();
                                    resultado.error(error == null ? "No se pudo escribir el PDF" : error.toString());
                                }

                                @Override
                                public void onWriteCancelled() {
                                    cerrar(pfd);
                                    adapter.onFinish();
                                    resultado.error("Cancelado");
                                }
                            });
                } catch (Exception e) {
                    adapter.onFinish();
                    resultado.error(e.getMessage());
                }
            }

            @Override
            public void onLayoutFailed(CharSequence error) {
                adapter.onFinish();
                resultado.error(error == null ? "No se pudo preparar el PDF" : error.toString());
            }

            @Override
            public void onLayoutCancelled() {
                adapter.onFinish();
                resultado.error("Cancelado");
            }
        }, null);
    }

    private static void cerrar(ParcelFileDescriptor pfd) {
        try {
            pfd.close();
        } catch (Exception ignored) {
        }
    }
}
