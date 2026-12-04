import { matrizDe, nombreFuente, recorrerBordes, type EstiloBorde, type LadoBorde } from './excelExport';
import type { Hoja } from './impresion';

/**
 * Excel -> PDF: cada hoja se convierte en una tabla HTML con sus anchos, altos,
 * combinadas, fuentes, colores y bordes, y se imprime con el motor del WebView.
 * Si la hoja es más ancha que el papel, se reduce para que quepa a lo ancho.
 */

const CARTA = { ancho: 8.5, alto: 11 };
const MARGEN = 0.4; // pulgadas

const CSS_BORDE: Record<string, string> = {
  '1': '1px solid',
  '2': '0.5px solid',
  '3': '1px dotted',
  '4': '1px dashed',
  '5': '1px dashed',
  '6': '1px dashed',
  '7': '3px double',
  '8': '2px solid',
  '9': '2px dashed',
  '10': '2px dashed',
  '11': '2px dashed',
  '12': '2px dashed',
  '13': '3px solid',
};

function escapar(t: string) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function estiloTexto(c: Record<string, any>): string {
  const s: string[] = [];
  if (c.bl == 1) s.push('font-weight:700');
  if (c.it == 1) s.push('font-style:italic');
  const deco = [c.un == 1 || c.un === true ? 'underline' : '', c.cl == 1 ? 'line-through' : ''].filter(Boolean).join(' ');
  if (deco) s.push(`text-decoration:${deco}`);
  if (c.fs) s.push(`font-size:${Number(c.fs)}pt`);
  if (c.fc) s.push(`color:${c.fc}`);
  const ff = nombreFuente(c.ff);
  if (ff) s.push(`font-family:'${ff.replace(/'/g, '')}',Calibri,sans-serif`);
  return s.join(';');
}

function textoDe(c: Record<string, any>): { html: string; numero: boolean } {
  const ct = c.ct ?? {};
  if (ct.t === 'inlineStr' && Array.isArray(ct.s)) {
    return {
      html: ct.s.map((t: any) => `<span style="${estiloTexto(t)}">${escapar(String(t.v ?? '')).replace(/\r?\n/g, '<br>')}</span>`).join(''),
      numero: false,
    };
  }
  const v = c.v;
  let t = c.m != null && c.m !== '' ? String(c.m) : v == null ? '' : typeof v === 'boolean' ? (v ? 'VERDADERO' : 'FALSO') : String(v);
  const numero = typeof v === 'number' || (ct.t === 'n' && t !== '');
  t = escapar(t).replace(/\r?\n/g, '<br>');
  return { html: t, numero };
}

interface TablaHoja {
  html: string;
  anchoPx: number;
}

