/**
 * Los contratos de `CONTRATOS.md` que tocan al formato, más las trampas que ya
 * mordieron una vez en el Flutter.
 */

import { describe, expect, it } from 'vitest';
import {
  aMinimas,
  decimalesDe,
  deMinimas,
  formatear,
  parsearEntrada,
  pasoDeTeclado,
  redondear,
  simboloAmbiguo,
} from './dinero';

describe('los decimales salen de la moneda, no de un default de 2', () => {
  it('el yen y el peso chileno no tienen fracción', () => {
    expect(decimalesDe('JPY')).toBe(0);
    expect(decimalesDe('CLP')).toBe(0);
    expect(decimalesDe('PYG')).toBe(0);
    expect(formatear('1200', 'CLP')).toBe('$ 1.200');
    expect(formatear('1200', 'JPY')).toBe('¥ 1,200');
  });

  it('el sol y el dólar llevan dos', () => {
    expect(formatear('1234.5', 'PEN')).toBe('S/ 1,234.50');
    expect(formatear('1234.5', 'USD')).toBe('$ 1,234.50');
  });

  it('las cripto se recortan a 4 en pantalla aunque declaren 8', () => {
    expect(decimalesDe('BTC')).toBe(8);
    expect(formatear('0.123456789', 'BTC')).toBe('₿ 0.1235');
  });

  it('una moneda desconocida cae a 2 y no lanza', () => {
    expect(decimalesDe('XXX')).toBe(2);
    expect(formatear('10', 'XXX')).toBe('XXX 10.00');
    expect(() => formatear('10', '')).not.toThrow();
  });

  it('el teclado acepta exactamente los decimales de la moneda', () => {
    expect(pasoDeTeclado('CLP')).toBe('1');
    expect(pasoDeTeclado('PEN')).toBe('0.01');
    expect(pasoDeTeclado('BTC')).toBe('0.00000001');
  });
});

describe('los separadores salen del catálogo, no del entorno', () => {
  it('el sol agrupa con coma y decide con punto', () => {
    expect(formatear('1234567.89', 'PEN')).toBe('S/ 1,234,567.89');
  });

  it('el real agrupa con punto y decide con coma', () => {
    expect(formatear('1234567.89', 'BRL')).toBe('R$ 1.234.567,89');
  });

  it('el símbolo va SIEMPRE delante', () => {
    for (const c of ['PEN', 'BRL', 'EUR', 'CLP', 'ARS']) {
      expect(formatear('10', c).indexOf(formatear('10', c).replace(/[\d.,]/g, '').trim())).toBe(0);
    }
  });

  it('el mismo importe da el mismo texto sea cual sea el idioma del navegador', () => {
    // El bug de v1: `intl` no traía datos para es_PE y caía al patrón de
    // España, que agrupa al revés y pone el símbolo al final.
    const original = process.env.LANG;
    const salidas = new Set<string>();
    for (const lang of ['en-US', 'es-ES', 'pt-BR', 'ja-JP']) {
      process.env.LANG = lang;
      salidas.add(formatear('1234.56', 'PEN'));
    }
    process.env.LANG = original;
    expect(salidas.size).toBe(1);
    expect([...salidas][0]).toBe('S/ 1,234.56');
  });
});

describe('el dinero no pasa por coma flotante', () => {
  it('lo que en float se rompe, aquí no', () => {
    // 0.1 + 0.2 === 0.30000000000000004
    const a = aMinimas('0.1', 2)!;
    const b = aMinimas('0.2', 2)!;
    expect(deMinimas(a + b, 2)).toBe('0.30');
  });

  it('un importe grande no pierde precisión', () => {
    // 9007199254740993 supera 2^53: como number se redondearía.
    expect(redondear('9007199254740993.01', 'PEN')).toBe('9007199254740993.01');
  });

  it('redondea a la mitad hacia arriba y de forma estable', () => {
    expect(redondear('1.005', 'PEN')).toBe('1.01');
    expect(redondear('1.004', 'PEN')).toBe('1.00');
    expect(redondear('2.675', 'PEN')).toBe('2.68'); // en float da 2.67
    expect(redondear('1234.5', 'CLP')).toBe('1235');
  });

  it('acepta cadenas, que es como conviene leer numeric de Postgres', () => {
    expect(formatear('1234.56', 'PEN')).toBe('S/ 1,234.56');
    expect(formatear(1234.56, 'PEN')).toBe('S/ 1,234.56');
    expect(formatear(123456n, 'PEN')).toBe('S/ 1,234.56');
  });
});

