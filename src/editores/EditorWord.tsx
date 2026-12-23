import { useEffect, useRef, useState } from 'react';
import { SuperDoc } from 'superdoc';
import 'superdoc/style.css';
import { Save, Share2, FileDown, Printer, Pencil, Eye, Search, FilePlus, ZoomIn, ZoomOut, Send } from 'lucide-react';
import { BarraEditor, type Accion } from '../componentes/BarraEditor';
import { useUI } from '../componentes/ui';
import { useGuardado, type PropsEditor } from '../lib/useGuardado';
import { usePellizco } from '../lib/usePellizco';
import { exportarWordAPdf, imprimirWord } from '../lib/wordPdf';
import { compartir, conExtension, esNativo, MIME } from '../lib/archivos';
import { mensajeDeError } from '../lib/errores';

const TEXTOS = {
  undo: 'Deshacer',
  redo: 'Rehacer',
  search: 'Buscar',
  zoom: 'Zoom',
  'font-family': 'Fuente',
  'font-size': 'Tamaño',
  bold: 'Negrita',
  italic: 'Cursiva',
  underline: 'Subrayado',
  strikethrough: 'Tachado',
  'text-color': 'Color de texto',
  'highlight-color': 'Resaltado',
  link: 'Vínculo',
  image: 'Imagen',
  table: 'Tabla',
  'table-actions': 'Opciones de tabla',
  'insert-row-before': 'Insertar fila arriba',
  'insert-row-after': 'Insertar fila abajo',
  'insert-column-before': 'Insertar columna a la izquierda',
  'insert-column-after': 'Insertar columna a la derecha',
  'delete-row': 'Eliminar fila',
  'delete-column': 'Eliminar columna',
  'delete-table': 'Eliminar tabla',
  'remove-borders': 'Quitar bordes',
  'merge-cells': 'Combinar celdas',
  'split-cell': 'Dividir celda',
  'fix-tables': 'Reparar tablas',
  'text-align': 'Alineación',
  'bullet-list': 'Viñetas',
  'numbered-list': 'Numeración',
  'indent-decrease': 'Reducir sangría',
  'indent-increase': 'Aumentar sangría',
  'line-height': 'Interlineado',
  'linked-style': 'Estilos',
  'linked-style-label': 'Estilo',
  'clear-formatting': 'Borrar formato',
  'copy-format': 'Copiar formato',
  'page-number': 'Número de página',
  'table-of-contents': 'Tabla de contenido',
  'formatting-marks': 'Marcas de formato',
} as const;

