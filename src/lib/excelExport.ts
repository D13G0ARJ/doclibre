import ExcelJS from 'exceljs';
import { MIME } from './archivos';

/**
 * Convierte las hojas de FortuneSheet a un .xlsx real con ExcelJS.
 * Conserva: valores, fórmulas (con su último resultado), formatos de número,
 * fuente, negrita/cursiva/subrayado/tachado, colores, relleno, alineación,
 * ajuste de texto, celdas combinadas, bordes, ancho de columnas, alto de filas,
 * filas/columnas ocultas, paneles fijos, vínculos, texto enriquecido e imágenes.
 */

type Celda = Record<string, any> | null | undefined;

const FUENTES_INDICE = ['Times New Roman', 'Arial', 'Tahoma', 'Verdana', 'Calibri', 'Courier New'];

const ESTILO_BORDE: Record<string, ExcelJS.BorderStyle> = {
  '1': 'thin',
  '2': 'hair',
  '3': 'dotted',
  '4': 'dashed',
  '5': 'dashDot',
  '6': 'dashDotDot',
  '7': 'double',
  '8': 'medium',
  '9': 'mediumDashed',
  '10': 'mediumDashDot',
  '11': 'mediumDashDotDot',
  '12': 'slantDashDot',
  '13': 'thick',
};

