/**
 * Convierte un fallo técnico en una frase que se entienda. Si no se reconoce,
 * se devuelve el mensaje original (mejor eso que esconder la causa).
 */
const CONOCIDOS: [RegExp, string][] = [
  [/ENOSPC|no space left|not enough space|QuotaExceeded/i, 'no queda espacio libre en el teléfono'],
  [/out of memory|allocation failed|invalid array length|array buffer allocation|sin memoria/i, 'el archivo es demasiado grande para la memoria de este teléfono'],
  [/SecurityException|permission denial|EACCES|sin_permiso|ya no hay permiso/i, 'ya no hay permiso para ese archivo; vuelve a abrirlo desde "Abrir archivo"'],
  [/FileNotFound|ENOENT|no such file|not found/i, 'el archivo ya no está en ese lugar (se movió o se borró)'],
  [/failed to fetch|networkerror|load failed/i, 'no se pudo leer el archivo'],
  [/encrypted|password/i, 'el archivo está protegido con contraseña'],
  [/invalid pdf|no pdf header|bad xref|corrupt|end of central directory|not a zip|invalid zip/i, 'el archivo está dañado o no es del tipo que dice ser'],
];

export function mensajeDeError(e: unknown): string {
  const crudo = e instanceof Error ? e.message : typeof e === 'string' ? e : String((e as any)?.message ?? e ?? '');
  for (const [re, texto] of CONOCIDOS) if (re.test(crudo)) return texto;
  return crudo || 'error desconocido';
}

/** Igual, con mayúscula inicial y punto final, para mostrarlo solo. */
export function fraseDeError(e: unknown): string {
  const m = mensajeDeError(e);
  return m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.');
}
