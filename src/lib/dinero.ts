/**
 * Formato de dinero.
 *
 * DOS DECISIONES QUE SOSTIENEN TODO ESTE MÓDULO
 *
 * 1. **El dinero no pasa por coma flotante. Nunca.** Un importe se representa
 *    como cadena decimal (`'1234.56'`) o como `bigint` de unidades mínimas
 *    (`123456n` céntimos). No como `number`: `0.1 + 0.2 !== 0.3` y en un
 *    producto que promete no mentir eso no es una curiosidad, es un bug.
 *
 *    Además Postgres devuelve `numeric` como número JSON, así que un importe
 *    grande perdería precisión solo con leerlo. Por eso todo lo que entra aquí
 *    se acepta también como cadena, que es como conviene pedírselo a PostgREST.
 *
 * 2. **Los separadores salen del catálogo, no del navegador.** `Intl` no trae
 *    datos para varios locales latinoamericanos y cae en silencio al patrón de
 *    España, que agrupa al revés y pone el símbolo al final — algo que no hace
 *    ningún país de la región. Reimplementarlo es de las poquísimas veces en
 *    que rehacer algo estándar fue lo correcto.
 *
 * Ver handoff-v2/MECANICAS.md §1.
 */

import { MONEDAS, type Moneda } from './monedas.generado';

/** Un importe tal como viaja: cadena decimal, o número si viene de un literal. */
export type Importe = string | number | bigint;

/** Máximo de decimales que se pintan, aunque el catálogo declare más. */
const TOPE_VISUAL = 4;

/**
 * Una moneda que no está en el catálogo no rompe nada: dos decimales y su
 * propio código como símbolo. Una cadena rara en la base no puede tumbar una
 * pantalla entera.
 */
export function monedaDe(codigo: string): Moneda {
  return (
    MONEDAS[codigo?.toUpperCase()] ?? {
      codigo,
      simbolo: codigo,
      decimales: 2,
      separadores: 'punto',
      nombre: codigo,
    }
  );
}

/** Decimales que acepta el teclado numérico y a los que se redondea al guardar. */
export function decimalesDe(codigo: string): number {
  return monedaDe(codigo).decimales;
}

// -----------------------------------------------------------------------------
// Conversión a unidades mínimas
// -----------------------------------------------------------------------------

/**
 * Pasa un importe a unidades mínimas (céntimos, o la unidad que toque).
 * Redondea a la mitad hacia arriba, en `bigint`: exacto por construcción.
 *
 * Devuelve `null` si el texto no es un decimal. No lanza: esto se usa mientras
 * alguien teclea, y a media escritura el valor siempre es inválido.
 */
export function aMinimas(valor: Importe, decimales: number): bigint | null {
  if (typeof valor === 'bigint') return valor;

  const texto = String(valor).trim();
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(texto);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return null;

  const [, signo, entera, decimal = ''] = m;

  // Se toma un dígito de más para decidir el redondeo, en vez de convertir a
  // number en ningún momento.
  const rellenada = (decimal + '0'.repeat(decimales + 1)).slice(0, decimales + 1);
  const truncada = rellenada.slice(0, decimales);
  const siguiente = rellenada.charCodeAt(decimales) - 48;

  let unidades = BigInt((entera || '0') + (truncada || ''));
  if (siguiente >= 5) unidades += 1n;

  return signo === '-' ? -unidades : unidades;
}

/** Vuelve de unidades mínimas a cadena decimal plana, sin separadores. */
export function deMinimas(unidades: bigint, decimales: number): string {
  const negativo = unidades < 0n;
  const abs = (negativo ? -unidades : unidades).toString().padStart(decimales + 1, '0');
  const corte = abs.length - decimales;
  const entera = abs.slice(0, corte);
  const decimal = abs.slice(corte);
  return `${negativo ? '-' : ''}${entera}${decimales ? '.' + decimal : ''}`;
}

/**
 * Redondea un importe a los decimales de su moneda y lo devuelve como cadena.
 * Es lo que hay que llamar antes de mandar un importe a Postgres.
 */
export function redondear(valor: Importe, codigo: string): string | null {
  const d = decimalesDe(codigo);
  const u = aMinimas(valor, d);
  return u === null ? null : deMinimas(u, d);
}

// -----------------------------------------------------------------------------
// Formato
// -----------------------------------------------------------------------------

function agrupar(entera: string, separadorMiles: string): string {
  return entera.replace(/\B(?=(\d{3})+(?!\d))/g, separadorMiles);
}

export interface OpcionesFormato {
  /** Pinta el símbolo delante. Por defecto sí. */
  simbolo?: boolean;
  /** Fuerza el signo `+` en los positivos. Para variaciones, no para saldos. */
  signoSiempre?: boolean;
}

/**
 * Formatea un importe para pantalla.
 *
 *     formatear('1234.5', 'PEN')  →  'S/ 1,234.50'
 *     formatear('1234.5', 'BRL')  →  'R$ 1.234,50'
 *     formatear('1200', 'CLP')    →  '$ 1.200'        ← sin fracción, es ISO
 *     formatear('0.123456789', 'BTC') → '₿ 0.1235'    ← el tope visual son 4
 *
 * Un valor ilegible devuelve una raya, no «NaN» ni una excepción: una fila de
 * la lista con un dato raro no puede tumbar la pantalla.
 */
