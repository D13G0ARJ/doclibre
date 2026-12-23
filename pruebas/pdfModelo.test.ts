import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { guardarPdf, type Anotacion, type RefPagina } from '../src/lib/pdfModelo';

async function pdfDe(paginas: [number, number][]) {
  const d = await PDFDocument.create();
  for (const [w, h] of paginas) d.addPage([w, h]);
  return d.save();
}

const ref = (id: string, indice: number, extra: Partial<RefPagina> = {}): RefPagina => ({ id, fuente: 0, indice, giro: 0, ...extra });

describe('guardarPdf', () => {
  it('reordena, elimina e inserta páginas en blanco', async () => {
    const base = await pdfDe([
      [200, 300],
      [400, 500],
      [600, 700],
    ]);
    const out = await guardarPdf({ bytes: [base] }, [ref('c', 2), ref('b', -1, { fuente: -1, ancho: 100, alto: 150 }), ref('a', 0)], []);
    const d = await PDFDocument.load(out);
    expect(d.getPages().map((p) => [p.getWidth(), p.getHeight()])).toEqual([
      [600, 700],
      [100, 150],
      [200, 300],
    ]);
  });

  it('une páginas de otro PDF y aplica la rotación', async () => {
    const a = await pdfDe([[200, 300]]);
    const b = await pdfDe([[400, 500]]);
    const out = await guardarPdf({ bytes: [a, b] }, [ref('a', 0, { giro: 90 }), { id: 'b', fuente: 1, indice: 0, giro: 0 }], []);
    const d = await PDFDocument.load(out);
    expect(d.getPageCount()).toBe(2);
    expect(d.getPage(0).getRotation().angle).toBe(90);
    expect(d.getPage(1).getWidth()).toBe(400);
  });

  it('escribe las anotaciones sin dañar el archivo', async () => {
    const base = await pdfDe([[612, 792]]);
    const anots = [
      { id: 't', pagina: 'a', tipo: 'texto', ancla: [72, 700], texto: 'Año 2026 — niño', tamano: 12, color: '#111827', fuente: 'helvetica', negrita: false, giro: 0 },
    ] as unknown as Anotacion[];
    const out = await guardarPdf({ bytes: [base] }, [ref('a', 0)], anots);
    expect(out.length).toBeGreaterThan(base.length);
    expect((await PDFDocument.load(out)).getPageCount()).toBe(1);
  });
});