function argb(color?: string): string | undefined {
  if (!color || typeof color !== 'string') return undefined;
  let c = color.trim();
  const rgb = c.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (rgb) c = '#' + [rgb[1], rgb[2], rgb[3]].map((n) => (+n).toString(16).padStart(2, '0')).join('');
  if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  if (!/^#[0-9a-f]{6}$/i.test(c)) return undefined;
  return 'FF' + c.slice(1).toUpperCase();
}

export function nombreFuente(ff: unknown): string | undefined {
  if (ff == null || ff === '') return undefined;
  if (typeof ff === 'number' || /^\d+$/.test(String(ff))) return FUENTES_INDICE[Number(ff)] ?? undefined;
  return String(ff).replace(/["']/g, '').split(',')[0].trim() || undefined;
}

function fuente(c: Record<string, any>): Partial<ExcelJS.Font> | undefined {
  const f: Partial<ExcelJS.Font> = {};
  if (c.bl == 1) f.bold = true;
  if (c.it == 1) f.italic = true;
  if (c.un == 1 || c.un === true) f.underline = true;
  if (c.cl == 1) f.strike = true;
  if (c.fs) f.size = Number(c.fs);
  const color = argb(c.fc);
  if (color && color !== 'FF000000') f.color = { argb: color };
  const nombre = nombreFuente(c.ff);
  if (nombre) f.name = nombre;
  return Object.keys(f).length ? f : undefined;
}

function columnaLetra(n: number) {
  let s = '';
  n += 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Matriz de celdas de una hoja, venga como `data` o como `celldata`. */
export function matrizDe(hoja: any): Celda[][] {
  if (Array.isArray(hoja.data) && hoja.data.length) return hoja.data;
  const m: Celda[][] = [];
  for (const cd of hoja.celldata ?? []) {
    (m[cd.r] ??= [])[cd.c] = cd.v;
  }
  return m;
}

function valorDe(c: Record<string, any>): ExcelJS.CellValue {
  const ct = c.ct ?? {};
  // Texto enriquecido (varias fuentes dentro de una celda).
  if (ct.t === 'inlineStr' && Array.isArray(ct.s) && ct.s.length) {
    return {
      richText: ct.s.map((t: any) => ({ text: String(t.v ?? '').replace(/\r\n/g, '\n'), font: fuente(t) })),
    };
  }
  if (c.f && typeof c.f === 'string') {
    const resultado = c.v === '' || c.v == null ? undefined : c.v;
    return { formula: c.f.replace(/^=/, ''), result: resultado } as ExcelJS.CellFormulaValue;
  }
  let v = c.v;
  if (v == null || v === '') {
    if (ct.t === 'inlineStr' && Array.isArray(ct.s)) return '';
    return c.m ?? null;
  }
  if (typeof v === 'boolean') return v;
  if (ct.t === 'b') return String(v).toUpperCase() === 'TRUE';
  if (ct.t === 's' || ct.fa === '@') return String(v);
  if (typeof v === 'number') return v;
  // Números que llegaron como texto ("120"): en Excel SUMA ignora el texto,
  // así que se guardan como número. Se respetan ceros a la izquierda (códigos).
  if (typeof v === 'string' && /^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(v.trim()) && v.trim().length < 16) return Number(v);
  return v;
}

export type LadoBorde = 'top' | 'left' | 'bottom' | 'right';
export interface EstiloBorde {
  style: any;
  color?: string;
}

/** Recorre los bordes de FortuneSheet y llama a `poner` por cada lado de cada celda. */
export function recorrerBordes(hoja: any, filas: number, cols: number, poner: (r: number, c: number, lado: LadoBorde, b: EstiloBorde | null) => void) {
  const lista: any[] = hoja.config?.borderInfo ?? [];
  const valido = (s: any): EstiloBorde | undefined => (s && s.style != null && String(s.style) !== '0' ? s : undefined);
  const ok = (r: number, c: number, lado: LadoBorde, b?: EstiloBorde) => {
    if (!b || r < 0 || c < 0) return;
    poner(r, c, lado, b);
  };
  for (const info of lista) {
    if (info.rangeType === 'cell' && info.value) {
      const v = info.value;
      ok(v.row_index, v.col_index, 'left', valido(v.l));
      ok(v.row_index, v.col_index, 'right', valido(v.r));
      ok(v.row_index, v.col_index, 'top', valido(v.t));
      ok(v.row_index, v.col_index, 'bottom', valido(v.b));
      continue;
    }
    if (info.rangeType !== 'range') continue;
    const b = valido({ style: info.style, color: info.color });
    const tipo: string = info.borderType ?? 'border-all';
    for (const rg of info.range ?? []) {
      const [r1, r2] = rg.row ?? [0, 0];
      const [c1, c2] = rg.column ?? [0, 0];
      if (r2 >= filas + 2000 || c2 >= cols + 500) continue; // filas/columnas completas: se omiten
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          if (tipo === 'border-none') {
            for (const l of ['top', 'left', 'bottom', 'right'] as LadoBorde[]) poner(r, c, l, null);
            continue;
          }
          const todo = tipo === 'border-all';
          const fuera = tipo === 'border-outside';
          const dentro = tipo === 'border-inside';
          if (todo || (fuera && r === r1) || (tipo === 'border-top' && r === r1) || (dentro && r > r1) || (tipo === 'border-horizontal' && r > r1)) ok(r, c, 'top', b);
          if (todo || (fuera && r === r2) || (tipo === 'border-bottom' && r === r2) || (dentro && r < r2) || (tipo === 'border-horizontal' && r < r2)) ok(r, c, 'bottom', b);
          if (todo || (fuera && c === c1) || (tipo === 'border-left' && c === c1) || (dentro && c > c1) || (tipo === 'border-vertical' && c > c1)) ok(r, c, 'left', b);
          if (todo || (fuera && c === c2) || (tipo === 'border-right' && c === c2) || (dentro && c < c2) || (tipo === 'border-vertical' && c < c2)) ok(r, c, 'right', b);
        }
      }
    }
  }
}

function bordesDe(hoja: any, ws: ExcelJS.Worksheet, filas: number, cols: number) {
  recorrerBordes(hoja, filas, cols, (r, c, lado, b) => {
    const celda = ws.getCell(r + 1, c + 1);
    if (!b) {
      const resto = { ...(celda.border ?? {}) };
      delete (resto as any)[lado];
      celda.border = resto;
      return;
    }
    celda.border = { ...(celda.border ?? {}), [lado]: { style: ESTILO_BORDE[String(b.style)] ?? 'thin', color: { argb: argb(b.color) ?? 'FF000000' } } };
  });
}

function imagenesDe(hoja: any, ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook) {
  const imgs: any[] = hoja.images ?? [];
  if (!imgs.length) return;
  const anchoCol = (c: number) => Number(hoja.config?.columnlen?.[c] ?? hoja.defaultColWidth ?? 73);
  const altoFila = (r: number) => Number(hoja.config?.rowlen?.[r] ?? hoja.defaultRowHeight ?? 19);
  const posicion = (px: number, medida: (i: number) => number) => {
    let i = 0;
    let acum = 0;
    while (i < 10000 && acum + medida(i) <= px) acum += medida(i++);
    return i + (px - acum) / medida(i);
  };
  for (const im of imgs) {
    const m = String(im.src ?? '').match(/^data:image\/(png|jpe?g|gif);base64,(.+)$/i);
    if (!m) continue;
    const id = wb.addImage({ base64: m[2], extension: (m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase()) as 'png' | 'jpeg' | 'gif' });
    ws.addImage(id, {
      tl: { col: posicion(im.left ?? 0, anchoCol), row: posicion(im.top ?? 0, altoFila) } as any,
      ext: { width: im.width ?? 100, height: im.height ?? 100 },
    });
  }
}

export async function hojasAXlsx(hojas: any[]): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DocLibre';
  wb.created = new Date();
  const ordenadas = [...hojas].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const usados = new Set<string>();

  for (const hoja of ordenadas) {
    let nombre = String(hoja.name || 'Hoja').replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Hoja';
    for (let n = 2; usados.has(nombre.toLowerCase()); n++) nombre = `${nombre.slice(0, 28)} ${n}`;
    usados.add(nombre.toLowerCase());

    const ws = wb.addWorksheet(nombre, {
      state: hoja.hide == 1 ? 'hidden' : 'visible',
      properties: { tabColor: argb(hoja.color) ? { argb: argb(hoja.color)! } : undefined } as any,
      views: [{ showGridLines: hoja.showGridLines !== false && hoja.showGridLines !== 0 }],
    });

    const m = matrizDe(hoja);
    let filas = 0;
    let cols = 0;
    m.forEach((fila, r) =>
      fila?.forEach((c, ci) => {
        if (!c) return;
        filas = Math.max(filas, r + 1);
        cols = Math.max(cols, ci + 1);
        // Las celdas cubiertas por una combinación solo llevan su formato.
        const cubierta = c.mc && c.mc.rs == null;
        const celda = ws.getCell(r + 1, ci + 1);
        if (!cubierta) {
          const v = valorDe(c);
          if (v !== null && v !== undefined) celda.value = v;
        }
        const fa = c.ct?.fa;
        if (fa && fa !== 'General' && fa !== '@') celda.numFmt = fa;
        else if (fa === '@') celda.numFmt = '@';
        const f = fuente(c);
        if (f) celda.font = f;
        const relleno = argb(c.bg);
        if (relleno) celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: relleno } };
        const al: Partial<ExcelJS.Alignment> = {};
        if (c.ht != null) al.horizontal = ({ 0: 'center', 1: 'left', 2: 'right' } as any)[c.ht];
        if (c.vt != null) al.vertical = ({ 0: 'middle', 1: 'top', 2: 'bottom' } as any)[c.vt];
        if (String(c.tb) === '2') al.wrapText = true;
        if (c.tr != null && c.tr !== '0') al.textRotation = ({ 1: 45, 2: -45, 3: 'vertical', 4: 90, 5: -90 } as any)[c.tr];
        if (Object.keys(al).some((k) => (al as any)[k] != null)) celda.alignment = al;
      }),
    );

    // Combinadas
    for (const mg of Object.values<any>(hoja.config?.merge ?? {})) {
      if (!mg || (mg.rs ?? 1) * (mg.cs ?? 1) <= 1) continue;
      try {
        ws.mergeCells(mg.r + 1, mg.c + 1, mg.r + mg.rs, mg.c + mg.cs);
      } catch {
        /* combinación solapada: se ignora */
      }
    }

    // Anchos (px -> caracteres) y altos (px -> puntos)
    for (const [c, px] of Object.entries<any>(hoja.config?.columnlen ?? {})) {
      ws.getColumn(Number(c) + 1).width = Math.max(1, Math.round((Number(px) / 7) * 100) / 100);
    }
    for (const [r, px] of Object.entries<any>(hoja.config?.rowlen ?? {})) {
      ws.getRow(Number(r) + 1).height = Math.round(Number(px) * 0.75 * 100) / 100;
    }
    for (const c of Object.keys(hoja.config?.colhidden ?? {})) ws.getColumn(Number(c) + 1).hidden = true;
    for (const r of Object.keys(hoja.config?.rowhidden ?? {})) ws.getRow(Number(r) + 1).hidden = true;

    bordesDe(hoja, ws, filas, cols);

    // Vínculos
    for (const [clave, hl] of Object.entries<any>(hoja.hyperlink ?? {})) {
      const [r, c] = clave.split('_').map(Number);
      if (!hl?.linkAddress || isNaN(r) || isNaN(c)) continue;
      const celda = ws.getCell(r + 1, c + 1);
      const texto = celda.value == null ? hl.linkAddress : String((celda.value as any).result ?? celda.value);
      celda.value = hl.linkType === 'webpage' ? { text: texto, hyperlink: hl.linkAddress } : { text: texto, hyperlink: `#${hl.linkAddress}` };
    }

    // Paneles fijos
    const fz = hoja.frozen;
    if (fz?.type) {
      const rf = fz.range?.row_focus ?? 0;
      const cf = fz.range?.column_focus ?? 0;
      const ySplit = fz.type === 'row' || fz.type === 'both' ? 1 : fz.type === 'rangeRow' || fz.type === 'rangeBoth' ? rf + 1 : 0;
      const xSplit = fz.type === 'column' || fz.type === 'both' ? 1 : fz.type === 'rangeColumn' || fz.type === 'rangeBoth' ? cf + 1 : 0;
      if (xSplit || ySplit) {
        ws.views = [{ state: 'frozen', xSplit, ySplit, topLeftCell: `${columnaLetra(xSplit)}${ySplit + 1}`, showGridLines: ws.views?.[0]?.showGridLines }];
      }
    }

    imagenesDe(hoja, ws, wb);
  }

  if (!wb.worksheets.length) wb.addWorksheet('Hoja1');
  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: MIME.excel });
}

