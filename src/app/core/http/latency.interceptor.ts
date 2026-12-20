import type { HttpInterceptorFn } from '@angular/common/http';
import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { inject, isDevMode } from '@angular/core';
import { tap } from 'rxjs';

import { NetworkMetricsStore } from './network-metrics.store';

/** Mide la latencia de cada petición y la registra (sin cabeceras, cuerpos ni query string). */
export const latencyInterceptor: HttpInterceptorFn = (req, next) => {
  const store = inject(NetworkMetricsStore);
  const start = performance.now();
  let host = '';
  let path = '';
  try {
    const u = new URL(req.url, 'http://localhost');
    host = u.host;
    path = u.pathname;
  } catch {
    path = '';
  }

  const record = (status: number): void => {
    const ms = Math.round(performance.now() - start);
    const ok = status >= 200 && status < 400;
    store.record({ method: req.method, host, path, status, ms, at: Date.now(), ok });
    if (isDevMode()) {
      // Privacidad: el uid de las rutas de Storage no se muestra.
      const shown = path.replace(/(\/object\/(?:sign\/)?report-photos\/)[^/]+\//, '$1…/');
      console.info(`[HTTP] ${req.method} ${shown} → ${status} · ${ms} ms`);
    }
  };

  return next(req).pipe(
    tap({
      next: (event) => {
        if (event instanceof HttpResponse) record(event.status);
      },
      error: (err: unknown) => record(err instanceof HttpErrorResponse ? err.status : 0),
    }),
  );
};
