import { degrees, PDFDocument, rgb, StandardFonts, BlendMode, PDFTextField, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, type PDFFont, type PDFPage } from 'pdf-lib';

/**
 * Modelo del editor de PDF.
 *
 * Todas las posiciones se guardan en el espacio de usuario del PDF (puntos,
 * origen abajo-izquierda, sin rotación), así no dependen del zoom ni de que la
 * página se rote después. La vista las convierte con el viewport de pdf.js.
 */

export type Punto = [number, number];

/** Rectángulo en espacio PDF: (x1,y1) abajo-izquierda, (x2,y2) arriba-derecha. */
export interface Caja {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type Fuente = 'helvetica' | 'times' | 'courier';

interface Base {
  id: string;
  pagina: string; // id de la página (RefPagina.id)
}

export interface AnotTexto extends Base {
  tipo: 'texto';
  /** esquina superior izquierda del texto, en espacio PDF */
  ancla: Punto;
  texto: string;
  tamano: number;
  color: string;
  fuente: Fuente;
  negrita: boolean;
  /** rotación de la vista cuando se creó: el texto se escribe derecho respecto a esa vista */
  giro: number;
}

export interface AnotRect extends Base {
  tipo: 'tapar' | 'resaltar' | 'marco';
  caja: Caja;
  color: string;
}

export interface AnotTrazo extends Base {
  tipo: 'dibujo';
  puntos: Punto[];
  color: string;
  grosor: number;
}

export interface AnotImagen extends Base {
  tipo: 'imagen';
  caja: Caja;
  /** data URL png/jpeg */
  src: string;
  giro: number;
}

export type Anotacion = AnotTexto | AnotRect | AnotTrazo | AnotImagen;

/** Una página del documento final. */
export interface RefPagina {
  id: string;
  /** índice de la fuente (0 = documento original, >0 = PDFs unidos, -1 = página en blanco) */
  fuente: number;
  indice: number;
  /** rotación extra aplicada por el usuario (0/90/180/270) */
  giro: number;
  /** tamaño para páginas en blanco (puntos) */
  ancho?: number;
  alto?: number;
}

let contador = 0;
export const nuevoId = (p = 'a') => `${p}${Date.now().toString(36)}${(contador++).toString(36)}`;

export function hexARgb(hex: string) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Caracteres que las fuentes estándar del PDF (WinAnsi) pueden escribir. */
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function limpiarTexto(t: string) {
  return [...t.replace(/\r/g, '').replace(/\t/g, '    ')]
    .map((ch) => {
      const c = ch.codePointAt(0)!;
      if (ch === '\n' || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WIN_ANSI_EXTRA.includes(ch)) return ch;
      return '?';
    })
    .join('');
}

function cajaAPath(c: Caja) {
  // drawSvgPath dibuja con el eje Y hacia abajo desde (0,0): se invierte Y.
  return `M ${c.x1} ${-c.y1} L ${c.x2} ${-c.y1} L ${c.x2} ${-c.y2} L ${c.x1} ${-c.y2} Z`;
}

function suavizar(puntos: Punto[]) {
  if (puntos.length < 3) return puntos.map(([x, y], i) => `${i ? 'L' : 'M'} ${x} ${-y}`).join(' ');
  let d = `M ${puntos[0][0]} ${-puntos[0][1]}`;
  for (let i = 1; i < puntos.length - 1; i++) {
    const [x, y] = puntos[i];
    const [nx, ny] = puntos[i + 1];
    d += ` Q ${x} ${-y} ${(x + nx) / 2} ${-(y + ny) / 2}`;
  }
  const [lx, ly] = puntos[puntos.length - 1];
  return d + ` L ${lx} ${-ly}`;
}

const ALTO_LINEA = 1.2;

/** Ancho/alto de un texto en puntos (para la vista y para el PDF). */
export function medirTexto(fuente: PDFFont, texto: string, tamano: number) {
  const lineas = limpiarTexto(texto).split('\n');
  const ancho = Math.max(...lineas.map((l) => fuente.widthOfTextAtSize(l, tamano)), 1);
  return { ancho, alto: lineas.length * tamano * ALTO_LINEA };
}

const NOMBRE_FUENTE: Record<Fuente, [StandardFonts, StandardFonts]> = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold],
};

/** Rota un vector (dx,dy) en espacio PDF según el giro de la vista. */
function girar(dx: number, dy: number, giro: number): Punto {
  switch (((giro % 360) + 360) % 360) {
    case 90:
      return [-dy, dx];
    case 180:
      return [-dx, -dy];
    case 270:
      return [dy, -dx];
    default:
      return [dx, dy];
  }
}

