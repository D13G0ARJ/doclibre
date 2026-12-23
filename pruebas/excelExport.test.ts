import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { hojaACsv, hojasAXlsx } from '../src/lib/excelExport';

const hoja = {
  name: 'Ventas',
  order: 0,
  celldata: [
    { r: 0, c: 0, v: { v: 'Producto', m: 'Producto', ct: { t: 's' }, bl: 1 } },
    { r: 0, c: 1, v: { v: 'Precio', m: 'Precio', ct: { t: 's' } } },
    { r: 1, c: 0, v: { v: 'Café, molido', m: 'Café, molido', ct: { t: 's' } } },
    { r: 1, c: 1, v: { v: 12.5, m: '12.5', ct: { t: 'n' } } },
    { r: 2, c: 0, v: { v: 'Té', m: 'Té', ct: { t: 's' } } },
    { r: 2, c: 1, v: { v: '120', m: '120' } },
    { r: 3, c: 1, v: { v: 132.5, m: '132.5', f: '=SUM(B2:B3)' } },
  ],
  config: { merge: { '5_0': { r: 5, c: 0, rs: 1, cs: 2 } }, columnlen: { 0: 140 } },
  frozen: { type: 'row' },
};

async function leer(blob: Blob) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  return wb;
}

describe('hojasAXlsx', () => {
  it('escribe un .xlsx que Excel puede volver a leer con los mismos datos', async () => {
    const wb = await leer(await hojasAXlsx([hoja]));
    const ws = wb.getWorksheet('Ventas')!;
    expect(ws).toBeTruthy();
    expect(ws.getCell('A1').value).toBe('Producto');
    expect(ws.getCell('A1').font?.bold).toBe(true);
    expect(ws.getCell('A2').value).toBe('Café, molido');
    expect(ws.getCell('B2').value).toBe(12.5);
  });

  it('guarda como número los números que llegaron como texto', async () => {
    const ws = (await leer(await hojasAXlsx([hoja]))).getWorksheet('Ventas')!;
    expect(ws.getCell('B3').value).toBe(120);
  });

  it('conserva las fórmulas con su resultado', async () => {
    const ws = (await leer(await hojasAXlsx([hoja]))).getWorksheet('Ventas')!;
    expect(ws.getCell('B4').value).toMatchObject({ formula: 'SUM(B2:B3)', result: 132.5 });
  });

  it('conserva celdas combinadas, anchos y paneles fijos', async () => {
    const ws = (await leer(await hojasAXlsx([hoja]))).getWorksheet('Ventas')!;
    expect(ws.getCell('B6').isMerged).toBe(true);
    expect(ws.getColumn(1).width).toBeCloseTo(20, 0);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
  });

  it('un libro sin hojas sigue siendo un archivo válido', async () => {
    const wb = await leer(await hojasAXlsx([]));
    expect(wb.worksheets).toHaveLength(1);
  });
});

describe('hojaACsv', () => {
  it('pone comillas donde hay comas y empieza con la marca UTF-8', async () => {
    const bytes = new Uint8Array(await hojaACsv(hoja).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const texto = new TextDecoder().decode(bytes.slice(3));
    const lineas = texto.trim().split(/\r?\n/);
    expect(lineas[0]).toBe('Producto,Precio');
    expect(lineas[1]).toBe('"Café, molido",12.5');
  });
});
