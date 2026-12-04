import { PDFDocument } from 'pdf-lib';
import { MIME } from './archivos';

/**
 * Procesamiento de fotos de documentos, todo en el teléfono:
 * - detectar el borde de la hoja,
 * - enderezarla (corrección de perspectiva),
 * - mejorarla (fondo blanco parejo aunque haya sombras),
 * - y unir las páginas en un PDF.
 */

export type Punto = { x: number; y: number };
/** Esquinas en orden: arriba-izq, arriba-der, abajo-der, abajo-izq (en píxeles de la imagen). */
export type Cuadro = [Punto, Punto, Punto, Punto];
export type Filtro = 'original' | 'documento' | 'gris' | 'byn';
export type Tamano = 'carta' | 'a4' | 'ajustado';

export const FILTROS: { id: Filtro; texto: string }[] = [
  { id: 'documento', texto: 'Documento' },
  { id: 'original', texto: 'Original' },
  { id: 'gris', texto: 'Gris' },
  { id: 'byn', texto: 'B/N' },
];

/** Lado mayor máximo con el que se trabaja: nítido para leer e imprimir, sin agotar la memoria. */
const LADO_MAX = 2400;

export async function cargarImagen(blob: Blob): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const s = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * s);
  cv.height = Math.round(bmp.height * s);
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close();
  return cv;
}

export function cuadroCompleto(w: number, h: number): Cuadro {
  return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
}

export function esCompleto(q: Cuadro, w: number, h: number) {
  const c = cuadroCompleto(w, h);
  return q.every((p, i) => Math.abs(p.x - c[i].x) < 1 && Math.abs(p.y - c[i].y) < 1);
}

/** Gira la imagen 90° a la derecha; devuelve el lienzo nuevo y el cuadro girado. */
export function girar90(cv: HTMLCanvasElement, q: Cuadro): { lienzo: HTMLCanvasElement; cuadro: Cuadro } {
  const n = document.createElement('canvas');
  n.width = cv.height;
  n.height = cv.width;
  const ctx = n.getContext('2d')!;
  ctx.translate(n.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(cv, 0, 0);
  // (x, y) -> (H - y, x); las esquinas rotan una posición.
  const r = q.map((p) => ({ x: cv.height - p.y, y: p.x }));
  return { lienzo: n, cuadro: [r[3], r[0], r[1], r[2]] };
}

// ---------- Detección del borde ----------

/**
 * Busca la hoja como la zona clara más grande (el papel suele ser más claro que la mesa).
 * Devuelve null si no encuentra algo convincente.
 */
export function detectarBordes(cv: HTMLCanvasElement): Cuadro | null {
  const escala = Math.min(1, 360 / Math.max(cv.width, cv.height));
  const w = Math.max(8, Math.round(cv.width * escala));
  const h = Math.max(8, Math.round(cv.height * escala));
  const peq = document.createElement('canvas');
  peq.width = w;
  peq.height = h;
  const ctx = peq.getContext('2d', { willReadFrequently: true })!;
  ctx.filter = 'blur(2px)';
  ctx.drawImage(cv, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const gris = new Uint8Array(w * h);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) {
    const g = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
    gris[i] = g;
    hist[gris[i]]++;
  }
  const umbral = otsu(hist, w * h);
  // Componente clara más grande (vecinos de 4).
  const visto = new Uint8Array(w * h);
  const pila = new Int32Array(w * h);
  let mejor: number[] = [];
  let mejorTam = 0;
  for (let i = 0; i < w * h; i++) {
    if (visto[i] || gris[i] <= umbral) continue;
    let tope = 0;
    pila[tope++] = i;
    visto[i] = 1;
    const comp: number[] = [];
    while (tope) {
      const j = pila[--tope];
      comp.push(j);
      const x = j % w;
      const vecinos = [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w];
      for (const k of vecinos) {
        if (k < 0 || k >= w * h || visto[k] || gris[k] <= umbral) continue;
        visto[k] = 1;
        pila[tope++] = k;
      }
    }
    if (comp.length > mejorTam) {
      mejorTam = comp.length;
      mejor = comp;
    }
  }
  const area = w * h;
  if (mejorTam < area * 0.12 || mejorTam > area * 0.97) return null;
  // Esquinas: puntos extremos de x+y y x-y.
  let tl = mejor[0], tr = mejor[0], br = mejor[0], bl = mejor[0];
  const s = (j: number) => (j % w) + Math.floor(j / w);
  const d = (j: number) => (j % w) - Math.floor(j / w);
  for (const j of mejor) {
    if (s(j) < s(tl)) tl = j;
    if (s(j) > s(br)) br = j;
    if (d(j) > d(tr)) tr = j;
    if (d(j) < d(bl)) bl = j;
  }
  const aPunto = (j: number): Punto => ({
    x: Math.min(cv.width, Math.max(0, ((j % w) + 0.5) / escala)),
    y: Math.min(cv.height, Math.max(0, (Math.floor(j / w) + 0.5) / escala)),
  });
  const bruto = [aPunto(tl), aPunto(tr), aPunto(br), aPunto(bl)];
  // Un poco hacia dentro para no arrastrar el borde de la mesa.
  const cx = bruto.reduce((a, p) => a + p.x, 0) / 4;
  const cy = bruto.reduce((a, p) => a + p.y, 0) / 4;
  const q = bruto.map((p) => ({ x: p.x + (cx - p.x) * 0.012, y: p.y + (cy - p.y) * 0.012 })) as Cuadro;
  if (!esConvexo(q) || areaCuadro(q) < cv.width * cv.height * 0.15) return null;
  return q;
}

function otsu(hist: number[], total: number) {
  let suma = 0;
  for (let i = 0; i < 256; i++) suma += i * hist[i];
  let sumaB = 0;
  let pesoB = 0;
  let mejor = 0;
  let umbral = 128;
  for (let t = 0; t < 256; t++) {
    pesoB += hist[t];
    if (!pesoB) continue;
    const pesoF = total - pesoB;
    if (!pesoF) break;
    sumaB += t * hist[t];
    const mB = sumaB / pesoB;
    const mF = (suma - sumaB) / pesoF;
    const entre = pesoB * pesoF * (mB - mF) ** 2;
    if (entre > mejor) {
      mejor = entre;
      umbral = t;
    }
  }
  return umbral;
}

export function areaCuadro(q: Cuadro) {
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = q[i];
    const n = q[(i + 1) % 4];
    a += p.x * n.y - n.x * p.y;
  }
  return Math.abs(a) / 2;
}

