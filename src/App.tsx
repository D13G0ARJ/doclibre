import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { App as AppNativa } from '@capacitor/app';
import { Archivos, Cancelado, esNativo, infoNativaADoc, type DocAbierto } from './lib/archivos';
import { useUI } from './componentes/ui';
import Inicio from './pantallas/Inicio';
import { Protector } from './componentes/Protector';

const EditorWord = lazy(() => import('./editores/EditorWord'));
const EditorExcel = lazy(() => import('./editores/EditorExcel'));
const EditorPdf = lazy(() => import('./editores/EditorPdf'));
const Escaner = lazy(() => import('./pantallas/Escaner'));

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
    cierre.current = null;
    setEscaner(null);
    setDoc(nuevo);
    setClave((k) => k + 1);
  }, []);

  const cerrar = useCallback(() => {
    cierre.current = null;
    setDoc(null);
    setEscaner(null);
  }, []);

  const errorAbrir = useCallback(
    (e: unknown) => {
      if (e instanceof Cancelado) return;
      console.error(e);
      ui.aviso((e as Error)?.message ?? String(e), 'error');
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
