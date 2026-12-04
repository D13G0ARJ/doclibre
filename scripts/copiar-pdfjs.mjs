// Copia los recursos de pdf.js (tablas de caracteres, fuentes estándar, decodificadores)
// a public/pdfjs para que la app funcione sin internet.
import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const origen = join(raiz, 'node_modules', 'pdfjs-dist');
const destino = join(raiz, 'public', 'pdfjs');
mkdirSync(destino, { recursive: true });
for (const carpeta of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(join(origen, carpeta), join(destino, carpeta), { recursive: true });
}
console.log('Recursos de pdf.js copiados a public/pdfjs');
