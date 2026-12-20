import type { MonoTypeOperatorFunction, Observable } from 'rxjs';
import { catchError, retry, throwError, timeout, timer } from 'rxjs';

import { toApiError } from './api-error';

export interface ResilienceOptions {
  /** Tiempo máximo de cada intento. */
  timeoutMs?: number;
  /** Reintentos extra ante fallos transitorios (sin red, timeout, 429, 5xx). */
  retries?: number;
  /** Espera base del backoff exponencial: base, 2·base, 4·base… (+ jitter). */
  baseDelayMs?: number;
}

/**
 * Timeout por intento + reintentos con backoff exponencial solo ante fallos transitorios.
 * Un 4xx (datos inválidos, sin permiso) no se reintenta. El error final siempre es ApiError.
 */
export function withResilience<T>({
  timeoutMs = 10_000,
  retries = 2,
  baseDelayMs = 400,
}: ResilienceOptions = {}): MonoTypeOperatorFunction<T> {
  return (source: Observable<T>) =>
    source.pipe(
      timeout({ first: timeoutMs }),
      retry({
        count: retries,
        delay: (err: unknown, attempt: number) => {
          const e = toApiError(err);
          if (!e.retryable) {
            return throwError(() => e);
          }
          return timer(baseDelayMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 150));
        },
      }),
      catchError((err: unknown) => throwError(() => toApiError(err))),
    );
}
