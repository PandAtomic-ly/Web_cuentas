/**
 * El cliente de Supabase para el navegador.
 *
 * Lleva la clave pública (`anon` / `publishable`), que viaja al navegador de
 * cada usuario. Es correcto que así sea: lo que protege los datos no es la
 * clave, es la RLS de `supabase/migrations/001_esquema.sql`. Con esta clave y
 * sin sesión no se ve una sola fila de nadie.
 *
 * La clave `service_role` NO entra aquí ni en ningún fichero que acabe en el
 * navegador. Salta toda la RLS. Solo la usan los tests, desde Node.
 */

import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anon) {
  // Fallar aquí, al arrancar, y no en la primera consulta: un error de
  // configuración tiene que verse antes de que alguien intente guardar un gasto.
  throw new Error(
    'Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY. ' +
      'Copia .env.example a .env.local y rellénalas.',
  );
}

export const supabase = createClient(url, anon);
