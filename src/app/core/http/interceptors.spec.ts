import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import type { TestRequest } from '@angular/common/http/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import type { AuthSession, SessionUser } from '../auth/auth-session';
import { AUTH_SESSION } from '../auth/auth-session';

import type { ApiError } from './api-error';
import { contextForUid } from './http-context';
import { latencyInterceptor } from './latency.interceptor';
import { NetworkMetricsStore } from './network-metrics.store';
import { supabaseAuthInterceptor } from './supabase-auth.interceptor';

const SB = environment.supabase.url;

/** Las peticiones a Supabase salen tras resolver el token (promesa): se espera a que aparezcan. */
let ctrlRef: HttpTestingController;
function nextReq(url: string): Promise<TestRequest> {
  return vi.waitFor(() => {
    const [r] = ctrlRef.match(url);
    if (!r) throw new Error('petición aún no emitida');
    return r;
  });
}

describe('interceptores HTTP', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let idToken: ReturnType<typeof vi.fn>;
  const user = signal<SessionUser | null>(null);

  beforeEach(() => {
    user.set(null);
    idToken = vi.fn(async (force?: boolean) => (force ? 'tok-nuevo' : 'tok-viejo'));
    const session: AuthSession = {
      ready: signal(true),
      user,
      whenReady: async () => undefined,
      idToken: idToken as unknown as AuthSession['idToken'],
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([supabaseAuthInterceptor, latencyInterceptor])),
        provideHttpClientTesting(),
        { provide: AUTH_SESSION, useValue: session },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
    ctrlRef = ctrl;
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  afterEach(() => ctrl.verify());

  it('añade apikey y Bearer solo a Supabase', async () => {
    http.get(`${SB}/rest/v1/reports`).subscribe();
    const req = await nextReq(`${SB}/rest/v1/reports`);
    expect(req.request.headers.get('apikey')).toBe(environment.supabase.publishableKey);
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok-viejo');
    req.flush([]);
  });

  it.each([
    'https://nominatim.openstreetmap.org/reverse?lat=1&lon=2',
    'https://api.open-meteo.com/v1/forecast?latitude=1',
    'https://tile.openstreetmap.org/1/2/3.png',
    `${SB}.evil.test/rest/v1/reports`,
  ])('no adjunta credenciales a %s', async (url) => {
    http.get(url).subscribe();
    const req = ctrl.expectOne(url);
    expect(req.request.headers.has('apikey')).toBe(false);
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(idToken).not.toHaveBeenCalled();
    req.flush({});
  });

  it('sin token no envía la petición y falla con unauthorized', async () => {
    idToken.mockResolvedValue(null);
    let err: ApiError | undefined;
    http.get(`${SB}/rest/v1/reports`).subscribe({ error: (e: ApiError) => (err = e) });
    await vi.waitFor(() => expect(err).toBeDefined());
    expect(err?.kind).toBe('unauthorized');
    ctrl.expectNone(`${SB}/rest/v1/reports`);
  });

  it('si idToken lanza error tampoco envía', async () => {
    idToken.mockRejectedValue(new Error('firebase'));
    let err: ApiError | undefined;
    http.get(`${SB}/rest/v1/reports`).subscribe({ error: (e: ApiError) => (err = e) });
    await vi.waitFor(() => expect(err?.kind).toBe('unauthorized'));
    ctrl.expectNone(`${SB}/rest/v1/reports`);
  });

  it('401 y luego idToken(true) null: falla sin reenviar', async () => {
    let err: ApiError | undefined;
    http.get(`${SB}/rest/v1/reports`).subscribe({ error: (e: ApiError) => (err = e) });
    const first = await nextReq(`${SB}/rest/v1/reports`);
    idToken.mockResolvedValue(null);
    first.flush({}, { status: 401, statusText: 'Unauthorized' });
    await vi.waitFor(() => expect(err?.kind).toBe('unauthorized'));
    ctrl.expectNone(`${SB}/rest/v1/reports`);
  });

  it('si la sesión cambió respecto al uid esperado, no envía', async () => {
    user.set({ uid: 'otro', email: null, displayName: null });
    let err: ApiError | undefined;
    http
      .get(`${SB}/rest/v1/reports`, { context: contextForUid('uid-1') })
      .subscribe({ error: (e: ApiError) => (err = e) });
    await vi.waitFor(() => expect(err).toBeDefined());
    expect(err?.message).toBe('La sesión cambió durante el envío');
    expect(idToken).not.toHaveBeenCalled();
    ctrl.expectNone(`${SB}/rest/v1/reports`);
  });

  it('con el uid esperado vigente sí envía', async () => {
    user.set({ uid: 'uid-1', email: null, displayName: null });
    http.get(`${SB}/rest/v1/reports`, { context: contextForUid('uid-1') }).subscribe();
    (await nextReq(`${SB}/rest/v1/reports`)).flush([]);
  });

  it('enmascara el uid de las rutas de Storage en el log de desarrollo', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    http.get('https://example.test/storage/v1/object/report-photos/uid-secreto/a.jpg').subscribe();
    ctrl.expectOne(() => true).flush({});
    expect(info.mock.calls.flat().join(' ')).not.toContain('uid-secreto');
  });

  it('401 -> reintento con idToken(true) -> 200', async () => {
    let result: unknown;
    http.get(`${SB}/rest/v1/reports`).subscribe((r) => (result = r));
    const first = await nextReq(`${SB}/rest/v1/reports`);
    expect(first.request.headers.get('Authorization')).toBe('Bearer tok-viejo');
    first.flush({}, { status: 401, statusText: 'Unauthorized' });

    const second = await nextReq(`${SB}/rest/v1/reports`);
    expect(idToken).toHaveBeenLastCalledWith(true);
    expect(second.request.headers.get('Authorization')).toBe('Bearer tok-nuevo');
    second.flush({ ok: 1 });
    expect(result).toEqual({ ok: 1 });
  });

  it('un segundo 401 llega al llamador (sin bucle)', async () => {
    let status = 0;
    http.get(`${SB}/rest/v1/reports`).subscribe({ error: (e: { status: number }) => (status = e.status) });
    for (let i = 0; i < 2; i++) {
      const r = await nextReq(`${SB}/rest/v1/reports`);
      r.flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    expect(status).toBe(401);
    expect(idToken).toHaveBeenCalledTimes(2);
  });

  it('las métricas no guardan query string ni cabeceras', async () => {
    const store = TestBed.inject(NetworkMetricsStore);
    http.get('https://api.open-meteo.com/v1/forecast?latitude=-33.4&longitude=-70.6').subscribe();
    ctrl.expectOne((r) => r.url.startsWith('https://api.open-meteo.com')).flush({});
    const [entry] = store.entries();
    expect(entry.path).toBe('/v1/forecast');
    expect(entry.host).toBe('api.open-meteo.com');
    expect(JSON.stringify(entry)).not.toContain('latitude');
    expect(entry.ok).toBe(true);
    expect(entry.status).toBe(200);
    expect(store.lastLatencyMs()).toBe(entry.ms);
    expect(store.errorCount()).toBe(0);
  });

  it('cuenta errores y limita a 20 entradas', () => {
    const store = TestBed.inject(NetworkMetricsStore);
    for (let i = 0; i < 25; i++) {
      http.get('https://example.test/x').subscribe({ error: () => undefined });
      ctrl.expectOne('https://example.test/x').flush({}, { status: 500, statusText: 'Err' });
    }
    expect(store.entries().length).toBe(20);
    expect(store.errorCount()).toBe(20);
    expect(store.avgLatencyMs()).not.toBeNull();
  });
});
