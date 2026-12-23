import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import { RotateCw, Trash2, ArrowUp, ArrowDown, FilePlus2 } from 'lucide-react';
import { Vista, bloquesDeTexto, bloqueEn, type PDFPageProxy } from '../../lib/pdfVista';
import { nuevoId, type Anotacion, type AnotTexto, type Caja, type Punto, type RefPagina } from '../../lib/pdfModelo';

export type Herramienta = 'mano' | 'texto' | 'editar' | 'dibujo' | 'resaltar' | 'tapar' | 'marco';

export interface Opciones {
  colorTexto: string;
  tamanoTexto: number;
  colorDibujo: string;
  grosor: number;
  colorResaltar: string;
  colorMarco: string;
}

export const FAMILIA: Record<AnotTexto['fuente'], string> = {
  helvetica: 'Helvetica, Arial, "Liberation Sans", Roboto, sans-serif',
  times: '"Times New Roman", Times, "Liberation Serif", "Noto Serif", serif',
  courier: '"Courier New", Courier, "Liberation Mono", monospace',
};

interface Props {
  refPag: RefPagina;
  proxy: PDFPageProxy | null;
  caja: [number, number, number, number];
  giroBase: number;
  escala: number;
  numero: number;
  total: number;
  anots: Anotacion[];
  herramienta: Herramienta;
  opciones: Opciones;
  seleccion: string | null;
  editando: string | null;
  organizar: boolean;
  version: number;
  /** resultados de la búsqueda en esta página */
  marcas?: { caja: Caja; activa: boolean }[];
  onSeleccionar: (id: string | null) => void;
  onEditar: (id: string | null) => void;
  onCrear: (a: Anotacion[], seleccionar?: string, editar?: boolean) => void;
  onCambiar: (id: string, cambio: Partial<Anotacion>, confirmar: boolean) => void;
  onAviso: (t: string) => void;
  onPagina: (accion: 'rotar' | 'borrar' | 'subir' | 'bajar' | 'blanco') => void;
}

const MAX_PIXELES = 14_000_000;

function trazoAPath(v: Vista, puntos: Punto[]) {
  if (!puntos.length) return '';
  const p = puntos.map((q) => v.aVista(q));
  if (p.length < 3) return p.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x, y] = p[i];
    const [nx, ny] = p[i + 1];
    d += ` Q${x.toFixed(1)} ${y.toFixed(1)} ${((x + nx) / 2).toFixed(1)} ${((y + ny) / 2).toFixed(1)}`;
  }
  const [lx, ly] = p[p.length - 1];
  return d + ` L${lx.toFixed(1)} ${ly.toFixed(1)}`;
}

// Dedos apoyados en la pantalla: con dos o más es un pellizco (zoom), no un trazo.
const dedos = new Set<number>();
let pellizco = false;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return;
      dedos.add(e.pointerId);
      if (dedos.size >= 2) pellizco = true;
    },
    true,
  );
  const quitar = (e: PointerEvent) => {
    dedos.delete(e.pointerId);
    // Se espera a que el editor procese este "soltar" antes de olvidar el pellizco.
    if (!dedos.size)
      setTimeout(() => {
        if (!dedos.size) pellizco = false;
      }, 0);
  };
  window.addEventListener('pointerup', quitar, true);
  window.addEventListener('pointercancel', quitar, true);
}

