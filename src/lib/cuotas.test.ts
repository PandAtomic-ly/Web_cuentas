/**
 * Prioridad 1 y 2 de CONTRATOS.md: el bloque de cuotas.
 *
 * Es el que más superficie nueva tiene, y el único donde un error de un céntimo
 * tarda doce meses en aparecer.
 */

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { previsualizarPlan, temDesdeCuota, type ModoInteres } from './cuotas';

let db: PGlite;
const ANA = '11111111-1111-1111-1111-111111111111';
const DEBITO = 'aaaa0000-0000-0000-0000-000000000001';
const TARJETA = 'aaaa0000-0000-0000-0000-000000000004';

async function q<T = Record<string, string>>(sql: string, params: unknown[] = []) {
  await db.exec(`set request.jwt.claim.sub = '${ANA}'`);
  return (await db.query<T>(sql, params)).rows;
}
const uno = async <T = Record<string, string>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const saldo = async (c: string) =>
  (await uno<{ saldo: string }>('select saldo::text saldo from public.cuentas where id=$1', [c])).saldo;

/**
 * El importe como número, SOLO para comparar en los tests. El dato real sigue
 * siendo `numeric` de punta a punta: aquí se convierte al final, nunca antes de
 * que Postgres haya hecho la cuenta.
 */
