import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

export type TipoDoc = 'word' | 'excel' | 'pdf';

export const MIME = {
  word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv',
} as const;

export const EXTENSION: Record<TipoDoc, string> = { word: 'docx', excel: 'xlsx', pdf: 'pdf' };

/** Un documento abierto en memoria. */
export interface DocAbierto {
  nombre: string;
  tipo: TipoDoc;
  datos: Blob | null; // null = documento nuevo en blanco
  uri?: string; // uri de Android para volver a guardar en el mismo sitio
  escribible?: boolean;
  /** abrir directamente en modo edición (plantillas, recuperados) */
  editar?: boolean;
  /** todavía no está guardado en ningún sitio: empieza con "cambios sin guardar" */
  sinGuardar?: boolean;
  /** copia de autoguardado de la que viene (para seguir usando la misma) */
  idCopia?: string;
}

interface InfoNativa {
  uri: string;
  nombre: string;
  mime: string;
  ruta: string;
  tamano: number;
  escribible: boolean;
  error?: string;
}

interface ArchivosNativo {
  abrir(o: { tipos: string[] }): Promise<InfoNativa>;
  leer(o: { uri: string }): Promise<InfoNativa>;
  escribir(o: { uri: string; ruta: string }): Promise<{ uri: string }>;
  guardarComo(o: { nombre: string; mime: string; ruta: string }): Promise<{ uri: string; nombre: string; escribible: boolean }>;
  archivoInicial(): Promise<{ archivo?: InfoNativa }>;
  vistaAPdf(o: { ruta: string; nombre: string; anchoPulgadas: number; altoPulgadas: number }): Promise<{ ruta: string }>;
  imprimir(o: { nombre: string; anchoPulgadas: number; altoPulgadas: number }): Promise<void>;
  compartir(o: { ruta: string; nombre: string; mime: string }): Promise<void>;
  addListener(evento: 'archivoRecibido', fn: (info: InfoNativa) => void): Promise<PluginListenerHandle>;
}

export const Archivos = registerPlugin<ArchivosNativo>('Archivos');
export const esNativo = Capacitor.isNativePlatform();

export class Cancelado extends Error {
  constructor() {
    super('Cancelado');
  }
}

export function tipoDeNombre(nombre: string, mime = ''): TipoDoc | 'csv' | null {
  const ext = nombre.toLowerCase().split('.').pop() ?? '';
  if (ext === 'pdf' || mime === MIME.pdf) return 'pdf';
  if (ext === 'docx' || mime === MIME.word) return 'word';
  if (ext === 'xlsx' || mime === MIME.excel) return 'excel';
  if (ext === 'csv' || mime.includes('csv')) return 'csv';
  if (ext === 'doc' || ext === 'xls') return null;
  return null;
}

export function quitarExtension(nombre: string) {
  return nombre.replace(/\.[^.]+$/, '');
}

export function conExtension(nombre: string, ext: string) {
  return `${quitarExtension(nombre)}.${ext}`;
}

// ---------- Lectura ----------

async function blobDesdeRutaNativa(ruta: string, mime: string): Promise<Blob> {
  const url = Capacitor.convertFileSrc(ruta.startsWith('file://') ? ruta : `file://${ruta}`);
  const r = await fetch(url);
  if (!r.ok) throw new Error('No se pudo leer el archivo');
  const b = await r.blob();
  return b.type ? b : new Blob([b], { type: mime });
}

function aDoc(info: InfoNativa, blob: Blob): DocAbierto {
  const tipo = tipoDeNombre(info.nombre, info.mime);
  if (!tipo) throw new Error(mensajeNoSoportado(info.nombre));
  return {
    nombre: info.nombre,
    // Un CSV se abre en la hoja de calculo; al guardar se convierte a .xlsx.
    tipo: tipo === 'csv' ? 'excel' : tipo,
    datos: blob,
    uri: tipo === 'csv' ? undefined : info.uri,
    escribible: tipo === 'csv' ? false : info.escribible,
  };
}

function mensajeNoSoportado(nombre: string) {
  const ext = nombre.toLowerCase().split('.').pop();
  if (ext === 'doc') return 'Los .doc antiguos (Word 97-2003) no se pueden abrir. Guárdalo como .docx desde Word o Google Docs.';
  if (ext === 'xls') return 'Los .xls antiguos (Excel 97-2003) no se pueden abrir. Guárdalo como .xlsx.';
  return 'Este tipo de archivo no es compatible. Abre PDF, Word (.docx) o Excel (.xlsx / .csv).';
}

