import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

export type ApiErrorKind =
  | 'offline'
  | 'timeout'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'rate_limited'
  | 'server'
  | 'unknown';

/** Mensajes para el usuario. Nunca se muestra el texto crudo del servidor. */
const MESSAGES: Record<ApiErrorKind, string> = {
  offline: 'Sin conexión con el servidor',
  timeout: 'El servidor tardó demasiado en responder',
  unauthorized: 'Tu sesión expiró. Vuelve a iniciar sesión',
  forbidden: 'No tienes permiso para esta acción',
  not_found: 'El reporte ya no existe',
  conflict: 'El reporte ya existía en el servidor',
  validation: 'El servidor rechazó los datos del reporte',
  rate_limited: 'Demasiadas solicitudes. Intenta en unos segundos',
  server: 'El servidor tuvo un problema. Intenta de nuevo',
  unknown: 'Ocurrió un error inesperado',
};

const RETRYABLE: readonly ApiErrorKind[] = ['offline', 'timeout', 'rate_limited', 'server'];

/** Error de comunicación normalizado: lo único que ve el resto de la app. */
export class ApiError extends Error {
  constructor(
    readonly kind: ApiErrorKind,
    readonly status: number,
    message: string = MESSAGES[kind],
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Fallo transitorio: tiene sentido reintentar (o dejarlo en la cola offline). */
  get retryable(): boolean {
    return RETRYABLE.includes(this.kind);
  }
}

/** Traduce cualquier error (HTTP 4xx/5xx, sin red, timeout) a ApiError. */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) {
    return err;
  }
  if (err instanceof TimeoutError) {
    return new ApiError('timeout', 0);
  }
  if (err instanceof HttpErrorResponse) {
    const s = err.status;
    const body: unknown = err.error;
    const code = typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : undefined;
    // 42501 = RLS/permiso de Postgres (PostgREST puede responderlo con 401 o 403)
    if (code === '42501' || s === 403) return new ApiError('forbidden', s);
    if (s === 0) return new ApiError('offline', 0);
    if (s === 401) return new ApiError('unauthorized', s);
    if (s === 404) return new ApiError('not_found', s);
    if (s === 409 || code === '23505') return new ApiError('conflict', s);
    if (s === 408) return new ApiError('timeout', s);
    if (s === 429) return new ApiError('rate_limited', s);
    if (s === 400 || s === 413 || s === 422 || code === '23514') return new ApiError('validation', s);
    if (s >= 500) return new ApiError('server', s);
    return new ApiError('unknown', s);
  }
  return new ApiError('unknown', 0);
}
