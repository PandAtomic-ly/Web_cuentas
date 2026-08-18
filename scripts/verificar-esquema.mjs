// Aplica las migraciones sobre un Postgres real (PGlite, WASM) y comprueba que
// el esquema hace lo que dice que hace.
//
//     npm run db:verificar
//
// POR QUÉ EXISTE: `supabase db reset` necesita Docker. Esto no, así que corre en
// cualquier sitio y en dos segundos. NO sustituye a `supabase db reset`: aquí
// auth.users y auth.uid() son un simulacro, así que la RLS NO se prueba de
// verdad. Eso son los tests de Prioridad 3, contra Supabase local, con dos
// usuarios reales.
//
// Lo que sí prueba: que las migraciones aplican de cero, que las restricciones
// rechazan lo que tienen que rechazar, y que los catálogos quedan bien sembrados.

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const leer = (p) => readFileSync(join(raiz, p), 'utf8');

let ok = 0;
const fallos = [];

const comprobar = async (nombre, fn) => {
  try {
    await fn();
    ok++;
    console.log(`  ok   ${nombre}`);
  } catch (e) {
    fallos.push({ nombre, error: e.message });
    console.log(`  FALLA ${nombre}\n         ${e.message.split('\n')[0]}`);
  }
};

/** Espera que la consulta reviente. Si pasa, es el fallo. */
const debeRechazar = async (db, sql, porque) => {
  let paso = false;
  try {
    await db.exec(sql);
    paso = true;
  } catch {
    /* rechazado: correcto */
  }
  if (paso) throw new Error(`se aceptó y no debía: ${porque}`);
};

const db = new PGlite({ extensions: { pg_trgm } });
await db.waitReady;

// --- simulacro de lo que pone Supabase ---------------------------------------
// En la base real esto lo crea Supabase antes de nuestras migraciones.
await db.exec(`
  create schema if not exists auth;
  create table auth.users (id uuid primary key default gen_random_uuid());
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  do $$ begin
    create role anon;          exception when duplicate_object then null; end $$;
  do $$ begin
    create role authenticated; exception when duplicate_object then null; end $$;
`);

console.log('\nmigraciones');
await comprobar('esquema aplica de cero', () => db.exec(leer('supabase/migrations/20260818010000_esquema.sql')));
await comprobar('catálogos aplican de cero', () => db.exec(leer('supabase/migrations/20260818010100_catalogos.sql')));

if (fallos.length) {
  console.error('\nLas migraciones no aplican. Lo demás no se prueba.\n');
  for (const f of fallos) console.error(f.error);
  process.exit(1);
}

const uno = async (sql) => (await db.query(sql)).rows[0];

// --- catálogos ---------------------------------------------------------------
console.log('\ncatálogos');

await comprobar('26 monedas sembradas', async () => {
  const { n } = await uno('select count(*)::int n from monedas');
  if (n !== 26) throw new Error(`hay ${n}`);
});

await comprobar('los decimales son ISO, no 2 por defecto', async () => {
  const clp = await uno(`select decimales from monedas where codigo = 'CLP'`);
  const pen = await uno(`select decimales from monedas where codigo = 'PEN'`);
  if (clp.decimales !== 0) throw new Error(`el peso chileno tiene ${clp.decimales} decimales`);
  if (pen.decimales !== 2) throw new Error(`el sol tiene ${pen.decimales} decimales`);
});

await comprobar('PEN, USD y EUR van fijadas arriba', async () => {
  const { n } = await uno('select count(*)::int n from monedas where fijada');
  if (n !== 3) throw new Error(`hay ${n} fijadas`);
});

await comprobar('sys_otros es elegible desde gasto Y desde ingreso', async () => {
  const c = await uno(`select para_gasto, para_ingreso from categorias where id = 'sys_otros'`);
  if (!c.para_gasto || !c.para_ingreso) throw new Error(JSON.stringify(c));
});

await comprobar('solo sys_ajuste sale de las estadísticas', async () => {
  const { ids } = await uno(
    `select coalesce(string_agg(id, ',' order by id), '') ids
       from categorias where not cuenta_para_stats`,
  );
  if (ids !== 'sys_ajuste') throw new Error(`salen: ${ids || '(ninguna)'}`);
});

await comprobar('sys_intereses no es elegible pero sí cuenta', async () => {
  const c = await uno(`select elegible, cuenta_para_stats from categorias where id = 'sys_intereses'`);
  if (c.elegible || !c.cuenta_para_stats) throw new Error(JSON.stringify(c));
});

