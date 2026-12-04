import { useMemo, useState } from 'react';
import { FolderOpen, FilePlus2, Sheet, X, FileText, Share2, ScanLine, Images, Moon, Sun, SunMoon, History } from 'lucide-react';
import { useUI } from '../componentes/ui';
import { IconoTipo } from '../componentes/IconoTipo';
import {
  anotarReciente,
  compartirReciente,
  elegirArchivo,
  esNativo,
  leerRecientes,
  quitarReciente,
  reabrir,
  type DocAbierto,
  type Reciente,
  type TipoDoc,
} from '../lib/archivos';
import { abrirCopia, borrarCopia, leerCopia } from '../lib/recuperacion';
import { abrirPlantilla, PLANTILLAS, type Plantilla } from '../lib/plantillas';
import { guardarTema, leerTema, type Tema } from '../lib/tema';

const FILTROS: { id: TipoDoc | 'todos'; texto: string }[] = [
  { id: 'todos', texto: 'Todos' },
  { id: 'pdf', texto: 'PDF' },
  { id: 'word', texto: 'Word' },
  { id: 'excel', texto: 'Excel' },
];

function cuando(fecha: number) {
  const d = new Date(fecha);
  const hoy = new Date();
  const ayer = new Date();
  ayer.setDate(hoy.getDate() - 1);
  const hora = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === hoy.toDateString()) return `Hoy, ${hora}`;
  if (d.toDateString() === ayer.toDateString()) return `Ayer, ${hora}`;
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short', year: d.getFullYear() === hoy.getFullYear() ? undefined : 'numeric' });
}

const ICONO_TEMA: Record<Tema, typeof Sun> = { auto: SunMoon, claro: Sun, oscuro: Moon };

