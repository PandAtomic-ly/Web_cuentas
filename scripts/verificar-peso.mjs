// Mide la PRIMERA CARGA de cada ruta, comprimida.
//
//     npm run build && npm run peso
//
// Se mide sobre el HTML que Next genera —los `<script>` y `<link>` que la
// página pide de verdad— y no sobre un manifiesto interno: el formato del
// manifiesto cambia entre versiones y el HTML no.
//
// No es una métrica decorativa. La difusión será por WhatsApp, en teléfonos de
// gama media con datos móviles: una web que tarda cinco segundos en abrir no se
// comparte, se cierra. Por eso se mide desde el primer commit y no al final,
// cuando ya no se puede recortar sin rehacer.

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, relative } from 'node:path';

const PRESUPUESTO_KB = 200;
const RAIZ = '.next/server/app';

if (!existsSync(RAIZ)) {
  console.error('\n  Falta la compilación. Corre `npm run build` primero.\n');
  process.exit(1);
}

/** Todos los .html generados, que son una ruta cada uno. */
const htmls = (dir, out = []) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) htmls(p, out);
    else if (f.name.endsWith('.html')) out.push(p);
  }
  return out;
};

const comprimido = (ruta) => {
  const p = join('.next', ruta.replace(/^\/_next\//, ''));
  return existsSync(p) ? gzipSync(readFileSync(p)).length : 0;
};

console.log(`\n  primera carga, comprimida · presupuesto ${PRESUPUESTO_KB} KB\n`);

let peor = 0;
const rutas = htmls(RAIZ)
  .filter((f) => !f.includes('_global-error'))
  .sort();

for (const fichero of rutas) {
  const html = readFileSync(fichero, 'utf8');
  const activos = new Set(
    [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]),
  );

  // El propio HTML también viaja por el cable.
  let bytes = gzipSync(Buffer.from(html)).length;
  for (const a of activos) bytes += comprimido(a);

  const kb = bytes / 1024;
  peor = Math.max(peor, kb);
  const nombre = '/' + relative(RAIZ, fichero).replace(/\.html$/, '').replace(/\\/g, '/');
  console.log(
    `  ${kb <= PRESUPUESTO_KB ? 'ok   ' : 'FALLA'} ${nombre.padEnd(22)} ${kb.toFixed(1).padStart(7)} KB` +
      `  (${activos.size} archivos + html)`,
  );
}

console.log(
  peor <= PRESUPUESTO_KB
    ? `\n  La ruta más pesada usa el ${((peor / PRESUPUESTO_KB) * 100).toFixed(0)} % del presupuesto.\n`
    : `\n  Por encima del presupuesto. Hay que recortar antes de seguir.\n`,
);
process.exit(peor <= PRESUPUESTO_KB ? 0 : 1);