await comprobar('las tres pseudo-categorías no son elegibles', async () => {
  const { n } = await uno(`select count(*)::int n from categorias where not elegible`);
  if (n !== 3) throw new Error(`hay ${n}`);
});

// --- datos de trabajo --------------------------------------------------------
await db.exec(`
  insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111');
  insert into perfiles (id, nombre, moneda_principal)
    values ('11111111-1111-1111-1111-111111111111', 'Prueba', 'PEN');
  insert into cuentas (id, propietario, nombre, tipo, moneda, saldo) values
    ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Débito','debit','PEN',1000),
    ('aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','Dólares','savings','USD',500);
  insert into cuentas (id, propietario, nombre, tipo, moneda, saldo, limite, dia_pago) values
    ('aaaaaaaa-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','Visa','credit','PEN',0,15000,24);
`);

// --- restricciones -----------------------------------------------------------
console.log('\nrestricciones');
const U = `'11111111-1111-1111-1111-111111111111'`;
const DEB = `'aaaaaaaa-0000-0000-0000-000000000001'`;
const USD = `'aaaaaaaa-0000-0000-0000-000000000002'`;
const TAR = `'aaaaaaaa-0000-0000-0000-000000000003'`;

await comprobar('el importe no puede ser negativo ni cero', () =>
  debeRechazar(
    db,
    `insert into movimientos (propietario,tipo,importe,moneda,cuenta_origen,categoria_id,fecha)
     values (${U},'expense',-50,'PEN',${DEB},'sys_comida','2026-08-18')`,
    'importe negativo',
  ));

await comprobar('un ingreso no puede llevar cuenta de origen', () =>
  debeRechazar(
    db,
    `insert into movimientos (propietario,tipo,importe,moneda,cuenta_origen,categoria_id,fecha)
     values (${U},'income',50,'PEN',${DEB},'sys_salario','2026-08-18')`,
    'income con cuenta_origen',
  ));

await comprobar('una transferencia a la misma cuenta se rechaza', () =>
  debeRechazar(
    db,
    `insert into movimientos (propietario,tipo,importe,moneda,cuenta_origen,cuenta_destino,categoria_id,fecha)
     values (${U},'transfer',50,'PEN',${DEB},${DEB},'sys_transferencia','2026-08-18')`,
    'origen = destino',
  ));

await comprobar('importe_destino sin moneda_destino se rechaza', () =>
  debeRechazar(
    db,
    `insert into movimientos (propietario,tipo,importe,moneda,cuenta_origen,cuenta_destino,importe_destino,categoria_id,fecha)
     values (${U},'transfer',50,'PEN',${DEB},${USD},13,'sys_transferencia','2026-08-18')`,
    'media transferencia entre monedas',
  ));

await comprobar('la transferencia entre monedas sí se acepta entera', async () => {
  await db.exec(
    `insert into movimientos (propietario,tipo,importe,moneda,cuenta_origen,cuenta_destino,importe_destino,moneda_destino,categoria_id,fecha)
     values (${U},'transfer',50,'PEN',${DEB},${USD},13,'USD','sys_transferencia','2026-08-18')`,
  );
});

await comprobar('una tarjeta de crédito sin límite se rechaza', () =>
  debeRechazar(
    db,
    `insert into cuentas (propietario,nombre,tipo,moneda) values (${U},'Sin límite','credit','PEN')`,
    'credit sin limite ni dia_pago',
  ));

await comprobar('una cuenta no-crédito con día de pago se rechaza', () =>
  debeRechazar(
    db,
    `insert into cuentas (propietario,nombre,tipo,moneda,dia_pago) values (${U},'Rara','debit','PEN',15)`,
    'debit con dia_pago',
  ));

await comprobar('una categoría propia sin prefijo custom_ se rechaza', () =>
  debeRechazar(
    db,
    `insert into categorias (id,propietario,nombre,icono_clave,color_hex,para_gasto)
     values ('mia',${U},'Mía','x','FFFFFF',true)`,
    'id sin prefijo',
  ));

await comprobar('una categoría sys_ con dueño se rechaza', () =>
  debeRechazar(
    db,
    `insert into categorias (id,propietario,nombre,icono_clave,color_hex,para_gasto)
     values ('sys_falsa',${U},'Falsa','x','FFFFFF',true)`,
    'sys_ con propietario',
  ));