const n = (v: unknown): number => {
  if (v === null || v === undefined) throw new Error('se esperaba un importe y llegó vacío');
  return Number(v);
};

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
    delete from public.movimientos;
    delete from public.cuentas;
    insert into public.cuentas (id, propietario, nombre, tipo, moneda, saldo) values
      ('${DEBITO}','${ANA}','Débito','debit','PEN', 10000);
    insert into public.cuentas (id, propietario, nombre, tipo, moneda, saldo, limite, dia_pago)
      values ('${TARJETA}','${ANA}','Visa','credit','PEN', 0, 15000, 24);
  `);
});

const plan = (capital: number, cuotas: number, modo: string, valor: number | null = null) =>
  q(`select * from public.previsualizar_plan_cuotas($1,$2,$3,$4,24::smallint,date '2026-08-19','PEN')`,
    [capital, cuotas, modo, valor]);

// -----------------------------------------------------------------------------

describe('los tres modos desembocan en una sola tasa', () => {
  it('sin intereses: la cuota es el capital entre n, y no hay interés', async () => {
    const filas = await plan(3000, 12, 'sin_interes');
    expect(filas.length).toBe(12);
    expect(filas.every((f) => n(f.interes) === 0)).toBe(true);
    expect(filas.every((f) => n(f.importe) === 250)).toBe(true);
  });

  it('por tasa: la TEA se convierte geométricamente, no dividiendo entre 12', async () => {
    const r = await uno<{ tem: string; ingenuo: string }>(
      `select public.tem_desde_tea(0.60) tem, (0.60/12)::numeric ingenuo`);
    // (1.6)^(1/12)-1 ≈ 0.0399, no 0.05. Dividir sobrestima el interés y daría
    // una cuota que no coincide con la del banco.
    expect(n(r.tem)).toBeCloseTo(0.03994, 4);
    expect(n(r.tem)).toBeLessThan(n(r.ingenuo));
  });

  it('por monto de cuota: la bisección recupera la tasa que la generó', async () => {
    for (const tem of [0.02, 0.0399, 0.08]) {
      const c = await uno<{ c: string }>(
        'select public.cuota_francesa(3000, $1, 12) c', [tem]);
      const r = await uno<{ t: string }>(
        'select public.tem_desde_cuota(3000, $1, 12) t', [c.c]);
      expect(n(r.t)).toBeCloseTo(tem, 9);
    }
  });

  it('el caso del enunciado: 12 de S/ 287.50 sobre S/ 3 000', async () => {
    const filas = await plan(3000, 12, 'por_monto_cuota', 287.5);
    const total = filas.reduce((s, f) => s + n(f.importe), 0);
    const interes = filas.reduce((s, f) => s + n(f.interes), 0);
    expect(total).toBeCloseTo(3450, 2);
    expect(interes).toBeCloseTo(450, 2);
  });
});

describe('la suma de capitales da el capital EXACTO', () => {
  const casos: Array<[number, number, string, number | null]> = [
    [3000, 12, 'por_monto_cuota', 287.5],
    [1000, 3, 'sin_interes', null],
    [1000, 3, 'por_monto_cuota', 350],
    [999.99, 7, 'por_monto_cuota', 160],
    [2499, 6, 'por_tasa', 0.45],
    [10, 2, 'por_monto_cuota', 6],
    [123456.78, 60, 'por_tasa', 0.9],
  ];

  for (const [capital, cuotas, modo, valor] of casos) {
    it(`${capital} en ${cuotas} (${modo})`, async () => {
      const filas = await plan(capital, cuotas, modo, valor);
      const sumaCapital = filas.reduce((s, f) => s + n(f.capital), 0);
      const sumaImporte = filas.reduce((s, f) => s + n(f.importe), 0);
      const sumaInteres = filas.reduce((s, f) => s + n(f.interes), 0);

      // Exacto, no «casi»: un plan que deja tres céntimos sueltos no se nota
      // hasta la última cuota, meses después.
      expect(sumaCapital).toBeCloseTo(capital, 2);
      expect(sumaImporte).toBeCloseTo(sumaCapital + sumaInteres, 2);
      expect(n(filas[filas.length - 1]!.saldo)).toBe(0);
    });
  }

  it('cada cuota cuadra por dentro: importe = capital + interés', async () => {
    const filas = await plan(3000, 12, 'por_monto_cuota', 287.5);
    for (const f of filas) {
      expect(n(f.importe)).toBeCloseTo(n(f.capital) + n(f.interes), 8);
    }
  });
});

describe('los vencimientos salen del día de pago', () => {
  it('la primera vence DESPUÉS de la compra, no el mismo día', async () => {
    // Compra hecha exactamente el día de pago.
    // Siempre ::text: un `date` llega a JS como Date y se compara en la zona
    // local, que es cómo un test correcto falla por un día.
    const filas = await q(
      `select numero, vencimiento::text v from public.previsualizar_plan_cuotas(
         1200, 3, 'sin_interes', null, 24::smallint, date '2026-08-24', 'PEN')`);
    expect(filas[0]!.v).toBe('2026-09-24');
  });

  it('un día 31 no salta ningún mes, febrero incluido', async () => {
    const filas = await q(
      `select numero, vencimiento::text v from public.previsualizar_plan_cuotas(
         1200, 6, 'sin_interes', null, 31::smallint, date '2026-01-01', 'PEN')`);
    expect(filas.map((f) => f.v)).toEqual([
      '2026-01-28', '2026-02-28', '2026-03-28', '2026-04-28', '2026-05-28', '2026-06-28',
    ]);
  });
});

describe('lo que tiene que rechazar', () => {
  it('una cuota que no cubre la compra', async () => {
    await expect(plan(3000, 12, 'por_monto_cuota', 100)).rejects.toThrow(/no llega a cubrir/);
  });

  it('una cuota que implica un interés imposible', async () => {
    await expect(plan(3000, 12, 'por_monto_cuota', 5000)).rejects.toThrow(/imposible/);
  });

  it('menos de dos cuotas o más de sesenta', async () => {
    await expect(plan(3000, 1, 'sin_interes')).rejects.toThrow(/de 2 a 60/);
    await expect(plan(3000, 61, 'sin_interes')).rejects.toThrow(/de 2 a 60/);
  });

  it('cuotas en una cuenta que no es de crédito', async () => {
    await expect(
      q(`select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-08-19',12,'sin_interes')`,
        [crypto.randomUUID(), DEBITO]),
    ).rejects.toThrow(/tarjeta de crédito/);
  });
});

