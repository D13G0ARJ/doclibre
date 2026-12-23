import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { AnnotationMode } from 'pdfjs-dist';

const pdfjsAnnotationEnable = AnnotationMode.ENABLE;
import {
  Save,
  Share2,
  FilePlus,
  Hand,
  Type,
  TextCursorInput,
  PenLine,
  Highlighter,
  Square,
  RectangleHorizontal,
  Signature,
  ImagePlus,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Files,
  LayoutList,
  ClipboardList,
  Trash2,
  Minus,
  Plus,
  Bold,
  Check,
  Shrink,
  Search,
  ChevronUp,
  ChevronDown,
  X,
  Hash,
} from 'lucide-react';
import { BarraEditor, type Accion } from '../componentes/BarraEditor';
import { useUI } from '../componentes/ui';
import { useGuardado, type PropsEditor } from '../lib/useGuardado';
import { Cancelado, elegirConInput, MIME, quitarExtension } from '../lib/archivos';
import { usePellizco } from '../lib/usePellizco';
import { comprimirPdf, tamanoLegible, type ModoCompresion } from '../lib/pdfComprimir';
import { abrirPdf, bloquesDeTexto, type PDFDocumentProxy, type PDFPageProxy } from '../lib/pdfVista';
import { buscarEnBloques } from '../lib/pdfBuscar';
import { guardarPdf, leerFormulario, nuevoId, type Anotacion, type AnotTexto, type Caja, type RefPagina } from '../lib/pdfModelo';
import PaginaPdf, { type Herramienta, type Opciones } from './pdf/PaginaPdf';
import { PadFirma, firmaGuardada } from './pdf/PadFirma';
import { DialogoFormulario } from './pdf/Formulario';
import { mensajeDeError, fraseDeError } from '../lib/errores';

interface InfoPagina {
  proxy: PDFPageProxy | null;
  caja: [number, number, number, number];
  giro: number;
}

interface Estado {
  paginas: RefPagina[];
  anots: Anotacion[];
}

const HERRAMIENTAS: { id: Herramienta | 'firma' | 'imagen'; texto: string; icono: React.ReactNode }[] = [
  { id: 'mano', texto: 'Mover', icono: <Hand size={20} /> },
  { id: 'texto', texto: 'Texto', icono: <Type size={20} /> },
  { id: 'editar', texto: 'Editar texto', icono: <TextCursorInput size={20} /> },
  { id: 'dibujo', texto: 'Dibujar', icono: <PenLine size={20} /> },
  { id: 'resaltar', texto: 'Resaltar', icono: <Highlighter size={20} /> },
  { id: 'tapar', texto: 'Tapar', icono: <RectangleHorizontal size={20} /> },
  { id: 'marco', texto: 'Recuadro', icono: <Square size={20} /> },
  { id: 'firma', texto: 'Firmar', icono: <Signature size={20} /> },
  { id: 'imagen', texto: 'Imagen', icono: <ImagePlus size={20} /> },
];

const AYUDA: Partial<Record<Herramienta, string>> = {
  texto: 'Toca donde quieras escribir',
  editar: 'Toca un texto del PDF para cambiarlo',
  dibujo: 'Dibuja con el dedo',
  resaltar: 'Toca una línea o arrastra sobre un área',
  tapar: 'Toca una línea o arrastra para tapar un área. Al guardar podrás borrarlo de verdad',
  marco: 'Arrastra para dibujar un recuadro',
};

const COLORES_TEXTO = ['#111827', '#1d3fbf', '#b91c1c', '#15803d'];
const COLORES_DIBUJO = ['#111827', '#1d3fbf', '#b91c1c', '#15803d', '#f59e0b'];
const COLORES_RESALTAR = ['#fde047', '#86efac', '#7dd3fc', '#f9a8d4'];

async function bytesDe(b: Blob) {
  return new Uint8Array(await b.arrayBuffer());
}

