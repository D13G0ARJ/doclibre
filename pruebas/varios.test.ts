import { beforeEach, describe, expect, it } from 'vitest';
import { compararVersiones } from '../src/lib/actualizacion';
import { fraseDeError, mensajeDeError } from '../src/lib/errores';
import { areaCuadro, cuadroCompleto, esConvexo } from '../src/lib/escaneo';
import { anotarReciente, conExtension, fijarReciente, leerRecientes, quitarExtension, quitarReciente, tipoDeNombre } from '../src/lib/archivos';
import { leerCopias } from '../src/lib/recuperacion';
import { ponerLocalStorage } from './memoria';

describe('versiones', () => {
  it('compara por números, no por texto', () => {
    expect(compararVersiones('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compararVersiones('v1.3.0', '1.3')).toBe(0);
    expect(compararVersiones('1.2.1', '1.3.0')).toBeLessThan(0);
  });
});

describe('mensajes de error', () => {
  it('traduce los fallos conocidos', () => {
    expect(mensajeDeError(new Error('write failed: ENOSPC (No space left on device)'))).toMatch(/espacio/);
    expect(mensajeDeError(new Error('Array buffer allocation failed'))).toMatch(/memoria/);
    expect(mensajeDeError({ message: 'java.io.FileNotFoundException: x' })).toMatch(/ya no está/);
  });
  it('deja pasar los desconocidos y nunca devuelve vacío', () => {
    expect(mensajeDeError(new Error('algo raro'))).toBe('algo raro');
    expect(mensajeDeError(undefined)).toBe('error desconocido');
    expect(fraseDeError(new Error('algo raro'))).toBe('Algo raro.');
  });
});

describe('nombres de archivo', () => {
  it('reconoce el tipo por extensión o por tipo MIME', () => {
    expect(tipoDeNombre('Informe.PDF')).toBe('pdf');
    expect(tipoDeNombre('a.docx')).toBe('word');
    expect(tipoDeNombre('datos.csv')).toBe('csv');
    expect(tipoDeNombre('sin-extension', 'application/pdf')).toBe('pdf');
    expect(tipoDeNombre('viejo.doc')).toBeNull();
  });
  it('cambia la extensión sin tocar puntos intermedios', () => {
    expect(quitarExtension('acta.v2.final.docx')).toBe('acta.v2.final');
    expect(conExtension('hoja.csv', 'xlsx')).toBe('hoja.xlsx');
  });
});

describe('recientes', () => {
  beforeEach(() => void ponerLocalStorage());

  it('el último abierto queda arriba y no se duplica', () => {
    anotarReciente({ uri: 'u1', nombre: 'a.pdf', tipo: 'pdf' });
    anotarReciente({ uri: 'u2', nombre: 'b.docx', tipo: 'word' });
    anotarReciente({ uri: 'u1', nombre: 'a.pdf', tipo: 'pdf' });
    expect(leerRecientes().map((r) => r.uri)).toEqual(['u1', 'u2']);
  });

  it('los fijados van primero y sobreviven al límite de 40', () => {
    anotarReciente({ uri: 'fijo', nombre: 'importante.pdf', tipo: 'pdf' });
    fijarReciente('fijo', true);
    for (let i = 0; i < 60; i++) anotarReciente({ uri: `u${i}`, nombre: `n${i}.pdf`, tipo: 'pdf' });
    const lista = leerRecientes();
    expect(lista[0].uri).toBe('fijo');
    expect(lista).toHaveLength(41);
    // Volver a abrirlo no le quita la marca.
    anotarReciente({ uri: 'fijo', nombre: 'importante.pdf', tipo: 'pdf' });
    expect(leerRecientes()[0].fijado).toBe(true);
  });

  it('quitar uno no toca los demás, y sin uri no se anota', () => {
    anotarReciente({ uri: 'u1', nombre: 'a.pdf', tipo: 'pdf' });
    anotarReciente({ nombre: 'nuevo.pdf', tipo: 'pdf' });
    anotarReciente({ uri: 'u2', nombre: 'b.pdf', tipo: 'pdf' });
    quitarReciente('u1');
    expect(leerRecientes().map((r) => r.uri)).toEqual(['u2']);
  });

  it('una lista dañada no rompe la pantalla de inicio', () => {
    localStorage.setItem('doclibre.recientes', '{no es json');
    expect(leerRecientes()).toEqual([]);
  });
});

describe('copias de recuperación', () => {
  beforeEach(() => void ponerLocalStorage());

  it('lee la copia única de versiones anteriores', () => {
    localStorage.setItem('doclibre.recuperacion', JSON.stringify({ nombre: 'a.docx', tipo: 'word', fecha: 5 }));
    expect(leerCopias()).toEqual([{ id: 'copia', nombre: 'a.docx', tipo: 'word', fecha: 5 }]);
  });

  it('ordena de la más reciente a la más antigua', () => {
    localStorage.setItem(
      'doclibre.recuperacion',
      JSON.stringify([
        { id: 'a', nombre: 'a.pdf', tipo: 'pdf', fecha: 1 },
        { id: 'b', nombre: 'b.pdf', tipo: 'pdf', fecha: 9 },
      ]),
    );
    expect(leerCopias().map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('geometría del escáner', () => {
  it('el cuadro completo cubre toda la imagen y es convexo', () => {
    const q = cuadroCompleto(800, 600);
    expect(areaCuadro(q)).toBe(480000);
    expect(esConvexo(q)).toBe(true);
  });
  it('rechaza un cuadro cruzado', () => {
    expect(esConvexo([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }])).toBe(false);
  });
});
