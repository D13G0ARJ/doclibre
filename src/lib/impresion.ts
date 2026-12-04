import { Capacitor } from '@capacitor/core';
import { Archivos, esNativo, MIME, rutaTemporal } from './archivos';

/**
 * Imprime a PDF un contenido HTML preparado aparte (por ejemplo, una hoja de
 * cálculo convertida en tabla). Usa el mismo motor que Word -> PDF: se muestra
 * solo `#impresion-paginas` y el WebView de Android lo convierte en PDF.
 */

export interface Hoja {
  anchoPulgadas: number;
  altoPulgadas: number;
  margenPulgadas: number;
}

const cuadro = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

function montar(nodo: HTMLElement, h: Hoja) {
  document.getElementById('impresion-paginas')?.remove();
  document.getElementById('impresion-pagina')?.remove();
  nodo.id = 'impresion-paginas';
  document.body.appendChild(nodo);
  const estilo = document.createElement('style');
  estilo.id = 'impresion-pagina';
  estilo.textContent = `@page { size: ${h.anchoPulgadas}in ${h.altoPulgadas}in; margin: ${h.margenPulgadas}in; }`;
  document.head.appendChild(estilo);
  document.body.classList.add('imprimiendo');
  return () => {
    nodo.remove();
    estilo.remove();
    document.body.classList.remove('imprimiendo');
  };
}

export async function nodoAPdf(nodo: HTMLElement, h: Hoja, nombre: string): Promise<Blob> {
  if (!esNativo) {
    await imprimirNodo(nodo, h, nombre);
    throw new Error('En el navegador usa "Guardar como PDF" en el diálogo de impresión.');
  }
  const limpiar = montar(nodo, h);
  try {
    await document.fonts.ready;
    await cuadro();
    const ruta = await rutaTemporal(`${nombre}.pdf`);
    const r = await Archivos.vistaAPdf({ ruta, nombre, anchoPulgadas: h.anchoPulgadas, altoPulgadas: h.altoPulgadas });
    const blob = await (await fetch(Capacitor.convertFileSrc(`file://${r.ruta}`))).blob();
    if (blob.size < 200) throw new Error('El PDF salió vacío');
    return new Blob([blob], { type: MIME.pdf });
  } finally {
    limpiar();
  }
}

/** Diálogo de impresión del sistema (imprimir o "Guardar como PDF"). */
export async function imprimirNodo(nodo: HTMLElement, h: Hoja, nombre: string) {
  const limpiar = montar(nodo, h);
  await cuadro();
  if (esNativo) {
    try {
      await Archivos.imprimir({ nombre, anchoPulgadas: h.anchoPulgadas, altoPulgadas: h.altoPulgadas });
      const alVolver = () => {
        if (document.visibilityState === 'visible') {
          document.removeEventListener('visibilitychange', alVolver);
          setTimeout(limpiar, 1500);
        }
      };
      document.addEventListener('visibilitychange', alVolver);
      setTimeout(limpiar, 10 * 60 * 1000);
    } catch (e) {
      limpiar();
      throw e;
    }
    return;
  }
  window.addEventListener('afterprint', limpiar, { once: true });
  window.print();
}
