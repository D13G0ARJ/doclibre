import { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';

const CLAVE = 'doclibre.firma';
const COLORES = ['#111827', '#1d3fbf', '#b91c1c'];

export function firmaGuardada(): string | null {
  return localStorage.getItem(CLAVE);
}

export function olvidarFirma() {
  localStorage.removeItem(CLAVE);
}

/** Panel para dibujar una firma. Devuelve un PNG transparente recortado. */
export function PadFirma({ onListo, onCancelar }: { onListo: (png: string, ancho: number, alto: number) => void; onCancelar: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(COLORES[0]);
  const [vacio, setVacio] = useState(true);
  const [recordar, setRecordar] = useState(true);
  const trazando = useRef(false);
  const ultimo = useRef<[number, number] | null>(null);

  useEffect(() => {
    const cv = ref.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const r = cv.getBoundingClientRect();
    cv.width = r.width * dpr;
    cv.height = r.height * dpr;
    const ctx = cv.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const abajo = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    trazando.current = true;
    ultimo.current = pos(e);
    const ctx = ref.current!.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ultimo.current[0], ultimo.current[1], 1.3, 0, Math.PI * 2);
    ctx.fill();
    setVacio(false);
  };

  const mover = (e: React.PointerEvent) => {
    if (!trazando.current || !ultimo.current) return;
    const p = pos(e);
    const ctx = ref.current!.getContext('2d')!;
    const [lx, ly] = ultimo.current;
    const dist = Math.hypot(p[0] - lx, p[1] - ly);
    // Trazo un poco más fino cuanto más rápido: se ve más natural.
    ctx.lineWidth = Math.max(1.6, Math.min(3.4, 3.6 - dist * 0.08));
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.quadraticCurveTo(lx, ly, (lx + p[0]) / 2, (ly + p[1]) / 2);
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    ultimo.current = p;
  };

  const arriba = () => {
    trazando.current = false;
    ultimo.current = null;
  };

  const borrar = () => {
    const cv = ref.current!;
    cv.getContext('2d')!.clearRect(0, 0, cv.width, cv.height);
    setVacio(true);
  };

  const usar = () => {
    const cv = ref.current!;
    const ctx = cv.getContext('2d')!;
    const { data, width, height } = ctx.getImageData(0, 0, cv.width, cv.height);
    let minX = width,
      minY = height,
      maxX = -1,
      maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 10) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return;
    const m = 6;
    minX = Math.max(0, minX - m);
    minY = Math.max(0, minY - m);
    maxX = Math.min(width - 1, maxX + m);
    maxY = Math.min(height - 1, maxY + m);
    const out = document.createElement('canvas');
    out.width = maxX - minX + 1;
    out.height = maxY - minY + 1;
    out.getContext('2d')!.drawImage(cv, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    const png = out.toDataURL('image/png');
    if (recordar) localStorage.setItem(CLAVE, png);
    else localStorage.removeItem(CLAVE);
    onListo(png, out.width, out.height);
  };

  return (
    <div className="velo" onClick={onCancelar}>
      <div className="dialogo dialogo-firma" onClick={(e) => e.stopPropagation()}>
        <h2>Tu firma</h2>
        <div className="firma-zona">
          <canvas ref={ref} onPointerDown={abajo} onPointerMove={mover} onPointerUp={arriba} onPointerCancel={arriba} />
          {vacio && <span className="firma-guia">Firma aquí con el dedo</span>}
          <div className="firma-linea" />
        </div>
        <div className="firma-opciones">
          <div className="muestras">
            {COLORES.map((c) => (
              <button key={c} className={`muestra ${c === color ? 'activa' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label="Color de tinta" />
            ))}
          </div>
          <button className="btn btn-normal btn-chico" onClick={borrar} disabled={vacio}>
            <Eraser size={16} /> Borrar
          </button>
        </div>
        <label className="casilla">
          <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
          Recordar esta firma en este teléfono
        </label>
        <div className="dialogo-botones">
          <button className="btn btn-normal" onClick={onCancelar}>
            Cancelar
          </button>
          <button className="btn btn-principal" onClick={usar} disabled={vacio}>
            Colocar firma
          </button>
        </div>
      </div>
    </div>
  );
}
