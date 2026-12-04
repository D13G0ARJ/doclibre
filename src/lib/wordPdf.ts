import { SuperDoc } from 'superdoc';
import { Capacitor } from '@capacitor/core';
import { Archivos, esNativo, MIME, rutaTemporal } from './archivos';

/**
 * Word -> PDF.
 *
 * El editor solo pinta las páginas visibles, así que para exportar se abre una
 * copia del documento fuera de pantalla, al 100 % y con todas las páginas
 * pintadas. Luego el motor de impresión de Android (el mismo de Chrome)
 * convierte esa vista en un PDF vectorial: el texto queda seleccionable y nítido.
 */

interface Preparado {
  anchoPulgadas: number;
  altoPulgadas: number;
  limpiar: () => void;
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cuadro = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

async function prepararImpresion(docx: Blob, nombre: string): Promise<Preparado> {
  document.getElementById('impresion-host')?.remove();
  document.getElementById('impresion-paginas')?.remove();
  document.getElementById('impresion-pagina')?.remove();

  const host = document.createElement('div');
  host.id = 'impresion-host';
  const interior = document.createElement('div');
  host.appendChild(interior);
  document.body.appendChild(host);

  let paginas = 0;
  let inst: SuperDoc | null = null;
  const listo = new Promise<void>((resolve, reject) => {
    const limite = setTimeout(() => reject(new Error('El documento tardó demasiado en prepararse')), 90000);
    inst = new SuperDoc({
      selector: interior,
      document: new File([docx], nombre, { type: MIME.word }),
      documentMode: 'viewing',
      telemetry: { enabled: false },
      ui: false,
      zoom: { initial: 100, mode: 'manual' },
      layoutEngineOptions: { virtualization: { enabled: false } },
      onReady: () => {
        clearTimeout(limite);
        resolve();
      },
      onPaginationUpdate: ({ totalPages }: { totalPages: number }) => {
        paginas = totalPages;
      },
      onException: (e: any) => {
        if ('stage' in e && (e.stage === 'unzip' || e.stage === 'parse')) {
          clearTimeout(limite);
          reject(new Error('No se pudo leer el documento'));
        }
      },
    } as any);
  });

  const limpiar = () => {
    try {
      (inst as SuperDoc | null)?.destroy();
    } catch {
      /* nada */
    }
    host.remove();
    document.getElementById('impresion-paginas')?.remove();
    document.getElementById('impresion-pagina')?.remove();
    document.body.classList.remove('imprimiendo');
  };

  try {
    await listo;
    // Esperar a que la paginación termine y todas las páginas tengan contenido.
    let estable = 0;
    let anterior = -1;
    for (let i = 0; i < 300 && estable < 4; i++) {
      await esperar(150);
      const nodos = host.querySelectorAll('.superdoc-page');
      const llenas = [...nodos].filter((p) => p.childElementCount > 0).length;
      const total = Math.max(paginas, nodos.length);
      if (total > 0 && llenas === total && total === anterior) estable++;
      else estable = 0;
      anterior = total;
    }
    await document.fonts.ready;
    // Imágenes del documento cargadas.
    await Promise.all(
      [...host.querySelectorAll('img')].map((img) =>
        img.complete ? null : new Promise((r) => ((img.onload = r), (img.onerror = r), setTimeout(r, 5000))),
      ),
    );

    const primera = host.querySelector<HTMLElement>('.superdoc-page');
    if (!primera) throw new Error('El documento no tiene páginas');

    // Copiar las páginas a un contenedor plano, una tras otra. Se conservan las
    // clases de los contenedores de SuperDoc (sin sus estilos de posición) para
    // que sus reglas CSS sigan aplicando.
    const plano = document.createElement('div');
    plano.id = 'impresion-paginas';
    let destino: HTMLElement = plano;
    const cadena: HTMLElement[] = [];
    for (let x = primera.parentElement; x && x !== host; x = x.parentElement) cadena.unshift(x);
    for (const anc of cadena) {
      const c = anc.cloneNode(false) as HTMLElement;
      c.removeAttribute('style');
      c.removeAttribute('id');
      destino.appendChild(c);
      destino = c;
    }
    for (const p of host.querySelectorAll<HTMLElement>('.superdoc-page')) {
      const copia = p.cloneNode(true) as HTMLElement;
      // Los <canvas> no se copian con cloneNode: pasar su dibujo.
      const origen = p.querySelectorAll('canvas');
      copia.querySelectorAll('canvas').forEach((cv, i) => {
        try {
          cv.getContext('2d')?.drawImage(origen[i], 0, 0);
        } catch {
          /* canvas protegido */
        }
      });
      destino.appendChild(copia);
    }
    document.body.appendChild(plano);
    const anchoPx = parseFloat(primera.style.width) || primera.offsetWidth || 816;
    const altoPx = parseFloat(primera.style.height) || primera.offsetHeight || 1056;
    const anchoPulgadas = anchoPx / 96;
    const altoPulgadas = altoPx / 96;

    const estilo = document.createElement('style');
    estilo.id = 'impresion-pagina';
    estilo.textContent = `@page { size: ${anchoPulgadas}in ${altoPulgadas}in; margin: 0; }`;
    document.head.appendChild(estilo);
    document.body.classList.add('imprimiendo');
    await cuadro();
    return { anchoPulgadas, altoPulgadas, limpiar };
  } catch (e) {
    limpiar();
    throw e;
  }
}

export async function exportarWordAPdf(docx: Blob, nombre: string): Promise<Blob> {
  if (!esNativo) {
    // En el navegador (pruebas): diálogo de impresión, "Guardar como PDF".
    await imprimirWord(docx, nombre);
    throw new Error('En el navegador usa "Guardar como PDF" en el diálogo de impresión.');
  }
  const p = await prepararImpresion(docx, nombre);
  try {
    const ruta = await rutaTemporal(nombre.replace(/\.docx$/i, '') + '.pdf');
    const r = await Archivos.vistaAPdf({ ruta, nombre, anchoPulgadas: p.anchoPulgadas, altoPulgadas: p.altoPulgadas });
    const resp = await fetch(Capacitor.convertFileSrc(`file://${r.ruta}`));
    const blob = await resp.blob();
    if (blob.size < 200) throw new Error('El PDF salió vacío');
    return new Blob([blob], { type: MIME.pdf });
  } finally {
    p.limpiar();
  }
}

/** Abre el diálogo de impresión del sistema (imprimir o "Guardar como PDF"). */
export async function imprimirWord(docx: Blob, nombre: string) {
  const p = await prepararImpresion(docx, nombre);
  if (esNativo) {
    try {
      await Archivos.imprimir({ nombre, anchoPulgadas: p.anchoPulgadas, altoPulgadas: p.altoPulgadas });
      // El sistema lee la vista mientras su diálogo está abierto; se limpia al volver.
      const limpiarAlVolver = () => {
        if (document.visibilityState === 'visible') {
          document.removeEventListener('visibilitychange', limpiarAlVolver);
          setTimeout(p.limpiar, 1500);
        }
      };
      document.addEventListener('visibilitychange', limpiarAlVolver);
      setTimeout(p.limpiar, 10 * 60 * 1000);
    } catch (e) {
      p.limpiar();
      throw e;
    }
    return;
  }
  window.addEventListener('afterprint', p.limpiar, { once: true });
  window.print();
}