await comprobar('una categoría elegible que no sirve para nada se rechaza', () =>
  debeRechazar(
    db,
    `insert into categorias (id,propietario,nombre,icono_clave,color_hex,elegible,para_gasto,para_ingreso)
     values ('custom_x',${U},'X','x','FFFFFF',true,false,false)`,
    'elegible sin para_gasto ni para_ingreso',
  ));

// --- cuotas ------------------------------------------------------------------
console.log('\ncuotas');

await db.exec(`
  insert into movimientos (id,propietario,tipo,importe,moneda,cuenta_origen,categoria_id,fecha,origen)
    values ('bbbbbbbb-0000-0000-0000-000000000001',${U},'expense',3000,'PEN',${TAR},'sys_otros','2026-08-18','compra_cuotas');
  insert into planes_cuotas (id,propietario,compra_id,cuenta_id,moneda,capital,numero_cuotas,modo,tem,cuota_base,total_a_pagar,interes_total,primer_vencimiento)
    values ('cccccccc-0000-0000-0000-000000000001',${U},'bbbbbbbb-0000-0000-0000-000000000001',${TAR},'PEN',3000,12,'por_monto_cuota',0.0219,287.5,3450,450,'2026-09-24');
`);

await comprobar('total_a_pagar tiene que ser capital + intereses', () =>
  debeRechazar(
    db,
    `insert into planes_cuotas (propietario,compra_id,cuenta_id,moneda,capital,numero_cuotas,modo,tem,cuota_base,total_a_pagar,interes_total,primer_vencimiento)
     values (${U},'bbbbbbbb-0000-0000-0000-000000000001',${TAR},'PEN',3000,12,'sin_interes',0,250,9999,450,'2026-09-24')`,
    'total que no cuadra',
  ));

await comprobar('modo sin_interes con tasa se rechaza', () =>
  debeRechazar(
    db,
    `insert into planes_cuotas (propietario,compra_id,cuenta_id,moneda,capital,numero_cuotas,modo,tea,tem,cuota_base,total_a_pagar,interes_total,primer_vencimiento)
     values (${U},'bbbbbbbb-0000-0000-0000-000000000001',${TAR},'PEN',3000,12,'sin_interes',0.3,0.05,250,3000,0,'2026-09-24')`,
    'sin_interes con tem > 0',
  ));

await comprobar('modo por_tasa sin TEA se rechaza', () =>
  debeRechazar(
    db,
    `insert into planes_cuotas (propietario,compra_id,cuenta_id,moneda,capital,numero_cuotas,modo,tem,cuota_base,total_a_pagar,interes_total,primer_vencimiento)
     values (${U},'bbbbbbbb-0000-0000-0000-000000000001',${TAR},'PEN',3000,12,'por_tasa',0.02,287.5,3450,450,'2026-09-24')`,
    'por_tasa sin tea',
  ));

await comprobar('importe = capital + interes en cada cuota', () =>
  debeRechazar(
    db,
    `insert into cuotas (propietario,plan_id,numero,total,importe,capital,interes,moneda,vencimiento)
     values (${U},'cccccccc-0000-0000-0000-000000000001',1,12,287.5,200,50,'PEN','2026-09-24')`,
    'importe que no cuadra',
  ));

await comprobar('una cuota pagada sin fecha de pago se rechaza', () =>
  debeRechazar(
    db,
    `insert into cuotas (propietario,plan_id,numero,total,importe,capital,interes,moneda,vencimiento,estado)
     values (${U},'cccccccc-0000-0000-0000-000000000001',2,12,287.5,222.5,65,'PEN','2026-10-24','paid')`,
    'paid sin pagado_en',
  ));

await comprobar('no puede haber dos cuotas con el mismo número', async () => {
  await db.exec(
    `insert into cuotas (propietario,plan_id,numero,total,importe,capital,interes,moneda,vencimiento)
     values (${U},'cccccccc-0000-0000-0000-000000000001',1,12,287.5,222.5,65,'PEN','2026-09-24')`,
  );
  await debeRechazar(
    db,
    `insert into cuotas (propietario,plan_id,numero,total,importe,capital,interes,moneda,vencimiento)
     values (${U},'cccccccc-0000-0000-0000-000000000001',1,12,287.5,222.5,65,'PEN','2026-09-24')`,
    'numero repetido en el plan',
  );
});

// --- presupuestos ------------------------------------------------------------
console.log('\npresupuestos');

await comprobar('un presupuesto por porcentaje mayor que 1 se rechaza', () =>
  debeRechazar(
    db,
    `insert into presupuestos (propietario,categoria_id,tipo,limite,base_ingreso,moneda)
     values (${U},'sys_comida','percentage_of_income',15,'current_month','PEN')`,
    '15 en vez de 0.15',
  ));

