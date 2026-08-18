/**
 * El cuadro de amortización, en TypeScript.
 *
 * **Es la única regla de dinero duplicada en todo el proyecto, y es
 * deliberada.** La vista previa tiene que responder mientras alguien mueve el
 * deslizador del número de cuotas: una ida y vuelta al servidor por cada
 * posición haría inservible justo la pantalla por la que existe el producto.
 *
 * El precio de la duplicación está pagado por adelantado: `cuotas.test.ts`
 * corre esta implementación contra `previsualizar_plan_cuotas()` de Postgres
 * sobre una tabla de casos y falla si divergen en la unidad mínima de la
 * moneda. Ese test es lo que hace que esto sea aceptable en vez de una bomba.
 *
 * **Lo que se confirma manda siempre desde Postgres.** Esto pinta; no decide.
 * `crear_compra_en_cuotas` recalcula el plan entero al guardar.
 */

import { aMinimas, deMinimas, decimalesDe } from './dinero';

export type ModoInteres = 'sin_interes' | 'por_monto_cuota' | 'por_tasa';

export interface Cuota {
  numero: number;
  /** `YYYY-MM-DD`. Nunca un `Date`: una fecha con zona se desplaza un día. */
  vencimiento: string;
  importe: string;
  capital: string;
  interes: string;
  /** Lo que queda por amortizar después de esta cuota. */
  saldo: string;
}

export interface Plan {
  cuotas: Cuota[];
  /** Tasa efectiva mensual. Los tres modos desembocan aquí. */
  tem: number;
  cuotaBase: string;
  totalAPagar: string;
  interesTotal: string;
}

export class DatosImposibles extends Error {}

// -----------------------------------------------------------------------------
// Tasa
// -----------------------------------------------------------------------------

/**
 * La equivalencia es geométrica, NO dividir entre doce: dividir sobrestima el
 * interés y daría una cuota que no coincide con la que muestra el banco.
 */
export const temDesdeTea = (tea: number): number => Math.pow(1 + tea, 1 / 12) - 1;

export const cuotaFrancesa = (capital: number, tem: number, n: number): number =>
  tem === 0 ? capital / n : (capital * tem) / (1 - Math.pow(1 + tem, -n));

/**
 * El modo que de verdad importa: la persona escribe «12 de S/ 287.50» y de ahí
 * se despeja la tasa. Nadie conoce la TEA de su tarjeta.
 *
 * `cuotaFrancesa` es estrictamente creciente en `tem`, así que la bisección
 * converge sin sorpresas. El techo es 100 % **mensual** a propósito: hay
 * tarjetas de la región que se acercan, y un techo bajo devolvería una tasa
 * falsa sin fallar — la peor forma de equivocarse en este producto.
 *
 * Mismo intervalo, mismas iteraciones y misma tolerancia que la versión SQL.
 * Si una cambia, la otra también, o el test lo dice.
 */
export function temDesdeCuota(capital: number, cuota: number, n: number): number {
  if (!(n >= 2)) throw new DatosImposibles('Datos incompletos para calcular el plan');

  if (cuota * n < capital) {
    throw new DatosImposibles('Esa cuota no llega a cubrir la compra');
  }
  if (cuota * n === capital) return 0;
  if (cuota > cuotaFrancesa(capital, 1, n)) {
    throw new DatosImposibles('Esa cuota implica un interés imposible; revisa el importe');
  }

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    const val = cuotaFrancesa(capital, mid, n);
    if (val < cuota) lo = mid;
    else hi = mid;
    if (Math.abs(val - cuota) < 1e-12) break;
  }
  return (lo + hi) / 2;
}

// -----------------------------------------------------------------------------
// Fechas
// -----------------------------------------------------------------------------

const diaSeguro = (d: number): number => Math.min(Math.max(d, 1), 28);

const aFecha = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
};

const aIso = (f: Date): string => f.toISOString().slice(0, 10);

