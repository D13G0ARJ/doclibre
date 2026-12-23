import { useEffect, useRef, useState } from 'react';
import { Workbook, type WorkbookInstance } from '@fortune-sheet/react';
import '@fortune-sheet/react/dist/index.css';
import { transformExcelToFortune } from '@corbe30/fortune-excel';
import { hojasAXlsx, hojaACsv } from '../lib/excelExport';
import { Save, Share2, FilePlus, FileSpreadsheet, Eye, Pencil, FileDown, Send, Printer } from 'lucide-react';
import { BarraEditor, type Accion } from '../componentes/BarraEditor';
import { useUI } from '../componentes/ui';
import { useGuardado, type PropsEditor } from '../lib/useGuardado';
import { compartir, esNativo, MIME, quitarExtension } from '../lib/archivos';
import { hojasAImpresion } from '../lib/excelPdf';
import { imprimirNodo, nodoAPdf } from '../lib/impresion';
import { useTactoHoja } from '../lib/useTactoHoja';
import { elementosQueSePierden, enumerar } from '../lib/excelRiesgos';
import { mensajeDeError } from '../lib/errores';

/**
 * Ajustes tras importar un .xlsx:
 * - La cadena de cálculo debe apuntar al id real de la hoja, si no las fórmulas
 *   sin resultado guardado (archivos de LibreOffice, Python, Google...) salen vacías.
 * - Se garantiza un mínimo de filas/columnas para poder seguir escribiendo.
 */
function prepararHoja(h: any, i: number) {
  const id = h.id ?? `hoja_${i}`;
  const celdas: any[] = h.celldata ?? [];
  const calcChain = celdas.filter((c) => c?.v && typeof c.v === 'object' && c.v.f).map((c) => ({ r: c.r, c: c.c, id }));
  const maxR = celdas.reduce((m, c) => Math.max(m, c.r), 0);
  const maxC = celdas.reduce((m, c) => Math.max(m, c.c), 0);
  // En el teléfono las celdas a tamaño real son demasiado pequeñas para el dedo.
  // El zoom es solo de la vista: no se guarda en el archivo.
  const zoomRatio = !h.zoomRatio || h.zoomRatio === 1 ? ZOOM_INICIAL() : h.zoomRatio;
  return { ...h, id, zoomRatio, calcChain, row: Math.max(h.row ?? 0, maxR + 60, 100), column: Math.max(h.column ?? 0, maxC + 10, 26) };
}

const ZOOM_INICIAL = () => (window.innerWidth < 700 ? 1.3 : 1);

const HOJA_NUEVA = () => [{ name: 'Hoja1', celldata: [], order: 0, row: 100, column: 26, status: 1, zoomRatio: ZOOM_INICIAL() }];

const BARRA = [
  'undo',
  'redo',
  '|',
  'format-painter',
  'clear-format',
  '|',
  'percentage-format',
  'number-decrease',
  'number-increase',
  'format',
  '|',
  'font-size',
  '|',
  'bold',
  'italic',
  'strike-through',
  'underline',
  '|',
  'font-color',
  'background',
  'border',
  'merge-cell',
  '|',
  'horizontal-align',
  'vertical-align',
  'text-wrap',
  '|',
  'freeze',
  'sort',
  'filter',
  'formula-sum',
  'link',
  'quick-formula',
  'search',
];

