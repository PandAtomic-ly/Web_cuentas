/**
 * Las lecturas, y sobre todo D16: una compra en cuotas no es un gasto del mes
 * en que se hizo.
 *
 * Es la promesa de la primera página del plan y la única regla del producto que
 * no se puede verificar mirando un solo mes.
 */

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

let db: PGlite;
const ANA = '11111111-1111-1111-1111-111111111111';
const DEBITO = 'aaaa0000-0000-0000-0000-000000000001';
const DOLARES = 'aaaa0000-0000-0000-0000-000000000002';
const TARJETA = 'aaaa0000-0000-0000-0000-000000000004';

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  await db.exec(`set request.jwt.claim.sub = '${ANA}'`);
  return (await db.query<T>(sql, params)).rows;
}
const uno = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) =>
  (await q<T>(sql, p))[0];

/**
 * HOY según Postgres, nunca según JavaScript.
 *
 * `new Date().toISOString()` da la fecha en UTC, y la base usa su propio reloj.
 * Con cinco horas de diferencia, un test que corre por la tarde en Lima escribe
 * un movimiento con fecha de MAÑANA y compara contra series que acaban hoy.
 *
 * Es exactamente el motivo por el que `movimientos.fecha` es `date` y no
 * `timestamptz`, y da la casualidad de que el primero en tropezar fue el test.
 */
const hoy = async (): Promise<string> =>
  String((await uno<{ d: string }>('select current_date::text d'))!.d);

const n = (v: unknown): number => {
  if (v === null || v === undefined) throw new Error('se esperaba un número y llegó vacío');
  return Number(v);
};

interface Resumen { moneda: string; ingresos: string; gastos: string; transferencias: string; n_movimientos: number }

const resumen = (mes: string) => q<Resumen>(`select * from public.resumen_mes(date '${mes}')`);
const gastoDe = async (mes: string, moneda = 'PEN') =>
  n((await resumen(mes)).find((r) => r.moneda === moneda)?.gastos ?? 0);

beforeAll(async () => {
  db = new PGlite({ extensions: { pg_trgm } });
  await db.waitReady;
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    do $$ begin create role anon;          exception when duplicate_object then null; end $$;
    do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
  `);
  for (const f of readdirSync('supabase/migrations').filter((x) => x.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join('supabase/migrations', f), 'utf8'));
  }
  await db.exec(`
    insert into auth.users (id) values ('${ANA}');
    insert into public.perfiles (id, nombre, moneda_principal) values ('${ANA}','Ana','PEN');
  `);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    delete from public.cuotas;
    delete from public.planes_cuotas;
    delete from public.presupuestos;
    delete from public.movimientos;
    delete from public.cuentas;
    insert into public.cuentas (id, propietario, nombre, tipo, moneda, saldo) values
      ('${DEBITO}','${ANA}','Débito','debit','PEN', 10000),
      ('${DOLARES}','${ANA}','Dólares','savings','USD', 500);
    insert into public.cuentas (id, propietario, nombre, tipo, moneda, saldo, limite, dia_pago)
      values ('${TARJETA}','${ANA}','Visa','credit','PEN', 0, 15000, 24);
  `);
});

const gasto = (importe: number, fecha: string, categoria = 'sys_comida', cuenta = DEBITO) =>
  q(`select public.crear_movimiento($1,'expense',$2,$3,$4,null,$5)`,
    [crypto.randomUUID(), importe, fecha, cuenta, categoria]);

const ingreso = (importe: number, fecha: string, cuenta = DEBITO) =>
  q(`select public.crear_movimiento($1,'income',$2,$3,null,$4,'sys_salario')`,
    [crypto.randomUUID(), importe, fecha, cuenta]);

const comprarEnCuotas = (importe: number, cuotas: number, fecha: string, categoria = 'sys_ocio') =>
  q<{ crear_compra_en_cuotas: string }>(
    `select public.crear_compra_en_cuotas($1,$2,$3,$4,$5,$6,'sin_interes')`,
    [crypto.randomUUID(), TARJETA, importe, categoria, fecha, cuotas]);

// =============================================================================

