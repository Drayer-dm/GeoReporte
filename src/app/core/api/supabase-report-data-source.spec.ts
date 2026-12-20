import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import type { AuthSession, SessionUser } from '../auth/auth-session';
import { AUTH_SESSION } from '../auth/auth-session';
import type { NewReportInput } from '../data/report-data-source';
import type { ApiError } from '../http/api-error';
import { EXPECTED_UID } from '../http/http-context';

import type { ReportRowDto } from './report.dto';
import { SupabaseReportDataSource } from './supabase-report-data-source';

const SB = environment.supabase.url;
const REST = `${SB}/rest/v1/reports`;
const STORAGE = `${SB}/storage/v1`;
const ID = '3f2b8c1e-5a7d-4e2a-9c1b-0d4e6f8a1b2c';
const UID = 'uid-1';

function row(over: Partial<ReportRowDto> = {}): ReportRowDto {
  return {
    id: ID,
    folio: 'GR-0429',
    owner_id: UID,
    category: 'bache',
    title: 'Bache',
    description: '',
    status: 'pendiente',
    priority: null,
    lat: -33.4,
    lng: -70.6,
    accuracy_m: 5,
    address: 'Calle 1',
    photo_path: null,
    temp_c: null,
    weather_code: null,
    created_at: '2026-01-01T10:00:00Z',
    ...over,
  };
}

const input: NewReportInput = {
  id: ID,
  category: 'bache',
  title: 'Bache',
  description: '',
  lat: -33.4,
  lng: -70.6,
  accuracyM: 5,
  address: 'Calle 1',
  createdAt: '2026-01-01T10:00:00Z',
};

