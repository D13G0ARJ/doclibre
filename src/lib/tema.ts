import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { esNativo } from './archivos';

/** Tema claro / oscuro. "auto" sigue al del teléfono. */
export type Tema = 'auto' | 'claro' | 'oscuro';

const CLAVE = 'doclibre.tema';
const consulta = window.matchMedia?.('(prefers-color-scheme: dark)');

export function leerTema(): Tema {
  const t = localStorage.getItem(CLAVE);
  return t === 'claro' || t === 'oscuro' ? t : 'auto';
}

export function esOscuro(t: Tema = leerTema()) {
  return t === 'oscuro' || (t === 'auto' && !!consulta?.matches);
}

export function aplicarTema(t: Tema = leerTema()) {
  const oscuro = esOscuro(t);
  document.documentElement.dataset.tema = oscuro ? 'oscuro' : 'claro';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', oscuro ? '#121418' : '#ffffff');
  if (esNativo) {
    // Iconos de la barra de estado claros sobre fondo oscuro, y al revés.
    SystemBars.setStyle({ style: oscuro ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  }
}

export function guardarTema(t: Tema) {
  if (t === 'auto') localStorage.removeItem(CLAVE);
  else localStorage.setItem(CLAVE, t);
  aplicarTema(t);
}

/** Aplica el tema al arrancar y sigue los cambios del sistema en modo automático. */
export function iniciarTema() {
  aplicarTema();
  consulta?.addEventListener?.('change', () => {
    if (leerTema() === 'auto') aplicarTema('auto');
  });
}
