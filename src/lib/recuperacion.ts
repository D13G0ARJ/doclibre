import { Directory, Filesystem } from '@capacitor/filesystem';
import { escribirArchivo, MIME, type DocAbierto, type TipoDoc } from './archivos';

/**
 * Autoguardado de seguridad: mientras hay cambios sin guardar se guarda una
 * copia privada (en la memoria interna de la app, no en tus carpetas). Si la
 * app se cierra de golpe, al volver a abrirla se ofrece recuperarla.
 * Cada documento tiene su propia copia; al guardar o al salir normalmente se borra.
 */

const CLAVE = 'doclibre.recuperacion';
const CARPETA = 'recuperacion';
const MAXIMO = 5;

export interface InfoRecuperacion {
  /** identifica la copia (y su archivo) */
  id: string;
  nombre: string;
  tipo: TipoDoc;
  uri?: string;
  escribible?: boolean;
  fecha: number;
}

let cola: Promise<unknown> = Promise.resolve();

/** Las escrituras van en fila para que una copia vieja no pise a una nueva. */
function enFila<T>(fn: () => Promise<T>): Promise<T> {
  const p = cola.then(fn, fn);
  cola = p.catch(() => {});
  return p;
}

const ruta = (id: string) => `${CARPETA}/${id}`;

export function nuevoIdCopia() {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Copias pendientes, la más reciente primero. */
export function leerCopias(): InfoRecuperacion[] {
  try {
    const t = localStorage.getItem(CLAVE);
    if (!t) return [];
    const v = JSON.parse(t);
    // Versiones anteriores guardaban una sola copia, en "recuperacion/copia".
    const lista: InfoRecuperacion[] = Array.isArray(v) ? v : [{ ...v, id: 'copia' }];
    return lista.filter((c) => c && c.id && c.nombre && c.tipo).sort((a, b) => b.fecha - a.fecha);
  } catch {
    return [];
  }
}

function escribirLista(lista: InfoRecuperacion[]) {
  if (lista.length) localStorage.setItem(CLAVE, JSON.stringify(lista));
  else localStorage.removeItem(CLAVE);
}

async function borrarArchivo(id: string) {
  await Filesystem.deleteFile({ path: ruta(id), directory: Directory.Data }).catch(() => {});
}

export function guardarCopia(id: string, doc: DocAbierto, blob: Blob) {
  return enFila(async () => {
    await escribirArchivo(ruta(id), Directory.Data, blob);
    const info: InfoRecuperacion = { id, nombre: doc.nombre, tipo: doc.tipo, uri: doc.uri, escribible: doc.escribible, fecha: Date.now() };
    const lista = [info, ...leerCopias().filter((c) => c.id !== id)];
    for (const vieja of lista.slice(MAXIMO)) await borrarArchivo(vieja.id);
    escribirLista(lista.slice(0, MAXIMO));
  });
}

export function borrarCopia(id: string) {
  escribirLista(leerCopias().filter((c) => c.id !== id));
  return enFila(async () => {
    escribirLista(leerCopias().filter((c) => c.id !== id));
    await borrarArchivo(id);
  });
}

export async function abrirCopia(info: InfoRecuperacion): Promise<DocAbierto> {
  const r = await Filesystem.readFile({ path: ruta(info.id), directory: Directory.Data });
  const datos = r.data instanceof Blob ? r.data : await (await fetch(`data:application/octet-stream;base64,${r.data}`)).blob();
  return {
    nombre: info.nombre,
    tipo: info.tipo,
    datos: new Blob([datos], { type: MIME[info.tipo] }),
    uri: info.uri,
    escribible: info.escribible,
    editar: true,
    sinGuardar: true,
    idCopia: info.id,
  };
}
