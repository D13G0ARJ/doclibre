import type { TipoDoc } from '../lib/archivos';

const LETRA: Record<TipoDoc, string> = { word: 'W', excel: 'X', pdf: 'PDF' };

/** Insignia de tipo de archivo: hoja con esquina doblada y letra. */
export function IconoTipo({ tipo, tam = 40 }: { tipo: TipoDoc; tam?: number }) {
  const letra = LETRA[tipo];
  return (
    <svg className={`icono-tipo icono-${tipo}`} width={tam} height={tam} viewBox="0 0 40 40" aria-hidden>
      <path d="M9 3h15l9 9v23a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" className="hoja" />
      <path d="M24 3v7a2 2 0 0 0 2 2h7" className="doblez" />
      <rect x="3" y="18" width={letra.length > 1 ? 26 : 18} height="14" rx="2.5" className="sello" />
      <text x={letra.length > 1 ? 16 : 12} y="28.6" textAnchor="middle" className="letra" fontSize={letra.length > 1 ? 8.6 : 10.5}>
        {letra}
      </text>
    </svg>
  );
}