export default function EditorWord({ doc: inicial, cerrar, registrarCierre }: PropsEditor) {
  const ui = useUI();
  const lienzo = useRef<HTMLDivElement>(null);
  const herramientas = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const sd = useRef<SuperDoc | null>(null);
  const [listo, setListo] = useState(false);
  const [modo, setModo] = useState<'editing' | 'viewing'>(inicial.datos && !inicial.editar ? 'viewing' : 'editing');
  const [paginas, setPaginas] = useState(0);
  const cargado = useRef(false);

  const nombreActual = useRef(inicial.nombre);

  const exportarDocx = async (): Promise<Blob> => {
    const inst = sd.current;
    if (!inst) throw new Error('El documento aún no está listo');
    const r = await inst.export({ triggerDownload: false, exportedName: nombreActual.current });
    if (!r) throw new Error('No se pudo generar el .docx');
    return r instanceof Blob ? r : new Blob([r as BlobPart], { type: MIME.word });
  };

  const g = useGuardado(inicial, exportarDocx);
  nombreActual.current = g.doc.nombre;

  useEffect(() => registrarCierre(g.intentarCerrar), [g.intentarCerrar, registrarCierre]);

  useEffect(() => {
    if (!lienzo.current || !herramientas.current) return;
    let vivo = true;
    const archivo = inicial.datos
      ? new File([inicial.datos], inicial.nombre, { type: MIME.word })
      : undefined;
    const inst = new SuperDoc({
      selector: lienzo.current,
      document: archivo ?? null,
      documentMode: modo,
      telemetry: { enabled: false },
      user: { name: 'Yo', email: 'yo@doclibre.local' },
      uiDisplayFallbackFont: 'system-ui, Roboto, "Segoe UI", sans-serif',
      zoom: { mode: 'fit-width', fitWidth: { min: 25, max: 100, padding: 16 } },
      ui: {
        toolbar: {
          container: herramientas.current,
          strings: TEXTOS,
          overflow: 'menu',
          responsiveTo: 'container',
          excludeItems: ['ai', 'document-mode', 'comments-layout', 'measurement-unit', 'ruler', 'track-changes-accept-selection', 'track-changes-reject-selection', 'zoom'],
        },
        comments: false,
        contextMenu: false,
        search: true,
      },
      onReady: () => {
        if (!vivo) return;
        setListo(true);
        // A partir de aquí cualquier cambio cuenta como "sin guardar".
        setTimeout(() => (cargado.current = true), 400);
      },
      onEditorUpdate: () => {
        if (cargado.current) g.marcarSucio();
      },
      onPaginationUpdate: ({ totalPages }: { totalPages: number }) => vivo && setPaginas(totalPages),
      onContentError: (e: any) => {
        console.error(e);
        ui.aviso('Parte del documento no se pudo leer correctamente.', 'error');
      },
      onException: (e: any) => {
        console.warn('SuperDoc', e);
        if ('stage' in e && (e.stage === 'unzip' || e.stage === 'parse')) {
          ui.aviso('No se pudo abrir este documento. ¿Es un .docx válido o está protegido?', 'error');
        }
      },
    } as any);
    sd.current = inst;
    return () => {
      vivo = false;
      try {
        inst.destroy();
      } catch {
        /* ya destruido */
      }
      sd.current = null;
    };
    // Solo al montar: el modo se cambia con setDocumentMode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cambiarModo = () => {
    const nuevo = modo === 'editing' ? 'viewing' : 'editing';
    sd.current?.setDocumentMode(nuevo);
    setModo(nuevo);
  };

  const aPdf = async () => {
    try {
      ui.ocupado('Creando PDF…');
      const blob = await exportarWordAPdf(await exportarDocx(), g.doc.nombre);
      ui.ocupado(null);
      await g.exportar(blob, 'pdf', MIME.pdf);
    } catch (e: any) {
      ui.ocupado(null);
      if (esNativo) {
        // Plan B: el diálogo de impresión de Android permite "Guardar como PDF".
        ui.aviso('Elige "Guardar como PDF" en la impresora', 'info');
        try {
          await imprimirWord(await exportarDocx(), g.doc.nombre);
          return;
        } catch {
          /* se informa abajo */
        }
      }
      ui.aviso(`No se pudo crear el PDF: ${mensajeDeError(e)}`, 'error');
    }
  };

  const compartirPdf = async () => {
    try {
      ui.ocupado('Creando PDF…');
      const blob = await exportarWordAPdf(await exportarDocx(), g.doc.nombre);
      ui.ocupado(null);
      await compartir(conExtension(g.doc.nombre, 'pdf'), blob, MIME.pdf);
    } catch (e: any) {
      ui.ocupado(null);
      ui.aviso(`No se pudo crear el PDF: ${mensajeDeError(e)}`, 'error');
    }
  };

  const imprimir = async () => {
    try {
      ui.ocupado('Preparando…');
      await imprimirWord(await exportarDocx(), g.doc.nombre);
    } catch (e: any) {
      ui.aviso(`No se pudo imprimir: ${mensajeDeError(e)}`, 'error');
    } finally {
      ui.ocupado(null);
    }
  };

  // Zoom: "Ajustar" sigue el ancho de la pantalla; + y − pasan a un zoom fijo.
  const [zoom, setZoom] = useState<number | null>(null);
  const cambiarZoom = (delta: number | null) => {
    const inst = sd.current as any;
    if (!inst) return;
    if (delta === null) {
      inst.setZoomMode?.('fit-width');
      setZoom(null);
      return;
    }
    const actual = inst.getZoom?.() ?? 100;
    const nuevo = Math.max(25, Math.min(300, Math.round((actual + delta) / 5) * 5));
    inst.setZoom?.(nuevo);
    setZoom(nuevo);
  };

  // Zoom con dos dedos.
  usePellizco(areaRef, {
    actual: () => (sd.current as any)?.getZoom?.() ?? 100,
    aplicar: (z) => {
      const n = Math.round(z);
      (sd.current as any)?.setZoom?.(n);
      setZoom(n);
    },
    min: 25,
    max: 300,
  });

  const acciones: Accion[] = [
    { id: 'modo', etiqueta: modo === 'editing' ? 'Solo lectura' : 'Editar', icono: modo === 'editing' ? <Eye size={20} /> : <Pencil size={20} />, accion: cambiarModo, enBarra: true, principal: modo === 'viewing' },
    { id: 'guardar', etiqueta: 'Guardar', icono: <Save size={20} />, accion: g.guardar, enBarra: modo === 'editing', desactivada: !listo },
    { id: 'buscar', etiqueta: 'Buscar en el documento', icono: <Search size={18} />, accion: () => (sd.current as any)?.ui?.search?.open?.() },
    { id: 'guardarcomo', etiqueta: 'Guardar como…', icono: <FilePlus size={18} />, accion: g.guardarComo, desactivada: !listo, separadorAntes: true },
    { id: 'pdf', etiqueta: 'Exportar a PDF', icono: <FileDown size={18} />, accion: aPdf, desactivada: !listo },
    { id: 'compartirpdf', etiqueta: 'Compartir como PDF', icono: <Send size={18} />, accion: compartirPdf, desactivada: !listo },
    { id: 'imprimir', etiqueta: 'Imprimir', icono: <Printer size={18} />, accion: imprimir, desactivada: !listo },
    { id: 'compartir', etiqueta: 'Compartir .docx', icono: <Share2 size={20} />, accion: g.compartir, enBarra: true, desactivada: !listo },
  ];

  return (
    <div className="editor editor-word">
      <BarraEditor tipo="word" titulo={g.doc.nombre} sucio={g.sucio} onAtras={cerrar} onTitulo={g.renombrar} acciones={acciones} />
      <div className={`word-herramientas ${modo === 'editing' ? '' : 'oculta'}`} ref={herramientas} />
      <div className="word-area" ref={areaRef}>
        <div className="word-lienzo" ref={lienzo} />
        {!listo && (
          <div className="cargando-editor sobre">
            <div className="girador" />
            <span>Abriendo documento…</span>
          </div>
        )}
      </div>
      {listo && (
        <div className="zoom-flotante zoom-word">
          <button className="icono-btn" aria-label="Alejar" onClick={() => cambiarZoom(-15)}>
            <ZoomOut size={18} />
          </button>
          <button className="zoom-valor" onClick={() => cambiarZoom(null)} aria-label="Ajustar al ancho">
            {zoom === null ? 'Ajustar' : `${zoom}%`}
          </button>
          <button className="icono-btn" aria-label="Acercar" onClick={() => cambiarZoom(15)}>
            <ZoomIn size={18} />
          </button>
        </div>
      )}
      {listo && paginas > 0 && <div className="pie-info">{paginas === 1 ? '1 página' : `${paginas} páginas`}</div>}
    </div>
  );
}
