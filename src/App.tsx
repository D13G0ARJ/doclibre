import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { App as AppNativa } from '@capacitor/app';
import { Archivos, Cancelado, esNativo, infoNativaADoc, type DocAbierto } from './lib/archivos';
import { useUI } from './componentes/ui';
import Inicio from './pantallas/Inicio';
import { Protector } from './componentes/Protector';
import { fraseDeError } from './lib/errores';

const EditorWord = lazy(() => import('./editores/EditorWord'));
const EditorExcel = lazy(() => import('./editores/EditorExcel'));
const EditorPdf = lazy(() => import('./editores/EditorPdf'));
const Escaner = lazy(() => import('./pantallas/Escaner'));

/** A partir de este tamaño se avisa antes de abrir. */
const LIMITE_MB = { pdf: 80, word: 20, excel: 8 } as const;

export default function App() {
  const ui = useUI();
  const [doc, setDoc] = useState<DocAbierto | null>(null);
  const [clave, setClave] = useState(0);
  const [escaner, setEscaner] = useState<null | 'camara' | 'galeria'>(null);
  const escanerRef = useRef(escaner);
  escanerRef.current = escaner;
  const cierre = useRef<(() => Promise<boolean>) | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;

  const abrir = useCallback(async (nuevo: DocAbierto) => {
    if (docRef.current && cierre.current && !(await cierre.current())) return;
    // Los archivos muy grandes se cargan enteros en memoria: mejor avisar antes.
    const mb = (nuevo.datos?.size ?? 0) / 1048576;
    if (mb > LIMITE_MB[nuevo.tipo]) {
      const r = await ui.confirmar({
        titulo: 'Archivo grande',
        texto: `"${nuevo.nombre}" pesa ${mb.toFixed(mb < 10 ? 1 : 0)} MB. Puede tardar en abrirse y, si el teléfono tiene poca memoria, la app podría cerrarse.`,
        botones: [
          { id: 'cancelar', texto: 'Cancelar' },
          { id: 'abrir', texto: 'Abrir de todos modos', estilo: 'principal' },
        ],
      });
      if (r !== 'abrir') return;
    }
    cierre.current = null;
    setEscaner(null);
    setDoc(nuevo);
    setClave((k) => k + 1);
  }, [ui]);

  const cerrar = useCallback(() => {
    cierre.current = null;
    setDoc(null);
    setEscaner(null);
  }, []);

  const errorAbrir = useCallback(
    (e: unknown) => {
      if (e instanceof Cancelado) return;
      console.error(e);
      ui.aviso(fraseDeError(e), 'error');
    },
    [ui],
  );

  // Archivos que llegan con "Abrir con..." o "Compartir".
  useEffect(() => {
    if (!esNativo) return;
    const recibir = async (info: any) => {
      try {
        ui.ocupado('Abriendo…');
        const d = await infoNativaADoc(info);
        ui.ocupado(null);
        await abrir(d);
      } catch (e) {
        ui.ocupado(null);
        errorAbrir(e);
      }
    };
    Archivos.archivoInicial().then((r) => r.archivo && recibir(r.archivo));
    const h = Archivos.addListener('archivoRecibido', recibir);
    return () => {
      h.then((x) => x.remove());
    };
  }, [abrir, errorAbrir, ui]);

  // Botón atrás de Android.
  useEffect(() => {
    if (!esNativo) return;
    const h = AppNativa.addListener('backButton', async () => {
      if (document.querySelector('.velo')) return; // un diálogo abierto se cierra solo
      if (!docRef.current && !escanerRef.current) {
        AppNativa.minimizeApp();
        return;
      }
      if (!cierre.current || (await cierre.current())) cerrar();
    });
    return () => {
      h.then((x) => x.remove());
    };
  }, [cerrar]);

  const props = {
    doc: doc!,
    cerrar: async () => {
      if (!cierre.current || (await cierre.current())) cerrar();
    },
    registrarCierre: (fn: () => Promise<boolean>) => {
      cierre.current = fn;
    },
  };

  return (
    <div className="app">
      {!doc && !escaner && <Inicio abrir={abrir} errorAbrir={errorAbrir} escanear={setEscaner} />}
      {!doc && escaner && (
        <Suspense
          fallback={
            <div className="cargando-editor">
              <div className="girador" />
            </div>
          }
        >
          <Protector volver={cerrar}>
            <Escaner modo={escaner} cerrar={cerrar} abrir={abrir} registrarCierre={props.registrarCierre} />
          </Protector>
        </Suspense>
      )}
      {doc && (
        <Suspense
          fallback={
            <div className="cargando-editor">
              <div className="girador" />
            </div>
          }
        >
          <Protector key={clave} volver={cerrar}>
            {doc.tipo === 'word' && <EditorWord key={clave} {...props} />}
            {doc.tipo === 'excel' && <EditorExcel key={clave} {...props} />}
            {doc.tipo === 'pdf' && <EditorPdf key={clave} {...props} />}
          </Protector>
        </Suspense>
      )}
    </div>
  );
}
