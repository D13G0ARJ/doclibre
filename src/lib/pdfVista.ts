import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { Caja, Punto } from './pdfModelo';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const BASE = new URL('./pdfjs/', document.baseURI).href;

export async function abrirPdf(bytes: Uint8Array, pedirClave: (incorrecta: boolean) => Promise<string | null>) {
  // pdf.js se queda con el buffer que recibe: se le pasa una copia.
  const tarea = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: `${BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${BASE}standard_fonts/`,
    wasmUrl: `${BASE}wasm/`,
    iccUrl: `${BASE}iccs/`,
    isEvalSupported: false,
    enableXfa: true,
  } as any);
  let clave: string | undefined;
  tarea.onPassword = async (actualizar: (c: string) => void, razon: number) => {
    const c = await pedirClave(razon === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    if (c == null) {
      tarea.destroy();
      return;
    }
    clave = c;
    actualizar(c);
  };
  const doc = await tarea.promise;
  return { doc, clave };
}

export type { PDFDocumentProxy, PDFPageProxy };

/**
 * Conversión entre el espacio del PDF (puntos, Y hacia arriba) y la vista
 * (px CSS, Y hacia abajo) para una escala y rotación dadas. Misma matemática
 * que el viewport de pdf.js, válida también para páginas en blanco.
 */
export class Vista {
  readonly ancho: number;
  readonly alto: number;
  readonly caja: [number, number, number, number]; // viewBox [x1,y1,x2,y2]
  readonly escala: number;
  readonly giro: number;
  constructor(caja: [number, number, number, number], escala: number, giro: number) {
    this.caja = caja;
    this.escala = escala;
    this.giro = giro;
    const w = (caja[2] - caja[0]) * escala;
    const h = (caja[3] - caja[1]) * escala;
    const g = ((giro % 360) + 360) % 360;
    this.ancho = g % 180 === 0 ? w : h;
    this.alto = g % 180 === 0 ? h : w;
  }

  private get g() {
    return ((this.giro % 360) + 360) % 360;
  }

  aVista([x, y]: Punto): Punto {
    const [x1, y1, x2, y2] = this.caja;
    const s = this.escala;
    switch (this.g) {
      case 90:
        return [(y - y1) * s, (x - x1) * s];
      case 180:
        return [(x2 - x) * s, (y - y1) * s];
      case 270:
        return [(y2 - y) * s, (x2 - x) * s];
      default:
        return [(x - x1) * s, (y2 - y) * s];
    }
  }

  aPdf([vx, vy]: Punto): Punto {
    const [x1, y1, x2, y2] = this.caja;
    const s = this.escala;
    switch (this.g) {
      case 90:
        return [x1 + vy / s, y1 + vx / s];
      case 180:
        return [x2 - vx / s, y1 + vy / s];
      case 270:
        return [x2 - vy / s, y2 - vx / s];
      default:
        return [x1 + vx / s, y2 - vy / s];
    }
  }

  /** Caja PDF -> rectángulo en la vista {left, top, width, height}. */
  cajaAVista(c: Caja) {
    const [ax, ay] = this.aVista([c.x1, c.y1]);
    const [bx, by] = this.aVista([c.x2, c.y2]);
    return { left: Math.min(ax, bx), top: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
  }

  /** Dos puntos de la vista -> caja PDF normalizada. */
  vistaACaja(a: Punto, b: Punto): Caja {
    const [px, py] = this.aPdf(a);
    const [qx, qy] = this.aPdf(b);
    return { x1: Math.min(px, qx), y1: Math.min(py, qy), x2: Math.max(px, qx), y2: Math.max(py, qy) };
  }
}

/** Bloques de texto de una página, en espacio PDF, para "editar texto" y "resaltar". */
export interface BloqueTexto {
  texto: string;
  caja: Caja;
  tamano: number;
  fuente: 'helvetica' | 'times' | 'courier';
  negrita: boolean;
}

const cacheTexto = new WeakMap<PDFPageProxy, Promise<BloqueTexto[]>>();

export function bloquesDeTexto(pagina: PDFPageProxy): Promise<BloqueTexto[]> {
  let p = cacheTexto.get(pagina);
  if (!p) {
    p = pagina.getTextContent().then((tc) => {
      const out: BloqueTexto[] = [];
      for (const it of tc.items as any[]) {
        if (!it.str || !it.str.trim()) continue;
        const [a, b, c, d, e, f] = it.transform as number[];
        // Solo texto horizontal (lo habitual); el texto girado se omite.
        if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || a <= 0) continue;
        const alto = Math.hypot(c, d) || Math.abs(d) || it.height || 10;
        const ancho = it.width || alto * it.str.length * 0.5;
        const estilo = (tc.styles as any)[it.fontName] ?? {};
        const familia = String(estilo.fontFamily ?? '').toLowerCase();
        const nombre = String(it.fontName ?? '').toLowerCase();
        out.push({
          texto: it.str,
          caja: { x1: e, y1: f - alto * 0.24, x2: e + ancho, y2: f + alto * 0.86 },
          tamano: Math.round(alto * 10) / 10,
          fuente: familia.includes('mono') ? 'courier' : familia.includes('serif') && !familia.includes('sans') ? 'times' : 'helvetica',
          negrita: /bold|black|heavy|semibold/.test(nombre + ' ' + familia),
        });
      }
      return out;
    });
    cacheTexto.set(pagina, p);
  }
  return p;
}

export function bloqueEn(bloques: BloqueTexto[], [x, y]: Punto, margen = 2): BloqueTexto | null {
  let mejor: BloqueTexto | null = null;
  for (const b of bloques) {
    const c = b.caja;
    if (x >= c.x1 - margen && x <= c.x2 + margen && y >= c.y1 - margen && y <= c.y2 + margen) {
      if (!mejor || c.x2 - c.x1 < mejor.caja.x2 - mejor.caja.x1) mejor = b;
    }
  }
  return mejor;
}