await comprobar('un presupuesto fijo con base de ingreso se rechaza', () =>
  debeRechazar(
    db,
    `insert into presupuestos (propietario,categoria_id,tipo,limite,base_ingreso,moneda)
     values (${U},'sys_comida','fixed',500,'current_month','PEN')`,
    'fixed con base_ingreso',
  ));

await comprobar('no hay columna gastado ni clave_periodo (D12)', async () => {
  const { n } = await uno(`
    select count(*)::int n from information_schema.columns
     where table_name = 'presupuestos' and column_name in ('gastado','clave_periodo')`);
  if (n !== 0) throw new Error('volvió el agregado persistido');
});

// --- el cliente no escribe saldos -------------------------------------------
console.log('\nprivilegios');

await comprobar('authenticated NO puede actualizar cuentas.saldo', async () => {
  const { puede } = await uno(
    `select has_column_privilege('authenticated','public.cuentas','saldo','UPDATE') puede`,
  );
  if (puede) throw new Error('el cliente puede escribir un saldo');
});

await comprobar('authenticated sí puede fijar el saldo inicial al crear', async () => {
  const { puede } = await uno(
    `select has_column_privilege('authenticated','public.cuentas','saldo','INSERT') puede`,
  );
  if (!puede) throw new Error('no se podría crear una cuenta con saldo inicial');
});

await comprobar('authenticated sí puede renombrar una cuenta', async () => {
  const { puede } = await uno(
    `select has_column_privilege('authenticated','public.cuentas','nombre','UPDATE') puede`,
  );
  if (!puede) throw new Error('no se podría renombrar');
});

for (const t of ['movimientos', 'planes_cuotas', 'cuotas']) {
  await comprobar(`authenticated NO puede escribir en ${t} (va por funciones)`, async () => {
    const { ins, upd, del } = await uno(`
      select has_table_privilege('authenticated','public.${t}','INSERT') ins,
             has_table_privilege('authenticated','public.${t}','UPDATE') upd,
             has_table_privilege('authenticated','public.${t}','DELETE') del`);
    if (ins || upd || del) throw new Error(`insert=${ins} update=${upd} delete=${del}`);
  });
}

await comprobar('nadie puede leer eventos', async () => {
  const { a, b } = await uno(`
    select has_table_privilege('authenticated','public.eventos','SELECT') a,
           has_table_privilege('anon','public.eventos','SELECT') b`);
  if (a || b) throw new Error('los eventos se pueden leer');
});

await comprobar('los catálogos son de solo lectura', async () => {
  const { ins, upd } = await uno(`
    select has_table_privilege('authenticated','public.monedas','INSERT') ins,
           has_table_privilege('authenticated','public.monedas','UPDATE') upd`);
  if (ins || upd) throw new Error('se puede escribir el catálogo de monedas');
});

await comprobar('el esquema metricas no se alcanza desde la API', async () => {
  const { a, b } = await uno(`
    select has_schema_privilege('authenticated','metricas','USAGE') a,
           has_schema_privilege('anon','metricas','USAGE') b`);
  if (a || b) throw new Error('metricas está expuesto');
});

// --- RLS ---------------------------------------------------------------------
console.log('\nRLS (que esté puesta, no que funcione)');

await comprobar('las 9 tablas tienen RLS activada', async () => {
  const { sin } = await uno(`
    select coalesce(string_agg(relname, ', '), '') sin
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  if (sin) throw new Error(`sin RLS: ${sin}`);
});

await comprobar('toda tabla con RLS tiene al menos una política', async () => {
  const { sin } = await uno(`
    select coalesce(string_agg(c.relname, ', '), '') sin
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
       and not exists (select 1 from pg_policy p where p.polrelid = c.oid)`);
  if (sin) throw new Error(`con RLS y sin política (invisibles): ${sin}`);
});

// --- veredicto ---------------------------------------------------------------
console.log(`\n${ok} comprobaciones en verde, ${fallos.length} en rojo`);
if (fallos.length) {
  console.log('\nrojas:');
  for (const f of fallos) console.log(`  · ${f.nombre}\n    ${f.error}`);
}
console.log(
  '\nNo verificado aquí: la RLS de verdad (auth.uid() es un simulacro) y el\n' +
    'comportamiento con dos usuarios. Eso es `supabase db reset` + Prioridad 3.\n',
);
await db.close();
process.exit(fallos.length ? 1 : 0);
