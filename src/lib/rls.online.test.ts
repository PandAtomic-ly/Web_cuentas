/**
 * Prioridad 3 de CONTRATOS.md: la RLS, con dos usuarios REALES.
 *
 * Corre contra el proyecto de Supabase de desarrollo:
 *
 *     npm run test:rls
 *
 * No entra en `npm test` porque necesita red. Y **no usa `service_role`**: esa
 * clave salta exactamente lo que se quiere probar. Cada usuario trabaja con su
 * propia sesión, igual que en el navegador de alguien.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { completarAlta, leerPerfil, registrar, acceder } from './cuenta';

config({ path: '.env.local', quiet: true });

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Correos deterministas: el proyecto de desarrollo no acumula un usuario nuevo
// en cada ejecución. Si ya existen, se entra en lugar de registrarse.
// El dominio no es `example.com`: Supabase lo rechaza como correo inválido.
const CUENTAS = [
  { correo: 'ana@tino-pruebas.dev', pass: 'contrasena-de-prueba-1' },
  { correo: 'beto@tino-pruebas.dev', pass: 'contrasena-de-prueba-2' },
] as const;

interface Usuario {
  db: SupabaseClient;
  id: string;
  cuentaId: string;
}

const usuarios: Usuario[] = [];
/** Sin sesión: es como llega alguien que solo tiene la clave pública. */
let anonimo: SupabaseClient;

