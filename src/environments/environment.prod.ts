import { RUNTIME_CONFIG } from './env.generated';

export const environment = {
  production: true,
  ...RUNTIME_CONFIG,
};