describe('crear la compra', () => {
  const comprar = async (modo = 'por_monto_cuota', valor: number | null = 287.5) => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-08-19',12,$3,$4)`,
      [id, TARJETA, modo, valor]);
    return { compraId: id, planId: r.crear_compra_en_cuotas };
  };

  it('la deuda sube el CAPITAL, no el total con intereses', async () => {
    await comprar();
    expect(await saldo(TARJETA)).toBe('3000.00000000');
  });

  it('genera las doce cuotas con su cuadro', async () => {
    const { planId } = await comprar();
    const filas = await q('select * from public.cuotas where plan_id=$1 order by numero', [planId]);
    expect(filas.length).toBe(12);
    expect(filas.map((f) => Number(f.numero))).toEqual([...Array(12)].map((_, i) => i + 1));
  });

  it('el plan guarda la tasa resuelta y los totales cuadrados', async () => {
    const { planId } = await comprar();
    const p = await uno<Record<string, string>>(
      'select * from public.planes_cuotas where id=$1', [planId]);
    expect(n(p.capital)).toBe(3000);
    expect(n(p.total_a_pagar)).toBeCloseTo(n(p.capital) + n(p.interes_total), 2);
    expect(n(p.tem)).toBeGreaterThan(0);
    expect(p.tea).toBeNull(); // solo se guarda si fue lo que escribió la persona
  });

  it('la compra no cuenta como gasto de su mes: origen = compra_cuotas (D16)', async () => {
    const { compraId } = await comprar();
    const m = await uno<{ origen: string; categoria_id: string }>(
      'select origen::text, categoria_id from public.movimientos where id=$1', [compraId]);
    expect(m.origen).toBe('compra_cuotas');
    // Conserva la categoría porque es la que heredan las cuotas al devengarse.
    expect(m.categoria_id).toBe('sys_ocio');
  });

  it('es idempotente: el reintento de la cola no duplica el plan', async () => {
    const id = crypto.randomUUID();
    const args = [id, TARJETA, 'por_monto_cuota', 287.5];
    for (let i = 0; i < 3; i++) {
      await q(`select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-08-19',12,$3,$4)`, args);
    }
    expect(await saldo(TARJETA)).toBe('3000.00000000');
    const c = await uno<{ n: number }>('select count(*)::int n from public.cuotas');
    expect(c.n).toBe(12);
  });
});

