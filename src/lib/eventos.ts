/**
 * Telemetría de producto.
 *
 * Cubre lo que los datos financieros no pueden contar. El número que más
 * importa hoy —cuántos abren el enlace y no llegan a registrarse— **el SQL
 * sobre movimientos no lo ve**, porque quien abandona no deja ninguna fila.
 *
 * REGLA QUE NO SE NEGOCIA: aquí no entra un importe, ni una nota, ni el nombre
 * de una categoría propia, ni un correo. Que una métrica sea técnicamente
 * posible no la hace correcta. Ver PLAN-MAESTRO.md §8.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type NombreEvento =
  // el embudo de registro, que es el riesgo alto del §9
  | 'registro_visto'
  | 'registro_enviado'
  | 'registro_error'
  | 'registro_completado'
  | 'alta_empezada'
  | 'alta_completada'
  // adopción
  | 'pwa_instalada'
  | 'invitacion_aceptada'
  | 'movimiento_registrado'
  | 'compra_en_cuotas'
  | 'ajuste_de_saldo';

/** Valores simples y anónimos. Nada de importes ni texto libre de la persona. */
export type Props = Record<string, string | number | boolean | null>;

const CLAVE_SESION = 'tino.sesion_anon';

/**
 * Un identificador de navegador que vive antes de que exista un usuario.
 *
 * Sin él no se puede responder «de cien que abrieron el enlace, cuántos se
 * registraron», que es la pregunta que decide si el problema es Tino o es la
 * pantalla de registro.
 */
export function sesionAnon(): string | null {
  if (typeof localStorage === 'undefined') return null;
  let s = localStorage.getItem(CLAVE_SESION);
  if (!s) {
    s = crypto.randomUUID();
    localStorage.setItem(CLAVE_SESION, s);
  }
  return s;
}

/**
 * Emite un evento. **Nunca lanza y nunca bloquea.**
 *
 * Si la telemetría falla, la persona no se entera: perder un evento es
 * aceptable, perder un gasto no. Por eso no se espera al resultado en el camino
 * de una escritura de dinero.
 */
export async function emitir(
  db: SupabaseClient,
  nombre: NombreEvento,
  props: Props = {},
): Promise<void> {
  try {
    const { data } = await db.auth.getSession();
    await db.from('eventos').insert({
      propietario: data.session?.user.id ?? null,
      sesion_anon: sesionAnon(),
      nombre,
      props,
    });
  } catch {
    // A propósito en silencio.
  }
}