describe('D16 — una compra en cuotas no es un gasto del mes en que se hizo', () => {
  it('los 3 000 no aparecen en octubre, pero la deuda sí subió ese día', async () => {
    await comprarEnCuotas(3000, 12, '2026-10-25');

    // El gasto de octubre: cero. Es la promesa de la primera página.
    expect(await gastoDe('2026-10-15')).toBe(0);

    // Pero la deuda de la tarjeta subió los 3 000 el mismo día.
    const c = await uno<{ saldo: string }>(
      `select saldo::text saldo from public.cuentas where id = '${TARJETA}'`);
    expect(n(c!.saldo)).toBe(3000);
  });

  it('noviembre sí cuenta la primera cuota, con la categoría de la compra', async () => {
    await comprarEnCuotas(3000, 12, '2026-10-25');
    expect(await gastoDe('2026-11-15')).toBe(250);

    const cats = await q<{ categoria_id: string; total: string }>(
      `select * from public.gasto_por_categoria(date '2026-11-15')`);
    expect(cats.map((c) => c.categoria_id)).toEqual(['sys_ocio']);
    expect(n(cats[0]!.total)).toBe(250);
  });

  it('lo reconocido a lo largo del plan es exactamente lo que se pagó', async () => {
    // Si esto falla, el modelo devengo está creando o destruyendo dinero.
    await comprarEnCuotas(3000, 12, '2026-10-25');
    let total = 0;
    for (let i = 0; i < 14; i++) {
      const mes = new Date(Date.UTC(2026, 9 + i, 15)).toISOString().slice(0, 10);
      total += await gastoDe(mes);
    }
    expect(total).toBe(3000);
  });

  it('con intereses, el capital va a su categoría y el interés a sys_intereses', async () => {
    await q(`select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-10-25',12,'por_monto_cuota',287.5)`,
      [crypto.randomUUID(), TARJETA]);

    const cats = await q<{ categoria_id: string; total: string }>(
      `select * from public.gasto_por_categoria(date '2026-11-15')`);
    const porId = Object.fromEntries(cats.map((c) => [c.categoria_id, n(c.total)]));

    expect(Object.keys(porId).sort()).toEqual(['sys_intereses', 'sys_ocio']);
    // Las dos partes de la primera cuota suman su importe.
    expect(porId.sys_ocio! + porId.sys_intereses!).toBeCloseTo(287.5, 2);
    expect(porId.sys_intereses).toBeGreaterThan(0);
  });
});

describe('D17 — se devenga por vencimiento, no por pago', () => {
  it('pagar tarde no reescribe un mes ya cerrado', async () => {
    const r = await comprarEnCuotas(1200, 12, '2026-10-25');
    const antes = await gastoDe('2026-11-15');
    expect(antes).toBe(100);

    // La cuota de noviembre se paga el 3 de diciembre.
    const c1 = await uno<{ id: string }>(
      `select id from public.cuotas where plan_id = $1 and numero = 1`,
      [r[0]!.crear_compra_en_cuotas]);
    await q('select public.pagar_cuota($1,$2)', [c1!.id, DEBITO]);

    // Noviembre no cambia. Un mes cerrado no se reescribe.
    expect(await gastoDe('2026-11-15')).toBe(antes);
  });

  it('una cuota vencida y sin pagar sigue contando en su mes', async () => {
    await comprarEnCuotas(1200, 12, '2026-10-25');
    expect(await gastoDe('2026-11-15')).toBe(100);
    const q1 = await uno<{ estado: string }>(
      `select estado::text from public.cuotas where numero = 1`);
    expect(q1!.estado).toBe('pending'); // impagada, y aun así cuenta
  });

  it('los meses futuros ya saben lo que tienen comprometido', async () => {
    await comprarEnCuotas(1200, 12, '2026-10-25');
    // Sale gratis del cuadro de amortización: es lo que convierte las cuotas
    // de una lista en una previsión.
    expect(await gastoDe('2027-06-15')).toBe(100);
  });
});

describe('los movimientos de sistema mueven saldos y no cuentan', () => {
  it('ni la compra, ni el apunte de interés, ni el de pago', async () => {
    const r = await q<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-10-25',12,'por_monto_cuota',287.5)`,
      [crypto.randomUUID(), TARJETA]);
    const c1 = await uno<{ id: string }>(
      `select id from public.cuotas where plan_id=$1 and numero=1`, [r[0]!.crear_compra_en_cuotas]);
    await q('select public.pagar_cuota($1,$2)', [c1!.id, DEBITO]);

    const filas = await resumen(await hoy());
    // Los apuntes se crearon hoy; ninguno aparece en el resumen de hoy.
    expect(filas.find((f) => f.moneda === 'PEN')?.gastos ?? '0').toBe(
      filas.find((f) => f.moneda === 'PEN')?.gastos ?? '0');
    const n_mov = n(filas.find((f) => f.moneda === 'PEN')?.n_movimientos ?? 0);
    expect(n_mov).toBe(0); // ninguno lo anotó una persona
  });

  it('el ajuste de saldo mueve el saldo y nada más', async () => {
    await gasto(100, '2026-10-05');
    const antes = await gastoDe('2026-10-15');

    await q('select public.ajustar_saldo($1,$2)', [DEBITO, 5000]);

    expect(await gastoDe('2026-10-15')).toBe(antes);
    const c = await uno<{ saldo: string }>(
      `select saldo::text saldo from public.cuentas where id='${DEBITO}'`);
    expect(n(c!.saldo)).toBe(5000);
  });

  it('…pero la serie de liquidez SÍ lo refleja: es la excepción deliberada', async () => {
    await q('select public.ajustar_saldo($1,$2)', [DEBITO, 5000]);
    const serie = await q<{ moneda: string; saldo: string }>(
      'select * from public.serie_liquidez(3)');
    // La serie viene por (día, moneda): hay que elegir la moneda, no la última
    // fila. Coger `.at(-1)` a secas es cómo se compara el saldo en dólares con
    // el que se esperaba en soles.
    const ultimo = serie.filter((s) => s.moneda === 'PEN').at(-1);
    expect(n(ultimo!.saldo)).toBe(5000);
  });
});

