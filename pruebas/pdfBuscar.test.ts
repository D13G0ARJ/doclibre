import { describe, expect, it } from 'vitest';
import { buscarEnBloques, plano, renglones, type TextoConCaja } from '../src/lib/pdfBuscar';

const bloque = (texto: string, x1: number, y1: number, ancho: number, tamano = 10): TextoConCaja => ({
  texto,
  tamano,
  caja: { x1, y1, x2: x1 + ancho, y2: y1 + tamano },
});

describe('plano', () => {
  it('quita acentos y mayúsculas sin cambiar la longitud', () => {
    expect(plano('Canción ÚNICA')).toBe('cancion unica');
    expect(plano('Ñandú').length).toBe(5);
  });
});

describe('buscarEnBloques', () => {
  it('encuentra sin importar acentos ni mayúsculas', () => {
    const r = buscarEnBloques([bloque('La canción del río', 100, 500, 180)], 'CANCION');
    expect(r).toHaveLength(1);
    // "canción" empieza en la letra 3 de 18: 100 + 180 * 3/18
    expect(r[0].x1).toBeCloseTo(130, 5);
    expect(r[0].x2).toBeCloseTo(200, 5);
    expect(r[0].y1).toBe(500);
  });

  it('encuentra todas las apariciones de un renglón', () => {
    expect(buscarEnBloques([bloque('uno dos uno dos uno', 0, 0, 190)], 'uno')).toHaveLength(3);
  });

  it('encuentra una palabra partida en dos trozos pegados', () => {
    const r = buscarEnBloques([bloque('presu', 100, 300, 50), bloque('puesto anual', 150, 300, 120)], 'presupuesto');
    expect(r).toHaveLength(1);
    expect(r[0].x1).toBeCloseTo(100, 5);
    expect(r[0].x2).toBeCloseTo(210, 5);
  });

  it('encuentra una frase repartida en trozos separados por un espacio', () => {
    const r = buscarEnBloques([bloque('Informe', 72, 700, 70), bloque('de gestión', 150, 700, 100)], 'informe de gestion');
    expect(r).toHaveLength(1);
    expect(r[0].x1).toBeCloseTo(72, 5);
    expect(r[0].x2).toBeCloseTo(250, 5);
  });

  it('no mezcla renglones distintos', () => {
    const b = [bloque('hola', 0, 100, 40), bloque('mundo', 0, 80, 50)];
    expect(renglones(b)).toHaveLength(2);
    expect(buscarEnBloques(b, 'hola mundo')).toHaveLength(0);
  });

  it('una consulta vacía no devuelve nada', () => {
    expect(buscarEnBloques([bloque('texto', 0, 0, 50)], '   ')).toEqual([]);
  });
});
