import { RUNTIME_CONFIG } from './env.generated';

// `ng build` reemplaza este archivo por environment.prod.ts (ver fileReplacements en angular.json).
// Los valores de Supabase y Firebase vienen de .env, generados por scripts/generar-env.mjs.
export const environment = {
  production: false,
  ...RUNTIME_CONFIG,
};
