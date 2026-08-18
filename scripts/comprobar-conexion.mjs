// Comprueba que .env.local está bien puesto y que el proyecto de Supabase tiene
// el esquema aplicado.
//
//     npm run db:comprobar
//
// No escribe nada. No imprime ninguna clave. Es lo primero que hay que correr
// después de `supabase db push`.

import { createClient } from '@supabase/supabase-js';
import { config } from 'dotenv';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
config({ path: join(raiz, '.env.local'), quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const morir = (msg) => {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
};

if (!url || url.includes('TU_REF')) morir('Falta NEXT_PUBLIC_SUPABASE_URL en .env.local');
if (!anon) morir('Falta NEXT_PUBLIC_SUPABASE_ANON_KEY en .env.local');
if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url)) {
  morir(`La URL no tiene la forma esperada: ${url}\n  Debería ser https://TU_REF.supabase.co`);
}

// Se imprime el ref del proyecto, que no es secreto, y nunca la clave.
console.log(`\nproyecto: ${url.replace('https://', '').replace('.supabase.co', '')}\n`);

const db = createClient(url, anon);
let fallos = 0;

const comprobar = async (nombre, fn) => {
  try {
    await fn();
    console.log(`  ok    ${nombre}`);
  } catch (e) {
    fallos++;
    console.log(`  FALLA ${nombre}\n        ${e.message}`);
  }
};

await comprobar('la clave conecta y el catálogo de monedas se lee', async () => {
  const { data, error } = await db.from('monedas').select('codigo');
  if (error) throw new Error(`${error.message} · ¿corriste \`npx supabase db push\`?`);
  if (data.length !== 26) throw new Error(`hay ${data.length} monedas, deberían ser 26`);
});

await comprobar('los decimales son ISO (el peso chileno no tiene fracción)', async () => {
  const { data, error } = await db.from('monedas').select('decimales').eq('codigo', 'CLP').single();
  if (error) throw new Error(error.message);
  if (data.decimales !== 0) throw new Error(`CLP tiene ${data.decimales} decimales`);
});

// Las monedas se leen SIN sesión porque hacen falta en el alta, antes de que
// exista un usuario. Las categorías no: solo se eligen al registrar un
// movimiento, y eso ya requiere sesión. Que `anon` no las alcance es la
// conducta correcta, así que se comprueba que rechace — no que devuelva.
//
// El contenido de `categorias` (16 filas, las banderas de sys_intereses) se
// verifica en `npm run db:verificar`, que corre con permisos plenos sobre
// PGlite. Aquí solo importa que la tabla exista y esté cerrada a `anon`.
await comprobar('categorias existe y está cerrada a quien no tiene sesión', async () => {
  const { error } = await db.from('categorias').select('id').limit(1);
  if (!error) throw new Error('¡anon puede leer las categorías!');
  if (error.code === 'PGRST205' || /Could not find the table/i.test(error.message)) {
    throw new Error('la tabla no existe · ¿corriste `npm run db:push`?');
  }
});

await comprobar('monedas sí se lee sin sesión (hace falta en el alta)', async () => {
  const { data, error } = await db.from('monedas').select('codigo').eq('fijada', true);
  if (error) throw new Error(error.message);
  if (data.length !== 3) throw new Error(`${data.length} monedas fijadas, deberían ser 3`);
});

// Sin sesión, la RLS tiene que dejar las tablas de datos completamente vacías.
// Que esto pase es la primera señal real de que las políticas están vivas.
//
// OJO: una tabla que NO EXISTE también devuelve cero filas. Si esto no
// distinguiera los dos casos, el test estaría en verde antes de aplicar el
// esquema — que es exactamente lo que pasó la primera vez que se corrió.
for (const tabla of ['cuentas', 'movimientos', 'cuotas', 'presupuestos']) {
  await comprobar(`sin sesión, ${tabla} no devuelve ni una fila (RLS)`, async () => {
    const { data, error } = await db.from(tabla).select('id').limit(1);
    if (error) {
      // PGRST205 = la tabla no está en el esquema. Eso es que falta el push.
      if (error.code === 'PGRST205' || /Could not find the table/i.test(error.message)) {
        throw new Error(`la tabla no existe · ¿corriste \`npm run db:push\`?`);
      }
      return; // que la RLS rechace de plano también es correcto
    }
    if (data.length) throw new Error(`¡devolvió ${data.length} fila(s)! la RLS no está protegiendo`);
  });
}

await comprobar('el cliente no puede escribir un saldo', async () => {
  const { error } = await db
    .from('cuentas')
    .update({ saldo: 999999 })
    .eq('id', '00000000-0000-0000-0000-000000000000');
  if (!error) throw new Error('el update no fue rechazado');
  if (error.code === 'PGRST205' || /Could not find the table/i.test(error.message)) {
    throw new Error('la tabla no existe · ¿corriste `npm run db:push`?');
  }
});

console.log(
  fallos === 0
    ? '\nTodo en verde. El esquema está aplicado y la RLS responde.\n'
    : `\n${fallos} en rojo.\n`,
);
process.exit(fallos ? 1 : 0);
