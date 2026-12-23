import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info } from 'lucide-react';

type TipoAviso = 'ok' | 'error' | 'info';

interface Boton {
  id: string;
  texto: string;
  estilo?: 'principal' | 'peligro' | 'normal';
}

interface Dialogo {
  titulo: string;
  texto?: string;
  botones: Boton[];
  campo?: { valor: string; sufijo?: string; placeholder?: string; secreto?: boolean; numerico?: boolean };
  resolver: (r: { boton: string; valor?: string }) => void;
}

interface UI {
  aviso(texto: string, tipo?: TipoAviso): void;
  confirmar(o: { titulo: string; texto?: string; botones: Boton[] }): Promise<string>;
  pedirTexto(o: { titulo: string; valor: string; sufijo?: string; aceptar?: string; secreto?: boolean; numerico?: boolean }): Promise<string | null>;
  ocupado(texto: string | null): void;
}

const Ctx = createContext<UI>(null!);
export const useUI = () => useContext(Ctx);

export function ProveedorUI({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<{ texto: string; tipo: TipoAviso; id: number } | null>(null);
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const temporizador = useRef<number>(0);

  const mostrarAviso = useCallback((texto: string, tipo: TipoAviso = 'info') => {
    window.clearTimeout(temporizador.current);
    setAviso({ texto, tipo, id: Date.now() });
    temporizador.current = window.setTimeout(() => setAviso(null), tipo === 'error' ? 5200 : 2800);
  }, []);

  const confirmar = useCallback<UI['confirmar']>(
    (o) => new Promise((res) => setDialogo({ ...o, resolver: (r) => res(r.boton) })),
    [],
  );

  const pedirTexto = useCallback<UI['pedirTexto']>(
    (o) =>
      new Promise((res) =>
        setDialogo({
          titulo: o.titulo,
          campo: { valor: o.valor, sufijo: o.sufijo, secreto: o.secreto, numerico: o.numerico },
          botones: [
            { id: 'no', texto: 'Cancelar' },
            { id: 'si', texto: o.aceptar ?? 'Aceptar', estilo: 'principal' },
          ],
          resolver: (r) => res(r.boton === 'si' ? (o.secreto ? r.valor ?? '' : (r.valor ?? '').trim() || null) : null),
        }),
      ),
    [],
  );

  const api = useRef<UI>(null!);
  api.current = { aviso: mostrarAviso, confirmar, pedirTexto, ocupado: setOcupado };
  const estable = useRef<UI>({
    aviso: (...a) => api.current.aviso(...a),
    confirmar: (o) => api.current.confirmar(o),
    pedirTexto: (o) => api.current.pedirTexto(o),
    ocupado: (t) => api.current.ocupado(t),
  });

  return (
    <Ctx.Provider value={estable.current}>
      {children}
      {aviso && (
        <div className={`aviso aviso-${aviso.tipo}`} key={aviso.id} role="status" onClick={() => setAviso(null)}>
          {aviso.tipo === 'ok' ? <CheckCircle2 size={18} /> : aviso.tipo === 'error' ? <AlertTriangle size={18} /> : <Info size={18} />}
          <span>{aviso.texto}</span>
        </div>
      )}
      {dialogo && <VentanaDialogo d={dialogo} cerrar={() => setDialogo(null)} />}
      {ocupado && (
        <div className="ocupado" role="status" aria-live="polite">
          <div className="ocupado-caja">
            <div className="girador" />
            <span>{ocupado}</span>
          </div>
        </div>
      )}
    </Ctx.Provider>
  );
}

function VentanaDialogo({ d, cerrar }: { d: Dialogo; cerrar: () => void }) {
  const [valor, setValor] = useState(d.campo?.valor ?? '');
  const entrada = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (entrada.current) {
      entrada.current.focus();
      entrada.current.select();
    }
  }, []);
  const responder = (boton: string) => {
    cerrar();
    d.resolver({ boton, valor });
  };
  const cancelar = d.botones.find((b) => b.id === 'no' || b.id === 'cancelar')?.id ?? d.botones[0].id;
  return (
    <div className="velo" onClick={() => responder(cancelar)}>
      <div className="dialogo" role="dialog" aria-modal aria-labelledby="dialogo-titulo" onClick={(e) => e.stopPropagation()}>
        <h2 id="dialogo-titulo">{d.titulo}</h2>
        {d.texto && <p>{d.texto}</p>}
        {d.campo && (
          <div className="campo">
            <input
              ref={entrada}
              value={valor}
              type={d.campo.secreto ? 'password' : 'text'}
              inputMode={d.campo.numerico ? 'numeric' : undefined}
              aria-label={d.titulo}
              onChange={(e) => setValor(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && responder('si')}
            />
            {d.campo.sufijo && <span className="sufijo">{d.campo.sufijo}</span>}
          </div>
        )}
        <div className="dialogo-botones">
          {d.botones.map((b) => (
            <button key={b.id} className={`btn btn-${b.estilo ?? 'normal'}`} onClick={() => responder(b.id)}>
              {b.texto}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
