import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { elementosQueSePierden, enumerar } from '../src/lib/excelRiesgos';

async function xlsx(archivos: Record<string, string>) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types/>');
  zip.file('xl/workbook.xml', '<workbook/>');
  for (const [ruta, contenido] of Object.entries(archivos)) zip.file(ruta, contenido);
  return new Blob([await zip.generateAsync({ type: 'uint8array' })]);
}

describe('elementosQueSePierden', () => {
  it('un libro sencillo no tiene nada que perder', async () => {
    const b = await xlsx({ 'xl/worksheets/sheet1.xml': '<worksheet><sheetData/></worksheet>' });
    expect(await elementosQueSePierden(b, 'a.xlsx')).toEqual([]);
  });

  it('detecta gráficos, tablas dinámicas, macros y comentarios', async () => {
    const b = await xlsx({
      'xl/worksheets/sheet1.xml': '<worksheet/>',
      'xl/charts/chart1.xml': '<c/>',
      'xl/pivotTables/pivotTable1.xml': '<p/>',
      'xl/vbaProject.bin': 'x',
      'xl/comments1.xml': '<comments/>',
    });
    expect(await elementosQueSePierden(b, 'a.xlsx')).toEqual(['gráficos', 'tablas dinámicas', 'macros', 'comentarios']);
  });

  it('detecta formato condicional y validación dentro de las hojas', async () => {
    const b = await xlsx({
      'xl/worksheets/sheet1.xml': '<worksheet><conditionalFormatting sqref="A1"/></worksheet>',
      'xl/worksheets/sheet2.xml': '<worksheet><dataValidations><dataValidation/></dataValidations></worksheet>',
    });
    expect(await elementosQueSePierden(b, 'a.xlsx')).toEqual(['formato condicional', 'listas desplegables y validación de datos']);
  });

  it('un CSV o un archivo ilegible no bloquean el guardado', async () => {
    expect(await elementosQueSePierden(new Blob(['a,b']), 'datos.csv')).toEqual([]);
    expect(await elementosQueSePierden(new Blob(['esto no es un zip']), 'roto.xlsx')).toEqual([]);
  });
});

describe('enumerar', () => {
  it('une con comas e "y"', () => {
    expect(enumerar(['gráficos'])).toBe('gráficos');
    expect(enumerar(['gráficos', 'macros'])).toBe('gráficos y macros');
    expect(enumerar(['a', 'b', 'c'])).toBe('a, b y c');
  });
});
