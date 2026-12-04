import { Directory, Filesystem } from '@capacitor/filesystem';
import { blobABase64, MIME, type DocAbierto, type TipoDoc } from './archivos';

/**
 * Autoguardado de seguridad: mientras hay cambios sin guardar se guarda una
 * copia privada (en la memoria interna de la app, no en tus carpetas). Si la
 * app se cierra de golpe, al volver a abrirla se ofrece recuperarla.
 * Al guardar o al salir normalmente la copia se borra.
 */

const CLAVE = 'doclibre.recuperacion';
const RUTA = 'recuperacion/copia';

export interface InfoRecuperacion {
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

export function guardarCopia(doc: DocAbierto, blob: Blob) {
  return enFila(async () => {
    await Filesystem.writeFile({ path: RUTA, directory: Directory.Data, data: await blobABase64(blob), recursive: true });
    const info: InfoRecuperacion = { nombre: doc.nombre, tipo: doc.tipo, uri: doc.uri, escribible: doc.escribible, fecha: Date.now() };
    localStorage.setItem(CLAVE, JSON.stringify(info));
  });
}

export function borrarCopia() {
  localStorage.removeItem(CLAVE);
  return enFila(async () => {
    localStorage.removeItem(CLAVE);
    await Filesystem.deleteFile({ path: RUTA, directory: Directory.Data }).catch(() => {});
  });
}

export function leerCopia(): InfoRecuperacion | null {
  try {
    const t = localStorage.getItem(CLAVE);
    return t ? (JSON.parse(t) as InfoRecuperacion) : null;
  } catch {
    return null;
  }
}

export async function abrirCopia(info: InfoRecuperacion): Promise<DocAbierto> {
  const r = await Filesystem.readFile({ path: RUTA, directory: Directory.Data });
  const datos = r.data instanceof Blob ? r.data : await (await fetch(`data:application/octet-stream;base64,${r.data}`)).blob();
  return {
    nombre: info.nombre,
    tipo: info.tipo,
    datos: new Blob([datos], { type: MIME[info.tipo] }),
    uri: info.uri,
    escribible: info.escribible,
    editar: true,
    sinGuardar: true,
  };
}
