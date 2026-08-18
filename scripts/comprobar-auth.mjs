// Comprueba que la configuración de auth es la que pide FLUJOS.md §2.
//     npm run auth:comprobar
//
// Son DOS interruptores distintos y viven uno dentro del otro, así que es fácil
// apagar el que no era. Por eso esto imprime el valor crudo de cada uno.
import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anon) {
  console.error('\n  Falta .env.local\n');
  process.exit(1);
}

const s = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anon } })).json();

const filas = [
  {
    nombre: 'Proveedor Email ENCENDIDO',
    campo: 'external.email',
    leido: s.external?.email,
    espera: true,
    donde: 'Authentication → Sign In / Providers → Email → el interruptor de la CABECERA, encendido',
  },
  {
    nombre: 'Registro abierto',
    campo: 'disable_signup',
    leido: s.disable_signup,
    espera: false,
    donde: 'Authentication → Sign In / Providers → Email → Allow new users to sign up',
  },
  {
    nombre: 'Confirmación de correo APAGADA',
    campo: 'mailer_autoconfirm',
    leido: s.mailer_autoconfirm,
    espera: true,
    donde: 'Authentication → Sign In / Providers → Email → DENTRO: «Confirm email» → OFF',
  },
];

console.log();
let fallos = 0;
for (const f of filas) {
  const ok = f.leido === f.espera;
  if (!ok) fallos++;
  console.log(
    `  ${ok ? 'ok   ' : 'FALLA'} ${f.nombre.padEnd(34)} ${f.campo} = ${f.leido} (se espera ${f.espera})`,
  );
  if (!ok) console.log(`        ${f.donde}`);
}

console.log(
  fallos
    ? '\n  Ojo: son dos interruptores anidados.\n' +
        '  El de la cabecera enciende el registro por correo — tiene que quedar ENCENDIDO.\n' +
        '  El de dentro, «Confirm email», es el que hay que APAGAR.\n\n' +
        '  El registro en un solo paso es la mitigación del riesgo alto del §9:\n' +
        '  un muro de verificación mata la difusión boca a boca.\n'
    : '\n  Auth configurada como pide FLUJOS.md §2.\n',
);
process.exit(fallos ? 1 : 0);
