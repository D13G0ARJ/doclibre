import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, MediaTypeSelection } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { ArrowLeft, Camera as IconoCamara, Images, RotateCw, Trash2, ScanLine, Maximize, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { useUI } from '../componentes/ui';
import type { DocAbierto } from '../lib/archivos';
import {
  aJpeg,
  aplicarFiltro,
  cargarImagen,
  cuadroCompleto,
  detectarBordes,
  enderezar,
  FILTROS,
  girar90,
  imagenesAPdf,
  miniatura,
  type Cuadro,
  type Filtro,
  type Tamano,
} from '../lib/escaneo';
import { mensajeDeError } from '../lib/errores';

interface PaginaEsc {
  id: number;
  fuente: HTMLCanvasElement;
  cuadro: Cuadro;
  filtro: Filtro;
  jpeg: Blob;
  ancho: number;
  alto: number;
  mini: string;
}

const TAMANOS: { id: Tamano; texto: string }[] = [
  { id: 'carta', texto: 'Carta' },
  { id: 'a4', texto: 'A4' },
  { id: 'ajustado', texto: 'Como la foto' },
];

/** Lado mayor de la imagen con la que se calcula la vista previa. */
const LADO_PREVIA = 1200;

const esperarPintado = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));

async function procesar(fuente: HTMLCanvasElement, cuadro: Cuadro, filtro: Filtro) {
  const recto = aplicarFiltro(enderezar(fuente, cuadro), filtro);
  const jpeg = await aJpeg(recto, filtro === 'byn' ? 0.8 : 0.85);
  const r = { jpeg, ancho: recto.width, alto: recto.height, mini: miniatura(recto) };
  recto.width = recto.height = 0;
  return r;
}

async function blobDeFoto(r: { webPath?: string; uri?: string }): Promise<Blob> {
  const ruta = r.webPath ?? (r.uri ? Capacitor.convertFileSrc(r.uri) : null);
  if (!ruta) throw new Error('No se recibió la foto');
  const resp = await fetch(ruta);
  if (!resp.ok) throw new Error('No se pudo leer la foto');
  return resp.blob();
}

const cancelado = (e: any) => /cancel/i.test(String(e?.message ?? e)) || e?.code === 'OS-PLUG-CAMR-0006';

