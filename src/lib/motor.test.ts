/**
 * Prioridad 1 y 2 de CONTRATOS.md: la cascada de un movimiento.
 *
 * Corre sobre PGlite —Postgres compilado a WASM— con las migraciones reales
 * aplicadas de cero. Dos segundos y sin red, que es lo que hace posible correr
 * esto en cada cambio.
 *
 * `auth.uid()` es un simulacro que lee un ajuste de sesión, así que aquí NO se
 * prueba la RLS: eso son los tests online, con dos usuarios de verdad. Lo que sí
 * se prueba es todo lo demás, que es donde viven los bugs silenciosos.
 */

import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

let db: PGlite;

const ANA = '11111111-1111-1111-1111-111111111111';
const BETO = '22222222-2222-2222-2222-222222222222';

/** Ejecuta como un usuario concreto: es lo que ve `auth.uid()`. */
async function como<T = unknown>(usuario: string, sql: string, params: unknown[] = []) {
  await db.exec(`set request.jwt.claim.sub = '${usuario}'`);
  return db.query<T>(sql, params);
}

const uno = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
  (await como<T>(ANA, sql, params)).rows[0]!;

/** El saldo tal cual, como texto: comparar dinero en float sería el bug. */
const saldo = async (cuenta: string): Promise<string> =>
  (await uno<{ saldo: string }>('select saldo::text from public.cuentas where id = $1', [cuenta]))
    .saldo;

