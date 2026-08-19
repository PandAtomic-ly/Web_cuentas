/**
 * El saldo, en varias monedas y SIN SUMARLAS.
 *
 * Es el problema de diseño más difícil del producto y el único con riesgo de
 * percepción declarado en el plan: «multi-moneda sin cifra total se percibe
 * como incompleto». Tiene que parecer **deliberado**, no que falta algo.
 *
 * DECISIÓN (D19): fichas del mismo peso, una por moneda.
 *
 * Dos fichas iguales dicen «son dos cosas distintas» sin escribirlo. La
 * ausencia de un total se lee como una decisión en vez de como un hueco, que
 * es exactamente lo que hacía falta.
 *
 * Y resuelve por estructura un problema que las otras dos formas resolvían mal
 * o no resolvían: **cinco monedas del catálogo comparten el símbolo `$`**
 * (MXN, ARS, COP, CLP, USD). Una cifra suelta con `$` delante no dice de qué
 * moneda es. Aquí el código va encima de cada cifra, no como parche sino como
 * parte de la ficha.
 */

import { formatear } from '@/lib/dinero';

export interface SaldoMoneda {
  moneda: string;
  /** Cadena decimal, tal como llega de Postgres. Nunca un `number`. */
  total: string;
}

export function Saldo({
  saldos,
  etiqueta = 'Disponible',
}: {
  saldos: SaldoMoneda[];
  etiqueta?: string;
}) {
  if (!saldos.length) {
    return (
      <p className="text-suave text-[15px] leading-[21px]">
        Todavía no hay cuentas. Crea la primera y aparecerá aquí.
      </p>
    );
  }

  const sola = saldos.length === 1;
  // Con tres o más se desplaza en horizontal antes que encoger la cifra hasta
  // hacerla ilegible. La mayoría tendrá una o dos; la tercera es el caso raro y
  // se le cobra a él la incomodidad, no a todos.
  const desplaza = saldos.length > 2;

  return (
    <section aria-label={etiqueta}>
      <p className="text-tenue mb-2 text-[12px] leading-4 font-semibold tracking-[0.06em] uppercase">
        {etiqueta}
      </p>

      <div
        className={
          desplaza
            ? 'flex gap-3 overflow-x-auto pb-1'
            : `grid gap-3 ${sola ? 'grid-cols-1' : 'grid-cols-2'}`
        }
      >
        {saldos.map((s) => (
          <div
            key={s.moneda}
            className={`border-borde bg-superficie-alta rounded-lg border p-4 ${
              desplaza ? 'min-w-[45%] shrink-0' : ''
            }`}
          >
            {/* El CÓDIGO, no el símbolo: es lo único que distingue un dólar de
                un peso chileno. */}
            <p className="text-tenue text-[12px] leading-4 font-semibold tracking-[0.06em]">
              {s.moneda}
            </p>
            <p
              className={`dinero mt-1 font-bold tracking-[-0.01em] ${
                sola ? 'text-[34px] leading-[41px]' : 'text-[24px] leading-[30px]'
              }`}
            >
              {formatear(s.total, s.moneda)}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