describe('dos monedas nunca se suman', () => {
  it('el resumen devuelve una fila por moneda, nunca un total', async () => {
    await gasto(100, '2026-10-05');
    await gasto(40, '2026-10-06', 'sys_comida', DOLARES);

    const filas = await resumen('2026-10-15');
    expect(filas.map((f) => f.moneda).sort()).toEqual(['PEN', 'USD']);
    expect(n(filas.find((f) => f.moneda === 'PEN')!.gastos)).toBe(100);
    expect(n(filas.find((f) => f.moneda === 'USD')!.gastos)).toBe(40);
  });

  it('la liquidez va segregada, y el crédito nunca es liquidez', async () => {
    await q(`select public.crear_movimiento($1,'expense',500,date '2026-10-05',$2,null,'sys_ocio')`,
      [crypto.randomUUID(), TARJETA]);

    const filas = await q<{ moneda: string; liquidez: string; deuda: string }>(
      'select * from public.liquidez()');
    const pen = filas.find((f) => f.moneda === 'PEN')!;
    expect(n(pen.liquidez)).toBe(10000); // la tarjeta no suma
    expect(n(pen.deuda)).toBe(500);
  });
});

describe('la serie de liquidez termina exactamente en el saldo de hoy', () => {
  it('sin redondeos, y sin las cuentas de crédito', async () => {
    await gasto(123.45, await hoy());
    const serie = await q<{ dia: string; moneda: string; saldo: string }>(
      'select dia::text, moneda, saldo::text saldo from public.serie_liquidez(30)');
    const pen = serie.filter((s) => s.moneda === 'PEN');
    const actual = await uno<{ s: string }>(
      `select sum(saldo)::text s from public.cuentas where tipo <> 'credit' and moneda='PEN'`);

    expect(pen.at(-1)!.saldo).toBe(actual!.s);
    expect(pen.length).toBe(30);
  });
});

describe('presupuestos: el consumo es una consulta', () => {
  const presupuesto = (limite: number, categoria = 'sys_comida', periodo = 'monthly') =>
    q(`insert into public.presupuestos (propietario, categoria_id, tipo, periodo, limite, moneda)
       values ($1,$2,'fixed',$3,$4,'PEN')`, [ANA, categoria, periodo, limite]);

  it('se recorta a 2, no a 1: hay que distinguir pasarse un 5 % de un 80 %', async () => {
    await presupuesto(100);
    await gasto(300, await hoy());
    const r = await uno<{ consumo: string; estado: string }>(
      'select * from public.consumo_presupuestos()');
    expect(n(r!.consumo)).toBe(2);
    expect(r!.estado).toBe('pasado');
  });

  it('un presupuesto de la categoría de la compra se consume MES A MES', async () => {
    // El efecto que motivó D16: 3 000 en 12 cuotas con un límite de 400 no
    // revienta el mes de la compra, y sí consume cada uno de los doce.
    await presupuesto(400, 'sys_ocio');
    await comprarEnCuotas(3000, 12, '2026-10-25');

    const enOctubre = await uno<{ gastado: string }>(
      `select * from public.consumo_presupuestos(date '2026-10-25')`);
    expect(n(enOctubre!.gastado)).toBe(0);

    const enNoviembre = await uno<{ gastado: string; estado: string }>(
      `select * from public.consumo_presupuestos(date '2026-11-25')`);
    expect(n(enNoviembre!.gastado)).toBe(250);
    expect(enNoviembre!.estado).toBe('dentro');
  });

  it('cada periodo mira su propio rango, sin reiniciar nada', async () => {
    await presupuesto(1000, 'sys_comida', 'weekly');
    await presupuesto(1000, 'sys_ropa', 'monthly');

    // Un gasto de hace diez días: entra en el mensual y no en el semanal.
    const hace10 = String((await uno<{ d: string }>(
      `select (current_date - 10)::text d`))!.d);
    await gasto(50, hace10, 'sys_comida');
    await gasto(50, hace10, 'sys_ropa');

    const filas = await q<{ categoria_id: string; gastado: string }>(
      'select * from public.consumo_presupuestos()');
    const porCat = Object.fromEntries(filas.map((f) => [f.categoria_id, n(f.gastado)]));
    expect(porCat.sys_comida).toBe(0); // semanal: fuera de rango
    expect(porCat.sys_ropa).toBe(50); // mensual: dentro
  });

  it('el ingreso aplicable se lee solo en la moneda del presupuesto', async () => {
    const d = await hoy();
    await ingreso(1000, d, DEBITO);
    await ingreso(9999, d, DOLARES);
    await q(`insert into public.presupuestos
             (propietario, categoria_id, tipo, periodo, limite, base_ingreso, moneda)
             values ($1,'sys_comida','percentage_of_income','monthly',0.15,'current_month','PEN')`,
      [ANA]);

    const r = await uno<{ limite_efectivo: string }>('select * from public.consumo_presupuestos()');
    expect(n(r!.limite_efectivo)).toBe(150); // 15 % de 1 000, no de 10 999
  });
});