export async function infoNativaADoc(info: InfoNativa): Promise<DocAbierto> {
  if (info.error) throw new Error(info.error);
  const blob = await blobDesdeRutaNativa(info.ruta, info.mime);
  return aDoc(info, blob);
}

const TIPOS_ABRIR: Record<TipoDoc | 'todos', string[]> = {
  todos: [MIME.pdf, MIME.word, MIME.excel, MIME.csv, 'text/comma-separated-values'],
  pdf: [MIME.pdf],
  word: [MIME.word],
  excel: [MIME.excel, MIME.csv, 'text/comma-separated-values'],
};

export async function elegirArchivo(filtro: TipoDoc | 'todos' = 'todos'): Promise<DocAbierto> {
  if (esNativo) {
    try {
      const info = await Archivos.abrir({ tipos: TIPOS_ABRIR[filtro] });
      return await infoNativaADoc(info);
    } catch (e: any) {
      if (e?.code === 'CANCELADO' || e?.message === 'Cancelado') throw new Cancelado();
      throw e;
    }
  }
  const archivo = await elegirConInput(filtro === 'todos' ? '.pdf,.docx,.xlsx,.csv' : filtro === 'excel' ? '.xlsx,.csv' : `.${EXTENSION[filtro]}`);
  const tipo = tipoDeNombre(archivo.name, archivo.type);
  if (!tipo) throw new Error(mensajeNoSoportado(archivo.name));
  return { nombre: archivo.name, tipo: tipo === 'csv' ? 'excel' : tipo, datos: archivo };
}

/** Elige un archivo cualquiera para insertarlo (otro PDF, una imagen...). */
export function elegirConInput(accept: string): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    let elegido = false;
    input.onchange = () => {
      elegido = true;
      const f = input.files?.[0];
      input.remove();
      if (f) resolve(f);
      else reject(new Cancelado());
    };
    // Si el usuario cierra el selector sin elegir nada.
    window.addEventListener(
      'focus',
      () =>
        setTimeout(() => {
          if (!elegido) {
            input.remove();
            reject(new Cancelado());
          }
        }, 1500),
      { once: true },
    );
    input.click();
  });
}

export async function reabrir(r: Reciente): Promise<DocAbierto> {
  if (!esNativo) throw new Error('Solo disponible en el teléfono');
  const info = await Archivos.leer({ uri: r.uri });
  return infoNativaADoc(info);
}

// ---------- Escritura ----------

export function blobABase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => {
      const s = lector.result as string;
      resolve(s.slice(s.indexOf(',') + 1));
    };
    lector.onerror = () => reject(lector.error);
    lector.readAsDataURL(blob);
  });
}

const TROZO = 768 * 1024; // múltiplo de 3: cada trozo es base64 completo

/**
 * Escribe un archivo por trozos. Pasarlo entero obligaría a tener en memoria
 * varias veces su tamaño (el puente con Android solo acepta texto base64),
 * y con archivos grandes la app se quedaría sin memoria.
 */
export async function escribirArchivo(path: string, directory: Directory, blob: Blob) {
  await Filesystem.writeFile({ path, directory, data: await blobABase64(blob.slice(0, TROZO)), recursive: true });
  for (let i = TROZO; i < blob.size; i += TROZO) {
    await Filesystem.appendFile({ path, directory, data: await blobABase64(blob.slice(i, i + TROZO)) });
  }
}

async function aCache(nombre: string, blob: Blob): Promise<string> {
  const ruta = `salida/${Date.now()}_${nombre.replace(/[\\/:*?"<>|]/g, '_')}`;
  await escribirArchivo(ruta, Directory.Cache, blob);
  const { uri } = await Filesystem.getUri({ path: ruta, directory: Directory.Cache });
  return uri;
}

