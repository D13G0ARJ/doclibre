import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, MoreVertical } from 'lucide-react';
import type { TipoDoc } from '../lib/archivos';
import { IconoTipo } from './IconoTipo';

export interface Accion {
  id: string;
  etiqueta: string;
  icono: ReactNode;
  accion: () => void;
  /** se muestra como botón en la barra; si no, va al menú ⋮ */
  enBarra?: boolean;
  principal?: boolean;
  desactivada?: boolean;
  separadorAntes?: boolean;
}

export function BarraEditor(props: {
  tipo: TipoDoc;
  titulo: string;
  sucio: boolean;
  onAtras: () => void;
  onTitulo?: () => void;
  acciones: Accion[];
  extra?: ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const cerrar = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', cerrar);
    return () => document.removeEventListener('pointerdown', cerrar);
  }, [menu]);

  const enBarra = props.acciones.filter((a) => a.enBarra);
  const enMenu = props.acciones.filter((a) => !a.enBarra);

  return (
    <header className={`barra barra-${props.tipo}`}>
      <button className="icono-btn" onClick={props.onAtras} aria-label="Volver">
        <ArrowLeft size={22} />
      </button>
      <button className="barra-titulo" onClick={props.onTitulo} disabled={!props.onTitulo} aria-label={`${props.titulo}${props.sucio ? ', con cambios sin guardar' : ''}. Cambiar el nombre`}>
        <IconoTipo tipo={props.tipo} tam={22} />
        <span className="barra-nombre">{props.titulo}</span>
        {props.sucio && <span className="punto-sucio" title="Cambios sin guardar" />}
      </button>
      {props.extra}
      {enBarra.map((a) => (
        <button
          key={a.id}
          className={a.principal ? 'btn btn-principal btn-chico' : 'icono-btn'}
          onClick={a.accion}
          disabled={a.desactivada}
          aria-label={a.etiqueta}
          title={a.etiqueta}
        >
          {a.icono}
          {a.principal && <span>{a.etiqueta}</span>}
        </button>
      ))}
      {enMenu.length > 0 && (
        <div className="menu-caja" ref={caja}>
          <button className="icono-btn" onClick={() => setMenu((m) => !m)} aria-label="Más opciones" aria-haspopup="menu" aria-expanded={menu}>
            <MoreVertical size={22} />
          </button>
          {menu && (
            <div className="menu" role="menu">
              {enMenu.map((a) => (
                <div key={a.id}>
                  {a.separadorAntes && <div className="menu-separador" />}
                  <button
                    className="menu-item"
                    role="menuitem"
                    disabled={a.desactivada}
                    onClick={() => {
                      setMenu(false);
                      a.accion();
                    }}
                  >
                    {a.icono}
                    <span>{a.etiqueta}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