async function preparar(correo: string, pass: string): Promise<Usuario> {
  const db = createClient(URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let r = await registrar(db, correo, pass);
  if (!r.ok && r.motivo === 'correo_ya_registrado') r = await acceder(db, correo, pass);
  if (!r.ok) throw new Error(`no se pudo preparar ${correo}: ${r.motivo}`);

  const { estado } = await leerPerfil(db);
  if (estado !== 'presente') {
    const alta = await completarAlta(db, { nombre: correo.split('@')[0]!, monedaPrincipal: 'PEN' });
    if (!alta.ok) throw new Error(`alta de ${correo}: ${alta.motivo}`);
  }

  // Datos de trabajo propios, borrados y rehechos en cada ejecución.
  await db.from('cuentas').delete().eq('propietario', r.valor.id);
  const { data, error } = await db
    .from('cuentas')
    .insert({ propietario: r.valor.id, nombre: 'Débito', tipo: 'debit', moneda: 'PEN', saldo: 1000 })
    .select('id')
    .single();
  if (error) throw new Error(`cuenta de ${correo}: ${error.message}`);

  return { db, id: r.valor.id, cuentaId: data.id };
}

beforeAll(async () => {
  if (!URL || !ANON) throw new Error('Falta .env.local');
  for (const c of CUENTAS) usuarios.push(await preparar(c.correo, c.pass));
  anonimo = createClient(URL, ANON, { auth: { persistSession: false } });
}, 60_000);

afterAll(async () => {
  for (const u of usuarios) {
    await u.db.from('cuentas').delete().eq('propietario', u.id);
    await u.db.auth.signOut();
  }
});

const ana = () => usuarios[0]!;
const beto = () => usuarios[1]!;

describe('los dos usuarios existen y son distintos', () => {
  it('cada uno tiene su id y su perfil', async () => {
    expect(ana().id).not.toBe(beto().id);
    const p = await leerPerfil(ana().db);
    expect(p.estado).toBe('presente');
    expect(p.perfil!.id).toBe(ana().id);
  });

  it('cada perfil trae su propio código de invitación', async () => {
    const a = await leerPerfil(ana().db);
    const b = await leerPerfil(beto().db);
    expect(a.perfil!.codigo_invitacion).toBeTruthy();
    expect(a.perfil!.codigo_invitacion).not.toBe(b.perfil!.codigo_invitacion);
  });
});

describe('ningún usuario ve una fila del otro', () => {
  it('las cuentas de Beto no existen para Ana', async () => {
    const { data } = await ana().db.from('cuentas').select('id, nombre');
    expect(data!.every((c) => c.id !== beto().cuentaId)).toBe(true);
    expect(data!.length).toBe(1);
  });

  it('pedir la cuenta de Beto por su id devuelve cero filas, no un error', async () => {
    // Cero filas y no «prohibido»: la RLS no confirma que la fila exista.
    const { data } = await ana().db.from('cuentas').select('id').eq('id', beto().cuentaId);
    expect(data).toEqual([]);
  });

  it('el perfil de Beto no se lee desde Ana', async () => {
    const { data } = await ana().db.from('perfiles').select('id').eq('id', beto().id);
    expect(data).toEqual([]);
  });

  it('las cuatro tablas de datos solo devuelven lo propio', async () => {
    for (const t of ['cuentas', 'movimientos', 'planes_cuotas', 'cuotas', 'presupuestos']) {
      const { data, error } = await ana().db.from(t).select('propietario');
      expect(error, `${t} devolvió error`).toBeNull();
      expect(data!.every((f) => f.propietario === ana().id), `${t} filtró mal`).toBe(true);
    }
  });
});

describe('ningún usuario escribe sobre una fila del otro', () => {
  it('actualizar la cuenta de Beto desde Ana no afecta a ninguna fila', async () => {
    const antes = await beto().db.from('cuentas').select('nombre').eq('id', beto().cuentaId).single();
    await ana().db.from('cuentas').update({ nombre: 'secuestrada' }).eq('id', beto().cuentaId);
    const despues = await beto().db.from('cuentas').select('nombre').eq('id', beto().cuentaId).single();
    expect(despues.data!.nombre).toBe(antes.data!.nombre);
  });

  it('borrar la cuenta de Beto desde Ana no borra nada', async () => {
    await ana().db.from('cuentas').delete().eq('id', beto().cuentaId);
    const { data } = await beto().db.from('cuentas').select('id').eq('id', beto().cuentaId);
    expect(data!.length).toBe(1);
  });

  it('insertar una cuenta a nombre de Beto se rechaza', async () => {
    const { error } = await ana()
      .db.from('cuentas')
      .insert({ propietario: beto().id, nombre: 'Colada', tipo: 'cash', moneda: 'PEN' });
    expect(error).not.toBeNull();
  });

  it('insertar un perfil a nombre de otro se rechaza', async () => {
    const { error } = await ana()
      .db.from('perfiles')
      .insert({ id: beto().id, nombre: 'Falso', moneda_principal: 'PEN' });
    expect(error).not.toBeNull();
  });
});

describe('el cliente nunca escribe un saldo', () => {
  it('ni siquiera en su propia cuenta', async () => {
    const antes = await ana().db.from('cuentas').select('saldo').eq('id', ana().cuentaId).single();
    const { error } = await ana()
      .db.from('cuentas')
      .update({ saldo: 999999 })
      .eq('id', ana().cuentaId);
    const despues = await ana().db.from('cuentas').select('saldo').eq('id', ana().cuentaId).single();

    expect(error).not.toBeNull();
    expect(Number(despues.data!.saldo)).toBe(Number(antes.data!.saldo));
  });

  it('renombrarla sí se puede: el privilegio es por columna, no por tabla', async () => {
    const { error } = await ana()
      .db.from('cuentas')
      .update({ nombre: 'Débito principal' })
      .eq('id', ana().cuentaId);
    expect(error).toBeNull();
  });
});

describe('el dinero en movimiento solo se escribe por funciones', () => {
  it('insertar un movimiento a mano se rechaza', async () => {
    const { error } = await ana().db.from('movimientos').insert({
      propietario: ana().id,
      tipo: 'expense',
      importe: 50,
      moneda: 'PEN',
      cuenta_origen: ana().cuentaId,
      categoria_id: 'sys_comida',
      fecha: '2026-08-19',
    });
    expect(error).not.toBeNull();
  });

  it('lo mismo con planes y cuotas', async () => {
    for (const t of ['planes_cuotas', 'cuotas']) {
      const { error } = await ana().db.from(t).insert({ propietario: ana().id });
      expect(error, `${t} aceptó una escritura directa`).not.toBeNull();
    }
  });
});

describe('los catálogos y los eventos', () => {
  it('las monedas se leen sin sesión: hacen falta en el alta', async () => {
    const { data, error } = await anonimo.from('monedas').select('codigo');
    expect(error).toBeNull();
    expect(data!.length).toBe(26);
  });

  it('las categorías de sistema se leen con sesión, y son 16', async () => {
    const { data, error } = await ana().db.from('categorias').select('id');
    expect(error).toBeNull();
    expect(data!.length).toBe(16);
  });

  it('nadie escribe un catálogo', async () => {
    const { error } = await ana()
      .db.from('categorias')
      .insert({ id: 'sys_colada', nombre: 'X', icono_clave: 'x', color_hex: 'FFFFFF' });
    expect(error).not.toBeNull();
  });

  it('una categoría propia sí, y solo con prefijo custom_', async () => {
    const id = `custom_${crypto.randomUUID()}`;
    const ok = await ana().db.from('categorias').insert({
      id,
      propietario: ana().id,
      nombre: 'Mascotas',
      icono_clave: 'pet',
      color_hex: 'FFC46B',
      para_gasto: true,
    });
    expect(ok.error).toBeNull();

    // Y Beto no la ve.
    const { data } = await beto().db.from('categorias').select('id').eq('id', id);
    expect(data).toEqual([]);

    await ana().db.from('categorias').delete().eq('id', id);
  });

  it('los eventos se escriben y no se leen', async () => {
    const escritura = await ana().db.from('eventos').insert({
      propietario: ana().id,
      nombre: 'registro_completado',
      props: { origen: 'test' },
    });
    expect(escritura.error).toBeNull();

    const lectura = await ana().db.from('eventos').select('id');
    expect(lectura.error ?? lectura.data).not.toEqual(expect.arrayContaining([expect.anything()]));
  });

  it('sin sesión no se ve nada de nadie', async () => {
    for (const t of ['cuentas', 'perfiles', 'movimientos', 'presupuestos']) {
      const { data } = await anonimo.from(t).select('*').limit(1);
      expect(data ?? [], `${t} devolvió filas sin sesión`).toEqual([]);
    }
  });
});