/** Lee una imagen, la reduce si es muy grande y la devuelve como data URL. */
async function prepararImagen(f: File): Promise<{ src: string; ancho: number; alto: number }> {
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('No se pudo leer la imagen'));
      i.src = url;
    });
    const max = 2000;
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k);
    const h = Math.round(img.naturalHeight * k);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    cv.getContext('2d')!.drawImage(img, 0, 0, w, h);
    const png = /png|gif|webp/i.test(f.type);
    return { src: png ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', 0.9), ancho: w, alto: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function EditorPdf({ doc: inicial, cerrar, registrarCierre }: PropsEditor) {
  const ui = useUI();
  const bytes = useRef<Uint8Array[]>([]);
  const docs = useRef<PDFDocumentProxy[]>([]);
  const [infos, setInfos] = useState<Map<string, InfoPagina>>(new Map());
  const [estado, setEstado] = useState<Estado>({ paginas: [], anots: [] });
  const pasado = useRef<Estado[]>([]);
  const futuro = useRef<Estado[]>([]);
  const [, forzar] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [herramienta, setHerramienta] = useState<Herramienta>('mano');
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const [organizar, setOrganizar] = useState(false);
  const [firmando, setFirmando] = useState(false);
  const [formulario, setFormulario] = useState<Awaited<ReturnType<typeof leerFormulario>> | null>(null);
  const [numCampos, setNumCampos] = useState(0);
  const [version, setVersion] = useState(0);
  const [ancho, setAncho] = useState(360);
  const [opciones, setOpciones] = useState<Opciones>({
    colorTexto: '#111827',
    tamanoTexto: 12,
    colorDibujo: '#1d3fbf',
    grosor: 2,
    colorResaltar: '#fde047',
    colorMarco: '#b91c1c',
  });
  const area = useRef<HTMLDivElement>(null);
  const estadoRef = useRef(estado);
  estadoRef.current = estado;

  /** null = aún no se preguntó en esta sesión */
  const borrarTapado = useRef<boolean | null>(null);

  const rasterizar = async (ref: RefPagina): Promise<Uint8Array> => {
    const doc = docs.current[ref.fuente];
    const pg = await doc.getPage(ref.indice + 1);
    // ~200 ppp, con tope para no agotar la memoria del teléfono.
    const base = pg.getViewport({ scale: 1, rotation: 0 });
    const escala = Math.min(200 / 72, Math.sqrt(16_000_000 / (base.width * base.height)));
    const vp = pg.getViewport({ scale: escala, rotation: 0 });
    const cv = document.createElement('canvas');
    cv.width = Math.floor(vp.width);
    cv.height = Math.floor(vp.height);
    await pg.render({ canvas: cv, viewport: vp, annotationMode: pdfjsAnnotationEnable } as any).promise;
    const blob = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Sin memoria para la imagen'))), 'image/jpeg', 0.92));
    cv.width = cv.height = 0;
    return new Uint8Array(await blob.arrayBuffer());
  };

  const exportarPdf = async (): Promise<Blob> => {
    setEditando(null);
    const e = estadoRef.current;
    const hayTapado = e.anots.some((a) => a.tipo === 'tapar');
    if (hayTapado && borrarTapado.current === null) {
      ui.ocupado(null);
      const r = await ui.confirmar({
        titulo: 'Lo tapado, ¿solo ocultarlo o borrarlo?',
        texto:
          'Tapar solo esconde a la vista: alguien podría copiar el texto de debajo. Para datos privados elige "Borrar de verdad" (las páginas con zonas tapadas se guardan como imagen y su texto ya no se podrá seleccionar).',
        botones: [
          { id: 'ocultar', texto: 'Solo ocultar' },
          { id: 'borrar', texto: 'Borrar de verdad', estilo: 'principal' },
        ],
      });
      borrarTapado.current = r === 'borrar';
      ui.ocupado('Guardando…');
    }
    const out = await guardarPdf({ bytes: bytes.current }, e.paginas, e.anots, undefined, hayTapado && borrarTapado.current ? rasterizar : undefined);
    return new Blob([out as BlobPart], { type: MIME.pdf });
  };

  /** Copia para el autoguardado: sin preguntas ni cambios en pantalla. */
  const copiaPdf = async (): Promise<Blob> => {
    const e = estadoRef.current;
    if (!bytes.current.length) throw new Error('aún cargando');
    const out = await guardarPdf({ bytes: bytes.current }, e.paginas, e.anots);
    return new Blob([out as BlobPart], { type: MIME.pdf });
  };

  const g = useGuardado(inicial, exportarPdf, copiaPdf);

  // Zoom con dos dedos.
  usePellizco(area, { actual: () => zoomRef.current, aplicar: (z) => setZoom(Math.round(z * 100) / 100), min: 0.5, max: 4 });
  useEffect(() => registrarCierre(g.intentarCerrar), [g.intentarCerrar, registrarCierre]);

  // ---------- Carga ----------
  const cargarFuente = useCallback(
    async (b: Uint8Array, fuente: number) => {
      const { doc } = await abrirPdf(b, (incorrecta) =>
        ui.pedirTexto({ titulo: incorrecta ? 'Contraseña incorrecta, prueba otra vez' : 'Este PDF tiene contraseña', valor: '', aceptar: 'Abrir', secreto: true }),
      );
      docs.current[fuente]?.loadingTask.destroy();
      docs.current[fuente] = doc;
      bytes.current[fuente] = b;
      const nuevas: [string, InfoPagina][] = [];
      for (let i = 0; i < doc.numPages; i++) {
        const pg = await doc.getPage(i + 1);
        nuevas.push([`${fuente}:${i}`, { proxy: pg, caja: pg.view as [number, number, number, number], giro: pg.rotate }]);
      }
      setInfos((m) => new Map([...m, ...nuevas]));
      return doc;
    },
    [ui],
  );

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const b = await bytesDe(inicial.datos!);
        const doc = await cargarFuente(b, 0);
        if (!vivo) return;
        setEstado({ paginas: Array.from({ length: doc.numPages }, (_, i) => ({ id: nuevoId('p'), fuente: 0, indice: i, giro: 0 })), anots: [] });
        leerFormulario(b)
          .then((c) => vivo && setNumCampos(c.length))
          .catch(() => {});
      } catch (e: any) {
        if (!vivo) return;
        console.error(e);
        setError(e?.name === 'PasswordException' ? 'Se necesita la contraseña para abrir este PDF.' : 'No se pudo abrir este PDF. Puede estar dañado.');
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    const abiertos = docs.current;
    return () => {
      vivo = false;
      abiertos.forEach((d) => d?.loadingTask.destroy());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAncho(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [cargando]);

  // ---------- Historial ----------
  const aplicar = useCallback(
    (cambio: (e: Estado) => Estado, historial = true) => {
      setEstado((actual) => {
        const nuevo = cambio(actual);
        if (historial && nuevo !== actual) {
          pasado.current.push(actual);
          if (pasado.current.length > 100) pasado.current.shift();
          futuro.current = [];
        }
        return nuevo;
      });
      if (historial) g.marcarSucio();
      forzar((n) => n + 1);
    },
    [g],
  );

  /** Al terminar un arrastre o una edición de texto: un solo paso de historial. */
  const inicioGesto = useRef<Estado | null>(null);

  const deshacer = () => {
    const prev = pasado.current.pop();
    if (!prev) return;
    futuro.current.push(estadoRef.current);
    setEstado(prev);
    setSeleccion(null);
    setEditando(null);
    g.marcarSucio();
    forzar((n) => n + 1);
  };
  const rehacer = () => {
    const sig = futuro.current.pop();
    if (!sig) return;
    pasado.current.push(estadoRef.current);
    setEstado(sig);
    g.marcarSucio();
    forzar((n) => n + 1);
  };

  // ---------- Anotaciones ----------
  const onCrear = useCallback(
    (nuevas: Anotacion[], sel?: string, editar?: boolean) => {
      aplicar((e) => ({ ...e, anots: [...e.anots, ...nuevas] }));
      if (sel) setSeleccion(sel);
      if (editar && sel) {
        inicioGesto.current = estadoRef.current;
        setEditando(sel);
      }
    },
    [aplicar],
  );

  const onCambiar = useCallback(
    (id: string, cambio: Partial<Anotacion>, confirmar: boolean) => {
      if (!confirmar) {
        if (!inicioGesto.current) inicioGesto.current = estadoRef.current;
        setEstado((e) => ({ ...e, anots: e.anots.map((a) => (a.id === id ? ({ ...a, ...cambio } as Anotacion) : a)) }));
        return;
      }
      const antes = inicioGesto.current;
      inicioGesto.current = null;
      // Un texto que quedó vacío se elimina.
      const a = estadoRef.current.anots.find((x) => x.id === id);
      if (a?.tipo === 'texto' && !a.texto.trim()) {
        setEstado((e) => ({ ...e, anots: e.anots.filter((x) => x.id !== id) }));
        setSeleccion(null);
        return;
      }
      if (antes && antes !== estadoRef.current) {
        pasado.current.push(antes);
        futuro.current = [];
        g.marcarSucio();
        forzar((n) => n + 1);
      }
    },
    [g],
  );

  const seleccionada = estado.anots.find((a) => a.id === seleccion) ?? null;

  const cambiarSeleccionada = (cambio: Partial<Anotacion>) => {
    if (!seleccionada) return;
    aplicar((e) => ({ ...e, anots: e.anots.map((a) => (a.id === seleccionada.id ? ({ ...a, ...cambio } as Anotacion) : a)) }));
  };

  const borrarSeleccionada = () => {
    if (!seleccionada) return;
    aplicar((e) => ({ ...e, anots: e.anots.filter((a) => a.id !== seleccionada.id) }));
    setSeleccion(null);
    setEditando(null);
  };

  // ---------- Buscar texto ----------
  const [busqueda, setBusqueda] = useState<{ texto: string; hallazgos: { pagina: string; caja: Caja }[]; actual: number; buscando: boolean } | null>(null);
  const textoBusqueda = busqueda?.texto;
  const abierta = busqueda !== null;

  useEffect(() => {
    if (textoBusqueda == null) return;
    const q = textoBusqueda.trim();
    if (q.length < 2) {
      setBusqueda((b) => b && { ...b, hallazgos: [], actual: 0, buscando: false });
      return;
    }
    let vivo = true;
    // Se espera a que se deje de escribir para no buscar en cada letra.
    const t = setTimeout(async () => {
      setBusqueda((b) => b && { ...b, buscando: true });
      const hallazgos: { pagina: string; caja: Caja }[] = [];
      for (const ref of estadoRef.current.paginas) {
        if (!vivo) return;
        const proxy = ref.fuente < 0 ? null : infos.get(`${ref.fuente}:${ref.indice}`)?.proxy;
        if (!proxy) continue;
        try {
          for (const caja of buscarEnBloques(await bloquesDeTexto(proxy), q)) hallazgos.push({ pagina: ref.id, caja });
        } catch {
          /* página sin texto legible */
        }
      }
      if (vivo) setBusqueda((b) => b && { ...b, hallazgos, actual: 0, buscando: false });
    }, 350);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
    // Se repite si cambian las páginas (unir, borrar, reordenar).
  }, [textoBusqueda, estado.paginas, infos]);

  // Llevar a la vista el resultado actual.
  const hallazgoActual = busqueda?.hallazgos[busqueda.actual];
  useEffect(() => {
    if (!hallazgoActual) return;
    const id = requestAnimationFrame(() => area.current?.querySelector('.pdf-marca.activa')?.scrollIntoView({ block: 'center', inline: 'nearest' }));
    return () => cancelAnimationFrame(id);
  }, [hallazgoActual]);

  const moverBusqueda = (paso: number) =>
    setBusqueda((b) => (b && b.hallazgos.length ? { ...b, actual: (b.actual + paso + b.hallazgos.length) % b.hallazgos.length } : b));

  const marcasPorPagina = useMemo(() => {
    const m = new Map<string, { caja: Caja; activa: boolean }[]>();
    busqueda?.hallazgos.forEach((h, i) => {
      const lista = m.get(h.pagina) ?? m.set(h.pagina, []).get(h.pagina)!;
      lista.push({ caja: h.caja, activa: i === busqueda.actual });
    });
    return m;
  }, [busqueda?.hallazgos, busqueda?.actual]);

  // ---------- Página visible ----------
  const paginaActual = (): number => {
    const cont = area.current;
    if (!cont) return 0;
    const r = cont.getBoundingClientRect();
    let mejor = 0;
    let mejorArea = -1;
    cont.querySelectorAll<HTMLElement>('.pdf-pagina-envoltura').forEach((el, i) => {
      const b = el.getBoundingClientRect();
      const vis = Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top));
      if (vis > mejorArea) {
        mejorArea = vis;
        mejor = i;
      }
    });
    return mejor;
  };

  const [paginaVista, setPaginaVista] = useState(1);
  useEffect(() => {
    const el = area.current;
    if (!el || cargando) return;
    let cuadro = 0;
    const medir = () => {
      cuadro = 0;
      setPaginaVista(paginaActual() + 1);
    };
    const alMover = () => (cuadro ||= requestAnimationFrame(medir));
    el.addEventListener('scroll', alMover, { passive: true });
    medir();
    return () => {
      el.removeEventListener('scroll', alMover);
      if (cuadro) cancelAnimationFrame(cuadro);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargando, estado.paginas.length, zoom]);

  const irAPagina = async () => {
    const total = estadoRef.current.paginas.length;
    const r = await ui.pedirTexto({ titulo: `Ir a la página (1 a ${total})`, valor: String(paginaVista), aceptar: 'Ir', numerico: true });
    if (r == null) return;
    const n = parseInt(r, 10);
    if (!(n >= 1 && n <= total)) {
      ui.aviso(`Escribe un número entre 1 y ${total}.`, 'error');
      return;
    }
    area.current?.querySelectorAll<HTMLElement>('.pdf-pagina-envoltura')[n - 1]?.scrollIntoView({ block: 'start' });
  };


  const infoDe = (p: RefPagina): InfoPagina | undefined =>
    p.fuente < 0 ? { proxy: null, caja: [0, 0, p.ancho ?? 612, p.alto ?? 792], giro: 0 } : infos.get(`${p.fuente}:${p.indice}`);

  /** Coloca una imagen centrada en la página visible, derecha respecto a la vista. */
  const colocarImagen = (src: string, w: number, h: number, fraccion: number) => {
    const i = paginaActual();
    const ref = estadoRef.current.paginas[i];
    const info = ref && infoDe(ref);
    if (!ref || !info) return;
    const giroVista = (info.giro + ref.giro) % 360;
    const [x1, y1, x2, y2] = info.caja;
    const anchoVista = giroVista % 180 === 0 ? x2 - x1 : y2 - y1;
    const anchoImg = anchoVista * fraccion;
    const altoImg = (anchoImg * h) / w;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const [bw, bh] = giroVista % 180 === 0 ? [anchoImg, altoImg] : [altoImg, anchoImg];
    const id = nuevoId('i');
    onCrear([{ id, pagina: ref.id, tipo: 'imagen', src, giro: giroVista, caja: { x1: cx - bw / 2, y1: cy - bh / 2, x2: cx + bw / 2, y2: cy + bh / 2 } }], id);
    setHerramienta('mano');
    ui.aviso('Arrástrala para moverla; usa la esquina para cambiar el tamaño', 'info');
  };

  const elegirHerramienta = async (h: Herramienta | 'firma' | 'imagen') => {
    setEditando(null);
    setSeleccion(null);
    if (h === 'firma') {
      const guardada = firmaGuardada();
      if (guardada) {
        const r = await ui.confirmar({
          titulo: 'Firmar',
          botones: [
            { id: 'cancelar', texto: 'Cancelar' },
            { id: 'nueva', texto: 'Firma nueva' },
            { id: 'usar', texto: 'Usar mi firma', estilo: 'principal' },
          ],
        });
        if (r === 'usar') {
          const img = new Image();
          img.onload = () => colocarImagen(guardada, img.naturalWidth, img.naturalHeight, 0.32);
          img.src = guardada;
          return;
        }
        if (r !== 'nueva') return;
      }
      setFirmando(true);
      return;
    }
    if (h === 'imagen') {
      try {
        const f = await elegirConInput('image/*');
        ui.ocupado('Preparando imagen…');
        const im = await prepararImagen(f);
        ui.ocupado(null);
        colocarImagen(im.src, im.ancho, im.alto, 0.5);
      } catch (e) {
        ui.ocupado(null);
        if (!(e instanceof Cancelado)) ui.aviso(fraseDeError(e), 'error');
      }
      return;
    }
    setHerramienta(h);
    if (AYUDA[h]) ui.aviso(AYUDA[h]!, 'info');
  };

  // ---------- Páginas ----------
  const accionPagina = useCallback(
    (id: string, accion: 'rotar' | 'borrar' | 'subir' | 'bajar' | 'blanco') => {
      const e = estadoRef.current;
      const i = e.paginas.findIndex((p) => p.id === id);
      if (i < 0) return;
      if (accion === 'borrar') {
        ui.confirmar({
          titulo: `¿Eliminar la página ${i + 1}?`,
          texto: 'Puedes deshacerlo con el botón Deshacer.',
          botones: [
            { id: 'no', texto: 'Cancelar' },
            { id: 'si', texto: 'Eliminar', estilo: 'peligro' },
          ],
        }).then((r) => {
          if (r !== 'si') return;
          aplicar((x) => ({ paginas: x.paginas.filter((p) => p.id !== id), anots: x.anots.filter((a) => a.pagina !== id) }));
        });
        return;
      }
      aplicar((x) => {
        const ps = [...x.paginas];
        if (accion === 'rotar') ps[i] = { ...ps[i], giro: (ps[i].giro + 90) % 360 };
        else if (accion === 'subir' && i > 0) [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]];
        else if (accion === 'bajar' && i < ps.length - 1) [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]];
        else if (accion === 'blanco') {
          const info = ps[i].fuente < 0 ? null : infos.get(`${ps[i].fuente}:${ps[i].indice}`);
          const [x1, y1, x2, y2] = info?.caja ?? [0, 0, ps[i].ancho ?? 612, ps[i].alto ?? 792];
          ps.splice(i + 1, 0, { id: nuevoId('p'), fuente: -1, indice: 0, giro: 0, ancho: x2 - x1, alto: y2 - y1 });
        } else return x;
        return { ...x, paginas: ps };
      });
    },
    [aplicar, infos, ui],
  );

  const unirPdf = async () => {
    try {
      const f = await elegirConInput('application/pdf,.pdf');
      ui.ocupado('Uniendo PDF…');
      const b = await bytesDe(f);
      const fuente = Math.max(1, docs.current.length);
      const doc = await cargarFuente(b, fuente);
      ui.ocupado(null);
      aplicar((e) => ({ ...e, paginas: [...e.paginas, ...Array.from({ length: doc.numPages }, (_, i) => ({ id: nuevoId('p'), fuente, indice: i, giro: 0 }))] }));
      ui.aviso(`Se agregaron ${doc.numPages} páginas al final`, 'ok');
    } catch (e) {
      ui.ocupado(null);
      if (!(e instanceof Cancelado)) ui.aviso('No se pudo leer ese PDF', 'error');
    }
  };

  const reducirTamano = async () => {
    const modo = (await ui.confirmar({
      titulo: 'Reducir tamaño',
      texto:
        'Normal: comprime las fotos del PDF y el texto sigue siendo texto.\nMáxima: convierte cada página en imagen; ocupa mucho menos, pero el texto ya no se podrá seleccionar.',
      botones: [
        { id: 'cancelar', texto: 'Cancelar' },
        { id: 'maxima', texto: 'Máxima' },
        { id: 'normal', texto: 'Normal', estilo: 'principal' },
      ],
    })) as ModoCompresion | 'cancelar';
    if (modo === 'cancelar') return;
    try {
      ui.ocupado('Preparando…');
      const original = new Uint8Array(await (await exportarPdf()).arrayBuffer());
      const reducido = await comprimirPdf(original, modo, (h, t) => ui.ocupado(t > 1 ? `Reduciendo… ${Math.min(h + 1, t)} de ${t}` : 'Reduciendo…'));
      ui.ocupado(null);
      if (reducido.length >= original.length * 0.95) {
        ui.aviso(
          modo === 'normal'
            ? 'Este PDF ya está bien comprimido. Prueba con "Máxima" si necesitas que ocupe menos.'
            : 'No se pudo reducir más este PDF.',
          'info',
        );
        return;
      }
      const ahorro = Math.round((1 - reducido.length / original.length) * 100);
      await g.exportar(new Blob([reducido as BlobPart], { type: MIME.pdf }), 'pdf', MIME.pdf, {
        titulo: 'PDF reducido',
        texto: `${tamanoLegible(original.length)} → ${tamanoLegible(reducido.length)} (−${ahorro} %)`,
        nombre: `${quitarExtension(g.doc.nombre)} (reducido).pdf`,
      });
    } catch (e: any) {
      ui.ocupado(null);
      if (!(e instanceof Cancelado)) ui.aviso(`No se pudo reducir: ${mensajeDeError(e)}`, 'error');
    }
  };

  const abrirFormulario = async () => {
    try {
      setFormulario(await leerFormulario(bytes.current[0]));
    } catch {
      ui.aviso('No se pudo leer el formulario', 'error');
    }
  };

  const aplicarFormulario = async (valores: Record<string, string | boolean>) => {
    setFormulario(null);
    try {
      ui.ocupado('Aplicando…');
      // Se escriben los valores en el PDF base y se vuelve a cargar para verlos.
      const d = await PDFDocument.load(bytes.current[0], { ignoreEncryption: true });
      const form = d.getForm();
      for (const [n, v] of Object.entries(valores)) {
        try {
          const c: any = form.getField(n);
          if ('setText' in c) c.setText(String(v));
          else if ('check' in c) {
            if (v) c.check();
            else c.uncheck();
          }
          else if ('select' in c && v) c.select(String(v));
        } catch {
          /* campo sin cambios */
        }
      }
      form.updateFieldAppearances(await d.embedFont(StandardFonts.Helvetica));
      await cargarFuente(await d.save(), 0);
      setVersion((v) => v + 1);
      g.marcarSucio();
      ui.ocupado(null);
      ui.aviso('Formulario rellenado', 'ok');
    } catch (e) {
      ui.ocupado(null);
      ui.aviso(`No se pudo rellenar: ${mensajeDeError(e)}`, 'error');
    }
  };

  // ---------- Barra superior ----------
  const acciones: Accion[] = [
    { id: 'guardar', etiqueta: 'Guardar', icono: <Save size={20} />, accion: g.guardar, enBarra: true, desactivada: cargando || !!error },
    { id: 'deshacer', etiqueta: 'Deshacer', icono: <Undo2 size={18} />, accion: deshacer, desactivada: !pasado.current.length },
    { id: 'rehacer', etiqueta: 'Rehacer', icono: <Redo2 size={18} />, accion: rehacer, desactivada: !futuro.current.length },
    { id: 'buscar', etiqueta: 'Buscar texto', icono: <Search size={18} />, accion: () => setBusqueda((b) => b ?? { texto: '', hallazgos: [], actual: 0, buscando: false }), separadorAntes: true, desactivada: cargando || !!error },
    { id: 'ira', etiqueta: 'Ir a la página…', icono: <Hash size={18} />, accion: irAPagina, desactivada: cargando || !!error },
    { id: 'organizar', etiqueta: organizar ? 'Terminar de organizar' : 'Organizar páginas', icono: <LayoutList size={18} />, accion: () => setOrganizar((o) => !o), separadorAntes: true },
    { id: 'unir', etiqueta: 'Unir otro PDF al final', icono: <Files size={18} />, accion: unirPdf },
    ...(numCampos ? [{ id: 'form', etiqueta: `Rellenar formulario (${numCampos})`, icono: <ClipboardList size={18} />, accion: abrirFormulario }] : []),
    { id: 'guardarcomo', etiqueta: 'Guardar como…', icono: <FilePlus size={18} />, accion: g.guardarComo, separadorAntes: true, desactivada: cargando || !!error },
    { id: 'reducir', etiqueta: 'Reducir tamaño', icono: <Shrink size={18} />, accion: reducirTamano, desactivada: cargando || !!error },
    { id: 'compartir', etiqueta: 'Compartir PDF', icono: <Share2 size={20} />, accion: g.compartir, enBarra: true, desactivada: cargando || !!error },
  ];

  const extra = (
    <>
      <button className="icono-btn" onClick={deshacer} disabled={!pasado.current.length} aria-label="Deshacer">
        <Undo2 size={20} />
      </button>
    </>
  );

  const paginas = estado.paginas;
  const anotsPorPagina = useMemo(() => {
    const m = new Map<string, Anotacion[]>();
    for (const a of estado.anots) (m.get(a.pagina) ?? m.set(a.pagina, []).get(a.pagina)!).push(a);
    return m;
  }, [estado.anots]);

  const VACIO: Anotacion[] = useMemo(() => [], []);

  return (
    <div className="editor editor-pdf">
      <BarraEditor tipo="pdf" titulo={g.doc.nombre} sucio={g.sucio} onAtras={cerrar} onTitulo={g.renombrar} acciones={acciones} extra={extra} />

      {abierta && busqueda && (
        <div className="pdf-buscar" role="search">
          <Search size={18} aria-hidden />
          <input
            autoFocus
            type="search"
            enterKeyHint="search"
            placeholder="Buscar en el documento"
            aria-label="Texto a buscar"
            value={busqueda.texto}
            onChange={(e) => setBusqueda((b) => b && { ...b, texto: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && moverBusqueda(e.shiftKey ? -1 : 1)}
          />
          <span className="pdf-buscar-cuenta" aria-live="polite">
            {busqueda.buscando ? 'Buscando…' : busqueda.texto.trim().length < 2 ? '' : busqueda.hallazgos.length ? `${busqueda.actual + 1} de ${busqueda.hallazgos.length}` : 'Sin resultados'}
          </span>
          <button className="icono-btn" aria-label="Resultado anterior" disabled={!busqueda.hallazgos.length} onClick={() => moverBusqueda(-1)}>
            <ChevronUp size={20} />
          </button>
          <button className="icono-btn" aria-label="Resultado siguiente" disabled={!busqueda.hallazgos.length} onClick={() => moverBusqueda(1)}>
            <ChevronDown size={20} />
          </button>
          <button className="icono-btn" aria-label="Cerrar la búsqueda" onClick={() => setBusqueda(null)}>
            <X size={20} />
          </button>
        </div>
      )}

      <div className="pdf-area" ref={area}>
        {cargando && (
          <div className="cargando-editor">
            <div className="girador" />
            <span>Abriendo PDF…</span>
          </div>
        )}
        {error && (
          <div className="cargando-editor">
            <span>{error}</span>
          </div>
        )}
        {!cargando &&
          !error &&
          paginas.map((ref, i) => {
            const info = infoDe(ref);
            if (!info) return null;
            const giroVista = (info.giro + ref.giro) % 360;
            const [x1, y1, x2, y2] = info.caja;
            const anchoPts = giroVista % 180 === 0 ? x2 - x1 : y2 - y1;
            const escala = (Math.max(200, ancho - 20) / anchoPts) * zoom;
            return (
              <PaginaPdf
                key={ref.id}
                refPag={ref}
                proxy={info.proxy}
                caja={info.caja}
                giroBase={info.giro}
                escala={escala}
                numero={i + 1}
                total={paginas.length}
                anots={anotsPorPagina.get(ref.id) ?? VACIO}
                herramienta={herramienta}
                opciones={opciones}
                seleccion={seleccion}
                editando={editando}
                organizar={organizar}
                version={version}
                marcas={marcasPorPagina.get(ref.id)}
                onSeleccionar={setSeleccion}
                onEditar={(id) => {
                  if (id) inicioGesto.current = estadoRef.current;
                  setEditando(id);
                }}
                onCrear={onCrear}
                onCambiar={onCambiar}
                onAviso={(t) => ui.aviso(t, 'info')}
                onPagina={(acc) => accionPagina(ref.id, acc)}
              />
            );
          })}
      </div>

      {!cargando && !error && (
        <button className="pagina-flotante" onClick={irAPagina} aria-label={`Página ${paginaVista} de ${paginas.length}. Ir a otra página`}>
          {paginaVista} / {paginas.length}
        </button>
      )}

      {!cargando && !error && (
        <div className="zoom-flotante">
          <button className="icono-btn" aria-label="Alejar" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}>
            <ZoomOut size={18} />
          </button>
          <button className="zoom-valor" onClick={() => setZoom(1)} aria-label="Ajustar al ancho">
            {Math.round(zoom * 100)}%
          </button>
          <button className="icono-btn" aria-label="Acercar" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}>
            <ZoomIn size={18} />
          </button>
        </div>
      )}

      {/* Opciones de la anotación seleccionada o de la herramienta activa */}
      {!cargando && !error && (
        <div className="pdf-opciones">
          {seleccionada ? (
            <OpcionesSeleccion a={seleccionada} cambiar={cambiarSeleccionada} borrar={borrarSeleccionada} listo={() => { setSeleccion(null); setEditando(null); }} />
          ) : herramienta === 'texto' || herramienta === 'editar' ? (
            <Muestras colores={COLORES_TEXTO} valor={opciones.colorTexto} cambiar={(c) => setOpciones((o) => ({ ...o, colorTexto: c }))} />
          ) : herramienta === 'dibujo' ? (
            <>
              <Muestras colores={COLORES_DIBUJO} valor={opciones.colorDibujo} cambiar={(c) => setOpciones((o) => ({ ...o, colorDibujo: c }))} />
              <div className="grosores">
                {[1, 2, 4, 7].map((n) => (
                  <button key={n} className={`grosor ${opciones.grosor === n ? 'activo' : ''}`} onClick={() => setOpciones((o) => ({ ...o, grosor: n }))} aria-label={`Grosor ${n}`}>
                    <span style={{ width: n * 2 + 2, height: n * 2 + 2, background: opciones.colorDibujo }} />
                  </button>
                ))}
              </div>
            </>
          ) : herramienta === 'resaltar' ? (
            <Muestras colores={COLORES_RESALTAR} valor={opciones.colorResaltar} cambiar={(c) => setOpciones((o) => ({ ...o, colorResaltar: c }))} />
          ) : herramienta === 'marco' ? (
            <Muestras colores={COLORES_DIBUJO} valor={opciones.colorMarco} cambiar={(c) => setOpciones((o) => ({ ...o, colorMarco: c }))} />
          ) : null}
        </div>
      )}

      {!cargando && !error && (
        <nav className="pdf-herramientas" aria-label="Herramientas">
          {HERRAMIENTAS.map((h) => (
            <button key={h.id} className={`herramienta ${herramienta === h.id ? 'activa' : ''}`} aria-pressed={herramienta === h.id} onClick={() => elegirHerramienta(h.id)}>
              {h.icono}
              <span>{h.texto}</span>
            </button>
          ))}
        </nav>
      )}

      {firmando && (
        <PadFirma
          onCancelar={() => setFirmando(false)}
          onListo={(png, w, h) => {
            setFirmando(false);
            colocarImagen(png, w, h, 0.32);
          }}
        />
      )}
      {formulario && <DialogoFormulario campos={formulario} onCancelar={() => setFormulario(null)} onAplicar={aplicarFormulario} />}
    </div>
  );
}

