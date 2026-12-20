/**
 * Genera src/environments/env.generated.ts a partir de .env (ambos fuera de git).
 *
 * Los valores son identificadores públicos de cliente (URL y clave publicable de Supabase,
 * configuración web de Firebase): viajan dentro de la app. La seguridad real está en las
 * reglas RLS de la base de datos. Aun así no se versionan, y este script se niega a usar
 * una clave secreta de Supabase por error.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = resolve(root, '.env');
const outPath = resolve(root, 'src/environments/env.generated.ts');

const REQUIRED = [
  'SUPABASE_URL',
  'SUPABASE_PUBLISHABLE_KEY',
  'FIREBASE_API_KEY',
  'FIREBASE_AUTH_DOMAIN',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_STORAGE_BUCKET',
  'FIREBASE_MESSAGING_SENDER_ID',
  'FIREBASE_APP_ID',
];

function fail(msg) {
  console.error(`\n[generar-env] ${msg}\n`);
  process.exit(1);
}

if (!existsSync(envPath)) {
  fail('Falta el archivo .env. Copia .env.example como .env y completa los valores.');
}

const env = {};
for (const raw of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq < 1) continue;
  const key = line.slice(0, eq).trim();
  let value = line.slice(eq + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  env[key] = value;
}

const missing = REQUIRED.filter((k) => !env[k]);
if (missing.length) fail(`Faltan valores en .env: ${missing.join(', ')}`);

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(env.SUPABASE_URL)) {
  fail('SUPABASE_URL debe tener la forma https://<ref>.supabase.co (sin barra final).');
}
const key = env.SUPABASE_PUBLISHABLE_KEY;
if (key.startsWith('sb_secret_')) {
  fail('SUPABASE_PUBLISHABLE_KEY es una clave SECRETA. Usa la clave publicable (sb_publishable_...).');
}
if (key.split('.').length === 3) {
  try {
    const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    if (payload.role !== 'anon') fail('La clave JWT de Supabase no es la "anon": nunca uses service_role en la app.');
  } catch {
    fail('SUPABASE_PUBLISHABLE_KEY no es una clave válida.');
  }
} else if (!key.startsWith('sb_publishable_')) {
  fail('SUPABASE_PUBLISHABLE_KEY debe empezar por sb_publishable_.');
}

const config = {
  supabase: { url: env.SUPABASE_URL, publishableKey: key },
  firebase: {
    apiKey: env.FIREBASE_API_KEY,
    authDomain: env.FIREBASE_AUTH_DOMAIN,
    projectId: env.FIREBASE_PROJECT_ID,
    storageBucket: env.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
    appId: env.FIREBASE_APP_ID,
  },
};

const out = `// Archivo generado por scripts/generar-env.mjs a partir de .env. No editar ni versionar.
export const RUNTIME_CONFIG = ${JSON.stringify(config, null, 2)} as const;
`;
writeFileSync(outPath, out, 'utf8');
console.log('[generar-env] src/environments/env.generated.ts actualizado.');
