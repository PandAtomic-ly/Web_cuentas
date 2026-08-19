// Genera supabase/migrations/20260818010100_catalogos.sql desde handoff-v2/datos/*.json
//
// El JSON es la fuente de verdad; este SQL es derivado. Si hay que cambiar una
// moneda o una categoría, se cambia el JSON y se vuelve a correr:
//     npm run catalogos
//
// Una migración aplicada NO se edita. Si ya corrió en algún entorno, esto
// genera un fichero distinto al aplicado: revísalo y escribe una migración nueva.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const datos = (n) => JSON.parse(readFileSync(join(raiz, 'handoff-v2/datos', n), 'utf8'));

/** Escapa una cadena para un literal SQL. */
const q = (s) => (s === null || s === undefined ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
const b = (v) => (v ? 'true' : 'false');

const monedas = datos('monedas.json');
const categorias = datos('categorias.json');

// --- monedas ----------------------------------------------------------------
const fijadas = new Set(monedas.fijadas);
const filasMonedas = monedas.monedas.map((m) => {
  if (!/^[A-Z]{3}$/.test(m.codigo)) throw new Error(`código raro: ${m.codigo}`);
  if (!['punto', 'coma'].includes(m.separadores)) throw new Error(`separadores: ${m.codigo}`);
  if (!(m.decimales >= 0 && m.decimales <= 8)) throw new Error(`decimales: ${m.codigo}`);
  return `  (${q(m.codigo)}, ${q(m.simbolo)}, ${m.decimales}, ${q(m.separadores)}, ${q(m.nombre.es)}, ${b(fijadas.has(m.codigo))})`;
});

// --- categorías -------------------------------------------------------------
// sys_otros aparece a propósito en gasto y en ingreso: es la misma categoría,
// elegible desde los dos selectores. Por eso se acumula en un mapa por id en
// vez de concatenar las listas.
const porId = new Map();

const acumular = (lista, campo) => {
  for (const c of lista) {
    const previa = porId.get(c.id) ?? {
      id: c.id,
      nombre: c.nombre.es,
      icono: c.icono,
      color: c.color ?? 'B0B6BB',
      para_gasto: false,
      para_ingreso: false,
      elegible: true,
      stats: true,
    };
    previa[campo] = true;
    porId.set(c.id, previa);
  }
};

acumular(categorias.gasto, 'para_gasto');
acumular(categorias.ingreso, 'para_ingreso');

for (const c of categorias.sistema_no_elegibles) {
  porId.set(c.id, {
    id: c.id,
    nombre: c.nombre.es,
    icono: c.icono,
    color: c.color ?? 'B0B6BB',
    para_gasto: false,
    para_ingreso: false,
    elegible: false,
    // SOLO sys_ajuste sale de las estadísticas. sys_intereses es gasto real y
    // sys_transferencia no es gasto, pero tampoco lo distorsiona.
    stats: c.id !== 'sys_ajuste',
  });
}

const filasCategorias = [...porId.values()].map(
  (c) =>
    `  (${q(c.id)}, ${q(c.nombre)}, ${q(c.icono)}, ${q(c.color.replace(/^#/, ''))}, ` +
    `${b(c.para_gasto)}, ${b(c.para_ingreso)}, ${b(c.elegible)}, ${b(c.stats)})`,
);

// --- comprobaciones que tienen que fallar aquí y no en producción -----------
const ids = [...porId.keys()];
for (const obligatoria of ['sys_ajuste', 'sys_transferencia', 'sys_intereses', 'sys_otros']) {
  if (!ids.includes(obligatoria)) throw new Error(`falta la categoría ${obligatoria}`);
}
if (!porId.get('sys_otros').para_gasto || !porId.get('sys_otros').para_ingreso) {
  throw new Error('sys_otros tiene que ser elegible desde gasto y desde ingreso');
}
if (porId.get('sys_ajuste').stats) throw new Error('sys_ajuste NO cuenta para stats');
if (!porId.get('sys_intereses').stats) throw new Error('sys_intereses SÍ cuenta para stats');
if (!monedas.monedas.some((m) => m.codigo === 'PEN')) throw new Error('falta PEN');

// --- salida -----------------------------------------------------------------
const sql = `-- =============================================================================
-- Tino · migración 20260818010100 · siembra de catálogos
--
-- GENERADO por scripts/generar-catalogos.mjs desde handoff-v2/datos/*.json
-- No editar a mano: cambia el JSON y corre \`npm run catalogos\`.
--
-- ${monedas.monedas.length} monedas · ${porId.size} categorías de sistema
-- =============================================================================

-- Los decimales son ISO 4217 reales: NO son 2 por defecto. El yen, el peso
-- chileno y el guaraní no tienen fracción.
insert into public.monedas (codigo, simbolo, decimales, separadores, nombre_es, fijada) values
${filasMonedas.join(',\n')}
on conflict (codigo) do nothing;

-- Los ids son FIJOS y no se traducen nunca: se traduce la etiqueta al pintarla.
-- Un id de sistema que cambie huérfana todos los movimientos y presupuestos que
-- lo referencian.
--
-- sys_otros aparece con para_gasto Y para_ingreso a propósito: es la misma
-- categoría, ofrecida en los dos selectores.
--
-- De las tres no elegibles, SOLO sys_ajuste sale de las estadísticas.
-- sys_intereses no se elige a mano pero sí es gasto real: es la cifra por la que
-- existe la categoría (D9).
insert into public.categorias
  (id, nombre, icono_clave, color_hex, para_gasto, para_ingreso, elegible, cuenta_para_stats) values
${filasCategorias.join(',\n')}
on conflict (id) do nothing;
`;

const destino = join(raiz, 'supabase/migrations/20260818010100_catalogos.sql');
mkdirSync(dirname(destino), { recursive: true });
writeFileSync(destino, sql, 'utf8');

console.log(`catálogos · ${monedas.monedas.length} monedas · ${porId.size} categorías`);