async function dibujarTexto(doc: PDFDocument, pag: PDFPage, a: AnotTexto, fuentes: Map<string, PDFFont>) {
  const nombre = NOMBRE_FUENTE[a.fuente][a.negrita ? 1 : 0];
  let f = fuentes.get(nombre);
  if (!f) {
    f = await doc.embedFont(nombre);
    fuentes.set(nombre, f);
  }
  const lineas = limpiarTexto(a.texto).split('\n');
  // El texto "derecho" en la vista va girado +giro (antihorario) en el espacio PDF.
  const rot = a.giro;
  lineas.forEach((linea, i) => {
    // Desplazamiento desde el ancla (arriba-izquierda) hasta la línea base, en ejes de la vista.
    const bajar = a.tamano * (0.85 + i * ALTO_LINEA);
    const [dx, dy] = girar(0, -bajar, rot);
    pag.drawText(linea, {
      x: a.ancla[0] + dx,
      y: a.ancla[1] + dy,
      size: a.tamano,
      font: f!,
      color: hexARgb(a.color),
      rotate: degrees(rot),
    });
  });
}

async function dibujarImagen(doc: PDFDocument, pag: PDFPage, a: AnotImagen) {
  const m = a.src.match(/^data:image\/(png|jpe?g);base64,/i);
  if (!m) return;
  const bytes = Uint8Array.from(atob(a.src.slice(a.src.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const img = m[1].toLowerCase() === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const { x1, y1, x2, y2 } = a.caja;
  const g = ((a.giro % 360) + 360) % 360;
  // La imagen se ve derecha en la vista con giro g; en el PDF va girada +g.
  const ancho = g % 180 === 0 ? x2 - x1 : y2 - y1;
  const alto = g % 180 === 0 ? y2 - y1 : x2 - x1;
  // Esquina inferior izquierda de la imagen (en sus propios ejes) dentro de la caja.
  const origen: Record<number, Punto> = { 0: [x1, y1], 90: [x2, y1], 180: [x2, y2], 270: [x1, y2] };
  const [x, y] = origen[g] ?? [x1, y1];
  pag.drawImage(img, { x, y, width: ancho, height: alto, rotate: degrees(g) });
}

export interface Fuentes {
  /** bytes de cada PDF fuente (0 = original) */
  bytes: Uint8Array[];
  /** contraseña del original, si tenía */
  clave?: string;
}

export interface Formulario {
  [campo: string]: string | boolean;
}

/** Imagen JPEG de una página (sin anotaciones), para eliminar de verdad lo tapado. */
export type Rasterizar = (ref: RefPagina) => Promise<Uint8Array>;

/** Aplica páginas, anotaciones y formulario, y devuelve el PDF final. */
export async function guardarPdf(
  fuentes: Fuentes,
  paginas: RefPagina[],
  anots: Anotacion[],
  formulario?: Formulario,
  rasterizar?: Rasterizar,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(fuentes.bytes[0], { ignoreEncryption: true, updateMetadata: false });

  // Formulario antes de reordenar (los campos viven en el catálogo del documento).
  if (formulario && Object.keys(formulario).length) {
    const form = doc.getForm();
    for (const [nombre, valor] of Object.entries(formulario)) {
      try {
        const campo = form.getField(nombre);
        if (campo instanceof PDFTextField) campo.setText(String(valor));
        else if (campo instanceof PDFCheckBox) {
          if (valor) campo.check();
          else campo.uncheck();
        }
        else if (campo instanceof PDFDropdown || campo instanceof PDFOptionList) {
          if (valor) campo.select(String(valor));
          else campo.clear();
        }
        else if (campo instanceof PDFRadioGroup && valor) campo.select(String(valor));
      } catch (e) {
        console.warn('Campo', nombre, e);
      }
    }
    try {
      form.updateFieldAppearances(await doc.embedFont(StandardFonts.Helvetica));
    } catch {
      /* apariencias por defecto */
    }
  }

  const originales = doc.getPages();
  const otros = new Map<number, PDFDocument>();
  const copiadas = new Map<string, PDFPage>();

  // Copiar páginas de otros PDFs unidos.
  for (const p of paginas) {
    if (p.fuente <= 0) continue;
    if (!otros.has(p.fuente)) otros.set(p.fuente, await PDFDocument.load(fuentes.bytes[p.fuente], { ignoreEncryption: true }));
    const [c] = await doc.copyPages(otros.get(p.fuente)!, [p.indice]);
    copiadas.set(p.id, c);
  }

  // Páginas con zonas tapadas que deben quedar realmente borradas: se sustituyen
  // por una imagen de la página, así el texto oculto deja de existir en el archivo.
  const aplanadas = new Map<string, PDFPage>();
  if (rasterizar) {
    for (const ref of paginas) {
      if (!anots.some((a) => a.pagina === ref.id && a.tipo === 'tapar')) continue;
      const fuentePag = ref.fuente === 0 ? originales[ref.indice] : ref.fuente > 0 ? copiadas.get(ref.id) : null;
      if (!fuentePag) continue;
      const { x, y, width, height } = fuentePag.getCropBox();
      const img = await doc.embedJpg(await rasterizar(ref));
      // Se crea al final y se suelta; más abajo se inserta en su lugar.
      const nueva = doc.addPage([width, height]);
      doc.removePage(doc.getPageCount() - 1);
      nueva.setMediaBox(x, y, width, height);
      nueva.drawImage(img, { x, y, width, height });
      nueva.setRotation(fuentePag.getRotation());
      aplanadas.set(ref.id, nueva);
    }
  }

  // ¿Cambió la estructura? Si no, se edita en el sitio (conserva todo lo demás).
  const igual =
    !aplanadas.size && paginas.length === originales.length && paginas.every((p, i) => p.fuente === 0 && p.indice === i);
  const finales: PDFPage[] = [];
  if (igual) {
    finales.push(...originales);
  } else {
    for (let i = originales.length - 1; i >= 0; i--) doc.removePage(i);
    paginas.forEach((p, i) => {
      if (aplanadas.has(p.id)) doc.insertPage(i, aplanadas.get(p.id)!);
      else if (p.fuente === 0) doc.insertPage(i, originales[p.indice]);
      else if (p.fuente > 0) doc.insertPage(i, copiadas.get(p.id)!);
      else doc.insertPage(i, [p.ancho ?? 612, p.alto ?? 792]);
      finales.push(doc.getPage(i));
    });
  }

  const fuentesPdf = new Map<string, PDFFont>();
  for (let i = 0; i < paginas.length; i++) {
    const ref = paginas[i];
    const pag = finales[i];
    if (ref.giro) pag.setRotation(degrees((pag.getRotation().angle + ref.giro) % 360));
    for (const a of anots.filter((x) => x.pagina === ref.id)) {
      switch (a.tipo) {
        case 'tapar':
          pag.drawSvgPath(cajaAPath(a.caja), { x: 0, y: 0, color: hexARgb(a.color), borderWidth: 0 });
          break;
        case 'resaltar':
          pag.drawSvgPath(cajaAPath(a.caja), { x: 0, y: 0, color: hexARgb(a.color), opacity: 0.38, borderWidth: 0, blendMode: BlendMode.Multiply });
          break;
        case 'marco':
          pag.drawSvgPath(cajaAPath(a.caja), { x: 0, y: 0, borderColor: hexARgb(a.color), borderWidth: 2 });
          break;
        case 'dibujo':
          if (a.puntos.length)
            pag.drawSvgPath(suavizar(a.puntos), { x: 0, y: 0, borderColor: hexARgb(a.color), borderWidth: a.grosor, borderLineCap: 1 as any });
          break;
        case 'texto':
          if (a.texto.trim()) await dibujarTexto(doc, pag, a, fuentesPdf);
          break;
        case 'imagen':
          await dibujarImagen(doc, pag, a);
          break;
      }
    }
  }

  doc.setProducer('DocLibre');
  doc.setModificationDate(new Date());
  return doc.save({ useObjectStreams: true });
}

/** Lee los campos de formulario del PDF (para la pantalla "Rellenar formulario"). */
export async function leerFormulario(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const campos: { nombre: string; tipo: 'texto' | 'casilla' | 'lista' | 'radio'; valor: string | boolean; opciones?: string[]; multilinea?: boolean }[] = [];
  for (const campo of doc.getForm().getFields()) {
    const nombre = campo.getName();
    try {
      if (campo instanceof PDFTextField) campos.push({ nombre, tipo: 'texto', valor: campo.getText() ?? '', multilinea: campo.isMultiline() });
      else if (campo instanceof PDFCheckBox) campos.push({ nombre, tipo: 'casilla', valor: campo.isChecked() });
      else if (campo instanceof PDFDropdown || campo instanceof PDFOptionList) campos.push({ nombre, tipo: 'lista', valor: campo.getSelected()?.[0] ?? '', opciones: campo.getOptions() });
      else if (campo instanceof PDFRadioGroup) campos.push({ nombre, tipo: 'radio', valor: campo.getSelected() ?? '', opciones: campo.getOptions() });
    } catch {
      /* campo dañado */
    }
  }
  return campos;
}