export function formatear(valor: Importe, codigo: string, opts: OpcionesFormato = {}): string {
  const moneda = monedaDe(codigo);
  const { simbolo = true, signoSiempre = false } = opts;

  // Las cripto declaran 8 decimales y en pantalla se recortan a 4. El dato
  // guardado conserva los 8: esto es presentación, no redondeo contable.
  const decimales = Math.min(moneda.decimales, TOPE_VISUAL);

  const unidades = aMinimas(valor, decimales);
  if (unidades === null) return '—';

  const plano = deMinimas(unidades, decimales);
  const negativo = plano.startsWith('-');
  const abs = plano.replace('-', '');
  const corte = abs.indexOf('.');
  const entera = corte < 0 ? abs : abs.slice(0, corte);
  const decimal = corte < 0 ? '' : abs.slice(corte + 1);

  const miles = moneda.separadores === 'punto' ? ',' : '.';
  const coma = moneda.separadores === 'punto' ? '.' : ',';

  const numero = agrupar(entera, miles) + (decimal ? coma + decimal : '');
  const signo = negativo ? '-' : signoSiempre && unidades > 0n ? '+' : '';

  // El símbolo va SIEMPRE delante. Ningún país de la región lo pone detrás.
  return simbolo ? `${signo}${moneda.simbolo} ${numero}` : `${signo}${numero}`;
}

// -----------------------------------------------------------------------------
// Entrada
// -----------------------------------------------------------------------------

/**
 * Normaliza lo que alguien teclea en el campo de importe.
 *
 * Acepta las dos convenciones —`1.234,56` y `1,234.56`— porque la gente teclea
 * como le sale, no como declara su moneda. La ambigüedad se resuelve mirando
 * cuál de los dos signos va al final.
 *
 * Devuelve una cadena decimal plana, o `null` si todavía no es un número.
 */
export function parsearEntrada(texto: string, codigo: string): string | null {
  let t = (texto ?? '').trim().replace(/\s/g, '');
  if (!t) return null;

  // Fuera el símbolo de la moneda, si lo pegaron.
  t = t.replace(monedaDe(codigo).simbolo, '').trim();

  const comas = (t.match(/,/g) ?? []).length;
  const puntos = (t.match(/\./g) ?? []).length;

  // Qué signo es el decimal, en tres reglas y por este orden:
  let decimal: ',' | '.' | null = null;

  if (comas && puntos) {
    // Están los dos: el que va al final es el decimal, sin ambigüedad posible.
    decimal = t.lastIndexOf(',') > t.lastIndexOf('.') ? ',' : '.';
  } else if (comas > 1 || puntos > 1) {
    // Un signo repetido solo puede agrupar miles: «1.000.000».
    decimal = null;
  } else if (comas === 1 || puntos === 1) {
    // Un signo, una vez. Aquí sí hay ambigüedad de verdad: «1.200» son mil
    // doscientos o son uno con dos. Tres condiciones tienen que darse a la vez
    // para leerlo como miles:
    //
    //   · deja exactamente 3 dígitos detrás — un grupo de miles siempre los deja;
    //   · deja entre 1 y 3 dígitos delante — «1234.567» NO puede ser miles,
    //     porque ningún separador de miles deja cuatro dígitos a su izquierda.
    //     Esta es la condición que desambigua de verdad;
    //   · la moneda no llega a 3 decimales — en BTC, que declara ocho,
    //     «0.123» es decimal y punto.
    const signo = comas === 1 ? ',' : '.';
    const corte = t.lastIndexOf(signo);
    const delante = t.slice(0, corte).replace(/^[+-]/, '');
    const detras = t.length - corte - 1;
    const esMiles =
      detras === 3 &&
      delante.length >= 1 &&
      delante.length <= 3 &&
      decimalesDe(codigo) < 3;
    decimal = esMiles ? null : signo;
  }

  // Fuera todos los separadores de miles; el decimal, si lo hay, a punto.
  t = decimal === ','
    ? t.split('.').join('').replace(',', '.')
    : decimal === '.'
      ? t.split(',').join('')
      : t.split(',').join('').split('.').join('');

  if (!/^[+-]?\d*(\.\d*)?$/.test(t) || t === '' || t === '.') return null;
  return redondear(t, codigo);
}

/** Cuántos decimales debe aceptar el teclado para esta moneda. */
export function pasoDeTeclado(codigo: string): string {
  const d = decimalesDe(codigo);
  return d === 0 ? '1' : `0.${'0'.repeat(d - 1)}1`;
}

/**
 * Si el símbolo de esta moneda lo comparten otras del catálogo.
 *
 * Cinco monedas usan `$` (MXN, ARS, COP, CLP, USD), dos usan `C$` y dos `¥`.
 * Donde convivan varias cifras hay que enseñar el CÓDIGO, no solo el símbolo:
 * `$ 1,240.50` junto a `$ 890.000` no dice cuál es cuál, y este producto existe
 * para no mentir con los números.
 *
 * No lo arregla `formatear`: es una decisión de la pantalla, que es la que sabe
 * si hay más de una moneda a la vista.
 */
export function simboloAmbiguo(codigo: string): boolean {
  const s = monedaDe(codigo).simbolo;
  let vistas = 0;
  for (const m of Object.values(MONEDAS)) if (m.simbolo === s) vistas++;
  return vistas > 1;
}
