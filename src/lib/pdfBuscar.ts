import type { Caja } from './pdfModelo';

/** Lo mínimo que hace falta de un bloque de texto para buscar en él. */
export interface TextoConCaja {
  texto: string;
  caja: Caja;
  tamano: number;
}

/**
 * Sin mayúsculas ni acentos, y con la misma longitud que el original para que
 * las posiciones encontradas sirvan para calcular dónde cae cada letra.
 */
export function plano(t: string): string {
  let s = '';
  for (const c of t) {
    const base = c
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    s += (base[0] ?? c).padEnd(c.length, ' ');
  }
  return s;
}

interface Tramo {
  ini: number;
  fin: number;
  b: TextoConCaja;
}

interface Linea {
  texto: string;
  tramos: Tramo[];
}

/**
 * Un PDF guarda el texto en trozos sueltos (a veces una palabra partida en dos).
 * Se juntan los trozos de cada renglón, de izquierda a derecha, para poder
 * encontrar palabras y frases aunque estén repartidas en varios trozos.
 */
export function renglones(bloques: TextoConCaja[]): Linea[] {
  const orden = [...bloques].sort((a, b) => b.caja.y1 - a.caja.y1 || a.caja.x1 - b.caja.x1);
  const grupos: TextoConCaja[][] = [];
  for (const b of orden) {
    const centro = (b.caja.y1 + b.caja.y2) / 2;
    const g = grupos.find((x) => {
      const p = x[0];
      return Math.abs((p.caja.y1 + p.caja.y2) / 2 - centro) < Math.min(p.tamano, b.tamano) * 0.5;
    });
    if (g) g.push(b);
    else grupos.push([b]);
  }
  return grupos.map((g) => {
    g.sort((a, b) => a.caja.x1 - b.caja.x1);
    let texto = '';
    const tramos: Tramo[] = [];
    g.forEach((b, i) => {
      if (i > 0) {
        const hueco = b.caja.x1 - g[i - 1].caja.x2;
        if (hueco > b.tamano * 0.18 && !texto.endsWith(' ') && !b.texto.startsWith(' ')) texto += ' ';
      }
      tramos.push({ ini: texto.length, fin: texto.length + b.texto.length, b });
      texto += b.texto;
    });
    return { texto, tramos };
  });
}

/** Posición horizontal de la letra número `i` del renglón. */
function xDe(l: Linea, i: number): number {
  for (let k = 0; k < l.tramos.length; k++) {
    const t = l.tramos[k];
    if (i < t.ini) return t.b.caja.x1; // cae en el espacio anterior a este trozo
    if (i <= t.fin) {
      const largo = Math.max(1, t.fin - t.ini);
      return t.b.caja.x1 + ((t.b.caja.x2 - t.b.caja.x1) * (i - t.ini)) / largo;
    }
  }
  return l.tramos[l.tramos.length - 1].b.caja.x2;
}

/** Cajas (en puntos del PDF) de cada aparición de `consulta` en una página. */
export function buscarEnBloques(bloques: TextoConCaja[], consulta: string): Caja[] {
  const q = plano(consulta.trim().replace(/\s+/g, ' '));
  if (!q) return [];
  const out: Caja[] = [];
  for (const l of renglones(bloques)) {
    const t = plano(l.texto);
    for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) {
      const fin = i + q.length;
      const tocados = l.tramos.filter((tr) => tr.fin > i && tr.ini < fin);
      if (!tocados.length) continue;
      out.push({
        x1: xDe(l, i),
        x2: xDe(l, fin),
        y1: Math.min(...tocados.map((tr) => tr.b.caja.y1)),
        y2: Math.max(...tocados.map((tr) => tr.b.caja.y2)),
      });
    }
  }
  return out;
}