/**
 * Los días de vencimiento se recortan a 1–28 **al calcular**, nunca al guardar.
 * Un vencimiento el 31 no existe en febrero, y construir la fecha sin recortar
 * desborda en silencio al mes siguiente.
 */
export function proximoDiaPago(dia: number, desde: Date): Date {
  const d = diaSeguro(dia);
  const cand = new Date(Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), d));
  return cand >= desde
    ? cand
    : new Date(Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth() + 1, d));
}

/** Con el día ya en 1–28, sumar meses no desborda nunca. Febrero incluido. */
const sumarMeses = (f: Date, k: number): Date =>
  new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + k, f.getUTCDate()));

// -----------------------------------------------------------------------------
// El cuadro
// -----------------------------------------------------------------------------

export interface ArgsPlan {
  capital: string | number;
  cuotas: number;
  modo: ModoInteres;
  /** El importe de la cuota si `por_monto_cuota`; la TEA si `por_tasa`. */
  valor?: number | null;
  /** El de la tarjeta. Si falta, se supone un mes desde la compra. */
  diaPago?: number | null;
  /** `YYYY-MM-DD`. */
  fecha: string;
  moneda: string;
}

export function previsualizarPlan(args: ArgsPlan): Plan {
  const { cuotas: n, modo, valor = null, diaPago = null, fecha, moneda } = args;

  if (!(n >= 2 && n <= 60)) throw new DatosImposibles('El número de cuotas va de 2 a 60');

  const d = decimalesDe(moneda);
  const escala = 10 ** d;

  // El capital se lleva a unidades mínimas y ahí se queda: cada importe del
  // cuadro es un entero de céntimos, no un float que se va acumulando.
  const capitalMin = aMinimas(args.capital, d);
  if (capitalMin === null || capitalMin <= 0n) {
    throw new DatosImposibles('El importe tiene que ser mayor que cero');
  }
  const capital = Number(capitalMin) / escala;

  const tem =
    modo === 'sin_interes'
      ? 0
      : modo === 'por_tasa'
        ? temDesdeTea(valor ?? 0)
        : temDesdeCuota(capital, valor ?? 0, n);

  const redondear = (x: number): bigint => BigInt(Math.round(x * escala));
  const base = redondear(cuotaFrancesa(capital, tem, n));

  // La primera cuota vence en el próximo día de pago ESTRICTAMENTE posterior a
  // la compra: una compra hecha el mismo día de pago no se cobra ese día.
  const compra = aFecha(fecha);
  const primer =
    diaPago === null
      ? sumarMeses(compra, 1)
      : proximoDiaPago(diaPago, new Date(compra.getTime() + 86_400_000));

  let saldo = capitalMin;
  let total = 0n;
  let interesTotal = 0n;
  const lista: Cuota[] = [];

  for (let k = 1; k <= n; k++) {
    const interes = redondear((Number(saldo) / escala) * tem);
    let importe: bigint;
    let capitalK: bigint;

    if (k < n) {
      importe = base;
      capitalK = importe - interes;
      if (capitalK <= 0n) throw new DatosImposibles('Con esa cuota la deuda no bajaría nunca');
    } else {
      // La última absorbe todo el redondeo: su capital es lo que queda, no el
      // resultado de una fórmula. De aquí sale que suma(capital) = capital.
      capitalK = saldo;
      importe = capitalK + interes;
    }

    saldo -= capitalK;
    total += importe;
    interesTotal += interes;

    lista.push({
      numero: k,
      vencimiento: aIso(sumarMeses(primer, k - 1)),
      importe: deMinimas(importe, d),
      capital: deMinimas(capitalK, d),
      interes: deMinimas(interes, d),
      saldo: deMinimas(saldo, d),
    });
  }

  return {
    cuotas: lista,
    tem,
    cuotaBase: deMinimas(base, d),
    totalAPagar: deMinimas(total, d),
    interesTotal: deMinimas(interesTotal, d),
  };
}
