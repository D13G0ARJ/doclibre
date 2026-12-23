/**
 * Comprobar si hay una versión más nueva publicada. Es la única conexión a
 * internet que hace DocLibre, y solo ocurre cuando se toca "Buscar actualización":
 * nunca se hace sola ni envía datos del teléfono o de los documentos.
 */
export const VERSION: string = __VERSION__;

const API = 'https://api.github.com/repos/D13G0ARJ/doclibre/releases/latest';
export const PAGINA_DESCARGA = 'https://github.com/D13G0ARJ/doclibre/releases/latest';

/** >0 si a es más nueva que b. */
export function compararVersiones(a: string, b: string): number {
  const partes = (v: string) => v.replace(/^v/i, '').split(/[.\-+]/).map((n) => parseInt(n, 10) || 0);
  const x = partes(a);
  const y = partes(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export async function buscarActualizacion(): Promise<{ hayNueva: boolean; version: string; url: string }> {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), 10000);
  try {
    const r = await fetch(API, { signal: control.signal, headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
    const j = await r.json();
    const version = String(j.tag_name ?? '').replace(/^v/i, '');
    if (!version) throw new Error('respuesta sin versión');
    return { hayNueva: compararVersiones(version, VERSION) > 0, version, url: String(j.html_url ?? PAGINA_DESCARGA) };
  } finally {
    clearTimeout(t);
  }
}