const CUENTAS = {
  debito: 'aaaa0000-0000-0000-0000-000000000001',
  ahorro: 'aaaa0000-0000-0000-0000-000000000002',
  dolares: 'aaaa0000-0000-0000-0000-000000000003',
  tarjeta: 'aaaa0000-0000-0000-0000-000000000004',
  yenes: 'aaaa0000-0000-0000-0000-000000000005',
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

  for (const f of readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join('supabase/migrations', f), 'utf8'));
  }

  await db.exec(`
    insert into auth.users (id) values ('${ANA}'), ('${BETO}');
    insert into public.perfiles (id, nombre, moneda_principal) values
      ('${ANA}', 'Ana', 'PEN'), ('${BETO}', 'Beto', 'PEN');
  `);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    delete from public.movimientos;
    delete from public.cuentas;
    insert into public.cuentas (id, propietario, nombre, tipo, moneda, saldo) values
      ('${CUENTAS.debito}',  '${ANA}', 'Débito',  'debit',   'PEN', 1000),
      ('${CUENTAS.ahorro}',  '${ANA}', 'Ahorros', 'savings', 'PEN', 500),
      ('${CUENTAS.dolares}', '${ANA}', 'Dólares', 'savings', 'USD', 200),
      ('${CUENTAS.yenes}',   '${ANA}', 'Yenes',   'cash',    'JPY', 10000);
    insert into public.cuentas (id, propietario, nombre, tipo, moneda, saldo, limite, dia_pago)
      values ('${CUENTAS.tarjeta}', '${ANA}', 'Visa', 'credit', 'PEN', 0, 15000, 24);
  `);
});

const crear = (args: {
  id?: string;
  tipo: 'income' | 'expense' | 'transfer';
  importe: number | string;
  fecha?: string;
  origen?: string | null;
  destino?: string | null;
  categoria?: string | null;
  importeDestino?: number | string | null;
  usuario?: string;
}) =>
  como(args.usuario ?? ANA, 'select public.crear_movimiento($1,$2,$3,$4,$5,$6,$7,$8) id', [
    args.id ?? crypto.randomUUID(),
    args.tipo,
    args.importe,
    args.fecha ?? '2026-08-19',
    args.origen ?? null,
    args.destino ?? null,
    args.categoria ?? null,
    args.importeDestino ?? null,
  ]);

// -----------------------------------------------------------------------------

describe('aplicar y revertir se cancelan exactamente', () => {
  const casos = [
    { nombre: 'gasto', tipo: 'expense' as const, origen: CUENTAS.debito, categoria: 'sys_comida' },
    { nombre: 'ingreso', tipo: 'income' as const, destino: CUENTAS.debito, categoria: 'sys_salario' },
    {
      nombre: 'transferencia',
      tipo: 'transfer' as const,
      origen: CUENTAS.debito,
      destino: CUENTAS.ahorro,
    },
    {
      nombre: 'gasto con tarjeta',
      tipo: 'expense' as const,
      origen: CUENTAS.tarjeta,
      categoria: 'sys_ocio',
    },
  ];

  for (const caso of casos) {
    it(`crear y borrar un ${caso.nombre} deja los saldos idénticos`, async () => {
      const antes = await Promise.all(Object.values(CUENTAS).map(saldo));

      const id = crypto.randomUUID();
      await crear({ ...caso, id, importe: '123.45' });
      const durante = await Promise.all(Object.values(CUENTAS).map(saldo));
      expect(durante).not.toEqual(antes); // el test sirve de algo

      await como(ANA, 'select public.borrar_movimiento($1)', [id]);
      const despues = await Promise.all(Object.values(CUENTAS).map(saldo));
      expect(despues).toEqual(antes);
    });
  }

  it('la transferencia entre monedas también se cancela exacta', async () => {
    const antes = await Promise.all(Object.values(CUENTAS).map(saldo));
    const id = crypto.randomUUID();
    await crear({
      id,
      tipo: 'transfer',
      importe: '380',
      origen: CUENTAS.debito,
      destino: CUENTAS.dolares,
      importeDestino: '100',
    });
    expect(await saldo(CUENTAS.debito)).toBe('620.00000000');
    expect(await saldo(CUENTAS.dolares)).toBe('300.00000000');

    await como(ANA, 'select public.borrar_movimiento($1)', [id]);
    expect(await Promise.all(Object.values(CUENTAS).map(saldo))).toEqual(antes);
  });

  it('editar cambiando importe, cuenta, categoría y fecha no deja restos', async () => {
    const antes = await Promise.all(Object.values(CUENTAS).map(saldo));
    const id = crypto.randomUUID();

    await crear({ id, tipo: 'expense', importe: '99.99', origen: CUENTAS.debito, categoria: 'sys_comida' });
    await como(ANA, 'select public.editar_movimiento($1,$2,$3,$4,$5,$6,$7)', [
      id, 'expense', '250.50', '2026-07-03', CUENTAS.tarjeta, null, 'sys_ropa',
    ]);

    expect(await saldo(CUENTAS.debito)).toBe('1000.00000000'); // revertido entero
    expect(await saldo(CUENTAS.tarjeta)).toBe('250.50000000'); // deuda nueva

    await como(ANA, 'select public.borrar_movimiento($1)', [id]);
    expect(await Promise.all(Object.values(CUENTAS).map(saldo))).toEqual(antes);
  });

  it('editar cien veces no acumula ni un céntimo de deriva', async () => {
    const id = crypto.randomUUID();
    await crear({ id, tipo: 'expense', importe: '33.33', origen: CUENTAS.debito, categoria: 'sys_comida' });
    for (let i = 0; i < 100; i++) {
      await como(ANA, 'select public.editar_movimiento($1,$2,$3,$4,$5,$6,$7)', [
        id, 'expense', i % 2 ? '33.33' : '77.77', '2026-08-19', CUENTAS.debito, null, 'sys_comida',
      ]);
    }
    await como(ANA, 'select public.borrar_movimiento($1)', [id]);
    expect(await saldo(CUENTAS.debito)).toBe('1000.00000000');
  });
});

describe('en una tarjeta de crédito la aritmética se invierte', () => {
  it('un gasto con la tarjeta SUBE la deuda', async () => {
    await crear({ tipo: 'expense', importe: '300', origen: CUENTAS.tarjeta, categoria: 'sys_ocio' });
    expect(await saldo(CUENTAS.tarjeta)).toBe('300.00000000');
  });

  it('pagar la tarjeta baja el débito Y baja la deuda', async () => {
    await crear({ tipo: 'expense', importe: '300', origen: CUENTAS.tarjeta, categoria: 'sys_ocio' });
    await crear({ tipo: 'transfer', importe: '200', origen: CUENTAS.debito, destino: CUENTAS.tarjeta });
    expect(await saldo(CUENTAS.debito)).toBe('800.00000000');
    expect(await saldo(CUENTAS.tarjeta)).toBe('100.00000000');
  });

  it('un ingreso a una cuenta normal sube el saldo', async () => {
    await crear({ tipo: 'income', importe: '450', destino: CUENTAS.debito, categoria: 'sys_salario' });
    expect(await saldo(CUENTAS.debito)).toBe('1450.00000000');
  });

  it('una transferencia entre cuentas normales: uno baja, otro sube', async () => {
    await crear({ tipo: 'transfer', importe: '150', origen: CUENTAS.debito, destino: CUENTAS.ahorro });
    expect(await saldo(CUENTAS.debito)).toBe('850.00000000');
    expect(await saldo(CUENTAS.ahorro)).toBe('650.00000000');
  });
});

describe('el ajuste de saldo', () => {
  it('cuadra el saldo hacia arriba y hacia abajo', async () => {
    await como(ANA, 'select public.ajustar_saldo($1, $2)', [CUENTAS.debito, '1234.56']);
    expect(await saldo(CUENTAS.debito)).toBe('1234.56000000');

    await como(ANA, 'select public.ajustar_saldo($1, $2)', [CUENTAS.debito, '900']);
    expect(await saldo(CUENTAS.debito)).toBe('900.00000000');
  });

  it('en una tarjeta cuadra la DEUDA, no el saldo disponible', async () => {
    await como(ANA, 'select public.ajustar_saldo($1, $2)', [CUENTAS.tarjeta, '820']);
    expect(await saldo(CUENTAS.tarjeta)).toBe('820.00000000');
  });

  it('usa la pseudo-categoría, y esa queda fuera de las estadísticas', async () => {
    await como(ANA, 'select public.ajustar_saldo($1, $2)', [CUENTAS.debito, '1500']);
    const m = await uno<{ categoria_id: string; origen: string; cuenta_para_stats: boolean }>(`
      select m.categoria_id, m.origen::text, c.cuenta_para_stats
        from public.movimientos m join public.categorias c on c.id = m.categoria_id
       where m.origen = 'ajuste'`);
    expect(m.categoria_id).toBe('sys_ajuste');
    expect(m.cuenta_para_stats).toBe(false);
  });

  it('escribe ultima_conciliacion, que en v1 nadie rellenaba', async () => {
    await como(ANA, 'select public.ajustar_saldo($1, $2)', [CUENTAS.debito, '1500']);
    const c = await uno<{ ultima_conciliacion: string | null }>(
      'select ultima_conciliacion from public.cuentas where id = $1', [CUENTAS.debito]);
    expect(c.ultima_conciliacion).not.toBeNull();
  });

  it('si no hay diferencia no crea nada', async () => {
    const r = await uno<{ ajustar_saldo: string | null }>(
      'select public.ajustar_saldo($1, $2)', [CUENTAS.debito, '1000']);
    expect(r.ajustar_saldo).toBeNull();
    const n = await uno<{ n: number }>('select count(*)::int n from public.movimientos');
    expect(n.n).toBe(0);
  });

  it('el umbral sale de la moneda: en yenes medio céntimo no existe', async () => {
    // 0.4 yenes está por debajo de media unidad mínima: no es un ajuste real.
    const nada = await uno<{ ajustar_saldo: string | null }>(
      'select public.ajustar_saldo($1, $2)', [CUENTAS.yenes, '10000.4']);
    expect(nada.ajustar_saldo).toBeNull();

    const algo = await uno<{ ajustar_saldo: string | null }>(
      'select public.ajustar_saldo($1, $2)', [CUENTAS.yenes, '10001']);
    expect(algo.ajustar_saldo).not.toBeNull();
    expect(await saldo(CUENTAS.yenes)).toBe('10001.00000000');
  });

  it('un ajuste se revierte como cualquier otro movimiento', async () => {
    const r = await uno<{ ajustar_saldo: string }>(
      'select public.ajustar_saldo($1, $2)', [CUENTAS.debito, '1500']);
    // Pero NO a mano: lo generó el sistema.
    await expect(
      como(ANA, 'select public.borrar_movimiento($1)', [r.ajustar_saldo]),
    ).rejects.toThrow(/sistema/i);
  });
});

describe('los decimales los manda la moneda', () => {
  it('un gasto en yenes se redondea a cero decimales', async () => {
    await crear({ tipo: 'expense', importe: '123.6', origen: CUENTAS.yenes, categoria: 'sys_comida' });
    expect(await saldo(CUENTAS.yenes)).toBe('9876.00000000');
  });

  it('un gasto en soles se redondea a dos', async () => {
    await crear({ tipo: 'expense', importe: '10.005', origen: CUENTAS.debito, categoria: 'sys_comida' });
    expect(await saldo(CUENTAS.debito)).toBe('989.99000000');
  });
});

describe('el día de vencimiento se recorta a 1–28', () => {
  it('un día 31 en febrero no desborda al mes siguiente', async () => {
    const r = await uno<{ d: string }>(
      `select public.proximo_dia_pago(31::smallint, date '2026-02-01')::text d`);
    expect(r.d).toBe('2026-02-28');
  });

  it('si el día de este mes ya pasó, va al siguiente', async () => {
    const r = await uno<{ d: string }>(
      `select public.proximo_dia_pago(5::smallint, date '2026-08-19')::text d`);
    expect(r.d).toBe('2026-09-05');
  });

  it('el mismo día de hoy cuenta como hoy, no como el mes que viene', async () => {
    const r = await uno<{ d: string }>(
      `select public.proximo_dia_pago(19::smallint, date '2026-08-19')::text d`);
    expect(r.d).toBe('2026-08-19');
  });

  it('con el día ya recortado, sumar doce meses no salta ninguno', async () => {
    const r = await como<{ d: string }>(ANA, `
      select (public.proximo_dia_pago(31::smallint, date '2026-01-01')
              + (n || ' month')::interval)::date::text d
        from generate_series(0, 11) n`);
    expect(r.rows.map((x) => x.d)).toEqual([
      '2026-01-28', '2026-02-28', '2026-03-28', '2026-04-28',
      '2026-05-28', '2026-06-28', '2026-07-28', '2026-08-28',
      '2026-09-28', '2026-10-28', '2026-11-28', '2026-12-28',
    ]);
  });
});

describe('lo que la función tiene que rechazar', () => {
  it('un importe de cero o negativo', async () => {
    for (const importe of ['0', '-5']) {
      await expect(
        crear({ tipo: 'expense', importe, origen: CUENTAS.debito, categoria: 'sys_comida' }),
      ).rejects.toThrow(/mayor que cero/);
    }
  });

  it('una cuenta que no es tuya se comporta como si no existiera', async () => {
    await expect(
      crear({ usuario: BETO, tipo: 'expense', importe: '10', origen: CUENTAS.debito, categoria: 'sys_comida' }),
    ).rejects.toThrow(/no existe/i);
  });

  it('elegir a mano la categoría de ajuste', async () => {
    await expect(
      crear({ tipo: 'expense', importe: '10', origen: CUENTAS.debito, categoria: 'sys_ajuste' }),
    ).rejects.toThrow(/sistema/i);
  });

  it('una categoría de ingreso en un gasto', async () => {
    await expect(
      crear({ tipo: 'expense', importe: '10', origen: CUENTAS.debito, categoria: 'sys_salario' }),
    ).rejects.toThrow(/no es de gasto/);
  });

  it('una transferencia entre monedas sin el importe de destino', async () => {
    await expect(
      crear({ tipo: 'transfer', importe: '380', origen: CUENTAS.debito, destino: CUENTAS.dolares }),
    ).rejects.toThrow(/moneda de destino/);
  });

  it('una transferencia a la misma cuenta', async () => {
    await expect(
      crear({ tipo: 'transfer', importe: '10', origen: CUENTAS.debito, destino: CUENTAS.debito }),
    ).rejects.toThrow();
  });
});

describe('la cola optimista no cobra dos veces', () => {
  it('crear_movimiento es idempotente sobre el id', async () => {
    const id = crypto.randomUUID();
    const args = { id, tipo: 'expense' as const, importe: '75', origen: CUENTAS.debito, categoria: 'sys_comida' };

    await crear(args);
    await crear(args); // el reintento al volver la señal
    await crear(args);

    expect(await saldo(CUENTAS.debito)).toBe('925.00000000');
    const n = await uno<{ n: number }>('select count(*)::int n from public.movimientos');
    expect(n.n).toBe(1);
  });
});

describe('una transferencia no pide categoría', () => {
  it('se le asigna sys_transferencia aunque le pasen otra', async () => {
    await crear({
      tipo: 'transfer', importe: '50',
      origen: CUENTAS.debito, destino: CUENTAS.ahorro, categoria: 'sys_comida',
    });
    const m = await uno<{ categoria_id: string }>(
      'select categoria_id from public.movimientos limit 1');
    expect(m.categoria_id).toBe('sys_transferencia');
  });
});