export function esConvexo(q: Cuadro) {
  let signo = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-6) return false;
    const s = Math.sign(z);
    if (signo && s !== signo) return false;
    signo = s;
  }
  return true;
}

// ---------- Enderezar ----------

const dist = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y);

/** Homografía que lleva el rectángulo (0,0)-(W,H) al cuadro q de la imagen. */
function homografia(q: Cuadro, W: number, H: number): number[] {
  const desde = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = desde[i];
    const { x, y } = q[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }
  return [...resolver(A, b), 1];
}

function resolver(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((f, i) => [...f, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12;
    for (let k = c; k <= n; k++) M[c][k] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c];
      if (!f) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((f) => f[n]);
}

export function enderezar(cv: HTMLCanvasElement, q: Cuadro): HTMLCanvasElement {
  if (esCompleto(q, cv.width, cv.height)) {
    const copia = document.createElement('canvas');
    copia.width = cv.width;
    copia.height = cv.height;
    copia.getContext('2d')!.drawImage(cv, 0, 0);
    return copia;
  }
  let W = Math.max(dist(q[0], q[1]), dist(q[3], q[2]));
  let H = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const s = Math.min(1, LADO_MAX / Math.max(W, H));
  W = Math.max(1, Math.round(W * s));
  H = Math.max(1, Math.round(H * s));
  const m = homografia(q, W, H);
  const sw = cv.width;
  const sh = cv.height;
  const src = cv.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, sw, sh).data;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(W, H);
  const dst = img.data;
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      const z = m[6] * u + m[7] * v + 1;
      let x = (m[0] * u + m[1] * v + m[2]) / z;
      let y = (m[3] * u + m[4] * v + m[5]) / z;
      x = Math.min(sw - 1.001, Math.max(0, x - 0.5));
      y = Math.min(sh - 1.001, Math.max(0, y - 0.5));
      const x0 = x | 0;
      const y0 = y | 0;
      const fx = x - x0;
      const fy = y - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;
      const o = (v * W + u) * 4;
      for (let k = 0; k < 3; k++) {
        const a = src[i00 + k] + (src[i10 + k] - src[i00 + k]) * fx;
        const b = src[i01 + k] + (src[i11 + k] - src[i01 + k]) * fx;
        dst[o + k] = a + (b - a) * fy;
      }
      dst[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// ---------- Mejorar ----------

/**
 * Estima el "papel" (fondo) con una versión pequeña y dilatada de la imagen
 * (el máximo local borra las letras) y divide cada píxel por él: las sombras
 * desaparecen y el papel queda blanco.
 */
function fondoEstimado(lum: Float32Array, w: number, h: number) {
  const f = Math.max(4, Math.round(Math.max(w, h) / 160));
  const pw = Math.ceil(w / f);
  const ph = Math.ceil(h / f);
  let peq = new Float32Array(pw * ph);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      let m = 0;
      for (let yy = y * f; yy < Math.min(h, (y + 1) * f); yy++) {
        for (let xx = x * f; xx < Math.min(w, (x + 1) * f); xx++) m = Math.max(m, lum[yy * w + xx]);
      }
      peq[y * pw + x] = m;
    }
  }
  // Dilatar (máximo) y luego suavizar.
  for (let it = 0; it < 3; it++) peq = filtro3(peq, pw, ph, true);
  for (let it = 0; it < 3; it++) peq = filtro3(peq, pw, ph, false);
  return { peq, pw, ph, f };
}