function tablaDeHoja(hoja: any): TablaHoja | null {
  const m = matrizDe(hoja);
  const cfg = hoja.config ?? {};
  const merges = Object.values<any>(cfg.merge ?? {}).filter((x) => x && (x.rs ?? 1) * (x.cs ?? 1) > 1);

  // Rango usado: celdas con contenido o con relleno.
  let filas = 0;
  let cols = 0;
  m.forEach((fila, r) =>
    fila?.forEach((c, ci) => {
      if (!c) return;
      const tiene = (c.v != null && c.v !== '') || (c.m != null && c.m !== '') || c.bg || (c.ct?.t === 'inlineStr' && c.ct?.s?.length);
      if (tiene) {
        filas = Math.max(filas, r + 1);
        cols = Math.max(cols, ci + 1);
      }
    }),
  );
  for (const mg of merges) {
    if (filas && mg.r < filas + 50) {
      filas = Math.max(filas, mg.r + mg.rs);
      cols = Math.max(cols, mg.c + mg.cs);
    }
  }

  // Bordes por celda.
  const bordes = new Map<string, Partial<Record<LadoBorde, EstiloBorde | null>>>();
  let hayBordes = false;
  recorrerBordes(hoja, Math.max(filas, 1), Math.max(cols, 1), (r, c, lado, b) => {
    const k = `${r}_${c}`;
    const e = bordes.get(k) ?? {};
    e[lado] = b;
    bordes.set(k, e);
    if (b) {
      hayBordes = true;
      filas = Math.max(filas, r + 1);
      cols = Math.max(cols, c + 1);
    }
  });
  if (!filas || !cols) return null;
  filas = Math.min(filas, 5000);
  cols = Math.min(cols, 200);

  // Si la hoja no tiene bordes propios se dibuja una cuadrícula suave para que se lea.
  const cuadricula = !hayBordes && hoja.showGridLines !== false && hoja.showGridLines !== 0;

  const colOculta = (c: number) => cfg.colhidden?.[c] != null;
  const filaOculta = (r: number) => cfg.rowhidden?.[r] != null;
  const anchoCol = (c: number) => Number(cfg.columnlen?.[c] ?? hoja.defaultColWidth ?? 73);
  const altoFila = (r: number) => Number(cfg.rowlen?.[r] ?? hoja.defaultRowHeight ?? 19);

  const cubiertas = new Set<string>();
  const principal = new Map<string, { rs: number; cs: number }>();
  for (const mg of merges) {
    principal.set(`${mg.r}_${mg.c}`, { rs: mg.rs, cs: mg.cs });
    for (let r = mg.r; r < mg.r + mg.rs; r++) for (let c = mg.c; c < mg.c + mg.cs; c++) if (r !== mg.r || c !== mg.c) cubiertas.add(`${r}_${c}`);
  }

  let anchoPx = 0;
  const colgroup: string[] = [];
  for (let c = 0; c < cols; c++) {
    if (colOculta(c)) continue;
    anchoPx += anchoCol(c);
    colgroup.push(`<col style="width:${anchoCol(c)}px">`);
  }

  const lado = (b: EstiloBorde | null | undefined) => (b ? `${CSS_BORDE[String(b.style)] ?? '1px solid'} ${b.color || '#000'}` : '');
  const filasHtml: string[] = [];
  for (let r = 0; r < filas; r++) {
    if (filaOculta(r)) continue;
    const celdas: string[] = [];
    for (let c = 0; c < cols; c++) {
      if (colOculta(c)) continue;
      const k = `${r}_${c}`;
      if (cubiertas.has(k)) continue;
      const cel = (m[r]?.[c] ?? {}) as Record<string, any>;
      const mg = principal.get(k);
      const st: string[] = [];
      const { html, numero } = textoDe(cel);
      const ht = cel.ht != null ? Number(cel.ht) : numero ? 2 : 1;
      st.push(`text-align:${ht === 0 ? 'center' : ht === 2 ? 'right' : 'left'}`);
      const vt = cel.vt != null ? Number(cel.vt) : 2;
      st.push(`vertical-align:${vt === 0 ? 'middle' : vt === 1 ? 'top' : 'bottom'}`);
      if (String(cel.tb) === '2') st.push('white-space:pre-wrap;word-break:break-word');
      if (cel.bg) st.push(`background:${cel.bg}`);
      const tx = estiloTexto(cel);
      if (tx) st.push(tx);
      const b = bordes.get(k);
      // El borde inferior/derecho de una combinada lo lleva su última celda.
      const bFin = mg ? bordes.get(`${r + mg.rs - 1}_${c + mg.cs - 1}`) : b;
      const bAbajo = mg ? bordes.get(`${r + mg.rs - 1}_${c}`) : b;
      const bDer = mg ? bordes.get(`${r}_${c + mg.cs - 1}`) : b;
      if (cuadricula) st.push('border:0.5px solid #c8ccd2');
      const t = lado(b?.top);
      const l = lado(b?.left);
      const bo = lado(bAbajo?.bottom ?? bFin?.bottom);
      const ri = lado(bDer?.right ?? bFin?.right);
      if (t) st.push(`border-top:${t}`);
      if (l) st.push(`border-left:${l}`);
      if (bo) st.push(`border-bottom:${bo}`);
      if (ri) st.push(`border-right:${ri}`);
      const span = mg ? `${mg.rs > 1 ? ` rowspan="${mg.rs}"` : ''}${mg.cs > 1 ? ` colspan="${mg.cs}"` : ''}` : '';
      celdas.push(`<td${span} style="${st.join(';')}">${html}</td>`);
    }
    filasHtml.push(`<tr style="height:${altoFila(r)}px">${celdas.join('')}</tr>`);
  }

  return {
    anchoPx,
    html: `<table class="tabla-impresa" style="width:${anchoPx}px"><colgroup>${colgroup.join('')}</colgroup><tbody>${filasHtml.join('')}</tbody></table>`,
  };
}

/** Prepara el contenido a imprimir y el tamaño de página. */
export function hojasAImpresion(hojas: any[]): { nodo: HTMLElement; hoja: Hoja } {
  const tablas = [...hojas]
    .filter((h) => h.hide != 1)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(tablaDeHoja)
    .filter((t): t is TablaHoja => !!t);
  if (!tablas.length) throw new Error('La hoja está vacía');

  const util = (pulgadas: number) => (pulgadas - MARGEN * 2) * 96;
  const masAncha = Math.max(...tablas.map((t) => t.anchoPx));
  // Horizontal si en vertical habría que achicar mucho.
  const horizontal = masAncha > util(CARTA.ancho) * 1.15;
  const hoja: Hoja = horizontal
    ? { anchoPulgadas: CARTA.alto, altoPulgadas: CARTA.ancho, margenPulgadas: MARGEN }
    : { anchoPulgadas: CARTA.ancho, altoPulgadas: CARTA.alto, margenPulgadas: MARGEN };
  const disponible = util(hoja.anchoPulgadas);

  const nodo = document.createElement('main');
  nodo.className = 'excel-impresion';
  nodo.innerHTML = tablas
    .map((t) => {
      const zoom = Math.min(1, disponible / t.anchoPx);
      return `<section class="hoja-impresa" style="zoom:${zoom.toFixed(4)}">${t.html}</section>`;
    })
    .join('');
  return { nodo, hoja };
}
