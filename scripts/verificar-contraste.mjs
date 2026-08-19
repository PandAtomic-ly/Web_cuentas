// Comprueba el contraste de la paleta contra WCAG 2.1.
//
//     npm run contraste
//
// POR QUÉ EXISTE: en modo oscuro los acentos vivos ENGAÑAN. Un azul saturado
// sobre carbón parece perfectamente legible en un monitor bueno y a oscuras, y
// se cae en un teléfono de gama media a pleno sol — que es exactamente el
// dispositivo y la situación de este producto.
//
// Umbrales: 4.5:1 para texto normal, 3:1 para texto grande (≥ 24 px o ≥ 19 px
// en negrita) y para los bordes de un control.

import { readFileSync } from 'node:fs';

const hex = (c) => {
  const s = c.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
};

/** Luminancia relativa, WCAG 2.1 §relative luminance. */
const luminancia = (c) => {
  const [r, g, b] = hex(c).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contraste = (a, b) => {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

// Se leen del propio fichero de tokens: si alguien cambia un color, esto lo ve.
const css = readFileSync('src/estilos/tokens.css', 'utf8');
const token = (nombre) => {
  const m = new RegExp(`--${nombre}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`no encuentro el token --${nombre}`);
  return m[1];
};

const FONDO = token('superficie');
const TARJETA = token('superficie-alta');

const pruebas = [
  // [qué, color, sobre, mínimo, nota]
  ['texto principal', token('texto'), FONDO, 4.5],
  ['texto principal en tarjeta', token('texto'), TARJETA, 4.5],
  ['texto suave', token('texto-suave'), FONDO, 4.5],
  ['texto suave en tarjeta', token('texto-suave'), TARJETA, 4.5],
  ['acento como texto', token('acento-texto'), FONDO, 4.5],
  ['acento como texto en tarjeta', token('acento-texto'), TARJETA, 4.5],
  ['positivo', token('positivo'), FONDO, 4.5],
  ['negativo', token('negativo'), FONDO, 4.5],
  ['aviso', token('aviso'), FONDO, 4.5],
  ['texto sobre botón', token('sobre-acento'), token('acento'), 4.5],
  ['borde de tarjeta', token('borde'), TARJETA, 1.4, 'solo separa, no informa'],
  ['borde de control', token('borde-fuerte'), FONDO, 3],
];

console.log(`\n  fondo ${FONDO} · tarjeta ${TARJETA}\n`);

let fallos = 0;
for (const [nombre, color, sobre, minimo, nota] of pruebas) {
  const r = contraste(color, sobre);
  const ok = r >= minimo;
  if (!ok) fallos++;
  console.log(
    `  ${ok ? 'ok   ' : 'FALLA'} ${nombre.padEnd(30)} ${color} sobre ${sobre}  ` +
      `${r.toFixed(2)}:1 (mín ${minimo})${nota ? '  · ' + nota : ''}`,
  );
}

console.log(
  fallos
    ? `\n  ${fallos} por debajo del umbral.\n`
    : '\n  Toda la paleta pasa WCAG AA.\n',
);
process.exit(fallos ? 1 : 0);