describe('cero, negativos y signo', () => {
  it('el cero se pinta entero, no vacío', () => {
    expect(formatear('0', 'PEN')).toBe('S/ 0.00');
    expect(formatear('0', 'CLP')).toBe('$ 0');
  });

  it('el negativo lleva el signo delante del símbolo', () => {
    expect(formatear('-45.9', 'PEN')).toBe('-S/ 45.90');
  });

  it('el signo + solo aparece si se pide', () => {
    expect(formatear('12', 'PEN')).toBe('S/ 12.00');
    expect(formatear('12', 'PEN', { signoSiempre: true })).toBe('+S/ 12.00');
    expect(formatear('0', 'PEN', { signoSiempre: true })).toBe('S/ 0.00');
  });

  it('se puede pedir sin símbolo, para el CSV', () => {
    expect(formatear('1234.5', 'PEN', { simbolo: false })).toBe('1,234.50');
  });

  it('un valor ilegible da una raya, no NaN ni una excepción', () => {
    expect(formatear('hola', 'PEN')).toBe('—');
    expect(formatear('', 'PEN')).toBe('—');
    expect(formatear('1.2.3', 'PEN')).toBe('—');
  });
});

describe('lo que la gente teclea', () => {
  it('acepta las dos convenciones, teclee como teclee', () => {
    expect(parsearEntrada('1.234,56', 'PEN')).toBe('1234.56');
    expect(parsearEntrada('1,234.56', 'PEN')).toBe('1234.56');
  });

  it('una coma sola es decimal, salvo que deje tres dígitos detrás', () => {
    expect(parsearEntrada('12,5', 'PEN')).toBe('12.50');
    expect(parsearEntrada('12,50', 'PEN')).toBe('12.50');
    expect(parsearEntrada('12,500', 'PEN')).toBe('12500.00');
  });

  it('tolera el símbolo pegado y los espacios', () => {
    expect(parsearEntrada('S/ 1.234,56', 'PEN')).toBe('1234.56');
    expect(parsearEntrada('  45.9  ', 'PEN')).toBe('45.90');
  });

  it('recorta a los decimales de la moneda', () => {
    expect(parsearEntrada('1234.567', 'PEN')).toBe('1234.57');
    expect(parsearEntrada('1234.7', 'CLP')).toBe('1235');
  });

  it('a media escritura devuelve null en vez de lanzar', () => {
    for (const t of ['', '.', '-', 'abc', '1,2,3.4.5']) {
      expect(parsearEntrada(t, 'PEN')).toBeNull();
    }
  });

  it('«1.» y «1,» a medio teclear no rompen', () => {
    expect(parsearEntrada('1.', 'PEN')).toBe('1.00');
    expect(parsearEntrada('1,', 'PEN')).toBe('1.00');
  });
});

describe('ida y vuelta', () => {
  it('formatear y volver a parsear da lo mismo', () => {
    const casos: Array<[string, string]> = [
      ['1234.56', 'PEN'],
      ['1234.56', 'BRL'],
      ['1200', 'CLP'],
      ['0', 'USD'],
      ['-99.99', 'PEN'],
      ['1000000', 'PYG'],
    ];
    for (const [valor, moneda] of casos) {
      const pintado = formatear(valor, moneda);
      expect(parsearEntrada(pintado, moneda)).toBe(redondear(valor, moneda));
    }
  });
});

describe('la ambigüedad de un separador solo', () => {
  it('un separador de miles nunca deja cuatro dígitos delante', () => {
    expect(parsearEntrada('1.200', 'PEN')).toBe('1200.00'); // miles
    expect(parsearEntrada('1234.567', 'PEN')).toBe('1234.57'); // decimal
    expect(parsearEntrada('123.456', 'PEN')).toBe('123456.00'); // miles
  });

  it('en una moneda de muchos decimales, un separador solo siempre decide', () => {
    expect(parsearEntrada('0.123', 'BTC')).toBe('0.12300000');
    expect(parsearEntrada('1.200', 'BTC')).toBe('1.20000000');
  });

  it('un signo repetido solo puede agrupar miles', () => {
    expect(parsearEntrada('1.000.000', 'PYG')).toBe('1000000');
    expect(parsearEntrada('1,234,567', 'PEN')).toBe('1234567.00');
  });
});

describe('el símbolo no basta para distinguir monedas', () => {
  it('cinco monedas del catálogo usan «$»', () => {
    for (const c of ['USD', 'MXN', 'ARS', 'COP', 'CLP']) {
      expect(simboloAmbiguo(c), c).toBe(true);
    }
  });

  it('el sol y el real no se confunden con nada', () => {
    expect(simboloAmbiguo('PEN')).toBe(false);
    expect(simboloAmbiguo('BRL')).toBe(false);
  });

  it('por eso dos cifras en «$» son indistinguibles sin el código', () => {
    // El caso real que apareció en la muestra con tres monedas.
    expect(formatear('1240.50', 'USD').startsWith('$')).toBe(true);
    expect(formatear('890000', 'CLP').startsWith('$')).toBe(true);
  });
});
