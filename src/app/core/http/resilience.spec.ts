import { HttpErrorResponse } from '@angular/common/http';
import { defer, lastValueFrom, NEVER, of, throwError } from 'rxjs';

import { ApiError } from './api-error';
import { withResilience } from './resilience';

describe('withResilience', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Falla `fails` veces con `status` y después responde 'ok'. */
  function flaky(fails: number, status: number) {
    let calls = 0;
    const source = defer(() => {
      calls++;
      return calls <= fails ? throwError(() => new HttpErrorResponse({ status })) : of('ok');
    });
    return { source, calls: () => calls };
  }

  it('reintenta un 503 con backoff y termina bien', async () => {
    const f = flaky(2, 503);
    const p = lastValueFrom(f.source.pipe(withResilience({ retries: 2, baseDelayMs: 100 })));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toBe('ok');
    expect(f.calls()).toBe(3);
  });

  it('no reintenta un 4xx', async () => {
    const f = flaky(5, 403);
    const p = lastValueFrom(f.source.pipe(withResilience({ retries: 2, baseDelayMs: 100 })));
    const assertion = expect(p).rejects.toMatchObject({ kind: 'forbidden' });
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(f.calls()).toBe(1);
  });

  it('agota los reintentos y devuelve ApiError', async () => {
    const f = flaky(10, 500);
    const p = lastValueFrom(f.source.pipe(withResilience({ retries: 1, baseDelayMs: 100 })));
    const assertion = expect(p).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(f.calls()).toBe(2);
  });

  it('el timeout se reintenta y acaba como ApiError timeout', async () => {
    let calls = 0;
    const source = defer(() => {
      calls++;
      return NEVER;
    });
    const p = lastValueFrom(source.pipe(withResilience({ timeoutMs: 500, retries: 1, baseDelayMs: 100 })));
    const assertion = expect(p).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(calls).toBe(2);
  });
});
