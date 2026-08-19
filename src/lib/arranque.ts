/**
 * A dónde va alguien al abrir Tino.
 *
 * Es una **función pura**: recibe el estado y devuelve un destino. Sin acceso a
 * nada global, para poder probarla entera sin montar interfaz.
 *
 * Ver handoff-v2/FLUJOS.md §1.
 */

import { PAIS_MONEDA } from './paises.generado';
import { MONEDAS } from './monedas.generado';

/**
 * Tres valores, no dos.
 *
 * «cargando» NO es «ausente». Tratarlos igual manda al alta a alguien que la
 * hizo hace un año, solo porque su perfil aún no llegó del servidor. Es el peor
 * fallo posible de esta función, solo se ve con conexión lenta —o sea, en el
 * teléfono de otra persona— y por eso tiene su propio test.
 */
export type EstadoPerfil = 'cargando' | 'ausente' | 'presente';

export interface EstadoArranque {
  sesionCargando: boolean;
  haySesion: boolean;
  perfil: EstadoPerfil;
}

export type Destino = 'esperar' | 'acceso' | 'alta' | 'aplicacion';

/**
 * Las condiciones se evalúan en orden y **ninguna posterior anula a una
 * anterior**. Si mañana hace falta un estado más, va en su sitio de la lista;
 * no se cuela un `if` al final.
 */
export function destinoDeArranque(e: EstadoArranque): Destino {
  if (e.sesionCargando) return 'esperar';
  if (!e.haySesion) return 'acceso';
  if (e.perfil === 'cargando') return 'esperar';
  if (e.perfil === 'ausente') return 'alta';
  return 'aplicacion';
}

// -----------------------------------------------------------------------------
// Moneda sugerida al empezar
// -----------------------------------------------------------------------------

/**
 * Propone la moneda inicial a partir del **país**, nunca del idioma: `es-MX` y
 * `es-PE` comparten idioma y no comparten moneda.
 *
 * Devuelve `null` si no se puede saber. Quien llama pregunta — **no se inventa
 * una moneda**, porque empezar con la equivocada significa rehacer las cuentas.
 */
export function monedaSugerida(locales: readonly string[]): string | null {
  for (const locale of locales) {
    // 'es-PE' → 'PE'. Un locale sin región ('es') no dice nada del país.
    const region = /-([A-Za-z]{2})$/.exec(locale ?? '')?.[1]?.toUpperCase();
    if (!region) continue;
    const moneda = PAIS_MONEDA[region];
    if (moneda && MONEDAS[moneda]) return moneda;
  }
  return null;
}

/** Los locales que declara el navegador, en orden de preferencia. */
export function localesDelNavegador(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}
