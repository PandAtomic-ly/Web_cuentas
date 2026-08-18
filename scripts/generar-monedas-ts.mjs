// Genera src/lib/monedas.generado.ts desde handoff-v2/datos/monedas.json
//
//     npm run monedas
//
// El catálogo va EMPAQUETADO en el bundle, no se consulta a la base. Tres
// motivos: formatear dinero tiene que funcionar sin conexión (la cola optimista
// pinta importes con mala señal), tiene que funcionar antes de que exista
// sesión, y 26 monedas ocupan menos de 2 KB — menos que la petición que haría
// falta para traerlas.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const cat = JSON.parse(readFileSync(join(raiz, 'handoff-v2/datos/monedas.json'), 'utf8'));

const filas = cat.monedas.map((m) => {
  const sep = m.separadores === 'punto' ? "'punto'" : "'coma'";
  return `  ${m.codigo}: { codigo: '${m.codigo}', simbolo: '${m.simbolo.replace(/'/g, "\\'")}', decimales: ${m.decimales}, separadores: ${sep}, nombre: '${m.nombre.es.replace(/'/g, "\\'")}' },`;
});

const ts = `// GENERADO por scripts/generar-monedas-ts.mjs desde handoff-v2/datos/monedas.json
// No editar a mano: cambia el JSON y corre \`npm run monedas\`.

export type Separadores = 'punto' | 'coma';

export interface Moneda {
  codigo: string;
  /** Va SIEMPRE delante del número. Ningún país de la región lo pone detrás. */
  simbolo: string;
  /** ISO 4217 real, no «dos y ya». El yen y el peso chileno no tienen fracción. */
  decimales: number;
  /** punto = 1,234.56 · coma = 1.234,56 */
  separadores: Separadores;
  nombre: string;
}

/** Van arriba en el selector. */
export const FIJADAS = [${cat.fijadas.map((c) => `'${c}'`).join(', ')}] as const;

export const MONEDAS: Record<string, Moneda> = {
${filas.join('\n')}
};
`;

writeFileSync(join(raiz, 'src/lib/monedas.generado.ts'), ts, 'utf8');
console.log(`monedas.generado.ts · ${cat.monedas.length} monedas`);

// --- países --------------------------------------------------------------
// El mapa país → moneda existe para UNA cosa: proponer la moneda inicial a
// quien empieza. Nunca para convertir ni para decidir nada después del alta.
const paises = JSON.parse(readFileSync(join(raiz, 'handoff-v2/datos/pais-moneda.json'), 'utf8'));

const tsPaises = `// GENERADO por scripts/generar-monedas-ts.mjs desde handoff-v2/datos/pais-moneda.json
// No editar a mano: cambia el JSON y corre \`npm run monedas\`.

/**
 * País (ISO 3166) → moneda sugerida al empezar.
 *
 * Se propone con el PAÍS, no con el idioma: \`es-MX\` y \`es-PE\` comparten idioma
 * y no comparten moneda. Si el país no está, se devuelve null y se pregunta —
 * nunca se inventa una moneda.
 */
export const PAIS_MONEDA: Record<string, string> = ${JSON.stringify(paises.mapa, null, 2)};
`;

writeFileSync(join(raiz, 'src/lib/paises.generado.ts'), tsPaises, 'utf8');
console.log(`paises.generado.ts · ${Object.keys(paises.mapa).length} países`);
