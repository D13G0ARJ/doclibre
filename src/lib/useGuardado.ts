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
import { borrarCopia, guardarCopia, nuevoIdCopia } from './recuperacion';
import { mensajeDeError } from './errores';

/**
 * Lógica común de los tres editores: nombre, cambios sin guardar,
 * Guardar / Guardar como / Compartir y la pregunta al salir.
 */
const PAUSA = 4000;
const ESPERA_MAXIMA = 45000;

export function useGuardado(
  inicial: DocAbierto,
  obtenerBlob: () => Promise<Blob>,
  /** versión silenciosa para el autoguardado (sin diálogos ni cambios en pantalla) */
  obtenerCopia?: () => Promise<Blob>,
  opciones?: {
    /**
     * Se consulta antes de sobrescribir el archivo original. 'copia' guarda en
     * otro archivo y 'cancelar' no guarda.
     */
    antesDeSobrescribir?: () => Promise<'seguir' | 'copia' | 'cancelar'>;
  },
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
  const opcRef = useRef(opciones);
  opcRef.current = opciones;
  const idCopia = useRef(inicial.idCopia ?? nuevoIdCopia());

  // ---------- Autoguardado de seguridad ----------
  const cambios = useRef(inicial.sinGuardar ? 1 : 0);
  const copiado = useRef(0);
  const copiando = useRef(false);

  /** primer cambio que todavía no está en la copia */
  const pendienteDesde = useRef(inicial.sinGuardar ? Date.now() : 0);
  const ultimoToque = useRef(0);

  const marcarSucio = useCallback(() => {
    cambios.current++;
    if (!pendienteDesde.current) pendienteDesde.current = Date.now();
    setSucio(true);
  }, []);

  const hacerCopia = useCallback(async () => {
    if (copiando.current || !sucioRef.current || cambios.current === copiado.current) return;
    copiando.current = true;
    const version = cambios.current;
    try {
      const blob = await (copiaRef.current ?? blobRef.current)();
      if (!sucioRef.current) return;
      await guardarCopia(idCopia.current, docRef.current, blob);
      copiado.current = version;
      pendienteDesde.current = cambios.current === version ? 0 : Date.now();
      // Si mientras tanto se guardó, la copia ya no hace falta.
      if (!sucioRef.current) await borrarCopia(idCopia.current);
    } catch (e) {
      console.warn('Autoguardado', e);
    } finally {
      copiando.current = false;
    }
  }, []);

  useEffect(() => {
    // Generar la copia puede costar en documentos grandes, así que se hace en
    // una pausa (unos segundos sin tocar la pantalla) y no en mitad de un trazo.
    // Si no hay pausa, se hace igualmente al cabo de un rato.
    const tocar = () => (ultimoToque.current = Date.now());
    const eventos = ['pointerdown', 'pointermove', 'keydown', 'touchmove', 'wheel'] as const;
    eventos.forEach((ev) => window.addEventListener(ev, tocar, { capture: true, passive: true }));
    const t = window.setInterval(() => {
      if (!pendienteDesde.current) return;
      const ahora = Date.now();
      if (ahora - ultimoToque.current >= PAUSA || ahora - pendienteDesde.current >= ESPERA_MAXIMA) hacerCopia();
    }, 1000);
    // Al salir de la app (inicio, otra app, pantalla apagada) se copia enseguida.
    const alOcultar = () => document.visibilityState === 'hidden' && hacerCopia();
    document.addEventListener('visibilitychange', alOcultar);
    return () => {
      window.clearInterval(t);
      eventos.forEach((ev) => window.removeEventListener(ev, tocar, { capture: true }));
      document.removeEventListener('visibilitychange', alOcultar);
    };
  }, [hacerCopia]);

  const errorGuardar = useCallback(
    (e: unknown) => {
      if (e instanceof Cancelado) return;
      console.error(e);
      ui.aviso(`No se pudo guardar: ${mensajeDeError(e)}`, 'error');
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
    pendienteDesde.current = 0;
    borrarCopia(idCopia.current);
  };

  const guardarComo = useCallback(async (): Promise<boolean> => {
    const d = docRef.current;
    const ext = EXTENSION[d.tipo];
    const nombre = await ui.pedirTexto({ titulo: 'Guardar como', valor: quitarExtension(d.nombre), sufijo: `.${ext}`, aceptar: 'Elegir carpeta' });
    if (!nombre) return false;
    try {
      ui.ocupado('Preparando archivo…');
      const blob = await blobRef.current();
      ui.ocupado(null);
      const r = await guardarComoArchivo(`${nombre}.${ext}`, MIME[d.tipo], blob);
      aplicarResultado(r);
      ui.aviso(`Guardado como ${r.nombre}`, 'ok');
      return true;
    } catch (e) {
      ui.ocupado(null);
      errorGuardar(e);
      return false;
    }
  }, [ui, errorGuardar]);

  const guardar = useCallback(async (): Promise<boolean> => {
    const d = docRef.current;
    if (d.uri && d.escribible && opcRef.current?.antesDeSobrescribir) {
      const que = await opcRef.current.antesDeSobrescribir();
      if (que === 'cancelar') return false;
      if (que === 'copia') return guardarComo();
    }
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
  }, [ui, errorGuardar, guardarComo]);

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
  }, [ui, marcarSucio]);

  /** Devuelve true si se puede cerrar el editor. */
  const intentarCerrar = useCallback(async (): Promise<boolean> => {
    if (!sucioRef.current) {
      borrarCopia(idCopia.current);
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
      borrarCopia(idCopia.current);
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