describe('SupabaseReportDataSource', () => {
  let ds: SupabaseReportDataSource;
  let ctrl: HttpTestingController;
  const user = signal<SessionUser | null>({ uid: UID, email: null, displayName: null });

  beforeEach(() => {
    user.set({ uid: UID, email: null, displayName: null });
    const session: AuthSession = {
      ready: signal(true),
      user,
      whenReady: async () => undefined,
      idToken: async () => 'tok',
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AUTH_SESSION, useValue: session }],
    });
    ds = TestBed.inject(SupabaseReportDataSource);
    ctrl = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => ctrl.verify());

  describe('list', () => {
    it('pide las columnas necesarias, orden y límite; sin fotos no firma', () => {
      let out: unknown[] = [];
      ds.list().subscribe((r) => (out = r));
      const req = ctrl.expectOne((r) => r.url.startsWith(`${REST}?select=`));
      expect(req.request.method).toBe('GET');
      expect(req.request.url).toContain('order=created_at.desc');
      expect(req.request.url).toContain('limit=200');
      expect(req.request.url).not.toContain('updated_at');
      req.flush([row(), { ...row(), id: 'malo' }]);
      expect(out.length).toBe(1);
    });

    it('firma todas las fotos en un solo request y arma la URL completa', () => {
      const p1 = `${UID}/${ID}.jpg`;
      const id2 = '4f2b8c1e-5a7d-4e2a-9c1b-0d4e6f8a1b2c';
      const p2 = `${UID}/${id2}.png`;
      let out: { photoUrl?: string }[] = [];
      ds.list().subscribe((r) => (out = r));
      ctrl
        .expectOne((r) => r.url.startsWith(`${REST}?`))
        .flush([
          row({ photo_path: p1 }),
          row({ id: id2, folio: 'GR-0430', photo_path: p2 }),
          row({ id: '5f2b8c1e-5a7d-4e2a-9c1b-0d4e6f8a1b2c', folio: 'GR-0431' }),
        ]);
      const sign = ctrl.expectOne(`${STORAGE}/object/sign/report-photos`);
      expect(sign.request.method).toBe('POST');
      expect(sign.request.body).toEqual({ expiresIn: 3600, paths: [p1, p2] });
      sign.flush([
        { path: p1, signedURL: `/object/sign/report-photos/${p1}?token=a`, error: null },
        { path: p2, signedURL: null, error: 'Object not found' },
      ]);
      expect(out[0].photoUrl).toBe(`${STORAGE}/object/sign/report-photos/${p1}?token=a`);
      expect(out[1].photoUrl).toBeUndefined();
      expect(out.length).toBe(3);
    });

    it('si la firma falla devuelve los reportes sin foto', () => {
      let out: { photoUrl?: string }[] = [];
      ds.list().subscribe((r) => (out = r));
      ctrl.expectOne((r) => r.url.startsWith(`${REST}?`)).flush([row({ photo_path: `${UID}/${ID}.jpg` })]);
      ctrl.expectOne(`${STORAGE}/object/sign/report-photos`).flush({}, { status: 400, statusText: 'Bad' });
      expect(out.length).toBe(1);
      expect(out[0].photoUrl).toBeUndefined();
    });

    it('un 403 llega como ApiError forbidden sin reintentos', () => {
      let err: ApiError | undefined;
      ds.list().subscribe({ error: (e: ApiError) => (err = e) });
      ctrl.expectOne((r) => r.url.startsWith(`${REST}?`)).flush({}, { status: 403, statusText: 'Forbidden' });
      expect(err?.kind).toBe('forbidden');
    });
  });

  describe('create', () => {
    it('sin foto: POST con on_conflict y Prefer de idempotencia', () => {
      let out: { folio?: string } | undefined;
      ds.create(input).subscribe((r) => (out = r));
      const req = ctrl.expectOne((r) => r.url.startsWith(`${REST}?on_conflict=id`));
      expect(req.request.method).toBe('POST');
      expect(req.request.headers.get('Prefer')).toBe('return=representation,resolution=ignore-duplicates');
      expect(req.request.body).not.toHaveProperty('owner_id');
      expect(req.request.body).toMatchObject({ id: ID, photo_path: null });
      req.flush([row()]);
      expect(out?.folio).toBe('GR-0429');
    });

    it('con foto: sube primero (upsert, content-type) y luego inserta con photo_path', () => {
      let out: { photoUrl?: string } | undefined;
      const blob = new Blob(['x'], { type: 'image/jpeg' });
      ds.create({ ...input, photo: blob }).subscribe((r) => (out = r));
      const path = `${UID}/${ID}.jpg`;
      const up = ctrl.expectOne(`${STORAGE}/object/report-photos/${path}`);
      expect(up.request.method).toBe('POST');
      expect(up.request.headers.get('x-upsert')).toBe('true');
      expect(up.request.headers.get('content-type')).toBe('image/jpeg');
      expect(up.request.body).toBe(blob);
      up.flush({ Key: 'k' });
      const ins = ctrl.expectOne((r) => r.url.startsWith(`${REST}?on_conflict=id`));
      expect(ins.request.body).toMatchObject({ photo_path: path });
      ins.flush([row({ photo_path: path })]);
      ctrl
        .expectOne(`${STORAGE}/object/sign/report-photos`)
        .flush([{ path, signedURL: `/object/sign/report-photos/${path}?token=t`, error: null }]);
      expect(out?.photoUrl).toContain('token=t');
    });

    it('respuesta [] (reintento ya creado): hace GET por id', () => {
      let out: { id?: string } | undefined;
      ds.create(input).subscribe((r) => (out = r));
      ctrl.expectOne((r) => r.url.startsWith(`${REST}?on_conflict=id`)).flush([]);
      const get = ctrl.expectOne((r) => r.method === 'GET' && r.url.includes(`id=eq.${ID}`));
      get.flush([row()]);
      expect(out?.id).toBe(ID);
    });

    it('[] con una fila de otro propietario: conflict, no se adopta', () => {
      let err: ApiError | undefined;
      ds.create(input).subscribe({ error: (e: ApiError) => (err = e) });
      ctrl.expectOne((r) => r.url.startsWith(`${REST}?on_conflict=id`)).flush([]);
      ctrl.expectOne((r) => r.method === 'GET').flush([row({ owner_id: 'otro' })]);
      expect(err?.kind).toBe('conflict');
      expect(err?.status).toBe(409);
    });

    it('tipo de foto no admitido: validation sin llamar a la red', () => {
      let err: ApiError | undefined;
      ds.create({ ...input, photo: new Blob(['x'], { type: 'image/gif' }) }).subscribe({
        error: (e: ApiError) => (err = e),
      });
      expect(err?.kind).toBe('validation');
    });

    it('sin usuario: unauthorized', () => {
      user.set(null);
      let err: ApiError | undefined;
      ds.create(input).subscribe({ error: (e: ApiError) => (err = e) });
      expect(err?.kind).toBe('unauthorized');
      expect(err?.status).toBe(401);
    });

    it('id no uuid: validation', () => {
      let err: ApiError | undefined;
      ds.create({ ...input, id: '1;drop' }).subscribe({ error: (e: ApiError) => (err = e) });
      expect(err?.kind).toBe('validation');
    });
  });

  describe('update', () => {
    it('PATCH con Prefer return=representation y solo los campos cambiados', () => {
      let out: { status?: string } | undefined;
      ds.update(ID, { status: 'resuelto' }).subscribe((r) => (out = r));
      const req = ctrl.expectOne((r) => r.method === 'PATCH' && r.url.startsWith(`${REST}?id=eq.${ID}`));
      expect(req.request.headers.get('Prefer')).toBe('return=representation');
      expect(req.request.body).toEqual({ status: 'resuelto' });
      req.flush([row({ status: 'resuelto' })]);
      expect(out?.status).toBe('resuelto');
    });

    it('[] en el PATCH es forbidden', () => {
      let err: ApiError | undefined;
      ds.update(ID, { title: 'x' }).subscribe({ error: (e: ApiError) => (err = e) });
      ctrl.expectOne((r) => r.method === 'PATCH').flush([]);
      expect(err?.kind).toBe('forbidden');
    });

    it('photo null: photo_path null y borra el objeto', () => {
      ds.update(ID, { photo: null }).subscribe();
      const req = ctrl.expectOne((r) => r.method === 'PATCH');
      expect(req.request.body).toEqual({ photo_path: null });
      req.flush([row()]);
      const del = ctrl.expectOne((r) => r.method === 'DELETE' && r.url === `${STORAGE}/object/report-photos`);
      expect((del.request.body as { prefixes: string[] }).prefixes).toContain(`${UID}/${ID}.jpg`);
      del.flush([]);
    });

    it('photo Blob: sube y manda photo_path', () => {
      ds.update(ID, { photo: new Blob(['x'], { type: 'image/webp' }) }).subscribe();
      ctrl.expectOne(`${STORAGE}/object/report-photos/${UID}/${ID}.webp`).flush({});
      const req = ctrl.expectOne((r) => r.method === 'PATCH');
      expect(req.request.body).toEqual({ photo_path: `${UID}/${ID}.webp` });
      req.flush([row()]);
    });
  });

  describe('remove', () => {
    it('DELETE con Prefer y borra la foto en Storage', () => {
      const path = `${UID}/${ID}.jpg`;
      let done = false;
      ds.remove(ID).subscribe(() => (done = true));
      const req = ctrl.expectOne((r) => r.method === 'DELETE' && r.url.startsWith(`${REST}?id=eq.${ID}`));
      expect(req.request.headers.get('Prefer')).toBe('return=representation');
      req.flush([{ id: ID, photo_path: path }]);
      const del = ctrl.expectOne((r) => r.url === `${STORAGE}/object/report-photos`);
      expect(del.request.body).toEqual({ prefixes: [path] });
      del.flush({}, { status: 500, statusText: 'Err' }); // mejor esfuerzo: no rompe el borrado
      expect(done).toBe(true);
    });

    it('sin foto no toca Storage', () => {
      ds.remove(ID).subscribe();
      ctrl.expectOne((r) => r.method === 'DELETE').flush([{ id: ID, photo_path: null }]);
    });

    it('[] en el DELETE y la fila ya no existe: éxito idempotente', () => {
      let done = false;
      ds.remove(ID).subscribe(() => (done = true));
      ctrl.expectOne((r) => r.method === 'DELETE').flush([]);
      ctrl.expectOne((r) => r.method === 'GET' && r.url.includes(`id=eq.${ID}`)).flush([]);
      expect(done).toBe(true);
    });

    it('[] en el DELETE y la fila existe (ajena): forbidden', () => {
      let err: ApiError | undefined;
      ds.remove(ID).subscribe({ error: (e: ApiError) => (err = e) });
      ctrl.expectOne((r) => r.method === 'DELETE').flush([]);
      ctrl.expectOne((r) => r.method === 'GET').flush([row({ owner_id: 'otro' })]);
      expect(err?.kind).toBe('forbidden');
    });

    it('propaga el uid esperado en el contexto de la petición', () => {
      ds.remove(ID).subscribe();
      const req = ctrl.expectOne((r) => r.method === 'DELETE');
      expect(req.request.context.get(EXPECTED_UID)).toBe(UID);
      req.flush([{ id: ID, photo_path: null }]);
    });
  });
});