function PaginaPdf(p: Props) {
  const giroVista = (p.giroBase + p.refPag.giro) % 360;
  const vista = useMemo(() => new Vista(p.caja, p.escala, giroVista), [p.caja, p.escala, giroVista]);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [listo, setListo] = useState(false);

  // ---------- Dibujo de la página (solo cuando está cerca de la pantalla) ----------
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const cv = lienzo.current;
    if (!visible || !cv) return;
    if (!p.proxy) {
      cv.width = 2;
      cv.height = 2;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 2, 2);
      setListo(true);
      return;
    }
    let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    while (vista.ancho * vista.alto * dpr * dpr > MAX_PIXELES && dpr > 0.5) dpr -= 0.25;
    const vp = p.proxy.getViewport({ scale: p.escala * dpr, rotation: giroVista });
    const temp = document.createElement('canvas');
    temp.width = Math.floor(vp.width);
    temp.height = Math.floor(vp.height);
    const tarea = p.proxy.render({ canvas: temp, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE } as any);
    let vivo = true;
    tarea.promise
      .then(() => {
        if (!vivo) return;
        // Se cambia de golpe para no dejar la página en blanco mientras se dibuja.
        cv.width = temp.width;
        cv.height = temp.height;
        cv.getContext('2d')!.drawImage(temp, 0, 0);
        setListo(true);
      })
      .catch((e: any) => {
        if (e?.name !== 'RenderingCancelledException') console.warn('render', e);
      });
    return () => {
      vivo = false;
      tarea.cancel();
    };
  }, [visible, p.proxy, p.escala, giroVista, vista, p.version]);

  // ---------- Gestos ----------
  const [borrador, setBorrador] = useState<{ tipo: 'trazo'; puntos: Punto[] } | { tipo: 'caja'; a: Punto; b: Punto } | null>(null);
  const arrastre = useRef<{
    id: string;
    modo: 'mover' | 'tamano';
    inicio: Punto;
    original: Anotacion;
    movido: boolean;
  } | null>(null);

  const puntoVista = (e: React.PointerEvent): Punto => {
    const r = caja.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const colorFondo = (vx: number, vy: number) => {
    // Color de fondo junto al texto, para que "tapar" no deje un parche blanco sobre papel de color.
    try {
      const cv = lienzo.current!;
      const k = cv.width / vista.ancho;
      const ctx = cv.getContext('2d', { willReadFrequently: true })!;
      const x = Math.max(0, Math.min(cv.width - 1, Math.round(vx * k)));
      const y = Math.max(0, Math.min(cv.height - 1, Math.round(vy * k)));
      const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
      return '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');
    } catch {
      return '#ffffff';
    }
  };

  const abajo = async (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (pellizco) {
      setBorrador(null);
      return;
    }
    const pt = puntoVista(e);
    const h = p.herramienta;
    if (h === 'mano') {
      p.onSeleccionar(null);
      p.onEditar(null);
      return;
    }
    // Evita que el navegador mueva el foco (y cierre el texto recién creado) al soltar.
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (h === 'dibujo') setBorrador({ tipo: 'trazo', puntos: [vista.aPdf(pt)] });
    else if (h === 'resaltar' || h === 'tapar' || h === 'marco') setBorrador({ tipo: 'caja', a: pt, b: pt });
    else if (h === 'texto') {
      const id = nuevoId('t');
      p.onCrear(
        [{ id, pagina: p.refPag.id, tipo: 'texto', ancla: vista.aPdf(pt), texto: '', tamano: p.opciones.tamanoTexto, color: p.opciones.colorTexto, fuente: 'helvetica', negrita: false, giro: giroVista }],
        id,
        true,
      );
    } else if (h === 'editar') {
      if (!p.proxy) return;
      const b = bloqueEn(await bloquesDeTexto(p.proxy), vista.aPdf(pt), 3);
      if (!b) {
        p.onAviso('Toca justo encima del texto que quieres cambiar');
        return;
      }
      const pad = Math.max(0.8, b.tamano * 0.08);
      const cubrir: Caja = { x1: b.caja.x1 - pad, y1: b.caja.y1 - pad, x2: b.caja.x2 + pad, y2: b.caja.y2 + pad };
      const rv = vista.cajaAVista(cubrir);
      const fondo = colorFondo(rv.left - 3, rv.top + rv.height / 2);
      const base = b.caja.y1 + b.tamano * 0.24;
      const idT = nuevoId('t');
      p.onCrear(
        [
          { id: nuevoId('r'), pagina: p.refPag.id, tipo: 'tapar', caja: cubrir, color: fondo },
          { id: idT, pagina: p.refPag.id, tipo: 'texto', ancla: [b.caja.x1, base + b.tamano * 0.85], texto: b.texto, tamano: b.tamano, color: p.opciones.colorTexto, fuente: b.fuente, negrita: b.negrita, giro: 0 },
        ],
        idT,
        true,
      );
    }
  };

  const mover = (e: React.PointerEvent) => {
    if (!borrador) return;
    if (pellizco) {
      setBorrador(null);
      return;
    }
    const pt = puntoVista(e);
    if (borrador.tipo === 'trazo') {
      const ult = vista.aVista(borrador.puntos[borrador.puntos.length - 1]);
      if (Math.hypot(pt[0] - ult[0], pt[1] - ult[1]) < 1.5) return;
      setBorrador({ tipo: 'trazo', puntos: [...borrador.puntos, vista.aPdf(pt)] });
    } else setBorrador({ ...borrador, b: pt });
  };

  const arriba = async () => {
    const b = borrador;
    setBorrador(null);
    if (!b || pellizco) return;
    const h = p.herramienta;
    if (b.tipo === 'trazo') {
      if (b.puntos.length > 0) p.onCrear([{ id: nuevoId('d'), pagina: p.refPag.id, tipo: 'dibujo', puntos: b.puntos, color: p.opciones.colorDibujo, grosor: p.opciones.grosor }]);
      return;
    }
    let cajaPdf: Caja | null = null;
    const pequeno = Math.abs(b.a[0] - b.b[0]) < 8 && Math.abs(b.a[1] - b.b[1]) < 8;
    if (pequeno) {
      // Un toque sobre un texto marca esa línea completa.
      if (!p.proxy) return;
      const bl = bloqueEn(await bloquesDeTexto(p.proxy), vista.aPdf(b.a), 3);
      if (!bl) {
        p.onAviso('Arrastra para marcar un área, o toca sobre un texto');
        return;
      }
      cajaPdf = { ...bl.caja };
    } else cajaPdf = vista.vistaACaja(b.a, b.b);
    const color = h === 'resaltar' ? p.opciones.colorResaltar : h === 'marco' ? p.opciones.colorMarco : (() => {
      const r = vista.cajaAVista(cajaPdf!);
      return pequeno ? colorFondo(r.left - 3, r.top + r.height / 2) : '#ffffff';
    })();
    p.onCrear([{ id: nuevoId('r'), pagina: p.refPag.id, tipo: h as 'resaltar' | 'tapar' | 'marco', caja: cajaPdf, color }]);
  };

  // Mover / redimensionar anotaciones
  const empezarArrastre = (e: React.PointerEvent, a: Anotacion, modo: 'mover' | 'tamano') => {
    e.stopPropagation();
    if (p.editando === a.id) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    p.onSeleccionar(a.id);
    arrastre.current = { id: a.id, modo, inicio: puntoVista(e), original: a, movido: false };
  };

  const moverArrastre = (e: React.PointerEvent) => {
    const ar = arrastre.current;
    if (!ar) return;
    const pt = puntoVista(e);
    const dx = pt[0] - ar.inicio[0];
    const dy = pt[1] - ar.inicio[1];
    if (!ar.movido && Math.hypot(dx, dy) < 4) return;
    ar.movido = true;
    const [ox, oy] = vista.aPdf(ar.inicio);
    const [nx, ny] = vista.aPdf(pt);
    const ddx = nx - ox;
    const ddy = ny - oy;
    const o = ar.original;
    if (ar.modo === 'mover') {
      if (o.tipo === 'texto') p.onCambiar(o.id, { ancla: [o.ancla[0] + ddx, o.ancla[1] + ddy] }, false);
      else if (o.tipo === 'dibujo') p.onCambiar(o.id, { puntos: o.puntos.map(([x, y]) => [x + ddx, y + ddy] as Punto) }, false);
      else p.onCambiar(o.id, { caja: { x1: o.caja.x1 + ddx, y1: o.caja.y1 + ddy, x2: o.caja.x2 + ddx, y2: o.caja.y2 + ddy } }, false);
    } else if (o.tipo === 'texto') {
      // Arrastrar la esquina cambia el tamaño de letra.
      const nuevo = Math.max(4, Math.min(200, o.tamano * (1 + dy / Math.max(20, o.tamano * p.escala * 2))));
      p.onCambiar(o.id, { tamano: Math.round(nuevo * 2) / 2 }, false);
    } else if (o.tipo !== 'dibujo') {
      const r = vista.cajaAVista(o.caja);
      let w = Math.max(8, r.width + dx);
      let hgt = Math.max(8, r.height + dy);
      if (o.tipo === 'imagen') {
        const k = r.width / r.height;
        if (w / hgt > k) hgt = w / k;
        else w = hgt * k;
      }
      p.onCambiar(o.id, { caja: vista.vistaACaja([r.left, r.top], [r.left + w, r.top + hgt]) }, false);
    }
  };

  const terminarArrastre = () => {
    const ar = arrastre.current;
    arrastre.current = null;
    if (!ar) return;
    if (ar.movido) p.onCambiar(ar.id, {}, true);
    else if (ar.original.tipo === 'texto' && p.seleccion === ar.id) p.onEditar(ar.id);
  };

  // ---------- Pintado de anotaciones ----------
  const svg: React.ReactNode[] = [];
  const capas: React.ReactNode[] = [];

  for (const a of p.anots) {
    const sel = p.seleccion === a.id;
    const manejadores = {
      onPointerDown: (e: React.PointerEvent) => (p.herramienta === 'mano' || sel ? empezarArrastre(e, a, 'mover') : undefined),
      onPointerMove: moverArrastre,
      onPointerUp: terminarArrastre,
      onPointerCancel: terminarArrastre,
    };
    if (a.tipo === 'tapar' || a.tipo === 'resaltar' || a.tipo === 'marco') {
      const r = vista.cajaAVista(a.caja);
      svg.push(
        <rect
          key={a.id}
          x={r.left}
          y={r.top}
          width={r.width}
          height={r.height}
          fill={a.tipo === 'marco' ? 'none' : a.color}
          fillOpacity={a.tipo === 'resaltar' ? 0.38 : 1}
          stroke={a.tipo === 'marco' ? a.color : 'none'}
          strokeWidth={a.tipo === 'marco' ? 2 * p.escala : 0}
          style={{ mixBlendMode: a.tipo === 'resaltar' ? 'multiply' : undefined }}
        />,
      );
      capas.push(<div key={a.id} className={`anot-zona ${sel ? 'sel' : ''}`} style={r} {...manejadores} />);
    } else if (a.tipo === 'dibujo') {
      const d = trazoAPath(vista, a.puntos);
      svg.push(<path key={a.id} d={d} fill="none" stroke={a.color} strokeWidth={a.grosor * p.escala} strokeLinecap="round" strokeLinejoin="round" />);
      // Zona táctil: el contorno del trazo.
      const xs = a.puntos.map((q) => vista.aVista(q));
      const minx = Math.min(...xs.map((q) => q[0])) - 8;
      const miny = Math.min(...xs.map((q) => q[1])) - 8;
      const maxx = Math.max(...xs.map((q) => q[0])) + 8;
      const maxy = Math.max(...xs.map((q) => q[1])) + 8;
      capas.push(<div key={a.id} className={`anot-zona ${sel ? 'sel' : ''}`} style={{ left: minx, top: miny, width: maxx - minx, height: maxy - miny }} {...manejadores} />);
    } else if (a.tipo === 'imagen') {
      const r = vista.cajaAVista(a.caja);
      const delta = (((giroVista - a.giro) % 360) + 360) % 360;
      const girada = delta % 180 !== 0;
      capas.push(
        <div key={a.id} className={`anot-imagen ${sel ? 'sel' : ''}`} style={r} {...manejadores}>
          <img
            src={a.src}
            alt=""
            draggable={false}
            style={{
              width: girada ? r.height : r.width,
              height: girada ? r.width : r.height,
              left: girada ? (r.width - r.height) / 2 : 0,
              top: girada ? (r.height - r.width) / 2 : 0,
              transform: delta ? `rotate(${delta}deg)` : undefined,
            }}
          />
          {sel && <div className="asa" onPointerDown={(e) => empezarArrastre(e, a, 'tamano')} onPointerMove={moverArrastre} onPointerUp={terminarArrastre} />}
        </div>,
      );
    } else if (a.tipo === 'texto') {
      const [x, y] = vista.aVista(a.ancla);
      const delta = (((giroVista - a.giro) % 360) + 360) % 360;
      const estilo: React.CSSProperties = {
        left: x,
        top: y,
        fontSize: a.tamano * p.escala,
        lineHeight: 1.2,
        color: a.color,
        fontFamily: FAMILIA[a.fuente],
        fontWeight: a.negrita ? 700 : 400,
        transform: delta ? `rotate(${delta}deg)` : undefined,
        transformOrigin: '0 0',
      };
      if (p.editando === a.id) {
        capas.push(
          <TextoEditable
            key={a.id}
            estilo={estilo}
            valor={a.texto}
            onCambio={(t) => p.onCambiar(a.id, { texto: t }, false)}
            onFin={() => {
              p.onEditar(null);
              p.onCambiar(a.id, {}, true);
            }}
          />,
        );
      } else {
        capas.push(
          <div key={a.id} className={`anot-texto ${sel ? 'sel' : ''}`} style={estilo} {...manejadores}>
            {a.texto || ' '}
            {sel && <div className="asa" onPointerDown={(e) => empezarArrastre(e, a, 'tamano')} onPointerMove={moverArrastre} onPointerUp={terminarArrastre} />}
          </div>,
        );
      }
    }
  }

  if (borrador?.tipo === 'trazo') {
    svg.push(<path key="borrador" d={trazoAPath(vista, borrador.puntos)} fill="none" stroke={p.opciones.colorDibujo} strokeWidth={p.opciones.grosor * p.escala} strokeLinecap="round" strokeLinejoin="round" />);
  } else if (borrador?.tipo === 'caja') {
    const [ax, ay] = borrador.a;
    const [bx, by] = borrador.b;
    const color = p.herramienta === 'resaltar' ? p.opciones.colorResaltar : p.herramienta === 'marco' ? p.opciones.colorMarco : '#94a3b8';
    svg.push(
      <rect
        key="borrador"
        x={Math.min(ax, bx)}
        y={Math.min(ay, by)}
        width={Math.abs(bx - ax)}
        height={Math.abs(by - ay)}
        fill={p.herramienta === 'marco' ? 'none' : color}
        fillOpacity={p.herramienta === 'tapar' ? 0.5 : 0.38}
        stroke={color}
        strokeDasharray={p.herramienta === 'tapar' ? '4 3' : undefined}
        strokeWidth={p.herramienta === 'marco' ? 2 * p.escala : 1}
      />,
    );
  }

  const capturar = p.herramienta !== 'mano';

  return (
    <div className="pdf-pagina-envoltura" data-pagina={p.refPag.id}>
      {p.organizar && (
        <div className="pdf-pagina-cabecera">
          <span>
            Página {p.numero} de {p.total}
          </span>
          <div>
            <button className="icono-btn" aria-label="Rotar página" onClick={() => p.onPagina('rotar')}>
              <RotateCw size={18} />
            </button>
            <button className="icono-btn" aria-label="Subir página" onClick={() => p.onPagina('subir')} disabled={p.numero === 1}>
              <ArrowUp size={18} />
            </button>
            <button className="icono-btn" aria-label="Bajar página" onClick={() => p.onPagina('bajar')} disabled={p.numero === p.total}>
              <ArrowDown size={18} />
            </button>
            <button className="icono-btn" aria-label="Insertar página en blanco después" onClick={() => p.onPagina('blanco')}>
              <FilePlus2 size={18} />
            </button>
            <button className="icono-btn peligro" aria-label="Eliminar página" onClick={() => p.onPagina('borrar')} disabled={p.total === 1}>
              <Trash2 size={18} />
            </button>
          </div>
        </div>
      )}
      <div ref={caja} className={`pdf-pagina ${listo ? '' : 'cargando'}`} style={{ width: vista.ancho, height: vista.alto }}>
        <canvas ref={lienzo} className="pdf-lienzo" />
        <svg className="pdf-svg" width={vista.ancho} height={vista.alto}>
          {svg}
        </svg>
        {p.marcas?.map((m, i) => (
          <div key={`m${i}`} className={`pdf-marca ${m.activa ? 'activa' : ''}`} style={vista.cajaAVista(m.caja)} />
        ))}
        <div
          className={`pdf-eventos ${capturar ? 'captura' : ''} herr-${p.herramienta}`}
          onPointerDown={abajo}
          onPointerMove={mover}
          onPointerUp={arriba}
          onPointerCancel={() => setBorrador(null)}
        />
        {capas}
      </div>
      {!p.organizar && <div className="pdf-numero">{p.numero}</div>}
    </div>
  );
}

function TextoEditable({ estilo, valor, onCambio, onFin }: { estilo: React.CSSProperties; valor: string; onCambio: (t: string) => void; onFin: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
    // Si el teclado lo tapa, desplazar lo justo para verlo (sin mover la vista si ya se ve).
    const revisar = () => {
      const r = t.getBoundingClientRect();
      const alto = window.visualViewport?.height ?? window.innerHeight;
      if (r.bottom > alto - 12 || r.top < 60) t.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    const id = setTimeout(revisar, 350);
    window.visualViewport?.addEventListener('resize', revisar);
    return () => {
      clearTimeout(id);
      window.visualViewport?.removeEventListener('resize', revisar);
    };
  }, []);
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.width = '0px';
    t.style.height = '0px';
    t.style.width = `${Math.max(40, t.scrollWidth + 6)}px`;
    t.style.height = `${t.scrollHeight}px`;
  }, [valor, estilo.fontSize]);
  return (
    <textarea
      ref={ref}
      className="anot-texto-edicion"
      style={estilo}
      value={valor}
      placeholder="Escribe…"
      wrap="off"
      onChange={(e) => onCambio(e.target.value)}
      onBlur={onFin}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
}

export default memo(PaginaPdf);