export default function Escaner(props: {
  modo: 'camara' | 'galeria';
  cerrar: () => void;
  abrir: (d: DocAbierto) => void;
  registrarCierre: (fn: () => Promise<boolean>) => void;
}) {
  const ui = useUI();
  const [paginas, setPaginas] = useState<PaginaEsc[]>([]);
  const [editando, setEditando] = useState<number | null>(null);
  const [tamano, setTamano] = useState<Tamano>(() => (localStorage.getItem('doclibre.escaner.tamano') as Tamano) || 'carta');
  const paginasRef = useRef(paginas);
  paginasRef.current = paginas;
  const siguienteId = useRef(1);

  const puedeCerrar = useCallback(async () => {
    if (editando !== null) {
      setEditando(null);
      return false;
    }
    if (!paginasRef.current.length) return true;
    const r = await ui.confirmar({
      titulo: '¿Descartar el escaneo?',
      texto: 'Las páginas escaneadas todavía no se han guardado.',
      botones: [
        { id: 'no', texto: 'Seguir' },
        { id: 'si', texto: 'Descartar', estilo: 'peligro' },
      ],
    });
    return r === 'si';
  }, [ui, editando]);

  useEffect(() => props.registrarCierre(puedeCerrar), [puedeCerrar, props]);

  const agregar = async (blobs: Blob[], comoDocumento: boolean) => {
    const nuevas: PaginaEsc[] = [];
    for (let i = 0; i < blobs.length; i++) {
      ui.ocupado(blobs.length > 1 ? `Procesando ${i + 1} de ${blobs.length}…` : 'Procesando…');
      await esperarPintado();
      try {
        const fuente = await cargarImagen(blobs[i]);
        const cuadro = (comoDocumento && detectarBordes(fuente)) || cuadroCompleto(fuente.width, fuente.height);
        const filtro: Filtro = comoDocumento ? 'documento' : 'original';
        nuevas.push({ id: siguienteId.current++, fuente, cuadro, filtro, ...(await procesar(fuente, cuadro, filtro)) });
      } catch (e: any) {
        ui.aviso(`Una imagen no se pudo leer: ${mensajeDeError(e)}`, 'error');
      }
    }
    ui.ocupado(null);
    if (nuevas.length) setPaginas((p) => [...p, ...nuevas]);
    return nuevas.length;
  };

  const tomarFoto = async (): Promise<number> => {
    try {
      const r = await Camera.takePhoto({ quality: 92, correctOrientation: true, saveToGallery: false, webUseInput: true } as any);
      const n = await agregar([await blobDeFoto(r)], true);
      // Tras cada foto, la que se acaba de tomar se abre para revisar el recorte.
      if (n) setEditando(paginasRef.current.length);
      return n;
    } catch (e) {
      if (!cancelado(e)) ui.aviso(`No se pudo usar la cámara: ${mensajeDeError(e)}`, 'error');
      return 0;
    }
  };

  // En "Escanear" las fotos de la galería se tratan como hojas (se detecta el
  // borde y se limpia el papel); en "Fotos a PDF" se dejan tal cual.
  const comoHoja = props.modo === 'camara';

  const elegirFotos = async (): Promise<number> => {
    try {
      const r = await Camera.chooseFromGallery({ mediaType: MediaTypeSelection.Photo, allowMultipleSelection: true, limit: 0 } as any);
      const blobs: Blob[] = [];
      for (const f of r.results ?? []) blobs.push(await blobDeFoto(f));
      const antes = paginasRef.current.length;
      const n = await agregar(blobs, comoHoja);
      // Si es una sola hoja escaneada, se abre para revisar el recorte.
      if (comoHoja && n === 1) setEditando(antes);
      return n;
    } catch (e) {
      if (!cancelado(e)) ui.aviso(`No se pudieron abrir las fotos: ${mensajeDeError(e)}`, 'error');
      return 0;
    }
  };

  // Al entrar: "Fotos a PDF" abre la galería; "Escanear" pregunta de dónde
  // viene la hoja (una foto nueva o una que ya está en el teléfono).
  const arrancado = useRef(false);
  useEffect(() => {
    if (arrancado.current) return;
    arrancado.current = true;
    (async () => {
      let origen: string = props.modo;
      if (props.modo === 'camara') {
        origen = await ui.confirmar({
          titulo: 'Escanear',
          texto: 'Toma una foto de la hoja o usa una foto que ya tengas. En los dos casos se detecta el borde, se endereza y se limpia el papel.',
          botones: [
            { id: 'cancelar', texto: 'Cancelar' },
            { id: 'galeria', texto: 'Galería' },
            { id: 'camara', texto: 'Cámara', estilo: 'principal' },
          ],
        });
      }
      const n = origen === 'camara' ? await tomarFoto() : origen === 'galeria' ? await elegirFotos() : 0;
      if (!n) props.cerrar();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mover = (i: number, d: -1 | 1) =>
    setPaginas((p) => {
      const j = i + d;
      if (j < 0 || j >= p.length) return p;
      const n = [...p];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const crearPdf = async () => {
    if (!paginas.length) return;
    try {
      ui.ocupado('Creando PDF…');
      await esperarPintado();
      const blob = await imagenesAPdf(paginas, tamano);
      localStorage.setItem('doclibre.escaner.tamano', tamano);
      const f = new Date();
      const dos = (n: number) => String(n).padStart(2, '0');
      const nombre = `Escaneo ${f.getFullYear()}-${dos(f.getMonth() + 1)}-${dos(f.getDate())} ${dos(f.getHours())}.${dos(f.getMinutes())}.pdf`;
      ui.ocupado(null);
      props.abrir({ nombre, tipo: 'pdf', datos: blob, sinGuardar: true });
    } catch (e: any) {
      ui.ocupado(null);
      ui.aviso(`No se pudo crear el PDF: ${mensajeDeError(e)}`, 'error');
    }
  };

  const guardarEdicion = async (i: number, fuente: HTMLCanvasElement, cuadro: Cuadro, filtro: Filtro) => {
    ui.ocupado('Procesando…');
    await esperarPintado();
    try {
      const r = await procesar(fuente, cuadro, filtro);
      setPaginas((p) => p.map((x, k) => (k === i ? { ...x, fuente, cuadro, filtro, ...r } : x)));
      setEditando(null);
    } catch (e: any) {
      ui.aviso(`No se pudo procesar: ${mensajeDeError(e)}`, 'error');
    } finally {
      ui.ocupado(null);
    }
  };

  const eliminar = (i: number) => {
    setPaginas((p) => p.filter((_, k) => k !== i));
    setEditando(null);
  };

  if (editando !== null && paginas[editando]) {
    return (
      <EditorRecorte
        key={paginas[editando].id}
        pagina={paginas[editando]}
        numero={editando + 1}
        total={paginas.length}
        cancelar={() => setEditando(null)}
        listo={(f, q, fi) => guardarEdicion(editando, f, q, fi)}
        eliminar={() => eliminar(editando)}
      />
    );
  }

  return (
    <div className="editor escaner">
      <header className="barra barra-pdf">
        <button className="icono-btn" aria-label="Volver" onClick={async () => (await puedeCerrar()) && props.cerrar()}>
          <ArrowLeft size={22} />
        </button>
        <div className="barra-titulo">
          <span className="barra-nombre">
            {paginas.length === 1 ? '1 página' : `${paginas.length} páginas`}
          </span>
        </div>
        <button className="btn btn-principal btn-chico" onClick={crearPdf} disabled={!paginas.length}>
          <Check size={18} />
          <span>Crear PDF</span>
        </button>
      </header>

      <div className="escaner-area">
        {paginas.length === 0 ? (
          <div className="vacio">
            <p>Toma una foto de la hoja o elige fotos de la galería.</p>
          </div>
        ) : (
          <>
            <p className="escaner-ayuda">Toca una página para recortarla, girarla o cambiar el filtro.</p>
            <ul className="escaner-rejilla">
              {paginas.map((p, i) => (
                <li key={p.id}>
                  <button className="escaner-mini" onClick={() => setEditando(i)} aria-label={`Editar página ${i + 1}`}>
                    <img src={p.mini} alt="" />
                    <span className="escaner-num">{i + 1}</span>
                  </button>
                  <div className="escaner-orden">
                    <button className="icono-btn" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Mover antes">
                      <ChevronLeft size={18} />
                    </button>
                    <button className="icono-btn" disabled={i === paginas.length - 1} onClick={() => mover(i, 1)} aria-label="Mover después">
                      <ChevronRight size={18} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="escaner-tamano">
        <span>Tamaño de página</span>
        <div className="chips">
          {TAMANOS.map((t) => (
            <button key={t.id} className={`chip ${tamano === t.id ? 'activo' : ''}`} onClick={() => setTamano(t.id)}>
              {t.texto}
            </button>
          ))}
        </div>
      </div>

      <nav className="escaner-acciones">
        <button className="btn btn-normal" onClick={tomarFoto}>
          <IconoCamara size={20} />
          <span>Cámara</span>
        </button>
        <button className="btn btn-normal" onClick={elegirFotos}>
          <Images size={20} />
          <span>Galería</span>
        </button>
      </nav>
    </div>
  );
}

// ---------- Recorte de una página ----------

function EditorRecorte(props: {
  pagina: PaginaEsc;
  numero: number;
  total: number;
  cancelar: () => void;
  listo: (fuente: HTMLCanvasElement, cuadro: Cuadro, filtro: Filtro) => void;
  eliminar: () => void;
}) {
  const [fuente, setFuente] = useState(props.pagina.fuente);
  const [cuadro, setCuadro] = useState<Cuadro>(props.pagina.cuadro);
  const [filtro, setFiltro] = useState<Filtro>(props.pagina.filtro);
  const zona = useRef<HTMLDivElement>(null);
  const [caja, setCaja] = useState({ w: 0, h: 0 });
  const url = useRef('');
  const [src, setSrc] = useState('');

  // ---------- Vista previa del resultado ----------
  // 'recorte' muestra la foto con las esquinas; 'previa', la hoja ya enderezada
  // y con el filtro, tal como quedará en el PDF.
  const [vista, setVista] = useState<'recorte' | 'previa'>('recorte');
  const [previa, setPrevia] = useState<{ src: string; w: number; h: number } | null>(null);
  const [calculando, setCalculando] = useState(false);
  /** foto reducida (para que la vista previa sea inmediata) y su hoja enderezada */
  const cache = useRef<{ fuente?: HTMLCanvasElement; chica?: HTMLCanvasElement; escala: number; cuadro?: Cuadro; recta?: HTMLCanvasElement }>({ escala: 1 });

  useEffect(() => {
    if (vista !== 'previa') return;
    let vivo = true;
    setCalculando(true);
    // Se deja pintar primero el aviso de "Aplicando…".
    const t = setTimeout(() => {
      try {
        const c = cache.current;
        if (c.fuente !== fuente || !c.chica) {
          const escala = Math.min(1, LADO_PREVIA / Math.max(fuente.width, fuente.height));
          const chica = document.createElement('canvas');
          chica.width = Math.max(1, Math.round(fuente.width * escala));
          chica.height = Math.max(1, Math.round(fuente.height * escala));
          chica.getContext('2d')!.drawImage(fuente, 0, 0, chica.width, chica.height);
          cache.current = { fuente, chica, escala };
        }
        const k2 = cache.current;
        if (k2.cuadro !== cuadro || !k2.recta) {
          const q = cuadro.map((pt) => ({ x: pt.x * k2.escala, y: pt.y * k2.escala })) as Cuadro;
          k2.recta = enderezar(k2.chica!, q);
          k2.cuadro = cuadro;
        }
        // El filtro modifica la imagen que recibe: se trabaja sobre una copia.
        const copia = document.createElement('canvas');
        copia.width = k2.recta.width;
        copia.height = k2.recta.height;
        copia.getContext('2d')!.drawImage(k2.recta, 0, 0);
        const lista = aplicarFiltro(copia, filtro);
        const datos = { src: lista.toDataURL('image/jpeg', 0.85), w: lista.width, h: lista.height };
        copia.width = copia.height = 0;
        if (vivo) setPrevia(datos);
      } catch (e) {
        console.error('Vista previa', e);
        if (vivo) setPrevia(null);
      } finally {
        if (vivo) setCalculando(false);
      }
    }, 30);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [vista, fuente, cuadro, filtro]);

  useEffect(() => {
    url.current = fuente.toDataURL('image/jpeg', 0.85);
    setSrc(url.current);
  }, [fuente]);

  useEffect(() => {
    const el = zona.current;
    if (!el) return;
    const medir = () => setCaja({ w: el.clientWidth, h: el.clientHeight });
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Escala imagen -> pantalla.
  const margen = 18;
  const k = caja.w && caja.h ? Math.min((caja.w - margen * 2) / fuente.width, (caja.h - margen * 2) / fuente.height) : 0;
  const dw = fuente.width * k;
  const dh = fuente.height * k;
  const ox = (caja.w - dw) / 2;
  const oy = (caja.h - dh) / 2;

  const arrastre = useRef<number | null>(null);
  const [activa, setActiva] = useState<number | null>(null);
  const mover = (e: React.PointerEvent) => {
    const i = arrastre.current;
    if (i === null || !zona.current || !k) return;
    const r = zona.current.getBoundingClientRect();
    const x = Math.min(fuente.width, Math.max(0, (e.clientX - r.left - ox) / k));
    const y = Math.min(fuente.height, Math.max(0, (e.clientY - r.top - oy) / k));
    setCuadro((q) => q.map((p, j) => (j === i ? { x, y } : p)) as Cuadro);
  };

  const girar = () => {
    const r = girar90(fuente, cuadro);
    setFuente(r.lienzo);
    setCuadro(r.cuadro);
  };

  // Al cambiar el marco se vuelve a la foto, que es donde se ve y se ajusta.
  const detectar = () => {
    setCuadro(detectarBordes(fuente) ?? cuadroCompleto(fuente.width, fuente.height));
    setVista('recorte');
  };
  const todo = () => {
    setCuadro(cuadroCompleto(fuente.width, fuente.height));
    setVista('recorte');
  };

  // Tamaño de la vista previa en pantalla.
  const kp = previa && caja.w && caja.h ? Math.min((caja.w - margen * 2) / previa.w, (caja.h - margen * 2) / previa.h) : 0;

  const puntos = cuadro.map((p) => `${ox + p.x * k},${oy + p.y * k}`).join(' ');
  const lupa = activa !== null ? cuadro[activa] : null;

  return (
    <div className="editor recorte">
      <header className="barra barra-pdf">
        <button className="icono-btn" aria-label="Cancelar" onClick={props.cancelar}>
          <ArrowLeft size={22} />
        </button>
        <div className="barra-titulo">
          <span className="barra-nombre">
            Página {props.numero} de {props.total}
          </span>
        </div>
        <button className="icono-btn" aria-label="Eliminar página" onClick={props.eliminar}>
          <Trash2 size={20} />
        </button>
        <button className="btn btn-principal btn-chico" onClick={() => props.listo(fuente, cuadro, filtro)}>
          <Check size={18} />
          <span>Listo</span>
        </button>
      </header>

      <div
        className="recorte-zona"
        ref={zona}
        onPointerMove={mover}
        onPointerUp={() => {
          arrastre.current = null;
          setActiva(null);
        }}
        onPointerCancel={() => {
          arrastre.current = null;
          setActiva(null);
        }}
      >
        <div className="recorte-vistas" role="tablist" aria-label="Qué se muestra">
          <button role="tab" aria-selected={vista === 'recorte'} className={vista === 'recorte' ? 'activa' : ''} onClick={() => setVista('recorte')}>
            Recortar
          </button>
          <button role="tab" aria-selected={vista === 'previa'} className={vista === 'previa' ? 'activa' : ''} onClick={() => setVista('previa')}>
            Vista previa
          </button>
        </div>
        {vista === 'previa' && previa && kp > 0 && (
          <img
            src={previa.src}
            alt="Así quedará la página"
            className={`recorte-img recorte-previa ${calculando ? 'vieja' : ''}`}
            style={{ left: (caja.w - previa.w * kp) / 2, top: (caja.h - previa.h * kp) / 2, width: previa.w * kp, height: previa.h * kp }}
            draggable={false}
          />
        )}
        {vista === 'previa' && calculando && (
          <div className="recorte-aplicando" role="status">
            <div className="girador" />
            <span>Aplicando…</span>
          </div>
        )}
        {vista === 'recorte' && src && k > 0 && (
          <>
            <img src={src} alt="" className="recorte-img" style={{ left: ox, top: oy, width: dw, height: dh }} draggable={false} />
            <svg className="recorte-svg" width={caja.w} height={caja.h}>
              <defs>
                <mask id="recorte-mascara">
                  <rect x="0" y="0" width={caja.w} height={caja.h} fill="#fff" />
                  <polygon points={puntos} fill="#000" />
                </mask>
              </defs>
              <rect x={ox} y={oy} width={dw} height={dh} fill="rgba(0,0,0,0.45)" mask="url(#recorte-mascara)" />
              <polygon points={puntos} fill="none" stroke="#3b82f6" strokeWidth="2" />
            </svg>
            {cuadro.map((p, i) => (
              <div
                key={i}
                className={`recorte-asa ${activa === i ? 'activa' : ''}`}
                style={{ left: ox + p.x * k, top: oy + p.y * k }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
                  arrastre.current = i;
                  setActiva(i);
                }}
              />
            ))}
            {lupa && (
              <div
                className="recorte-lupa"
                style={{
                  backgroundImage: `url(${src})`,
                  backgroundSize: `${dw * 2.5}px ${dh * 2.5}px`,
                  backgroundPosition: `${60 - lupa.x * k * 2.5}px ${60 - lupa.y * k * 2.5}px`,
                  left: lupa.x * k + ox < caja.w / 2 ? caja.w - 136 : 16,
                }}
              />
            )}
          </>
        )}
      </div>

      <div className="recorte-herramientas">
        <div className="chips recorte-filtros">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              aria-pressed={filtro === f.id}
              className={`chip ${filtro === f.id ? 'activo' : ''}`}
              onClick={() => {
                // Al elegir un filtro se enseña enseguida cómo queda.
                setFiltro(f.id);
                setVista('previa');
              }}
            >
              {f.texto}
            </button>
          ))}
        </div>
        <div className="recorte-botones">
          <button className="herramienta" onClick={girar}>
            <RotateCw size={20} />
            <span>Girar</span>
          </button>
          <button className="herramienta" onClick={detectar}>
            <ScanLine size={20} />
            <span>Detectar</span>
          </button>
          <button className="herramienta" onClick={todo}>
            <Maximize size={20} />
            <span>Sin recorte</span>
          </button>
        </div>
      </div>
    </div>
  );
}
