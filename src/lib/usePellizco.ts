import { useEffect, useRef, type RefObject } from 'react';

/**
 * Zoom con dos dedos dentro de un área con scroll.
 * Mientras se pellizca, el contenido se escala al momento (vista previa);
 * al soltar se aplica el zoom real (nítido) y se ajusta el scroll para que
 * el punto entre los dedos quede en el mismo sitio.
 */
export function usePellizco(
  area: RefObject<HTMLElement | null>,
  opc: { actual: () => number; aplicar: (zoom: number) => void; min: number; max: number },
) {
  const o = useRef(opc);
  o.current = opc;

  useEffect(() => {
    const el = area.current;
    if (!el) return;

    let gesto: {
      d0: number;
      z0: number;
      fx: number; // punto focal, relativo al área visible
      fy: number;
      cx: number; // punto focal en coordenadas de pantalla
      cy: number;
      sl: number;
      st: number;
      r: number;
    } | null = null;

    const distancia = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const hijos = () => [...el.children].filter((h): h is HTMLElement => h instanceof HTMLElement);

    const vistaPrevia = (r: number) => {
      if (!gesto) return;
      for (const h of hijos()) {
        const rc = h.getBoundingClientRect();
        // Mismo centro para todos los hijos: equivale a escalar todo el contenido.
        h.style.transformOrigin = `${gesto.cx - rc.left}px ${gesto.cy - rc.top}px`;
        h.style.transform = `scale(${r})`;
        h.style.willChange = 'transform';
      }
    };

    const limpiar = () => {
      for (const h of hijos()) {
        h.style.transform = '';
        h.style.transformOrigin = '';
        h.style.willChange = '';
      }
    };

    const inicio = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      gesto = {
        d0: Math.max(10, distancia(e.touches)),
        z0: o.current.actual(),
        fx: cx - rect.left,
        fy: cy - rect.top,
        cx,
        cy,
        sl: el.scrollLeft,
        st: el.scrollTop,
        r: 1,
      };
    };

    const mover = (e: TouchEvent) => {
      if (!gesto || e.touches.length !== 2) return;
      e.preventDefault();
      const { min, max } = o.current;
      const bruto = distancia(e.touches) / gesto.d0;
      const z = Math.min(max, Math.max(min, gesto.z0 * bruto));
      gesto.r = z / gesto.z0;
      vistaPrevia(gesto.r);
    };

    const fin = (e: TouchEvent) => {
      if (!gesto || e.touches.length >= 2) return;
      const g = gesto;
      gesto = null;
      limpiar();
      if (Math.abs(g.r - 1) < 0.02) return;
      o.current.aplicar(g.z0 * g.r);
      // Tras repintar con el zoom nuevo, mantener el punto focal bajo los dedos.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          el.scrollLeft = (g.sl + g.fx) * g.r - g.fx;
          el.scrollTop = (g.st + g.fy) * g.r - g.fy;
        }),
      );
    };

    el.addEventListener('touchstart', inicio, { passive: false, capture: true });
    el.addEventListener('touchmove', mover, { passive: false, capture: true });
    el.addEventListener('touchend', fin, { capture: true });
    el.addEventListener('touchcancel', fin, { capture: true });
    return () => {
      el.removeEventListener('touchstart', inicio, { capture: true });
      el.removeEventListener('touchmove', mover, { capture: true });
      el.removeEventListener('touchend', fin, { capture: true });
      el.removeEventListener('touchcancel', fin, { capture: true });
      limpiar();
    };
  }, [area]);
}
