/**
 * Lo que trae un .xlsx y DocLibre no sabe volver a escribir. Si se guardara
 * encima del original se perdería, así que antes de hacerlo se avisa.
 */
export async function elementosQueSePierden(archivo: Blob, nombre: string): Promise<string[]> {
  if (/\.csv$/i.test(nombre)) return [];
  try {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await archivo.arrayBuffer());
    const rutas = Object.keys(zip.files);
    const hay = (re: RegExp) => rutas.some((r) => re.test(r));
    const lista: string[] = [];
    if (hay(/^xl\/charts\//i)) lista.push('gráficos');
    if (hay(/^xl\/pivotTables\//i)) lista.push('tablas dinámicas');
    if (hay(/vbaProject\.bin$/i)) lista.push('macros');
    if (hay(/^xl\/comments\d*\.xml$/i) || hay(/^xl\/threadedComments\//i)) lista.push('comentarios');
    if (hay(/^xl\/slicers\//i)) lista.push('segmentaciones de datos');

    let condicional = false;
    let validacion = false;
    let minigraficos = false;
    for (const r of rutas.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/i.test(x))) {
      const xml = await zip.files[r].async('string');
      condicional ||= xml.includes('<conditionalFormatting');
      validacion ||= xml.includes('<dataValidation');
      minigraficos ||= xml.includes('sparklineGroup');
    }
    if (condicional) lista.push('formato condicional');
    if (validacion) lista.push('listas desplegables y validación de datos');
    if (minigraficos) lista.push('minigráficos');
    return lista;
  } catch {
    // Si no se puede inspeccionar, no se bloquea el guardado.
    return [];
  }
}

/** "a, b y c" */
export function enumerar(lista: string[]) {
  if (lista.length <= 1) return lista.join('');
  return `${lista.slice(0, -1).join(', ')} y ${lista[lista.length - 1]}`;
}
