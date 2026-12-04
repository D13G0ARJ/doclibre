import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from 'pdf-lib';
import { abrirPdf } from './pdfVista';

/**
 * Reducir el tamaño de un PDF.
 *
 * - "normal": vuelve a comprimir las fotos que lleva dentro (JPEG) a una
 *   resolución razonable. El texto sigue siendo texto: seleccionable y nítido.
 * - "maxima": cada página se convierte en una imagen. Lo reduce mucho más,
 *   pero el texto ya no se puede seleccionar ni copiar.
 */

export type ModoCompresion = 'normal' | 'maxima';
type Progreso = (hechos: number, total: number) => void;

const pausa = () => new Promise((r) => setTimeout(r, 0));

function nombreDe(o: unknown): string | null {
  return o instanceof PDFName ? o.decodeText() : null;
}

/** La foto JPEG va al final de la cadena de filtros (a veces envuelta en ASCII85, Flate...). */
function esJpeg(dict: PDFDict) {
  const f = dict.get(PDFName.of('Filter'));
  if (f instanceof PDFName) return nombreDe(f) === 'DCTDecode';
  if (f instanceof PDFArray && f.size() >= 1) return nombreDe(f.get(f.size() - 1)) === 'DCTDecode';
  return false;
}

/** Bytes JPEG de la imagen, quitando primero los filtros que la envuelven. */
function bytesJpeg(doc: PDFDocument, obj: PDFRawStream): Uint8Array {
  const f = obj.dict.get(PDFName.of('Filter'));
  if (!(f instanceof PDFArray) || f.size() === 1) return obj.contents;
  const previos = PDFArray.withContext(doc.context);
  for (let i = 0; i < f.size() - 1; i++) previos.push(f.get(i));
  const dict = obj.dict.clone(doc.context);
  dict.set(PDFName.of('Filter'), previos);
  dict.delete(PDFName.of('DecodeParms'));
  return decodePDFRawStream(PDFRawStream.of(dict, obj.contents)).decode();
}

/** Solo imágenes RGB o en gris: las CMYK o con trucos de color se dejan como están. */
function colorSeguro(doc: PDFDocument, dict: PDFDict) {
  if (dict.has(PDFName.of('Decode')) || dict.has(PDFName.of('Mask'))) return false;
  const cs = dict.lookup(PDFName.of('ColorSpace'));
  const n = nombreDe(cs);
  if (n) return n === 'DeviceRGB' || n === 'DeviceGray';
  if (cs instanceof PDFArray && nombreDe(cs.get(0)) === 'ICCBased') {
    const perfil = doc.context.lookup(cs.get(1));
    const comps = perfil instanceof PDFRawStream ? perfil.dict.lookup(PDFName.of('N')) : null;
    return comps instanceof PDFNumber && (comps.asNumber() === 3 || comps.asNumber() === 1);
  }
  return false;
}

function aJpeg(cv: HTMLCanvasElement, calidad: number): Promise<Blob> {
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Sin memoria'))), 'image/jpeg', calidad));
}

async function recomprimirImagenes(bytes: Uint8Array, progreso?: Progreso): Promise<Uint8Array> {
  const LADO = 1600;
  const CALIDAD = 0.68;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const imagenes: [PDFRef, PDFRawStream][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (nombreDe(obj.dict.get(PDFName.of('Subtype'))) !== 'Image') continue;
    if (!esJpeg(obj.dict) || !colorSeguro(doc, obj.dict)) continue;
    imagenes.push([ref, obj]);
  }
  for (let i = 0; i < imagenes.length; i++) {
    progreso?.(i, imagenes.length);
    await pausa();
    const [ref, obj] = imagenes[i];
    try {
      const jpeg = bytesJpeg(doc, obj);
      const bmp = await createImageBitmap(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
      const s = Math.min(1, LADO / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas');
      const W = Math.max(1, Math.round(bmp.width * s));
      const H = Math.max(1, Math.round(bmp.height * s));
      cv.width = W;
      cv.height = H;
      const ctx = cv.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, W, H);
      bmp.close();
      const nuevo = new Uint8Array(await (await aJpeg(cv, CALIDAD)).arrayBuffer());
      cv.width = cv.height = 0;
      if (nuevo.length > obj.contents.length * 0.9) continue; // no vale la pena
      const dict = obj.dict.clone(doc.context);
      dict.set(PDFName.of('Width'), PDFNumber.of(W));
      dict.set(PDFName.of('Height'), PDFNumber.of(H));
      dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
      dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
      dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
      dict.delete(PDFName.of('DecodeParms'));
      dict.set(PDFName.of('Length'), PDFNumber.of(nuevo.length));
      doc.context.assign(ref, PDFRawStream.of(dict, nuevo));
    } catch (e) {
      console.warn('Imagen omitida', e);
    }
  }
  progreso?.(imagenes.length, imagenes.length);
  return doc.save({ useObjectStreams: true });
}

async function paginasComoImagen(bytes: Uint8Array, progreso?: Progreso): Promise<Uint8Array> {
  const PPP = 110;
  const { doc: fuente } = await abrirPdf(bytes.slice(), async () => null);
  const salida = await PDFDocument.create();
  salida.setProducer('DocLibre');
  try {
    for (let i = 1; i <= fuente.numPages; i++) {
      progreso?.(i - 1, fuente.numPages);
      await pausa();
      const pg = await fuente.getPage(i);
      const base = pg.getViewport({ scale: 1 }); // ya incluye la rotación de la página
      const escala = Math.min(PPP / 72, Math.sqrt(8_000_000 / (base.width * base.height)));
      const vp = pg.getViewport({ scale: escala });
      const cv = document.createElement('canvas');
      cv.width = Math.floor(vp.width);
      cv.height = Math.floor(vp.height);
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvas: cv, viewport: vp } as any).promise;
      const jpg = await salida.embedJpg(new Uint8Array(await (await aJpeg(cv, 0.62)).arrayBuffer()));
      cv.width = cv.height = 0;
      const p = salida.addPage([base.width, base.height]);
      p.drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
      pg.cleanup();
    }
  } finally {
    fuente.loadingTask.destroy();
  }
  progreso?.(1, 1);
  return salida.save({ useObjectStreams: true });
}

export async function comprimirPdf(bytes: Uint8Array, modo: ModoCompresion, progreso?: Progreso): Promise<Uint8Array> {
  return modo === 'normal' ? recomprimirImagenes(bytes, progreso) : paginasComoImagen(bytes, progreso);
}

export function tamanoLegible(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} MB`;
}
