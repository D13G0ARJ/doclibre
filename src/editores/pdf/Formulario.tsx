import { useState } from 'react';
import type { leerFormulario } from '../../lib/pdfModelo';

type Campos = Awaited<ReturnType<typeof leerFormulario>>;

export function DialogoFormulario({ campos, onAplicar, onCancelar }: { campos: Campos; onAplicar: (v: Record<string, string | boolean>) => void; onCancelar: () => void }) {
  const [valores, setValores] = useState<Record<string, string | boolean>>(() => Object.fromEntries(campos.map((c) => [c.nombre, c.valor])));
  const poner = (n: string, v: string | boolean) => setValores((x) => ({ ...x, [n]: v }));
  const etiqueta = (n: string) => n.replace(/[._]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();

  return (
    <div className="velo" onClick={onCancelar}>
      <div className="dialogo dialogo-formulario" onClick={(e) => e.stopPropagation()}>
        <h2>Rellenar formulario</h2>
        <p>{campos.length} campos en este PDF.</p>
        <div className="formulario-campos">
          {campos.map((c) => (
            <label key={c.nombre} className={`form-campo form-${c.tipo}`}>
              {c.tipo === 'casilla' ? (
                <>
                  <input type="checkbox" checked={!!valores[c.nombre]} onChange={(e) => poner(c.nombre, e.target.checked)} />
                  <span>{etiqueta(c.nombre)}</span>
                </>
              ) : (
                <>
                  <span>{etiqueta(c.nombre)}</span>
                  {c.tipo === 'texto' &&
                    (c.multilinea ? (
                      <textarea rows={3} value={String(valores[c.nombre] ?? '')} onChange={(e) => poner(c.nombre, e.target.value)} />
                    ) : (
                      <input value={String(valores[c.nombre] ?? '')} onChange={(e) => poner(c.nombre, e.target.value)} />
                    ))}
                  {(c.tipo === 'lista' || c.tipo === 'radio') && (
                    <select value={String(valores[c.nombre] ?? '')} onChange={(e) => poner(c.nombre, e.target.value)}>
                      <option value="">—</option>
                      {c.opciones?.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              )}
            </label>
          ))}
        </div>
        <div className="dialogo-botones">
          <button className="btn btn-normal" onClick={onCancelar}>
            Cancelar
          </button>
          <button className="btn btn-principal" onClick={() => onAplicar(valores)}>
            Aplicar
          </button>
        </div>
      </div>
    </div>
  );
}
