// GENERADO por scripts/generar-monedas-ts.mjs desde handoff-v2/datos/monedas.json
// No editar a mano: cambia el JSON y corre `npm run monedas`.

export type Separadores = 'punto' | 'coma';

export interface Moneda {
  codigo: string;
  /** Va SIEMPRE delante del número. Ningún país de la región lo pone detrás. */
  simbolo: string;
  /** ISO 4217 real, no «dos y ya». El yen y el peso chileno no tienen fracción. */
  decimales: number;
  /** punto = 1,234.56 · coma = 1.234,56 */
  separadores: Separadores;
  nombre: string;
}

/** Van arriba en el selector. */
export const FIJADAS = ['PEN', 'USD', 'EUR'] as const;

export const MONEDAS: Record<string, Moneda> = {
  PEN: { codigo: 'PEN', simbolo: 'S/', decimales: 2, separadores: 'punto', nombre: 'Sol peruano' },
  MXN: { codigo: 'MXN', simbolo: '$', decimales: 2, separadores: 'punto', nombre: 'Peso mexicano' },
  BRL: { codigo: 'BRL', simbolo: 'R$', decimales: 2, separadores: 'coma', nombre: 'Real brasileño' },
  ARS: { codigo: 'ARS', simbolo: '$', decimales: 2, separadores: 'coma', nombre: 'Peso argentino' },
  COP: { codigo: 'COP', simbolo: '$', decimales: 2, separadores: 'coma', nombre: 'Peso colombiano' },
  CLP: { codigo: 'CLP', simbolo: '$', decimales: 0, separadores: 'coma', nombre: 'Peso chileno' },
  UYU: { codigo: 'UYU', simbolo: '$U', decimales: 2, separadores: 'coma', nombre: 'Peso uruguayo' },
  BOB: { codigo: 'BOB', simbolo: 'Bs', decimales: 2, separadores: 'coma', nombre: 'Boliviano' },
  PYG: { codigo: 'PYG', simbolo: '₲', decimales: 0, separadores: 'coma', nombre: 'Guaraní' },
  CRC: { codigo: 'CRC', simbolo: '₡', decimales: 2, separadores: 'coma', nombre: 'Colón costarricense' },
  GTQ: { codigo: 'GTQ', simbolo: 'Q', decimales: 2, separadores: 'punto', nombre: 'Quetzal' },
  DOP: { codigo: 'DOP', simbolo: 'RD$', decimales: 2, separadores: 'punto', nombre: 'Peso dominicano' },
  VES: { codigo: 'VES', simbolo: 'Bs.S', decimales: 2, separadores: 'coma', nombre: 'Bolívar soberano' },
  HNL: { codigo: 'HNL', simbolo: 'L', decimales: 2, separadores: 'punto', nombre: 'Lempira' },
  NIO: { codigo: 'NIO', simbolo: 'C$', decimales: 2, separadores: 'punto', nombre: 'Córdoba' },
  PAB: { codigo: 'PAB', simbolo: 'B/.', decimales: 2, separadores: 'punto', nombre: 'Balboa' },
  USD: { codigo: 'USD', simbolo: '$', decimales: 2, separadores: 'punto', nombre: 'Dólar estadounidense' },
  EUR: { codigo: 'EUR', simbolo: '€', decimales: 2, separadores: 'coma', nombre: 'Euro' },
  GBP: { codigo: 'GBP', simbolo: '£', decimales: 2, separadores: 'punto', nombre: 'Libra esterlina' },
  JPY: { codigo: 'JPY', simbolo: '¥', decimales: 0, separadores: 'punto', nombre: 'Yen japonés' },
  CHF: { codigo: 'CHF', simbolo: 'Fr', decimales: 2, separadores: 'coma', nombre: 'Franco suizo' },
  CAD: { codigo: 'CAD', simbolo: 'C$', decimales: 2, separadores: 'punto', nombre: 'Dólar canadiense' },
  AUD: { codigo: 'AUD', simbolo: 'A$', decimales: 2, separadores: 'punto', nombre: 'Dólar australiano' },
  CNY: { codigo: 'CNY', simbolo: '¥', decimales: 2, separadores: 'punto', nombre: 'Yuan' },
  BTC: { codigo: 'BTC', simbolo: '₿', decimales: 8, separadores: 'punto', nombre: 'Bitcoin' },
  ETH: { codigo: 'ETH', simbolo: 'Ξ', decimales: 8, separadores: 'punto', nombre: 'Ethereum' },
};
