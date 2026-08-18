// Comprueba que la configuración de auth es la que pide FLUJOS.md §2.
//     npm run auth:comprobar
import { config } from 'dotenv';
config({ path: '.env.local', quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const s = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anon } })).json();

const filas = [
  ['registro por correo habilitado', s.external?.email === true, 'Authentication → Providers → Email'],
  ['registro abierto', s.disable_signup === false, 'Authentication → Providers → Email → Allow new users'],
  [
    'SIN confirmación de correo bloqueante',
    s.mailer_autoconfirm === true,
    'Authentication → Providers → Email → Confirm email → OFF',
  ],
];

let fallos = 0;
console.log();
for (const [nombre, ok, donde] of filas) {
  console.log(`  ${ok ? 'ok   ' : 'FALLA'} ${nombre}`);
  if (!ok) {
    fallos++;
    console.log(`        ${donde}`);
  }
}
console.log(
  fallos
    ? '\nEl registro en un solo paso es la mitigación del riesgo alto del §9:\nun muro de verificación mata la difusión boca a boca.\n'
    : '\nAuth configurada como pide FLUJOS.md §2.\n',
);
process.exit(fallos ? 1 : 0);
