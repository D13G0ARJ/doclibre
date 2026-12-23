import { useEffect, useRef, type RefObject } from 'react';

/**
 * Control táctil de la hoja de cálculo.
 *
 * El de la librería suma en cada movimiento toda la distancia recorrida desde
 * que se tocó la pantalla, así que la hoja se acelera y se escapa del dedo, y
 * no tiene inercia ni zoom con dos dedos. Este lo sustituye:
 * - un dedo: la hoja sigue al dedo 1 a 1 y, al soltar, sigue deslizando;
 * - dos dedos: zoom, manteniendo en su sitio el punto entre los dedos;
 * - un toque corto se deja pasar tal cual (seleccionar celda, doble toque para editar).
 */

const ZONA = '.fortune-sheet-overlay, .fortune-row-header, .fortune-col-header';
const EXCLUIR =
  '.luckysheet-input-box, .fortune-context-menu, .luckysheet-scrollbars, .luckysheet-filter-options, .fortune-dialog, input, textarea, select, button, [contenteditable="true"]';

const UMBRAL = 8; // px antes de considerar que es un arrastre y no un toque
const FRICCION = 0.95; // por cada 16 ms
const V_MIN = 0.02; // px/ms

export function useTactoHoja(
  area: RefObject<HTMLElement | null>,
  opc: { zoomActual: () => number; aplicarZoom: (z: number) => void; min: number; max: number },
) {
  const o = useRef(opc);
  o.current = opc;

  useEffect(() => {
    const el = area.current;
    if (!el) return;

    const barras = () => ({
      x: el.querySelector<HTMLElement>('.luckysheet-scrollbar-x'),
      y: el.querySelector<HTMLElement>('.luckysheet-scrollbar-y'),
    });

    type Muestra = { t: number; x: number; y: number };
    let dedo: {
      x0: number;
      y0: number;
      sl0: number;
      st0: number;
      arrastre: boolean;
      eje: 'x' | 'y' | null;
      muestras: Muestra[];
    } | null = null;
    let pinza: { d0: number; z0: number; z: number; fx: number; fy: number; sl0: number; st0: number } | null = null;
    let cuadro = 0;
    let pendiente: { left?: number; top?: number } | null = null;
    let inercia = 0;

    const pararInercia = () => {
      if (inercia) cancelAnimationFrame(inercia);
      inercia = 0;
    };

    const programar = (p: { left?: number; top?: number }) => {
      pendiente = { ...pendiente, ...p };
      if (cuadro) return;
      cuadro = requestAnimationFrame(() => {
        cuadro = 0;
        const b = barras();
        if (pendiente?.left != null && b.x) b.x.scrollLeft = pendiente.left;
        if (pendiente?.top != null && b.y) b.y.scrollTop = pendiente.top;
        pendiente = null;
      });
    };

    const valido = (t: EventTarget | null) => t instanceof Element && !!t.closest(ZONA) && !t.closest(EXCLUIR);
    const distancia = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const inicio = (e: TouchEvent) => {
      if (!valido(e.target)) return;
      // La librería no debe ver el gesto (su arrastre es el que falla).
      e.stopPropagation();
      pararInercia();
      const b = barras();
      if (e.touches.length === 1) {
        const t = e.touches[0];
        pinza = null;
        dedo = {
          x0: t.clientX,
          y0: t.clientY,
          sl0: b.x?.scrollLeft ?? 0,
          st0: b.y?.scrollTop ?? 0,
          arrastre: false,
          eje: null,
          muestras: [{ t: e.timeStamp, x: t.clientX, y: t.clientY }],
        };
      } else if (e.touches.length === 2) {
        e.preventDefault();
        dedo = null;
        const zona = (el.querySelector('.fortune-sheet-overlay') ?? el).getBoundingClientRect();
        const z0 = o.current.zoomActual();
        pinza = {
          d0: Math.max(10, distancia(e.touches)),
          z0,
          z: z0,
          fx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - zona.left,
          fy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - zona.top,
          sl0: b.x?.scrollLeft ?? 0,
          st0: b.y?.scrollTop ?? 0,
        };
      }
    };

    const mover = (e: TouchEvent) => {
      if (pinza && e.touches.length === 2) {
        e.preventDefault();
        e.stopPropagation();
        const { min, max } = o.current;
        const bruto = pinza.z0 * (distancia(e.touches) / pinza.d0);
        const z = Math.round(Math.min(max, Math.max(min, bruto)) * 20) / 20; // pasos de 5 %
        if (z === pinza.z) return;
        pinza.z = z;
        o.current.aplicarZoom(z);
        // Con el zoom nuevo, dejar bajo los dedos lo mismo que había.
        const r = z / pinza.z0;
        const p = pinza;
        requestAnimationFrame(() =>
          programar({ left: Math.max(0, (p.sl0 + p.fx) * r - p.fx), top: Math.max(0, (p.st0 + p.fy) * r - p.fy) }),
        );
        return;
      }
      if (!dedo || e.touches.length !== 1) return;
      e.stopPropagation();
      const t = e.touches[0];
      const dx = t.clientX - dedo.x0;
      const dy = t.clientY - dedo.y0;
      if (!dedo.arrastre) {
        if (Math.hypot(dx, dy) < UMBRAL) return;
        dedo.arrastre = true;
        // Un arrastre casi recto se mantiene en su eje; en diagonal se mueve libre.
        const ax = Math.abs(dx);
        const ay = Math.abs(dy);
        dedo.eje = ax > ay * 3 ? 'x' : ay > ax * 3 ? 'y' : null;
      }
      if (e.cancelable) e.preventDefault();
      dedo.muestras.push({ t: e.timeStamp, x: t.clientX, y: t.clientY });
      if (dedo.muestras.length > 6) dedo.muestras.shift();
      programar({
        left: dedo.eje === 'y' ? undefined : Math.max(0, dedo.sl0 - dx),
        top: dedo.eje === 'x' ? undefined : Math.max(0, dedo.st0 - dy),
      });
    };

    // La posición se lleva aparte: la librería reescribe las barras con un
    // cuadro de retraso y, si se leyera de ellas, la hoja daría pasos atrás.
    const deslizar = (vx: number, vy: number, x: number, y: number) => {
      let antes = performance.now();
      const paso = (ahora: number) => {
        const dt = Math.min(48, ahora - antes);
        antes = ahora;
        const b = barras();
        const f = Math.pow(FRICCION, dt / 16);
        vx *= f;
        vy *= f;
        if (b.x && Math.abs(vx) > V_MIN) {
          const tope = b.x.scrollWidth - b.x.clientWidth;
          x = Math.min(tope, Math.max(0, x - vx * dt));
          if (x <= 0 || x >= tope) vx = 0;
          b.x.scrollLeft = x;
        } else vx = 0;
        if (b.y && Math.abs(vy) > V_MIN) {
          const tope = b.y.scrollHeight - b.y.clientHeight;
          y = Math.min(tope, Math.max(0, y - vy * dt));
          if (y <= 0 || y >= tope) vy = 0;
          b.y.scrollTop = y;
        } else vy = 0;
        inercia = vx || vy ? requestAnimationFrame(paso) : 0;
      };
      inercia = requestAnimationFrame(paso);
    };

    const fin = (e: TouchEvent) => {
      if (pinza) {
        e.stopPropagation();
        if (e.touches.length < 2) pinza = null;
        // El dedo que queda no debe arrastrar ni contar como toque.
        dedo = null;
        if (e.cancelable) e.preventDefault();
        return;
      }
      if (!dedo) return;
      e.stopPropagation();
      const d = dedo;
      dedo = null;
      if (!d.arrastre) return; // toque corto: sigue su curso normal
      if (e.cancelable) e.preventDefault();
      const ult = d.muestras[d.muestras.length - 1];
      const ref = d.muestras.find((m) => ult.t - m.t <= 90) ?? d.muestras[0];
      const dt = ult.t - ref.t;
      // Si el dedo se detuvo antes de soltar, no hay impulso.
      if (dt < 8 || e.timeStamp - ult.t > 100) return;
      const vx = d.eje === 'y' ? 0 : (ult.x - ref.x) / dt;
      const vy = d.eje === 'x' ? 0 : (ult.y - ref.y) / dt;
      if (Math.hypot(vx, vy) > 0.25) deslizar(vx, vy, Math.max(0, d.sl0 - (ult.x - d.x0)), Math.max(0, d.st0 - (ult.y - d.y0)));
    };

    const op = { passive: false, capture: true } as const;
    el.addEventListener('touchstart', inicio, op);
    el.addEventListener('touchmove', mover, op);
    el.addEventListener('touchend', fin, op);
    el.addEventListener('touchcancel', fin, op);
    return () => {
      pararInercia();
      if (cuadro) cancelAnimationFrame(cuadro);
      el.removeEventListener('touchstart', inicio, { capture: true });
      el.removeEventListener('touchmove', mover, { capture: true });
      el.removeEventListener('touchend', fin, { capture: true });
      el.removeEventListener('touchcancel', fin, { capture: true });
    };
  }, [area]);
}