describe('pagar una cuota', () => {
  it('la deuda baja EXACTAMENTE la amortización', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-08-19',12,'por_monto_cuota',287.5)`,
      [id, TARJETA]);

    const c1 = await uno<Record<string, string>>(
      'select * from public.cuotas where plan_id=$1 and numero=1', [r.crear_compra_en_cuotas]);

    const deudaAntes = n(await saldo(TARJETA));
    const debitoAntes = n(await saldo(DEBITO));

    await q('select public.pagar_cuota($1,$2)', [c1.id, DEBITO]);

    // +interés −(interés+capital) = −capital. Este es EL número del jueves 27.
    expect(n(await saldo(TARJETA))).toBeCloseTo(deudaAntes - n(c1.capital), 8);
    expect(n(await saldo(DEBITO))).toBeCloseTo(debitoAntes - n(c1.importe), 8);
  });

  it('genera los dos apuntes, y el interés lleva su propia categoría', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-08-19',12,'por_monto_cuota',287.5)`,
      [id, TARJETA]);
    const c1 = await uno<Record<string, string>>(
      'select * from public.cuotas where plan_id=$1 and numero=1', [r.crear_compra_en_cuotas]);

    await q('select public.pagar_cuota($1,$2)', [c1.id, DEBITO]);

    const apuntes = await q<{ origen: string; categoria_id: string; importe: string }>(
      `select origen::text, categoria_id, importe::text from public.movimientos
        where origen in ('interes_cuota','pago_cuota') order by origen`);
    expect(apuntes.map((a) => a.origen)).toEqual(['interes_cuota', 'pago_cuota']);
    expect(apuntes[0]!.categoria_id).toBe('sys_intereses');
    expect(n(apuntes[0]!.importe)).toBeCloseTo(n(c1.interes), 8);
    expect(n(apuntes[1]!.importe)).toBeCloseTo(n(c1.importe), 8);
  });

  it('sys_intereses SÍ cuenta para estadísticas, a diferencia de sys_ajuste', async () => {
    const f = await uno<{ interes: boolean; ajuste: boolean }>(`
      select (select cuenta_para_stats from public.categorias where id='sys_intereses') interes,
             (select cuenta_para_stats from public.categorias where id='sys_ajuste')    ajuste`);
    expect(f.interes).toBe(true);
    expect(f.ajuste).toBe(false);
  });

  it('sin intereses solo hay un apunte', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,1200,'sys_ocio',date '2026-08-19',12,'sin_interes')`,
      [id, TARJETA]);
    const c1 = await uno<Record<string, string>>(
      'select * from public.cuotas where plan_id=$1 and numero=1', [r.crear_compra_en_cuotas]);

    await q('select public.pagar_cuota($1,$2)', [c1.id, DEBITO]);
    const c = await uno<{ n: number }>(
      `select count(*)::int n from public.movimientos where origen='interes_cuota'`);
    expect(c.n).toBe(0);
  });

  it('pagar las doce deja la deuda en cero', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,3000,'sys_ocio',date '2026-08-19',12,'por_monto_cuota',287.5)`,
      [id, TARJETA]);
    const cuotas = await q<{ id: string }>(
      'select id from public.cuotas where plan_id=$1 order by numero', [r.crear_compra_en_cuotas]);
    for (const c of cuotas) await q('select public.pagar_cuota($1,$2)', [c.id, DEBITO]);

    // Ni un céntimo suelto al final: es la prueba de que el cuadro cuadra.
    expect(await saldo(TARJETA)).toBe('0.00000000');
  });

  it('no se paga dos veces', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,1200,'sys_ocio',date '2026-08-19',12,'sin_interes')`,
      [id, TARJETA]);
    const c1 = await uno<{ id: string }>(
      'select id from public.cuotas where plan_id=$1 and numero=1', [r.crear_compra_en_cuotas]);
    await q('select public.pagar_cuota($1,$2)', [c1.id, DEBITO]);
    await expect(q('select public.pagar_cuota($1,$2)', [c1.id, DEBITO])).rejects.toThrow(/ya está pagada/);
  });

  it('una tarjeta no se paga con otra tarjeta', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,1200,'sys_ocio',date '2026-08-19',12,'sin_interes')`,
      [id, TARJETA]);
    const c1 = await uno<{ id: string }>(
      'select id from public.cuotas where plan_id=$1 and numero=1', [r.crear_compra_en_cuotas]);
    await expect(q('select public.pagar_cuota($1,$2)', [c1.id, TARJETA]))
      .rejects.toThrow(/otra tarjeta/);
  });

  it('los apuntes que genera no se editan a mano', async () => {
    const id = crypto.randomUUID();
    const r = await uno<{ crear_compra_en_cuotas: string }>(
      `select public.crear_compra_en_cuotas($1,$2,1200,'sys_ocio',date '2026-08-19',12,'sin_interes')`,
      [id, TARJETA]);
    const c1 = await uno<{ id: string }>(
      'select id from public.cuotas where plan_id=$1 and numero=1', [r.crear_compra_en_cuotas]);
    await q('select public.pagar_cuota($1,$2)', [c1.id, DEBITO]);

    const pago = await uno<{ id: string }>(
      `select id from public.movimientos where origen='pago_cuota'`);
    await expect(q('select public.borrar_movimiento($1)', [pago.id])).rejects.toThrow(/sistema/i);
    await expect(q('select public.borrar_movimiento($1)', [id])).rejects.toThrow(/sistema/i);
  });
});

// =============================================================================
// La gemela de TypeScript
//
// Es la única regla de dinero duplicada del proyecto. Este bloque es el precio
// que se paga por ella, y hay que pagarlo en cada commit.
// =============================================================================