function descargar(nombre: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export interface ResultadoGuardar {
  uri?: string;
  nombre: string;
  escribible?: boolean;
  /** true si se sobrescribió el archivo original */
  enSitio: boolean;
}

/** Guarda sobre el original si se puede; si no, pide dónde guardarlo. */
export async function guardar(doc: DocAbierto, blob: Blob): Promise<ResultadoGuardar> {
  if (esNativo && doc.uri && doc.escribible) {
    const ruta = await aCache(doc.nombre, blob);
    try {
      await Archivos.escribir({ uri: doc.uri, ruta });
      return { uri: doc.uri, nombre: doc.nombre, escribible: true, enSitio: true };
    } catch {
      // Sin permiso de escritura: caemos a "Guardar como".
    }
  }
  return guardarComo(conExtension(doc.nombre, EXTENSION[doc.tipo]), MIME[doc.tipo], blob);
}

export async function guardarComo(nombre: string, mime: string, blob: Blob): Promise<ResultadoGuardar> {
  if (!esNativo) {
    descargar(nombre, blob);
    return { nombre, enSitio: false };
  }
  const ruta = await aCache(nombre, blob);
  try {
    const r = await Archivos.guardarComo({ nombre, mime, ruta });
    return { uri: r.uri, nombre: r.nombre || nombre, escribible: r.escribible, enSitio: false };
  } catch (e: any) {
    if (e?.code === 'CANCELADO' || e?.message === 'Cancelado') throw new Cancelado();
    throw e;
  }
}

function mimeDeNombre(nombre: string, mime?: string) {
  if (mime) return mime;
  const ext = nombre.toLowerCase().split('.').pop() ?? '';
  return ({ pdf: MIME.pdf, docx: MIME.word, xlsx: MIME.excel, csv: MIME.csv } as Record<string, string>)[ext] ?? 'application/octet-stream';
}

/** Abre el menú "Compartir" de Android (WhatsApp, Gmail, Bluetooth, Drive...). */
export async function compartir(nombre: string, blob: Blob, mime?: string) {
  if (!esNativo) {
    const archivo = new File([blob], nombre, { type: mimeDeNombre(nombre, mime) });
    if (navigator.canShare?.({ files: [archivo] })) {
      try {
        await navigator.share({ files: [archivo], title: nombre });
      } catch {
        /* cancelado */
      }
    } else descargar(nombre, blob);
    return;
  }
  const ruta = await aCache(nombre, blob);
  await Archivos.compartir({ ruta, nombre, mime: mimeDeNombre(nombre, mime) });
}

/** Comparte un archivo de Recientes sin abrirlo. */
export async function compartirReciente(r: Reciente) {
  if (!esNativo) throw new Error('Solo disponible en el teléfono');
  const info = await Archivos.leer({ uri: r.uri });
  await Archivos.compartir({ ruta: info.ruta, nombre: info.nombre || r.nombre, mime: mimeDeNombre(info.nombre || r.nombre) });
}

/** Ruta absoluta (sin file://) en la cache para el PDF de una exportación. */
export async function rutaTemporal(nombre: string) {
  const { uri } = await Filesystem.getUri({ path: `salida/${Date.now()}_${nombre}`, directory: Directory.Cache });
  await Filesystem.mkdir({ path: 'salida', directory: Directory.Cache, recursive: true }).catch(() => {});
  return uri;
}

// ---------- Recientes ----------

export interface Reciente {
  uri: string;
  nombre: string;
  tipo: TipoDoc;
  fecha: number;
  /** se mantiene arriba de la lista y no se descarta por antigüedad */
  fijado?: boolean;
}

const CLAVE_RECIENTES = 'doclibre.recientes';

const MAX_RECIENTES = 40;

/** Los fijados primero; dentro de cada grupo, el más reciente arriba. */
export function ordenarRecientes(lista: Reciente[]): Reciente[] {
  return [...lista].sort((a, b) => Number(!!b.fijado) - Number(!!a.fijado) || b.fecha - a.fecha);
}

export function leerRecientes(): Reciente[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_RECIENTES) ?? '[]');
    return Array.isArray(v) ? ordenarRecientes(v.filter((r) => r && r.uri && r.nombre)) : [];
  } catch {
    return [];
  }
}

function escribirRecientes(lista: Reciente[]) {
  const orden = ordenarRecientes(lista);
  const fijados = orden.filter((r) => r.fijado);
  const resto = orden.filter((r) => !r.fijado).slice(0, MAX_RECIENTES);
  localStorage.setItem(CLAVE_RECIENTES, JSON.stringify([...fijados, ...resto]));
}

export function anotarReciente(doc: { uri?: string; nombre: string; tipo: TipoDoc }) {
  if (!doc.uri) return;
  const lista = leerRecientes();
  const previo = lista.find((r) => r.uri === doc.uri);
  escribirRecientes([{ uri: doc.uri, nombre: doc.nombre, tipo: doc.tipo, fecha: Date.now(), fijado: previo?.fijado }, ...lista.filter((r) => r.uri !== doc.uri)]);
}

export function fijarReciente(uri: string, fijado: boolean) {
  escribirRecientes(leerRecientes().map((r) => (r.uri === uri ? { ...r, fijado } : r)));
}

export function quitarReciente(uri: string) {
  escribirRecientes(leerRecientes().filter((r) => r.uri !== uri));
}
