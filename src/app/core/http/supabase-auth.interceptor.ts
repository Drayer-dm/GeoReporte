import type { HttpHandlerFn, HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AUTH_SESSION } from '../auth/auth-session';

import { ApiError } from './api-error';
import { EXPECTED_UID } from './http-context';

/**
 * Cabeceras comunes hacia Supabase: apikey + Bearer (JWT de Firebase).
 * Solo para el host de Supabase: nunca se envían a Nominatim, Open-Meteo ni teselas.
 * Sin token válido NO se envía (una petición anónima devolvería [] o 42501 engañosos).
 * Ante un 401 renueva el token y reintenta UNA vez.
 */
export const supabaseAuthInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${environment.supabase.url}/`)) {
    return next(req);
  }
  const session = inject(AUTH_SESSION);

  const send = (forceRefresh: boolean, fn: HttpHandlerFn, original: HttpRequest<unknown>) => {
    const expected = original.context.get(EXPECTED_UID);
    if (expected && session.user()?.uid !== expected) {
      return throwError(() => new ApiError('unauthorized', 401, 'La sesión cambió durante el envío'));
    }
    return from(session.idToken(forceRefresh).catch(() => null)).pipe(
      switchMap((token) => {
        if (!token) {
          return throwError(() => new ApiError('unauthorized', 401, 'No se pudo validar tu sesión. Se reintentará'));
        }
        // La sesión pudo cambiar mientras se resolvía el token.
        if (expected && session.user()?.uid !== expected) {
          return throwError(() => new ApiError('unauthorized', 401, 'La sesión cambió durante el envío'));
        }
        const headers = original.headers
          .set('apikey', environment.supabase.publishableKey)
          .set('Authorization', `Bearer ${token}`);
        return fn(original.clone({ headers }));
      }),
    );
  };

  return send(false, next, req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 401) {
        return send(true, next, req);
      }
      return throwError(() => err);
    }),
  );
};