describe('la vista previa de TypeScript coincide con la de SQL', () => {
  const casos: Array<{
    capital: number; n: number; modo: ModoInteres; valor: number | null; moneda: string; fecha: string;
  }> = [
    { capital: 3000, n: 12, modo: 'por_monto_cuota', valor: 287.5, moneda: 'PEN', fecha: '2026-08-19' },
    { capital: 3000, n: 12, modo: 'sin_interes', valor: null, moneda: 'PEN', fecha: '2026-08-19' },
    { capital: 1000, n: 3, modo: 'por_monto_cuota', valor: 350, moneda: 'PEN', fecha: '2026-01-31' },
    { capital: 999.99, n: 7, modo: 'por_monto_cuota', valor: 160, moneda: 'PEN', fecha: '2026-02-15' },
    { capital: 2499, n: 6, modo: 'por_tasa', valor: 0.45, moneda: 'PEN', fecha: '2026-12-01' },
    { capital: 123456.78, n: 60, modo: 'por_tasa', valor: 0.9, moneda: 'PEN', fecha: '2026-03-03' },
    { capital: 10, n: 2, modo: 'por_monto_cuota', valor: 6, moneda: 'PEN', fecha: '2026-08-24' },
    { capital: 50000, n: 24, modo: 'por_tasa', valor: 0.25, moneda: 'USD', fecha: '2026-06-30' },
    // Sin fracción: el yen y el peso chileno no tienen céntimos.
    { capital: 120000, n: 12, modo: 'por_monto_cuota', valor: 11000, moneda: 'JPY', fecha: '2026-05-10' },
    { capital: 900000, n: 9, modo: 'sin_interes', valor: null, moneda: 'CLP', fecha: '2026-07-07' },
  ];

  for (const c of casos) {
    it(`${c.capital} ${c.moneda} en ${c.n} (${c.modo})`, async () => {
      const sql = await q<Record<string, string>>(
        `select numero, vencimiento::text vencimiento, importe::text importe,
                capital::text capital, interes::text interes, saldo::text saldo
           from public.previsualizar_plan_cuotas($1,$2,$3,$4,24::smallint,$5::date,$6)`,
        [c.capital, c.n, c.modo, c.valor, c.fecha, c.moneda]);

      const ts = previsualizarPlan({
        capital: c.capital, cuotas: c.n, modo: c.modo, valor: c.valor,
        diaPago: 24, fecha: c.fecha, moneda: c.moneda,
      });

      expect(ts.cuotas.length).toBe(sql.length);

      // Cuota a cuota. Divergir en la unidad mínima de la moneda es fallo:
      // comparar solo los totales dejaría pasar dos errores que se cancelan.
      for (let i = 0; i < sql.length; i++) {
        const s = sql[i]!;
        const t = ts.cuotas[i]!;
        const donde = `cuota ${i + 1}`;
        expect(t.vencimiento, `${donde} · vencimiento`).toBe(s.vencimiento);
        expect(n(t.importe), `${donde} · importe`).toBe(n(s.importe));
        expect(n(t.capital), `${donde} · capital`).toBe(n(s.capital));
        expect(n(t.interes), `${donde} · interés`).toBe(n(s.interes));
        expect(n(t.saldo), `${donde} · saldo`).toBe(n(s.saldo));
      }
    });
  }

  it('la gemela también deja la suma de capitales exacta', () => {
    for (const c of casos) {
      const p = previsualizarPlan({
        capital: c.capital, cuotas: c.n, modo: c.modo, valor: c.valor,
        diaPago: 24, fecha: c.fecha, moneda: c.moneda,
      });
      const suma = p.cuotas.reduce((s, x) => s + n(x.capital), 0);
      expect(suma, `${c.capital} ${c.moneda}`).toBeCloseTo(c.capital, 2);
      expect(n(p.cuotas.at(-1)!.saldo)).toBe(0);
    }
  });

  it('y rechaza los mismos datos imposibles que SQL', () => {
    const base = { cuotas: 12, modo: 'por_monto_cuota' as const, diaPago: 24, fecha: '2026-08-19', moneda: 'PEN' };
    expect(() => previsualizarPlan({ ...base, capital: 3000, valor: 100 })).toThrow(/no llega a cubrir/);
    expect(() => previsualizarPlan({ ...base, capital: 3000, valor: 5000 })).toThrow(/imposible/);
    expect(() => previsualizarPlan({ ...base, capital: 3000, cuotas: 1, valor: 500 })).toThrow(/de 2 a 60/);
  });

  it('la tasa que despeja coincide con la de SQL', async () => {
    for (const [capital, cuota, cuotas] of [[3000, 287.5, 12], [1000, 350, 3], [50000, 2500, 24]] as const) {
      const sql = await uno<{ t: string }>(
        'select public.tem_desde_cuota($1,$2,$3) t', [capital, cuota, cuotas]);
      expect(temDesdeCuota(capital, cuota, cuotas)).toBeCloseTo(n(sql.t), 12);
    }
  });
});