export default function EditorExcel({ doc: inicial, cerrar, registrarCierre }: PropsEditor) {
  const ui = useUI();
  const ref = useRef<WorkbookInstance>(null);
  const [hojas, setHojas] = useState<any[] | null>(inicial.datos ? null : HOJA_NUEVA());
  const [clave, setClave] = useState(0);
  const [editable, setEditable] = useState(true);
  const cargado = useRef(false);
  const areaRef = useRef<HTMLDivElement>(null);

  useTactoHoja(areaRef, {
    min: 0.5,
    max: 3,
    zoomActual: () => {
      try {
        return (ref.current?.getSheet() as any)?.zoomRatio || 1;
      } catch {
        return 1;
      }
    },
    aplicarZoom: (z) => {
      const api = ref.current;
      if (!api) return;
      try {
        const id = (api.getSheet() as any).id;
        api.applyOp([
          { op: 'replace', path: ['zoomRatio'], value: z },
          { op: 'replace', id, path: ['zoomRatio'], value: z },
        ] as any);
      } catch {
        /* la hoja se está cambiando */
      }
    },
  });

  const exportarXlsx = async (): Promise<Blob> => {
    if (!ref.current) throw new Error('La hoja aún no está lista');
    return hojasAXlsx(ref.current.getAllSheets());
  };

  // Lo que trae el archivo y no se sabe volver a escribir (gráficos, tablas dinámicas...).
  const riesgos = useRef<string[]>([]);
  const riesgoAceptado = useRef(false);
  useEffect(() => {
    if (inicial.datos) elementosQueSePierden(inicial.datos, inicial.nombre).then((l) => (riesgos.current = l));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const antesDeSobrescribir = async (): Promise<'seguir' | 'copia' | 'cancelar'> => {
    if (!riesgos.current.length || riesgoAceptado.current) return 'seguir';
    const r = await ui.confirmar({
      titulo: 'Este archivo perdería contenido',
      texto: `Tiene ${enumerar(riesgos.current)}. DocLibre no puede conservarlos: si guardas encima del original, se borran.\nGuarda una copia para no tocar el original.`,
      botones: [
        { id: 'cancelar', texto: 'Cancelar' },
        { id: 'seguir', texto: 'Guardar igual', estilo: 'peligro' },
        { id: 'copia', texto: 'Guardar copia', estilo: 'principal' },
      ],
    });
    if (r === 'seguir') riesgoAceptado.current = true;
    return r === 'seguir' || r === 'copia' ? r : 'cancelar';
  };

  const g = useGuardado(inicial, exportarXlsx, undefined, { antesDeSobrescribir });
  useEffect(() => registrarCierre(g.intentarCerrar), [g.intentarCerrar, registrarCierre]);

  // Importar el archivo una sola vez.
  useEffect(() => {
    if (!inicial.datos) {
      setTimeout(() => (cargado.current = true), 600);
      return;
    }
    let vivo = true;
    const archivo = new File([inicial.datos], inicial.nombre, {
      type: /\.csv$/i.test(inicial.nombre) ? MIME.csv : MIME.excel,
    });
    const poner = (h: any) => {
      if (!vivo) return;
      const lista = typeof h === 'function' ? h([]) : h;
      setHojas(lista && lista.length ? lista.map(prepararHoja) : HOJA_NUEVA());
    };
    // Se le pasa una referencia vacía: con la real, el importador ajusta anchos y altos
    // 1 ms después por id de hoja y, si la hoja aún se está montando, la app se cae
    // ("sheet not found"). Los anchos y altos ya vienen en los datos de cada hoja.
    const sinRef = { current: null };
    transformExcelToFortune(archivo, poner, (k: any) => vivo && setClave(typeof k === 'function' ? k(0) + 1 : k), sinRef as any)
      .then(() => setTimeout(() => (cargado.current = true), 800))
      .catch((e: any) => {
        console.error(e);
        if (!vivo) return;
        ui.aviso('No se pudo leer esta hoja de cálculo. ¿Está dañada o protegida con contraseña?', 'error');
        setHojas(HOJA_NUEVA());
      });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Solo en desarrollo: acceso a la hoja desde las pruebas en el navegador.
  useEffect(() => {
    if (import.meta.env.DEV) (window as any).__hoja = ref;
  }, []);

// Calcular las fórmulas que llegaron sin resultado guardado (archivos de
  // LibreOffice, Google Sheets, Python...). Volver a escribir la misma fórmula
  // no la recalcula, así que se vacía la celda y se escribe de nuevo.
  const calculadas = useRef(new Set<string>());
  const recalcular = (idHoja?: string, intento = 0) => {
    const api = ref.current;
    let hoja: any = null;
    try {
      hoja = api?.getSheet(idHoja ? { id: idHoja } : undefined);
    } catch {
      /* aún no está lista */
    }
    if (!api || !hoja?.data) {
      if (intento < 30) setTimeout(() => recalcular(idHoja, intento + 1), 150);
      return;
    }
    if (calculadas.current.has(hoja.id)) return;
    calculadas.current.add(hoja.id);
    const pendientes: [number, number, string][] = [];
    (hoja.data as any[][]).forEach((fila, r) =>
      fila?.forEach((celda: any, c: number) => {
        if (celda?.f && (celda.v === '' || celda.v == null)) pendientes.push([r, c, celda.f]);
      }),
    );
    if (!pendientes.length) return;
    const antes = cargado.current;
    cargado.current = false;
    for (const [r, c, f] of pendientes) {
      try {
        api.clearCell(r, c, { id: hoja.id });
        api.setCellValue(r, c, f, { id: hoja.id });
      } catch (e) {
        console.warn('No se pudo calcular', f, e);
      }
    }
    setTimeout(() => (cargado.current = antes || cargado.current), 500);
  };

  useEffect(() => {
    if (!hojas || !inicial.datos) return;
    const t = setTimeout(() => recalcular(), 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, hojas === null]);

  const aCsv = async () => {
    try {
      if (!ref.current) return;
      await g.exportar(hojaACsv(ref.current.getSheet()), 'csv', MIME.csv);
    } catch (e: any) {
      ui.aviso(`No se pudo exportar: ${mensajeDeError(e)}`, 'error');
    }
  };

  /** Qué hojas van al PDF: la actual o todas (solo se pregunta si hay varias). */
  const elegirHojas = async (): Promise<any[] | null> => {
    const api = ref.current;
    if (!api) return null;
    const todas = (api.getAllSheets() as any[]).filter((h) => h.hide != 1);
    if (todas.length <= 1) return [api.getSheet()];
    const r = await ui.confirmar({
      titulo: 'Hoja de cálculo a PDF',
      texto: '¿Qué quieres incluir?',
      botones: [
        { id: 'cancelar', texto: 'Cancelar' },
        { id: 'todas', texto: 'Todas las hojas' },
        { id: 'actual', texto: 'Esta hoja', estilo: 'principal' },
      ],
    });
    if (r === 'cancelar') return null;
    return r === 'todas' ? todas : [api.getSheet()];
  };

  const pdfDeHojas = async (): Promise<Blob | null> => {
    const hojasPdf = await elegirHojas();
    if (!hojasPdf) return null;
    ui.ocupado('Creando PDF…');
    try {
      const { nodo, hoja } = hojasAImpresion(hojasPdf);
      try {
        return await nodoAPdf(nodo, hoja, quitarExtension(g.doc.nombre));
      } catch (e) {
        if (!esNativo) throw e;
        // Plan B: el diálogo de impresión de Android permite "Guardar como PDF".
        ui.ocupado(null);
        ui.aviso('Elige "Guardar como PDF" en la impresora', 'info');
        const otra = hojasAImpresion(hojasPdf);
        await imprimirNodo(otra.nodo, otra.hoja, quitarExtension(g.doc.nombre));
        return null;
      }
    } finally {
      ui.ocupado(null);
    }
  };

  const aPdf = async () => {
    try {
      const blob = await pdfDeHojas();
      if (blob) await g.exportar(blob, 'pdf', MIME.pdf);
    } catch (e: any) {
      ui.aviso(`No se pudo crear el PDF: ${mensajeDeError(e)}`, 'error');
    }
  };

  const compartirPdf = async () => {
    try {
      const blob = await pdfDeHojas();
      if (blob) await compartir(`${quitarExtension(g.doc.nombre)}.pdf`, blob, MIME.pdf);
    } catch (e: any) {
      ui.aviso(`No se pudo crear el PDF: ${mensajeDeError(e)}`, 'error');
    }
  };

  const imprimir = async () => {
    try {
      const hojasPdf = await elegirHojas();
      if (!hojasPdf) return;
      const { nodo, hoja } = hojasAImpresion(hojasPdf);
      await imprimirNodo(nodo, hoja, quitarExtension(g.doc.nombre));
    } catch (e: any) {
      ui.aviso(`No se pudo imprimir: ${mensajeDeError(e)}`, 'error');
    }
  };

  const cambiarModo = (editar: boolean) => {
    // Guardar el estado actual antes de recrear el libro.
    try {
      if (ref.current) setHojas(ref.current.getAllSheets() as any[]);
    } catch {
      /* sin cambios */
    }
    setEditable(editar);
    setClave((k) => k + 1);
  };

  const acciones: Accion[] = [
    ...(!editable ? [{ id: 'editar', etiqueta: 'Editar', icono: <Pencil size={20} />, accion: () => cambiarModo(true), enBarra: true, principal: true }] : []),
    { id: 'guardar', etiqueta: 'Guardar', icono: <Save size={20} />, accion: g.guardar, enBarra: editable, desactivada: !hojas },
    { id: 'guardarcomo', etiqueta: 'Guardar como…', icono: <FilePlus size={18} />, accion: g.guardarComo, desactivada: !hojas },
    { id: 'pdf', etiqueta: 'Exportar a PDF', icono: <FileDown size={18} />, accion: aPdf, desactivada: !hojas },
    { id: 'compartirpdf', etiqueta: 'Compartir como PDF', icono: <Send size={18} />, accion: compartirPdf, desactivada: !hojas },
    { id: 'imprimir', etiqueta: 'Imprimir', icono: <Printer size={18} />, accion: imprimir, desactivada: !hojas },
    { id: 'csv', etiqueta: 'Exportar hoja a CSV', icono: <FileSpreadsheet size={18} />, accion: aCsv, desactivada: !hojas },
    { id: 'compartir', etiqueta: 'Compartir .xlsx', icono: <Share2 size={20} />, accion: g.compartir, enBarra: true, desactivada: !hojas },
    ...(editable ? [{ id: 'lectura', etiqueta: 'Solo lectura', icono: <Eye size={18} />, accion: () => cambiarModo(false), separadorAntes: true }] : []),
  ];

  return (
    <div className="editor editor-excel">
      <BarraEditor tipo="excel" titulo={g.doc.nombre} sucio={g.sucio} onAtras={cerrar} onTitulo={g.renombrar} acciones={acciones} />
      <div className="excel-area" ref={areaRef}>
        {hojas ? (
          <Workbook
            key={clave}
            ref={ref}
            data={hojas}
            lang="es"
            allowEdit={editable}
            showToolbar={editable}
            toolbarItems={BARRA}
            defaultFontSize={11}
            hooks={{ afterActivateSheet: (id: string) => setTimeout(() => recalcular(id), 100) }}
            onOp={(ops) => {
              // Solo cambios reales de datos/formato (no selección ni desplazamiento).
              if (cargado.current && ops.some((o) => !String(o.path?.[0] ?? '').startsWith('luckysheet_select'))) g.marcarSucio();
            }}
          />
        ) : (
          <div className="cargando-editor">
            <div className="girador" />
            <span>Abriendo hoja de cálculo…</span>
          </div>
        )}
      </div>
    </div>
  );
}