const NOMBRE_COLOR: Record<string, string> = {
  '#111827': 'negro',
  '#000000': 'negro',
  '#ffffff': 'blanco',
  '#1d3fbf': 'azul',
  '#b91c1c': 'rojo',
  '#15803d': 'verde',
  '#fde047': 'amarillo',
  '#86efac': 'verde claro',
  '#7dd3fc': 'azul claro',
  '#f9a8d4': 'rosa',
  '#f59e0b': 'naranja',
};

function Muestras({ colores, valor, cambiar }: { colores: string[]; valor: string; cambiar: (c: string) => void }) {
  return (
    <div className="muestras">
      {colores.map((c) => (
        <button key={c} className={`muestra ${c === valor ? 'activa' : ''}`} style={{ background: c }} onClick={() => cambiar(c)} aria-label={`Color ${NOMBRE_COLOR[c.toLowerCase()] ?? c}`} aria-pressed={c === valor} />
      ))}
    </div>
  );
}

function OpcionesSeleccion({ a, cambiar, borrar, listo }: { a: Anotacion; cambiar: (c: Partial<Anotacion>) => void; borrar: () => void; listo: () => void }) {
  return (
    <>
      {a.tipo === 'texto' && (
        <>
          <Muestras colores={COLORES_TEXTO} valor={a.color} cambiar={(color) => cambiar({ color })} />
          <div className="tamano">
            <button className="icono-btn" onClick={() => cambiar({ tamano: Math.max(4, (a as AnotTexto).tamano - 1) })} aria-label="Letra más pequeña">
              <Minus size={16} />
            </button>
            <span>{Math.round((a as AnotTexto).tamano)}</span>
            <button className="icono-btn" onClick={() => cambiar({ tamano: Math.min(200, (a as AnotTexto).tamano + 1) })} aria-label="Letra más grande">
              <Plus size={16} />
            </button>
          </div>
          <button className={`icono-btn ${(a as AnotTexto).negrita ? 'activo' : ''}`} onClick={() => cambiar({ negrita: !(a as AnotTexto).negrita })} aria-label="Negrita">
            <Bold size={18} />
          </button>
          <select className="fuente-sel" value={(a as AnotTexto).fuente} onChange={(e) => cambiar({ fuente: e.target.value as AnotTexto['fuente'] })} aria-label="Fuente">
            <option value="helvetica">Sans</option>
            <option value="times">Serif</option>
            <option value="courier">Mono</option>
          </select>
        </>
      )}
      {a.tipo === 'dibujo' && <Muestras colores={COLORES_DIBUJO} valor={a.color} cambiar={(color) => cambiar({ color })} />}
      {a.tipo === 'resaltar' && <Muestras colores={COLORES_RESALTAR} valor={a.color} cambiar={(color) => cambiar({ color })} />}
      {a.tipo === 'marco' && <Muestras colores={COLORES_DIBUJO} valor={a.color} cambiar={(color) => cambiar({ color })} />}
      {a.tipo === 'tapar' && <Muestras colores={['#ffffff', '#000000', a.color].filter((c, i, l) => l.indexOf(c) === i)} valor={a.color} cambiar={(color) => cambiar({ color })} />}
      <span className="espacio" />
      <button className="icono-btn peligro" onClick={borrar} aria-label="Eliminar">
        <Trash2 size={18} />
      </button>
      <button className="icono-btn" onClick={listo} aria-label="Listo">
        <Check size={20} />
      </button>
    </>
  );
}