describe('las dos implementaciones coinciden también al azar', () => {
  it('120 planes generados aleatoriamente, cuota a cuota', async () => {
    // Los casos escritos a mano prueban lo que uno ya sospecha. Esto prueba lo
    // que no se le ocurrió a nadie, que es donde vive una divergencia de
    // redondeo: solo aparece cuando el importe cae justo en el límite.
    let semilla = 20260819;
    const aleatorio = () => {
      // Generador propio y determinista: un fallo tiene que poder reproducirse.
      semilla = (semilla * 1103515245 + 12345) % 2147483648;
      return semilla / 2147483648;
    };

    const monedas = ['PEN', 'USD', 'JPY', 'CLP'];
    let comparadas = 0;

    for (let caso = 0; caso < 120; caso++) {
      const moneda = monedas[Math.floor(aleatorio() * monedas.length)]!;
      const sinFraccion = moneda === 'JPY' || moneda === 'CLP';
      const capital = sinFraccion
        ? Math.floor(aleatorio() * 900000) + 1000
        : Math.round((aleatorio() * 9000 + 10) * 100) / 100;
      const cuotas = Math.floor(aleatorio() * 35) + 2;
      const tea = Math.round(aleatorio() * 120) / 100; // 0 % a 120 % anual
      const dia = Math.floor(aleatorio() * 31) + 1;
      const mes = Math.floor(aleatorio() * 12) + 1;
      const dia2 = Math.floor(aleatorio() * 28) + 1;
      const fecha = `2026-${String(mes).padStart(2, '0')}-${String(dia2).padStart(2, '0')}`;

      const sql = await q<Record<string, string>>(
        `select numero, vencimiento::text vencimiento, importe::text importe,
                capital::text capital, interes::text interes, saldo::text saldo
           from public.previsualizar_plan_cuotas($1,$2,'por_tasa',$3,$4::smallint,$5::date,$6)`,
        [capital, cuotas, tea, dia, fecha, moneda]);

      const ts = previsualizarPlan({
        capital, cuotas, modo: 'por_tasa', valor: tea, diaPago: dia, fecha, moneda,
      });

      const contexto = `${capital} ${moneda} × ${cuotas} · TEA ${tea} · ${fecha} · día ${dia}`;
      expect(ts.cuotas.length, contexto).toBe(sql.length);

      for (let i = 0; i < sql.length; i++) {
        const s = sql[i]!;
        const t = ts.cuotas[i]!;
        expect(t.vencimiento, `${contexto} · cuota ${i + 1} vencimiento`).toBe(s.vencimiento);
        expect(n(t.importe), `${contexto} · cuota ${i + 1} importe`).toBe(n(s.importe));
        expect(n(t.capital), `${contexto} · cuota ${i + 1} capital`).toBe(n(s.capital));
        expect(n(t.interes), `${contexto} · cuota ${i + 1} interés`).toBe(n(s.interes));
        comparadas++;
      }
    }

    expect(comparadas).toBeGreaterThan(1500);
  }, 120_000);
});