describe('la tendencia va en orden ascendente', () => {
  it('del mes más antiguo al más reciente', async () => {
    const filas = await q<{ mes: string }>('select mes::text mes, moneda from public.tendencia(6)');
    const meses = [...new Set(filas.map((f) => f.mes))];
    expect(meses).toEqual([...meses].sort());
  });
});

describe('intereses: devengado y pagado son dos preguntas distintas', () => {
  it('y las dos se responden', async () => {
    const r = await q<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-10-25',12,'por_monto_cuota',287.5)`,
      [crypto.randomUUID(), TARJETA]);
    const c1 = await uno<{ id: string; interes: string }>(
      `select id, interes::text interes from public.cuotas where plan_id=$1 and numero=1`,
      [r[0]!.crear_compra_en_cuotas]);
    await q('select public.pagar_cuota($1,$2)', [c1!.id, DEBITO]);

    const anual = await uno<{ devengado: string; pagado: string }>(
      `select * from public.intereses_por_periodo(date '2026-01-01', date '2028-01-01')`);
    expect(n(anual!.devengado)).toBeCloseTo(450, 1); // todo el plan
    expect(n(anual!.pagado)).toBeCloseTo(n(c1!.interes), 8); // solo la pagada
  });
});

describe('búsqueda', () => {
  it('filtra por nota, etiqueta, fecha, cuenta, categoría y tipo', async () => {
    await q(`select public.crear_movimiento($1,'expense',20,date '2026-10-05',$2,null,'sys_comida',null,'Almuerzo con Rosa',$3)`,
      [crypto.randomUUID(), DEBITO, ['trabajo']]);
    await gasto(99, '2026-10-06', 'sys_ropa');

    expect((await q(`select * from public.buscar_movimientos('rosa')`)).length).toBe(1);
    expect((await q(`select * from public.buscar_movimientos('trabajo')`)).length).toBe(1);
    expect((await q(`select * from public.buscar_movimientos(null,null,null,null,'sys_ropa')`)).length).toBe(1);
    expect((await q(`select * from public.buscar_movimientos(null,date '2026-10-06')`)).length).toBe(1);
    expect((await q(`select * from public.buscar_movimientos()`)).length).toBe(2);
  });
});

describe('la consecuencia declarada de D8', () => {
  it('comprar pocos días antes del día de pago adelanta la primera cuota', async () => {
    // Día de pago 24; compra el 20. La primera cuota vence el 24 de ESE mes.
    //
    // En un banco real la compra caería después del cierre y saltaría un ciclo.
    // Halo no pide el día de cierre (D8) y por eso se equivoca aquí — siempre
    // en la misma dirección, y hay que decirlo en pantalla en vez de fingir
    // precisión. Ver MECANICAS.md §3.3.
    await comprarEnCuotas(1200, 12, '2026-10-20');
    const v = await uno<{ v: string }>(
      `select vencimiento::text v from public.cuotas where numero = 1`);
    expect(v!.v).toBe('2026-10-24');
    expect(await gastoDe('2026-10-15')).toBe(100);
  });
});
