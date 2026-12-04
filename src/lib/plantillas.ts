import { MIME, type DocAbierto, type TipoDoc } from './archivos';

export interface Plantilla {
  id: string;
  nombre: string;
  descripcion: string;
  tipo: Exclude<TipoDoc, 'pdf'>;
  archivo: string;
}

export const PLANTILLAS: Plantilla[] = [
  { id: 'carta', nombre: 'Carta formal', descripcion: 'Con fecha, destinatario, asunto y firma', tipo: 'word', archivo: 'carta.docx' },
  { id: 'curriculum', nombre: 'Currículum', descripcion: 'Perfil, experiencia, estudios y habilidades', tipo: 'word', archivo: 'curriculum.docx' },
  { id: 'informe', nombre: 'Informe', descripcion: 'Portada, secciones numeradas y tabla', tipo: 'word', archivo: 'informe.docx' },
  { id: 'acta', nombre: 'Acta de reunión', descripcion: 'Asistentes, orden del día y acuerdos', tipo: 'word', archivo: 'acta.docx' },
  { id: 'presupuesto', nombre: 'Presupuesto mensual', descripcion: 'Ingresos, gastos y balance automático', tipo: 'excel', archivo: 'presupuesto.xlsx' },
  { id: 'cotizacion', nombre: 'Cotización', descripcion: 'Productos, subtotal, IVA y total', tipo: 'excel', archivo: 'cotizacion.xlsx' },
  { id: 'inventario', nombre: 'Inventario', descripcion: 'Stock, valor y aviso de reposición', tipo: 'excel', archivo: 'inventario.xlsx' },
  { id: 'asistencia', nombre: 'Asistencia', descripcion: 'Lista semanal con conteo de presentes', tipo: 'excel', archivo: 'asistencia.xlsx' },
];

export async function abrirPlantilla(p: Plantilla): Promise<DocAbierto> {
  const r = await fetch(`./plantillas/${p.archivo}`);
  if (!r.ok) throw new Error('No se encontró la plantilla');
  const datos = new Blob([await r.blob()], { type: MIME[p.tipo] });
  return { nombre: p.nombre, tipo: p.tipo, datos, editar: true };
}
