/**
 * Acceso, registro y alta.
 *
 * Sin interfaz: aquí está el contrato de datos de cada operación, que es lo que
 * `handoff-v2/FLUJOS.md` §2 y §3 describen. Las pantallas vienen después del
 * sistema de diseño.
 */

import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { EstadoPerfil } from './arranque';

export interface Perfil {
  id: string;
  nombre: string;
  moneda_principal: string;
  codigo_invitacion: string;
  invitado_por: string | null;
}

export type Resultado<T> = { ok: true; valor: T } | { ok: false; motivo: MotivoError };

export type MotivoError =
  | 'correo_invalido'
  | 'contrasena_corta'
  | 'correo_ya_registrado'
  | 'credenciales_incorrectas'
  | 'nombre_vacio'
  | 'moneda_invalida'
  | 'sin_sesion'
  | 'red'
  | 'desconocido';

/** Mínimo 8. Nada más: las reglas de complejidad cuestan altas y no dan seguridad real. */
export const LARGO_MINIMO_CONTRASENA = 8;

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Se normaliza antes de mandarlo: los correos no distinguen mayúsculas. */
export function normalizarCorreo(correo: string): string {
  return (correo ?? '').trim().toLowerCase();
}

export function validarCorreo(correo: string): boolean {
  return CORREO.test(normalizarCorreo(correo));
}

export function validarContrasena(c: string): boolean {
  return (c ?? '').length >= LARGO_MINIMO_CONTRASENA;
}

/**
 * Traduce el error de Supabase a un motivo nuestro.
 *
 * Existe para que ninguna pantalla lea un mensaje en inglés del proveedor, y
 * para que el evento de error lleve un motivo estable — nunca el correo.
 */
function motivoDe(mensaje: string | undefined): MotivoError {
  const m = (mensaje ?? '').toLowerCase();
  if (m.includes('already registered') || m.includes('already been registered')) {
    return 'correo_ya_registrado';
  }
  if (m.includes('invalid login') || m.includes('invalid credentials')) {
    return 'credenciales_incorrectas';
  }
  if (m.includes('password')) return 'contrasena_corta';
  if (m.includes('email')) return 'correo_invalido';
  if (m.includes('fetch') || m.includes('network')) return 'red';
  return 'desconocido';
}

// -----------------------------------------------------------------------------
// Registro y acceso
// -----------------------------------------------------------------------------

/**
 * Registro en UN solo paso, sin verificación de correo bloqueante.
 *
 * Es la mitigación del riesgo alto del plan §9: el muro de registro mata la
 * difusión boca a boca. Alguien tiene que poder anotar su primer gasto sin
 * salir a buscar un correo.
 *
 * Crea el usuario, no el perfil: el perfil se escribe al terminar el alta, y
 * quien tiene sesión sin perfil está a medio registrar — que es justo el número
 * crítico del §3.2.
 */
export async function registrar(
  db: SupabaseClient,
  correo: string,
  contrasena: string,
): Promise<Resultado<User>> {
  if (!validarCorreo(correo)) return { ok: false, motivo: 'correo_invalido' };
  if (!validarContrasena(contrasena)) return { ok: false, motivo: 'contrasena_corta' };

  const { data, error } = await db.auth.signUp({
    email: normalizarCorreo(correo),
    password: contrasena,
  });

  if (error) return { ok: false, motivo: motivoDe(error.message) };
  if (!data.user) return { ok: false, motivo: 'desconocido' };
  return { ok: true, valor: data.user };
}

export async function acceder(
  db: SupabaseClient,
  correo: string,
  contrasena: string,
): Promise<Resultado<User>> {
  if (!validarCorreo(correo)) return { ok: false, motivo: 'correo_invalido' };

  const { data, error } = await db.auth.signInWithPassword({
    email: normalizarCorreo(correo),
    password: contrasena,
  });

  if (error) return { ok: false, motivo: motivoDe(error.message) };
  if (!data.user) return { ok: false, motivo: 'desconocido' };
  return { ok: true, valor: data.user };
}

export async function salir(db: SupabaseClient): Promise<void> {
  await db.auth.signOut();
}

// -----------------------------------------------------------------------------
// Perfil
// -----------------------------------------------------------------------------

/**
 * Lee el perfil de quien tiene la sesión.
 *
 * Devuelve el estado en TRES valores, no dos: quien llama tiene que poder
 * distinguir «todavía no sé» de «no hay». Ver `arranque.ts`.
 */
export async function leerPerfil(
  db: SupabaseClient,
): Promise<{ estado: EstadoPerfil; perfil: Perfil | null }> {
  const { data: sesion } = await db.auth.getUser();
  if (!sesion.user) return { estado: 'ausente', perfil: null };

  const { data, error } = await db
    .from('perfiles')
    .select('id, nombre, moneda_principal, codigo_invitacion, invitado_por')
    .eq('id', sesion.user.id)
    .maybeSingle();

  // Un fallo de red NO es «no hay perfil»: es «todavía no sé». Confundirlos es
  // exactamente lo que manda al alta a alguien que la hizo hace un año.
  if (error) return { estado: 'cargando', perfil: null };
  return data ? { estado: 'presente', perfil: data as Perfil } : { estado: 'ausente', perfil: null };
}

export interface DatosAlta {
  nombre: string;
  monedaPrincipal: string;
  /** Opcional: se puede salir del alta sin crear ninguna cuenta. */
  codigoInvitacion?: string;
}

/**
 * Cierra el alta escribiendo el perfil.
 *
 * **Existir en `perfiles` ES haber completado el alta.** No hay bandera aparte
 * que pueda desincronizarse.
 */
export async function completarAlta(
  db: SupabaseClient,
  datos: DatosAlta,
): Promise<Resultado<Perfil>> {
  const nombre = (datos.nombre ?? '').trim();
  if (!nombre) return { ok: false, motivo: 'nombre_vacio' };
  if (!/^[A-Z]{3}$/.test(datos.monedaPrincipal ?? '')) {
    return { ok: false, motivo: 'moneda_invalida' };
  }

  const { data: sesion } = await db.auth.getUser();
  if (!sesion.user) return { ok: false, motivo: 'sin_sesion' };

  // Quién invitó a quién es lo único que sostiene el factor K del §3.2, y no se
  // puede calcular retroactivamente: si no se escribe aquí, se pierde.
  let invitadoPor: string | null = null;
  if (datos.codigoInvitacion) {
    const { data } = await db
      .from('perfiles')
      .select('id')
      .eq('codigo_invitacion', datos.codigoInvitacion.trim().toUpperCase())
      .maybeSingle();
    invitadoPor = data?.id ?? null;
  }

  const { data, error } = await db
    .from('perfiles')
    .insert({
      id: sesion.user.id,
      nombre,
      moneda_principal: datos.monedaPrincipal,
      invitado_por: invitadoPor,
    })
    .select('id, nombre, moneda_principal, codigo_invitacion, invitado_por')
    .single();

  if (error) return { ok: false, motivo: motivoDe(error.message) };
  return { ok: true, valor: data as Perfil };
}