export default function Inicio({
  abrir,
  errorAbrir,
  escanear,
}: {
  abrir: (d: DocAbierto) => void;
  errorAbrir: (e: unknown) => void;
  escanear: (modo: 'camara' | 'galeria') => void;
}) {
  const ui = useUI();
  const [tema, setTema] = useState<Tema>(leerTema);
  const [copia, setCopia] = useState(leerCopia);

  const elegirTema = async () => {
    const r = (await ui.confirmar({
      titulo: 'Apariencia',
      texto: 'Automático sigue el modo claro u oscuro del teléfono.',
      botones: [
        { id: 'auto', texto: 'Automático', estilo: tema === 'auto' ? 'principal' : 'normal' },
        { id: 'claro', texto: 'Claro', estilo: tema === 'claro' ? 'principal' : 'normal' },
        { id: 'oscuro', texto: 'Oscuro', estilo: tema === 'oscuro' ? 'principal' : 'normal' },
      ],
    })) as Tema;
    if (r !== 'auto' && r !== 'claro' && r !== 'oscuro') return;
    guardarTema(r);
    setTema(r);
  };

  const recuperar = async () => {
    if (!copia) return;
    try {
      ui.ocupado('Recuperando…');
      const d = await abrirCopia(copia);
      ui.ocupado(null);
      abrir(d);
    } catch (e) {
      ui.ocupado(null);
      ui.aviso('No se pudo recuperar la copia.', 'error');
      console.error(e);
      await borrarCopia();
      setCopia(null);
    }
  };

  const descartarCopia = async () => {
    const r = await ui.confirmar({
      titulo: '¿Descartar los cambios?',
      texto: `Se perderán los cambios sin guardar de "${copia?.nombre}".`,
      botones: [
        { id: 'no', texto: 'Cancelar' },
        { id: 'si', texto: 'Descartar', estilo: 'peligro' },
      ],
    });
    if (r !== 'si') return;
    await borrarCopia();
    setCopia(null);
  };

  const usarPlantilla = async (p: Plantilla) => {
    try {
      ui.ocupado('Abriendo plantilla…');
      const d = await abrirPlantilla(p);
      ui.ocupado(null);
      abrir(d);
    } catch (e) {
      ui.ocupado(null);
      errorAbrir(e);
    }
  };

  const IconoTema = ICONO_TEMA[tema];
  const [filtro, setFiltro] = useState<TipoDoc | 'todos'>('todos');
  const [recientes, setRecientes] = useState<Reciente[]>(leerRecientes);
  const visibles = useMemo(() => recientes.filter((r) => filtro === 'todos' || r.tipo === filtro), [recientes, filtro]);

  const abrirSelector = async () => {
    try {
      const d = await elegirArchivo(filtro);
      anotarReciente(d);
      abrir(d);
    } catch (e) {
      errorAbrir(e);
    }
  };

  const abrirReciente = async (r: Reciente) => {
    try {
      ui.ocupado('Abriendo…');
      const d = await reabrir(r);
      ui.ocupado(null);
      anotarReciente(d);
      abrir(d);
    } catch (e: any) {
      ui.ocupado(null);
      const sinAcceso = e?.code === 'SIN_PERMISO' || /permission|permiso|not found|No such file|FileNotFound/i.test(e?.message ?? '');
      if (sinAcceso) {
        quitarReciente(r.uri);
        setRecientes(leerRecientes());
        ui.aviso('Ese archivo ya no está disponible (se movió o se borró).', 'error');
      } else errorAbrir(e);
    }
  };

  const compartirDeRecientes = async (r: Reciente) => {
    try {
      ui.ocupado('Preparando…');
      await compartirReciente(r);
    } catch (e: any) {
      const sinAcceso = e?.code === 'SIN_PERMISO' || /permission|permiso|not found|No such file|FileNotFound/i.test(e?.message ?? '');
      if (sinAcceso) {
        quitarReciente(r.uri);
        setRecientes(leerRecientes());
        ui.aviso('Ese archivo ya no está disponible (se movió o se borró).', 'error');
      } else ui.aviso(`No se pudo compartir: ${e?.message ?? e}`, 'error');
    } finally {
      ui.ocupado(null);
    }
  };

  const nuevo = (tipo: TipoDoc) =>
    abrir({ nombre: tipo === 'word' ? 'Documento nuevo' : 'Hoja nueva', tipo, datos: null });

  return (
    <main className="inicio">
      <header className="inicio-cabecera">
        <div className="marca">
          <span className="marca-logo" aria-hidden>
            <FileText size={18} strokeWidth={2.4} />
          </span>
          <span className="marca-nombre">DocLibre</span>
          <button className="icono-btn marca-tema" onClick={elegirTema} aria-label="Apariencia: claro u oscuro">
            <IconoTema size={20} />
          </button>
        </div>
        <p className="marca-lema">PDF, Word y Excel. Sin anuncios, sin cuentas, sin pagar.</p>
      </header>

      {copia && (
        <section className="recuperar" role="alert">
          <History size={22} className="recuperar-icono" />
          <div className="recuperar-texto">
            <strong>Cambios sin guardar</strong>
            <span>
              «{copia.nombre}» · {cuando(copia.fecha)}
            </span>
          </div>
          <div className="recuperar-botones">
            <button className="btn btn-normal btn-chico" onClick={descartarCopia}>
              Descartar
            </button>
            <button className="btn btn-principal btn-chico" onClick={recuperar}>
              Recuperar
            </button>
          </div>
        </section>
      )}

      <section className="acciones-inicio">
        <button className="tarjeta-abrir" onClick={abrirSelector}>
          <span className="tarjeta-abrir-icono">
            <FolderOpen size={24} />
          </span>
          <span className="tarjeta-abrir-texto">
            <strong>Abrir archivo</strong>
            <small>PDF, .docx, .xlsx o .csv del teléfono</small>
          </span>
        </button>
        <div className="crear">
          <button className="tarjeta-crear crear-word" onClick={() => nuevo('word')}>
            <FilePlus2 size={20} />
            <span>Documento</span>
          </button>
          <button className="tarjeta-crear crear-excel" onClick={() => nuevo('excel')}>
            <Sheet size={20} />
            <span>Hoja de cálculo</span>
          </button>
          <button className="tarjeta-crear crear-pdf" onClick={() => escanear('camara')}>
            <ScanLine size={20} />
            <span>Escanear</span>
          </button>
          <button className="tarjeta-crear crear-pdf" onClick={() => escanear('galeria')}>
            <Images size={20} />
            <span>Fotos a PDF</span>
          </button>
        </div>
      </section>

      <section className="plantillas">
        <h2>Plantillas</h2>
        <ul className="plantillas-lista">
          {PLANTILLAS.map((p) => (
            <li key={p.id}>
              <button className={`plantilla plantilla-${p.tipo}`} onClick={() => usarPlantilla(p)}>
                <IconoTipo tipo={p.tipo} tam={30} />
                <strong>{p.nombre}</strong>
                <small>{p.descripcion}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="recientes">
        <div className="recientes-cabecera">
          <h2>Recientes</h2>
          <div className="chips" role="tablist">
            {FILTROS.map((f) => (
              <button key={f.id} role="tab" aria-selected={filtro === f.id} className={`chip ${filtro === f.id ? 'activo' : ''}`} onClick={() => setFiltro(f.id)}>
                {f.texto}
              </button>
            ))}
          </div>
        </div>

        {visibles.length === 0 ? (
          <div className="vacio">
            <p>{recientes.length === 0 ? 'Los archivos que abras o guardes aparecerán aquí.' : 'No hay archivos recientes de este tipo.'}</p>
            {!esNativo && <p className="vacio-nota">En el navegador los recientes no se pueden reabrir; en el teléfono sí.</p>}
          </div>
        ) : (
          <ul className="lista-recientes">
            {visibles.map((r) => (
              <li key={r.uri}>
                <button className="reciente" onClick={() => abrirReciente(r)} disabled={!esNativo}>
                  <IconoTipo tipo={r.tipo} tam={36} />
                  <span className="reciente-texto">
                    <span className="reciente-nombre">{r.nombre}</span>
                    <span className="reciente-fecha">{cuando(r.fecha)}</span>
                  </span>
                </button>
                {esNativo && (
                  <button className="icono-btn reciente-compartir" aria-label={`Compartir ${r.nombre}`} onClick={() => compartirDeRecientes(r)}>
                    <Share2 size={18} />
                  </button>
                )}
                <button
                  className="icono-btn reciente-quitar"
                  aria-label={`Quitar ${r.nombre} de recientes`}
                  onClick={() => {
                    quitarReciente(r.uri);
                    setRecientes(leerRecientes());
                  }}
                >
                  <X size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
