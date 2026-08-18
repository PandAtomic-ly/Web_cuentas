// Aplica las migraciones pendientes al proyecto de Supabase.
//
//     npm run db:aplicar
//
// Hace lo mismo que `supabase db push`, pero con una conexión de Postgres
// directa: el CLI además exige un token de acceso personal, y esto solo
// necesita la contraseña de la base.
//
// Mantiene la MISMA tabla de historial que usa el CLI
// (`supabase_migrations.schema_migrations`), así que las dos formas siguen
// cuadrando y se puede volver al CLI cuando convenga.
//
// Cada migración va en su propia transacción: o entra entera o no entra.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { conectar } from './conexion.mjs';

const DIR = 'supabase/migrations';
const seco = process.argv.includes('--seco');

const { cliente, host } = await conectar();
console.log(`\n  ${host}`);

try {
  await cliente.query(`
    create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (
      version         text not null primary key,
      statements      text[],
      name            text,
      created_by      text,
      idempotency_key text unique
    );
  `);

  const { rows } = await cliente.query(
    'select version from supabase_migrations.schema_migrations',
  );
  const aplicadas = new Set(rows.map((r) => r.version));

  const ficheros = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const pendientes = ficheros.filter((f) => !aplicadas.has(f.split('_')[0]));

  if (!pendientes.length) {
    console.log(`  nada pendiente · ${aplicadas.size} migraciones aplicadas\n`);
    process.exit(0);
  }

  console.log(`  ${pendientes.length} pendiente(s)${seco ? ' (simulacro)' : ''}\n`);

  for (const fichero of pendientes) {
    const [version, ...resto] = fichero.replace(/\.sql$/, '').split('_');
    const nombre = resto.join('_');
    const sql = readFileSync(join(DIR, fichero), 'utf8');

    process.stdout.write(`  ${fichero} … `);
    if (seco) {
      console.log('no aplicada (--seco)');
      continue;
    }

    try {
      await cliente.query('begin');
      await cliente.query(sql);
      await cliente.query(
        'insert into supabase_migrations.schema_migrations (version, name) values ($1, $2)',
        [version, nombre],
      );
      await cliente.query('commit');
      console.log('ok');
    } catch (e) {
      await cliente.query('rollback');
      console.log('FALLA');
      console.error(`\n  ${e.message}`);
      if (e.position) {
        // La posición es un offset en caracteres: se traduce a línea para poder
        // ir al sitio sin contar a mano.
        const hasta = sql.slice(0, Number(e.position));
        const linea = hasta.split('\n').length;
        console.error(`  ${fichero}:${linea}`);
      }
      if (e.hint) console.error(`  pista: ${e.hint}`);
      console.error();
      process.exit(1);
    }
  }
  console.log();
} finally {
  await cliente.end();
}