function filtro3(a: Float32Array, w: number, h: number, maximo: boolean) {
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = maximo ? 0 : 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const v = a[yy * w + xx];
          if (maximo) acc = Math.max(acc, v);
          else acc += v;
          n++;
        }
      }
      o[y * w + x] = maximo ? acc : acc / n;
    }
  }
  return o;
}

export function aplicarFiltro(cv: HTMLCanvasElement, filtro: Filtro): HTMLCanvasElement {
  if (filtro === 'original') return cv;
  const w = cv.width;
  const h = cv.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114;
  const { peq, pw, ph, f } = fondoEstimado(lum, w, h);
  const fondo = (x: number, y: number) => {
    const fx = Math.min(pw - 1.001, Math.max(0, x / f - 0.5));
    const fy = Math.min(ph - 1.001, Math.max(0, y / f - 0.5));
    const x0 = fx | 0;
    const y0 = fy | 0;
    const ax = fx - x0;
    const ay = fy - y0;
    const i = y0 * pw + x0;
    const a = peq[i] + (peq[i + 1] - peq[i]) * ax;
    const b = peq[i + pw] + (peq[i + pw + 1] - peq[i + pw]) * ax;
    return Math.max(24, a + (b - a) * ay);
  };
  // Niveles: lo que quede por debajo de NEGRO es tinta, por encima de BLANCO es papel.
  const NEGRO = 0.32;
  const BLANCO = 0.9;
  const curva = (t: number) => {
    const v = (t - NEGRO) / (BLANCO - NEGRO);
    return v <= 0 ? 0 : v >= 1 ? 255 : Math.pow(v, 1.25) * 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const o = i * 4;
      const bg = fondo(x, y);
      if (filtro === 'documento') {
        for (let k = 0; k < 3; k++) d[o + k] = curva(Math.min(1.2, d[o + k] / bg));
      } else {
        const t = Math.min(1.2, lum[i] / bg);
        let v: number;
        if (filtro === 'gris') v = curva(t);
        else v = t < 0.62 ? 0 : t > 0.78 ? 255 : ((t - 0.62) / 0.16) * 255;
        d[o] = d[o + 1] = d[o + 2] = v;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---------- Salida ----------

export function aJpeg(cv: HTMLCanvasElement, calidad = 0.85): Promise<Blob> {
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Sin memoria para la imagen'))), 'image/jpeg', calidad));
}

export function miniatura(cv: HTMLCanvasElement, lado = 360): string {
  const s = Math.min(1, lado / Math.max(cv.width, cv.height));
  const m = document.createElement('canvas');
  m.width = Math.max(1, Math.round(cv.width * s));
  m.height = Math.max(1, Math.round(cv.height * s));
  const ctx = m.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cv, 0, 0, m.width, m.height);
  return m.toDataURL('image/jpeg', 0.8);
}

const PAPEL: Record<Exclude<Tamano, 'ajustado'>, [number, number]> = {
  carta: [612, 792],
  a4: [595.28, 841.89],
};

/** Une las imágenes (JPEG) en un PDF, una por página. */
export async function imagenesAPdf(paginas: { jpeg: Blob; ancho: number; alto: number }[], tamano: Tamano): Promise<Blob> {
  const pdf = await PDFDocument.create();
  pdf.setCreator('DocLibre');
  pdf.setProducer('DocLibre');
  for (const p of paginas) {
    const img = await pdf.embedJpg(new Uint8Array(await p.jpeg.arrayBuffer()));
    const horizontal = p.ancho > p.alto;
    let W: number, H: number;
    if (tamano === 'ajustado') {
      // 150 ppp aprox.: el tamaño físico de una hoja escaneada.
      const lado = Math.max(p.ancho, p.alto);
      const k = Math.min(842 / lado, 1);
      W = p.ancho * k;
      H = p.alto * k;
    } else {
      const [a, b] = PAPEL[tamano];
      [W, H] = horizontal ? [b, a] : [a, b];
    }
    const page = pdf.addPage([W, H]);
    const k = Math.min(W / p.ancho, H / p.alto);
    const w = p.ancho * k;
    const h = p.alto * k;
    page.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  }
  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: MIME.pdf });
}
