import { useCallback, useEffect, useRef, useState } from 'react';
import { useUI } from '../componentes/ui';
import {
  anotarReciente,
  Cancelado,
  compartir as compartirArchivo,
  conExtension,
  EXTENSION,
  guardar as guardarArchivo,
  guardarComo as guardarComoArchivo,
  MIME,
  quitarExtension,
  type DocAbierto,
} from './archivos';
import { borrarCopia, guardarCopia } from './recuperacion';

/**
 * Lógica común de los tres editores: nombre, cambios sin guardar,
 * Guardar / Guardar como / Compartir y la pregunta al salir.
 */
export function useGuardado(
  inicial: DocAbierto,
  obtenerBlob: () => Promise<Blob>,
  /** versión silenciosa para el autoguardado (sin diálogos ni cambios en pantalla) */
  obtenerCopia?: () => Promise<Blob>,
) {
  const ui = useUI();
  const [doc, setDoc] = useState<DocAbierto>(() => ({
    ...inicial,
    nombre: conExtension(inicial.nombre, EXTENSION[inicial.tipo]),
  }));
  const [sucio, setSucio] = useState(!!inicial.sinGuardar);
  const docRef = useRef(doc);
  docRef.current = doc;
  const sucioRef = useRef(sucio);
  sucioRef.current = sucio;
  const blobRef = useRef(obtenerBlob);
  blobRef.current = obtenerBlob;
  const copiaRef = useRef(obtenerCopia);
  copiaRef.current = obtenerCopia;

  // ---------- Autoguardado de seguridad ----------
  const cambios = useRef(inicial.sinGuardar ? 1 : 0);
  const copiado = useRef(0);
  const copiando = useRef(false);

  const marcarSucio = useCallback(() => {
    cambios.current++;
    setSucio(true);
  }, []);

  const hacerCopia = useCallback(async () => {
    if (copiando.current || !sucioRef.current || cambios.current === copiado.current) return;
    copiando.current = true;
    const version = cambios.current;
    try {
      const blob = await (copiaRef.current ?? blobRef.current)();
      if (!sucioRef.current) return;
      await guardarCopia(docRef.current, blob);
      copiado.current = version;
      // Si mientras tanto se guardó, la copia ya no hace falta.
      if (!sucioRef.current) await borrarCopia();
    } catch (e) {
      console.warn('Autoguardado', e);
    } finally {
      copiando.current = false;
    }
  }, []);

  useEffect(() => {
    const t = window.setInterval(hacerCopia, 15000);
    // Al salir de la app (inicio, otra app, pantalla apagada) se copia enseguida.
    const alOcultar = () => document.visibilityState === 'hidden' && hacerCopia();
    document.addEventListener('visibilitychange', alOcultar);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', alOcultar);
    };
  }, [hacerCopia]);

  const errorGuardar = useCallback(
    (e: unknown) => {
      if (e instanceof Cancelado) return;
      console.error(e);
      ui.aviso(`No se pudo guardar: ${(e as Error)?.message ?? e}`, 'error');
    },
    [ui],
  );

  const aplicarResultado = (r: { uri?: string; nombre: string; escribible?: boolean }) => {
    const nuevo = { ...docRef.current, uri: r.uri ?? docRef.current.uri, nombre: r.nombre, escribible: r.escribible ?? docRef.current.escribible };
    setDoc(nuevo);
    docRef.current = nuevo;
    anotarReciente(nuevo);
    setSucio(false);
    sucioRef.current = false;
    borrarCopia();
  };

  const guardar = useCallback(async (): Promise<boolean> => {
    try {
      ui.ocupado('Guardando…');
      const blob = await blobRef.current();
      ui.ocupado(null);
      const r = await guardarArchivo(docRef.current, blob);
      aplicarResultado(r);
      ui.aviso(r.enSitio ? 'Guardado' : `Guardado como ${r.nombre}`, 'ok');
      return true;
    } catch (e) {
      ui.ocupado(null);
      errorGuardar(e);
      return false;
    }
  }, [ui, errorGuardar]);

  const guardarComo = useCallback(async () => {
    const d = docRef.current;
    const ext = EXTENSION[d.tipo];
    const nombre = await ui.pedirTexto({ titulo: 'Guardar como', valor: quitarExtension(d.nombre), sufijo: `.${ext}`, aceptar: 'Elegir carpeta' });
    if (!nombre) return;
    try {
      ui.ocupado('Preparando archivo…');
      const blob = await blobRef.current();
      ui.ocupado(null);
      const r = await guardarComoArchivo(`${nombre}.${ext}`, MIME[d.tipo], blob);
      aplicarResultado(r);
      ui.aviso(`Guardado como ${r.nombre}`, 'ok');
    } catch (e) {
      ui.ocupado(null);
      errorGuardar(e);
    }
  }, [ui, errorGuardar]);

  const compartir = useCallback(async () => {
    try {
      ui.ocupado('Preparando archivo…');
      const blob = await blobRef.current();
      ui.ocupado(null);
      const d = docRef.current;
      await compartirArchivo(conExtension(d.nombre, EXTENSION[d.tipo]), blob, MIME[d.tipo]);
    } catch (e) {
      ui.ocupado(null);
      errorGuardar(e);
    }
  }, [ui, errorGuardar]);

  /** Exporta otro formato (PDF, CSV...) con "Guardar como" o compartiéndolo. */
  const exportar = useCallback(
    async (blob: Blob, ext: string, mime: string, opc?: { nombre?: string; titulo?: string; texto?: string }) => {
      const nombre = opc?.nombre ?? conExtension(docRef.current.nombre, ext);
      const que = await ui.confirmar({
        titulo: opc?.titulo ?? `Exportar a ${ext.toUpperCase()}`,
        texto: opc?.texto ? `${opc.texto}\n${nombre}` : nombre,
        botones: [
          { id: 'cancelar', texto: 'Cancelar' },
          { id: 'compartir', texto: 'Compartir' },
          { id: 'guardar', texto: 'Guardar', estilo: 'principal' },
        ],
      });
      try {
        if (que === 'guardar') {
          const r = await guardarComoArchivo(nombre, mime, blob);
          ui.aviso(`Exportado: ${r.nombre}`, 'ok');
        } else if (que === 'compartir') {
          await compartirArchivo(nombre, blob, mime);
        }
      } catch (e) {
        errorGuardar(e);
      }
    },
    [ui, errorGuardar],
  );

  const renombrar = useCallback(async () => {
    const d = docRef.current;
    const ext = EXTENSION[d.tipo];
    const nombre = await ui.pedirTexto({ titulo: 'Nombre del archivo', valor: quitarExtension(d.nombre), sufijo: `.${ext}` });
    if (!nombre || nombre === quitarExtension(d.nombre)) return;
    // Un nombre nuevo significa un archivo nuevo: el próximo "Guardar" pregunta dónde.
    const nuevo = { ...d, nombre: `${nombre}.${ext}`, uri: undefined, escribible: false };
    setDoc(nuevo);
    docRef.current = nuevo;
    marcarSucio();
  }, [ui]);

  /** Devuelve true si se puede cerrar el editor. */
  const intentarCerrar = useCallback(async (): Promise<boolean> => {
    if (!sucioRef.current) {
      borrarCopia();
      return true;
    }
    const r = await ui.confirmar({
      titulo: '¿Guardar los cambios?',
      texto: `"${docRef.current.nombre}" tiene cambios sin guardar.`,
      botones: [
        { id: 'cancelar', texto: 'Cancelar' },
        { id: 'descartar', texto: 'No guardar', estilo: 'peligro' },
        { id: 'guardar', texto: 'Guardar', estilo: 'principal' },
      ],
    });
    if (r === 'descartar') {
      sucioRef.current = false;
      borrarCopia();
      return true;
    }
    if (r === 'guardar') return guardar();
    return false;
  }, [ui, guardar]);

  return { doc, sucio, marcarSucio, guardar, guardarComo, compartir, exportar, renombrar, intentarCerrar };
}

export interface PropsEditor {
  doc: DocAbierto;
  cerrar: () => void;
  /** El editor registra aquí su función "¿puedo cerrar?" (botón atrás, otro archivo entrante). */
  registrarCierre: (fn: () => Promise<boolean>) => void;
}
