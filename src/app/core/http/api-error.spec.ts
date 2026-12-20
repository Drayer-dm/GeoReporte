import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

import { ApiError, toApiError } from './api-error';

const http = (status: number, error?: unknown) => new HttpErrorResponse({ status, error });

describe('toApiError', () => {
  it.each([
    [0, 'offline', true],
    [400, 'validation', false],
    [401, 'unauthorized', false],
    [403, 'forbidden', false],
    [404, 'not_found', false],
    [409, 'conflict', false],
    [422, 'validation', false],
    [429, 'rate_limited', true],
    [500, 'server', true],
    [503, 'server', true],
  ])('estado %i -> %s (reintentable: %s)', (status, kind, retryable) => {
    const e = toApiError(http(status));
    expect(e.kind).toBe(kind);
    expect(e.status).toBe(status);
    expect(e.retryable).toBe(retryable);
  });

  it('42501 es forbidden aunque llegue como 401', () => {
    expect(toApiError(http(401, { code: '42501' })).kind).toBe('forbidden');
  });

  it('23505 es conflict', () => {
    expect(toApiError(http(400, { code: '23505' })).kind).toBe('conflict');
  });

  it('23514 es validation', () => {
    expect(toApiError(http(400, { code: '23514' })).kind).toBe('validation');
  });

  it('TimeoutError es timeout reintentable', () => {
    const e = toApiError(new TimeoutError());
    expect(e.kind).toBe('timeout');
    expect(e.retryable).toBe(true);
  });

  it('un ApiError pasa sin cambios', () => {
    const e = new ApiError('forbidden', 403);
    expect(toApiError(e)).toBe(e);
  });

  it('un error desconocido es unknown', () => {
    expect(toApiError(new Error('x')).kind).toBe('unknown');
  });

  it('no filtra el texto crudo del servidor', () => {
    expect(toApiError(http(500, { message: 'secreto interno' })).message).not.toContain('secreto');
  });
});
