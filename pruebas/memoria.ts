/** localStorage en memoria para las pruebas (se ejecutan en Node, sin navegador). */
export function ponerLocalStorage() {
  const datos = new Map<string, string>();
  const ls = {
    getItem: (k: string) => (datos.has(k) ? datos.get(k)! : null),
    setItem: (k: string, v: string) => void datos.set(k, String(v)),
    removeItem: (k: string) => void datos.delete(k),
    clear: () => datos.clear(),
  };
  (globalThis as any).localStorage = ls;
  return ls;
}
