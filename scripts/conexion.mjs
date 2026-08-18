// Resuelve la cadena de conexión a Postgres desde .env.local.
//
// Acepta las dos formas: la URI entera (SUPABASE_DB_URL) o solo la contraseña
// (SUPABASE_DB_PASSWORD), en cuyo caso se prueban los hosts posibles — el
// pooler lleva la región en el nombre y no se puede deducir del `ref`.
import { config } from 'dotenv';
import pg from 'pg';

config({ path: '.env.local', quiet: true });

const REGIONES = [
  'sa-east-1', 'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
  'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-central-2',
  'ap-south-1', 'ap-southeast-1', 'ap-southeast-2', 'ap-northeast-1',
  'ap-northeast-2', 'ca-central-1',
];

function candidatas() {
  if (process.env.SUPABASE_DB_URL) return [process.env.SUPABASE_DB_URL];

  const pw = process.env.SUPABASE_DB_PASSWORD;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const ref = url.replace('https://', '').replace('.supabase.co', '').replace(/\/$/, '');
  if (!pw || !ref) return [];

  const p = encodeURIComponent(pw);
  const lista = [`postgresql://postgres:${p}@db.${ref}.supabase.co:5432/postgres`];
  for (const prefijo of ['aws-1', 'aws-0']) {
    for (const r of REGIONES) {
      lista.push(`postgresql://postgres.${ref}:${p}@${prefijo}-${r}.pooler.supabase.com:5432/postgres`);
    }
  }
  return lista;
}

/** Devuelve un cliente conectado, o lanza con un motivo legible. */
export async function conectar({ silencioso = true } = {}) {
  const opciones = candidatas();
  if (!opciones.length) {
    throw new Error('Falta SUPABASE_DB_URL o SUPABASE_DB_PASSWORD en .env.local');
  }

  let ultimo = 'sin intentos';
  for (const cadena of opciones) {
    const cliente = new pg.Client({
      connectionString: cadena,
      ssl: { rejectUnauthorized: false },
      connectionTimeoutMillis: 6000,
    });
    try {
      await cliente.connect();
      const host = new URL(cadena).host;
      if (!silencioso) console.log(`  conectado a ${host}`);
      return { cliente, host };
    } catch (e) {
      ultimo = e.message;
      await cliente.end().catch(() => {});
      // Contraseña mala: no tiene sentido seguir probando hosts.
      if (/password authentication failed|Tenant or user not found/i.test(e.message)) continue;
    }
  }
  throw new Error(`no se pudo conectar. Último error: ${ultimo}`);
}