/** CSV de una hoja, con BOM UTF-8 para que Excel muestre bien los acentos. */
export function hojaACsv(hoja: any, separador = ','): Blob {
  const m = matrizDe(hoja);
  let ultimaFila = -1;
  let ultimaCol = -1;
  m.forEach((fila, r) =>
    fila?.forEach((c, ci) => {
      if (c && (c.m != null || c.v != null) && String(c.m ?? c.v) !== '') {
        ultimaFila = Math.max(ultimaFila, r);
        ultimaCol = Math.max(ultimaCol, ci);
      }
    }),
  );
  const lineas: string[] = [];
  for (let r = 0; r <= ultimaFila; r++) {
    const campos: string[] = [];
    for (let c = 0; c <= ultimaCol; c++) {
      const celda = m[r]?.[c];
      let t = celda ? String(celda.m ?? celda.v ?? '') : '';
      if (celda?.ct?.t === 'inlineStr' && Array.isArray(celda.ct.s)) t = celda.ct.s.map((x: any) => x.v ?? '').join('');
      if (/[",\n\r;]/.test(t) || t !== t.trim()) t = `"${t.replace(/"/g, '""')}"`;
      campos.push(t);
    }
    lineas.push(campos.join(separador));
  }
  return new Blob(['﻿' + lineas.join('\r\n')], { type: MIME.csv });
}
