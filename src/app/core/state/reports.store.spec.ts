import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { GeocodingService } from '../api/geocoding.service';
import { AUTH_SESSION, type SessionUser } from '../auth/auth-session';
import { MOCK_REPORTS } from '../data/mock-reports';
import { type NewReportInput, REPORT_DATA_SOURCE } from '../data/report-data-source';
import { ApiError } from '../http/api-error';
import type { Report } from '../models/report.model';
import { FeedbackService } from '../services/feedback.service';
import { KEY_VALUE_STORAGE, type KeyValueStorage, OfflineCacheService } from '../storage/offline-cache.service';

import { NetworkStatus } from './network-status';
import { ReportsStore } from './reports.store';

// Almacenamiento en memoria: la caché y la cola se pueden inspeccionar sin plugin nativo.
const mem = new Map<string, string>();
const memoryStorage: KeyValueStorage = {
  get: (key) => Promise.resolve(mem.get(key) ?? null),
  set: (key, value) => {
    mem.set(key, value);
    return Promise.resolve();
  },
  remove: (key) => {
    mem.delete(key);
    return Promise.resolve();
  },
};

const POS = { lat: -33.4378, lng: -70.6504, accuracyM: 10 };
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const user = (uid: string): SessionUser => ({ uid, email: null, displayName: null });

/** Reporte del servidor a partir de un alta (folio real y URL firmada si llevaba foto). */
function serverReport(input: NewReportInput, folio = 'GR-0500', ownerId = 'u1'): Report {
  const { photo, ...data } = input;
  return {
    ...data,
    folio,
    ownerId,
    status: 'pendiente',
    sync: 'sincronizado',
    ...(photo ? { photoUrl: 'https://signed.example/foto.jpg' } : {}),
  };
}

function ownReport(id: string, patch: Partial<Report> = {}): Report {
  return {
    id,
    folio: 'GR-0100',
    ownerId: 'u1',
    category: 'bache',
    title: 'Mío',
    description: '',
    status: 'pendiente',
    sync: 'sincronizado',
    lat: POS.lat,
    lng: POS.lng,
    accuracyM: 5,
    address: 'Calle 1',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...patch,
  };
}

describe('ReportsStore', () => {
  const sessionUser = signal<SessionUser | null>(user('u1'));
  const feedback = { ok: vi.fn(), pending: vi.fn(), info: vi.fn(), error: vi.fn() };
  let source: {
    list: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  };
  let net: NetworkStatus;
  const geocoding = { addressFor: vi.fn(() => of<string | null>(null)) };

  function setup(list: Report[] = MOCK_REPORTS): ReportsStore {
    // El «servidor» guarda lo que recibe, así lo que se envía aparece en la siguiente lista.
    let rows = [...list];
    source = {
      list: vi.fn(() => of([...rows])),
      create: vi.fn((i: NewReportInput) => {
        const created = serverReport(i);
        rows = [created, ...rows.filter((r) => r.id !== created.id)];
        return of(created);
      }),
      update: vi.fn((id: string, changes: Record<string, unknown>) => {
        const { photo, ...rest } = changes;
        void photo;
        const next = { ...(rows.find((r) => r.id === id) ?? ownReport(id)), ...rest } as Report;
        rows = rows.map((r) => (r.id === id ? next : r));
        return of(next);
      }),
      remove: vi.fn((id: string) => {
        rows = rows.filter((r) => r.id !== id);
        return of(undefined);
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: REPORT_DATA_SOURCE, useValue: source },
        { provide: FeedbackService, useValue: feedback },
        { provide: KEY_VALUE_STORAGE, useValue: memoryStorage },
        { provide: GeocodingService, useValue: geocoding },
        {
          provide: AUTH_SESSION,
          useValue: {
            ready: signal(true),
            user: sessionUser,
            whenReady: () => Promise.resolve(),
            idToken: () => Promise.resolve(null),
          },
        },
      ],
    });
    net = TestBed.inject(NetworkStatus);
    return TestBed.inject(ReportsStore);
  }

  beforeEach(() => {
    mem.clear();
    sessionUser.set(user('u1'));
    Object.values(feedback).forEach((f) => f.mockClear());
    geocoding.addressFor.mockReset().mockReturnValue(of(null));
  });

  // ------------------------------------------------------------ Carga y filtros

  describe('lectura', () => {
    let store: ReportsStore;
    beforeEach(async () => {
      store = setup();
      await store.reload();
    });

    it('carga los reportes del servidor', () => {
      expect(store.reports().length).toBe(14);
      expect(store.loading()).toBe(false);
      expect(store.error()).toBeNull();
      expect(store.reports().every((r) => r.sync === 'sincronizado')).toBe(true);
    });

    it('filtra por categoría', () => {
      store.categoryFilter.set('fuga');
      expect(store.filtered().length).toBe(3);
      expect(store.filtered().every((r) => r.category === 'fuga')).toBe(true);
    });

    it('filtra por texto (folio o dirección)', () => {
      store.query.set('gr-0428');
      expect(store.filtered().map((r) => r.folio)).toEqual(['GR-0428']);
      store.query.set('bandera');
      expect(store.filtered().length).toBe(1);
    });

    it('ordena por cercanía', () => {
      const d = store.withDistance().map((r) => r.distanceM);
      expect(d).toEqual([...d].sort((a, b) => a - b));
    });

    it('filtra por estado y cuenta los estados excluidos', () => {
      expect(store.activeFilterCount()).toBe(0);
      store.statusFilter.set(['pendiente']);
      expect(store.activeFilterCount()).toBe(2);
      expect(store.filtered().every((r) => r.status === 'pendiente')).toBe(true);
    });

    it('resuelve el reporte seleccionado con su distancia', () => {
      expect(store.selected()).toBeUndefined();
      store.selectedId.set('1');
      expect(store.selected()?.id).toBe('1');
      expect(store.selected()?.distanceM).toBeGreaterThanOrEqual(0);
      store.selectedId.set('no-existe');
      expect(store.selected()).toBeUndefined();
    });

    it('clearFilters restablece también los estados', () => {
      store.statusFilter.set([]);
      store.clearFilters();
      expect(store.statusFilter().length).toBe(3);
      expect(store.activeFilterCount()).toBe(0);
    });

    it('setUserPosition actualiza la posición y las distancias', () => {
      const before = store.withDistance()[0].distanceM;
      store.setUserPosition({ lat: -33.5, lng: -70.7, accuracyM: 9 });
      expect(store.userPosition()).toEqual({ lat: -33.5, lng: -70.7, accuracyM: 9 });
      expect(store.withDistance()[0].distanceM).not.toBe(before);
    });

    it('guarda la lista en la caché del usuario', async () => {
      await vi.waitFor(() => expect(mem.has(OfflineCacheService.cacheKey('u1'))).toBe(true));
      expect(JSON.parse(mem.get(OfflineCacheService.cacheKey('u1'))!)).toHaveLength(14);
    });
  });

  // ------------------------------------------------------------ Caché e hidratación

  describe('caché', () => {
    it('muestra al instante lo cacheado, sin skeleton, mientras el servidor responde', async () => {
      mem.set(OfflineCacheService.cacheKey('u1'), JSON.stringify([ownReport('c1'), ownReport('c2')]));
      const store = setup();
      source.list.mockReturnValue(NEVER);
      void store.reload();
      await vi.waitFor(() => expect(store.reports().length).toBe(2));
      expect(store.loading()).toBe(false);
      expect(store.refreshing()).toBe(true);
      expect(store.error()).toBeNull();
    });

    it('sin caché muestra el skeleton hasta que llega la lista', async () => {
      const store = setup();
      source.list.mockReturnValue(NEVER);
      void store.reload();
      await Promise.resolve();
      expect(store.loading()).toBe(true);
      expect(store.reports()).toEqual([]);
    });

    it('si la red falla con caché, la mantiene, no muestra error y avisa discretamente', async () => {
      mem.set(OfflineCacheService.cacheKey('u1'), JSON.stringify([ownReport('c1')]));
      const store = setup();
      source.list.mockReturnValue(throwError(() => new ApiError('server', 500)));
      await store.reload();
      expect(store.reports().map((r) => r.id)).toEqual(['c1']);
      expect(store.error()).toBeNull();
      expect(feedback.pending).toHaveBeenCalled();
    });

    it('sin caché y con fallo de red muestra el mensaje de error', async () => {
      const store = setup();
      source.list.mockReturnValue(throwError(() => new ApiError('server', 500)));
      await store.reload();
      expect(store.error()).toBe('El servidor tuvo un problema. Intenta de nuevo');
      expect(store.loading()).toBe(false);
    });

    it('sin conexión no pide la lista y conserva la caché', async () => {
      mem.set(OfflineCacheService.cacheKey('u1'), JSON.stringify([ownReport('c1')]));
      const store = setup();
      net.simulatedOffline.set(true);
      await store.reload();
      expect(source.list).not.toHaveBeenCalled();
      expect(store.reports().length).toBe(1);
      expect(store.error()).toBeNull();
    });

    it('un dato corrupto en la caché se descarta y la app sigue', async () => {
      mem.set(OfflineCacheService.cacheKey('u1'), '{no es json');
      mem.set(OfflineCacheService.outboxKey('u1'), '[[[');
      const store = setup([ownReport('s1')]);
      await store.reload();
      expect(store.reports().map((r) => r.id)).toEqual(['s1']);
      expect(mem.get(OfflineCacheService.outboxKey('u1'))).toBeUndefined();
    });

    it('refresh recarga del servidor y devuelve cuántos hay; sin red lanza ApiError', async () => {
      const store = setup();
      await store.reload();
      source.list.mockReturnValue(of([ownReport('n1')]));
      expect(await store.refresh()).toBe(1);
      net.simulatedOffline.set(true);
      await expect(store.refresh()).rejects.toMatchObject({ kind: 'offline' });
    });
  });

  // ------------------------------------------------------------------ Creación

  describe('creación', () => {
    it('sin conexión queda en la cola: uuid v4, folio vacío, autor actual y sync pendiente', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      const { report, synced } = await store.create({ ...POS, category: 'bache', priority: 'alta' });
      expect(report.id).toMatch(UUID_V4);
      expect(report.folio).toBe('');
      expect(report.ownerId).toBe('u1');
      expect(report.sync).toBe('pendiente');
      expect(report.priority).toBe('alta');
      expect(report.title).toBe('Bache en calzada');
      expect(report.address).toContain('-33.4378');
      expect(store.reports()[0].id).toBe(report.id);
      expect(await synced).toEqual({ kind: 'queued' });
      expect(source.create).not.toHaveBeenCalled();
      const saved = JSON.parse(mem.get(OfflineCacheService.outboxKey('u1'))!);
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ kind: 'create', reportId: report.id });
    });

    it('al volver la red, syncPending envía la cola y reemplaza por el reporte del servidor', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      const { report } = await store.create({ ...POS, category: 'fuga', title: 'Tubo roto' });
      net.simulatedOffline.set(false);
      expect(await store.syncPending()).toBe(1);
      const sent = source.create.mock.calls[0][0] as NewReportInput;
      expect(sent.id).toBe(report.id);
      expect(sent.title).toBe('Tubo roto');
      const now = store.byId(report.id)!;
      expect(now.folio).toBe('GR-0500');
      expect(now.sync).toBe('sincronizado');
      expect(store.queue()).toEqual([]);
      expect(JSON.parse(mem.get(OfflineCacheService.outboxKey('u1'))!)).toEqual([]);
    });

    it('con red envía de inmediato y synced trae el folio real', async () => {
      const store = setup([]);
      await store.reload();
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      expect(report.folio).toBe('');
      const outcome = await synced;
      expect(outcome).toMatchObject({ kind: 'sent', report: { folio: 'GR-0500' } });
      expect(store.byId(report.id)!.sync).toBe('sincronizado');
    });

    it('envía la foto como Blob y la muestra local mientras está en cola', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      const photoUrl = 'data:image/jpeg;base64,/9j/AAAA';
      const { report } = await store.create({ ...POS, category: 'bache', photoUrl });
      expect(report.photoUrl).toBe(photoUrl);
      net.simulatedOffline.set(false);
      await store.syncPending();
      const sent = source.create.mock.calls[0][0] as NewReportInput;
      expect(sent.photo).toBeInstanceOf(Blob);
      expect(store.byId(report.id)!.photoUrl).toBe('https://signed.example/foto.jpg');
    });

    it('usa address, tempC y weatherCode del borrador cuando vienen', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      const { report } = await store.create({
        ...POS,
        category: 'bache',
        address: ' Av. Siempre Viva 742 ',
        tempC: 21.5,
        weatherCode: 3,
      });
      expect(report.address).toBe('Av. Siempre Viva 742');
      expect(report.tempC).toBe(21.5);
      expect(report.weatherCode).toBe(3);
    });

    it('un fallo transitorio deja el reporte en la cola como pendiente', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('server', 500)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      expect(await synced).toMatchObject({ kind: 'queued' });
      expect(store.byId(report.id)!.sync).toBe('pendiente');
      expect(store.queue()[0]).toMatchObject({ id: report.id, kind: 'create', attempts: 1 });
    });

    it('un fallo no reintentable marca error con el mensaje y retry lo vuelve a enviar', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValueOnce(throwError(() => new ApiError('validation', 400)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      expect(await synced).toEqual({
        kind: 'failed',
        message: 'El servidor rechazó los datos del reporte',
        reverted: false,
      });
      expect(store.byId(report.id)!.sync).toBe('error');
      expect(store.queue()[0].error).toBe('El servidor rechazó los datos del reporte');
      expect(feedback.error).toHaveBeenCalledWith('El servidor rechazó los datos del reporte');
      // syncPending no toca lo rechazado
      expect(await store.syncPending()).toBe(0);
      expect(await store.retry(report.id)).toBe('ok');
      expect(store.byId(report.id)!.sync).toBe('sincronizado');
    });

    it('sin sesión no crea nada', async () => {
      const store = setup([]);
      sessionUser.set(null);
      TestBed.tick();
      await expect(store.create({ ...POS, category: 'bache' })).rejects.toBeInstanceOf(ApiError);
    });
  });

  // ------------------------------------------------- Edición, estado y borrado

  describe('edición, estado y borrado', () => {
    let store: ReportsStore;
    beforeEach(async () => {
      store = setup([ownReport('m1'), ownReport('m2', { title: 'Otro' }), ownReport('x1', { ownerId: 'otro' })]);
      await store.reload();
    });

    it('update es optimista y al confirmar toma el reporte del servidor', async () => {
      const { report, synced } = await store.update('m1', { title: 'Nuevo', priority: 'alta' });
      expect(report?.title).toBe('Nuevo');
      expect(await synced).toMatchObject({ kind: 'sent' });
      expect(source.update).toHaveBeenCalledWith('m1', { title: 'Nuevo', priority: 'alta' });
      expect(store.byId('m1')!.sync).toBe('sincronizado');
    });

    it('sin conexión el cambio queda pendiente y se envía al volver la red', async () => {
      net.simulatedOffline.set(true);
      await store.setStatus('m1', 'resuelto');
      expect(store.byId('m1')).toMatchObject({ status: 'resuelto', sync: 'pendiente' });
      expect(source.update).not.toHaveBeenCalled();
      net.simulatedOffline.set(false);
      expect(await store.syncPending()).toBe(1);
      expect(source.update).toHaveBeenCalledWith('m1', { status: 'resuelto' });
      expect(store.byId('m1')!.sync).toBe('sincronizado');
    });

    it('forbidden revierte el cambio local y muestra el mensaje', async () => {
      source.update.mockReturnValue(throwError(() => new ApiError('forbidden', 403)));
      const { synced } = await store.update('m1', { title: 'Cambiado' });
      expect(await synced).toEqual({
        kind: 'failed',
        message: 'No tienes permiso para esta acción',
        reverted: true,
      });
      expect(store.byId('m1')!.title).toBe('Mío');
      expect(store.byId('m1')!.sync).toBe('sincronizado');
      expect(feedback.error).toHaveBeenCalledWith('No tienes permiso para esta acción');
    });

    it('not_found revierte y quita el reporte que ya no existe', async () => {
      source.update.mockReturnValue(throwError(() => new ApiError('not_found', 404)));
      await (
        await store.setStatus('m2', 'resuelto')
      ).synced;
      expect(store.byId('m2')).toBeUndefined();
      expect(feedback.error).toHaveBeenCalledWith('El reporte ya no existe');
    });

    it('no deja editar, cambiar estado ni borrar reportes ajenos', async () => {
      const a = await store.update('x1', { title: 'Hackeo' });
      const b = await store.setStatus('x1', 'resuelto');
      const c = await store.remove('x1');
      for (const r of [a, b, c]) {
        expect(r.report).toBeUndefined();
        expect(await r.synced).toMatchObject({ kind: 'failed', reverted: true });
      }
      expect(source.update).not.toHaveBeenCalled();
      expect(source.remove).not.toHaveBeenCalled();
      expect(store.byId('x1')!.title).toBe('Mío');
    });

    it('remove borra al instante, limpia la selección y llama al servidor', async () => {
      store.selectedId.set('m1');
      const { synced } = await store.remove('m1');
      expect(store.byId('m1')).toBeUndefined();
      expect(store.selectedId()).toBeNull();
      expect(await synced).toMatchObject({ kind: 'sent' });
      expect(source.remove).toHaveBeenCalledWith('m1');
    });

    it('remove sin conexión queda como eliminación pendiente en la cola', async () => {
      net.simulatedOffline.set(true);
      await store.remove('m1');
      expect(store.byId('m1')).toBeUndefined();
      expect(store.queue()).toMatchObject([{ id: 'm1', kind: 'delete' }]);
      net.simulatedOffline.set(false);
      expect(await store.syncPending()).toBe(1);
      expect(source.remove).toHaveBeenCalledWith('m1');
      expect(store.queue()).toEqual([]);
    });

    it('borrar algo que solo existe en la cola no toca la red', async () => {
      net.simulatedOffline.set(true);
      const { report } = await store.create({ ...POS, category: 'bache' });
      await store.update(report.id, { title: 'Editado' });
      const { synced } = await store.remove(report.id);
      expect(await synced).toMatchObject({ kind: 'sent' });
      expect(store.byId(report.id)).toBeUndefined();
      expect(store.queue()).toEqual([]);
      net.simulatedOffline.set(false);
      expect(await store.syncPending()).toBe(0);
      expect(source.create).not.toHaveBeenCalled();
      expect(source.remove).not.toHaveBeenCalled();
    });

    it('editar un reporte pendiente se funde en el alta: un solo envío con los datos nuevos', async () => {
      net.simulatedOffline.set(true);
      const { report } = await store.create({ ...POS, category: 'bache', title: 'Viejo' });
      await store.update(report.id, { title: 'Nuevo' });
      expect(store.queue()).toHaveLength(1);
      net.simulatedOffline.set(false);
      await store.syncPending();
      expect(source.create).toHaveBeenCalledTimes(1);
      expect((source.create.mock.calls[0][0] as NewReportInput).title).toBe('Nuevo');
      expect(source.update).not.toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------ Cola: orden y reintento

  describe('cola', () => {
    it('syncPending se detiene al perder la red y devuelve lo enviado', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache', title: 'Uno' });
      await store.create({ ...POS, category: 'fuga', title: 'Dos' });
      net.simulatedOffline.set(false);
      source.create
        .mockImplementationOnce((i: NewReportInput) => of(serverReport(i, 'GR-0501')))
        .mockImplementationOnce(() => {
          net.simulatedOffline.set(true);
          return throwError(() => new ApiError('offline', 0));
        });
      expect(await store.syncPending()).toBe(1);
      expect(source.create).toHaveBeenCalledTimes(2);
      expect(store.queue()).toHaveLength(1);
      expect(store.queue()[0].report.title).toBe('Dos');
    });

    it('syncPending envía en el orden en que se crearon, de uno en uno', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache', title: 'Uno' });
      await store.create({ ...POS, category: 'fuga', title: 'Dos' });
      net.simulatedOffline.set(false);
      await store.syncPending();
      expect(source.create.mock.calls.map((c) => (c[0] as NewReportInput).title)).toEqual(['Uno', 'Dos']);
    });

    it('syncPending devuelve 0 si no hay nada o no hay red', async () => {
      const store = setup([]);
      await store.reload();
      expect(await store.syncPending()).toBe(0);
      net.simulatedOffline.set(true);
      expect(await store.syncPending()).toBe(0);
    });

    it('al iniciar con red envía lo que quedó en la cola de la sesión anterior', async () => {
      const first = setup([]);
      await first.reload();
      net.simulatedOffline.set(true);
      const { report } = await first.create({ ...POS, category: 'bache' });
      // la app se cierra y se vuelve a abrir
      TestBed.resetTestingModule();
      const second = setup([]);
      await second.reload();
      expect(source.create).toHaveBeenCalledTimes(1);
      expect((source.create.mock.calls[0][0] as NewReportInput).id).toBe(report.id);
      expect(second.byId(report.id)!.sync).toBe('sincronizado');
    });

    it('retry: busy, offline y missing', async () => {
      const store = setup([]);
      await store.reload();
      expect(await store.retry('no-existe')).toBe('missing');
      net.simulatedOffline.set(true);
      expect(await store.retry('x')).toBe('offline');
      net.simulatedOffline.set(false);
      source.create.mockReturnValueOnce(throwError(() => new ApiError('validation', 400)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      await synced;
      source.create.mockReturnValue(NEVER);
      const first = store.retry(report.id);
      await vi.waitFor(() => expect(store.isRetrying(report.id)).toBe(true));
      expect(await store.retry(report.id)).toBe('busy');
      void first;
    });

    it('retry devuelve error si el servidor vuelve a rechazarlo', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('validation', 400)));
      const { report } = await store.create({ ...POS, category: 'bache' });
      expect(await store.retry(report.id)).toBe('error');
      expect(store.isRetrying(report.id)).toBe(false);
    });

    it('un fallo de una operación no bloquea las de otros reportes', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache', title: 'Malo' });
      await store.create({ ...POS, category: 'fuga', title: 'Bueno' });
      net.simulatedOffline.set(false);
      source.create
        .mockImplementationOnce(() => throwError(() => new ApiError('validation', 400)))
        .mockImplementationOnce((i: NewReportInput) => of(serverReport(i, 'GR-0502')));
      expect(await store.syncPending()).toBe(1);
      expect(store.queue().map((e) => [e.report.title, e.sync])).toEqual([['Malo', 'error']]);
    });
  });

  // -------------------------------------------------------------------- Sesión

  describe('sesión', () => {
    it('isMine y canEdit comparan el autor con el uid actual', async () => {
      const store = setup([ownReport('m1'), ownReport('x1', { ownerId: 'otro' })]);
      await store.reload();
      expect(store.isMine(store.byId('m1')!)).toBe(true);
      expect(store.isMine(store.byId('x1')!)).toBe(false);
      store.selectedId.set('m1');
      expect(store.canEdit()).toBe(true);
      store.selectedId.set('x1');
      expect(store.canEdit()).toBe(false);
      store.selectedId.set(null);
      expect(store.canEdit()).toBe(false);
    });

    it('al cerrar sesión limpia la memoria pero conserva lo persistido', async () => {
      const store = setup([ownReport('m1')]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache' });
      store.selectedId.set('m1');
      sessionUser.set(null);
      TestBed.tick();
      expect(store.reports()).toEqual([]);
      expect(store.queue()).toEqual([]);
      expect(store.selectedId()).toBeNull();
      expect(store.isMine(ownReport('m1'))).toBe(false);
      expect(JSON.parse(mem.get(OfflineCacheService.outboxKey('u1'))!)).toHaveLength(1);
      expect(JSON.parse(mem.get(OfflineCacheService.cacheKey('u1'))!)).toHaveLength(1);
    });

    it('al entrar otro usuario carga su propia caché y su cola, no la del anterior', async () => {
      mem.set(OfflineCacheService.cacheKey('u2'), JSON.stringify([ownReport('d1', { ownerId: 'u2' })]));
      const store = setup([ownReport('m1')]);
      await store.reload();
      net.simulatedOffline.set(true);
      sessionUser.set(user('u2'));
      TestBed.tick();
      await vi.waitFor(() => expect(store.reports().map((r) => r.id)).toEqual(['d1']));
      expect(store.isMine(store.byId('d1')!)).toBe(true);
      // y al volver el primero, recupera lo suyo
      sessionUser.set(user('u1'));
      TestBed.tick();
      await vi.waitFor(() => expect(store.reports().map((r) => r.id)).toEqual(['m1']));
    });
  });

  // ------------------------------------------------------- Rechazos del alta

  describe('rechazos del alta', () => {
    it('conflict en un alta no la da por enviada: queda en error con su mensaje y en la cola', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('conflict', 409)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      expect(await synced).toMatchObject({ kind: 'failed', message: 'El reporte ya existía en el servidor' });
      expect(store.byId(report.id)!.sync).toBe('error');
      expect(store.queue()).toHaveLength(1);
    });

    it('forbidden en un alta la conserva (con su foto) en error: nunca se descarta', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('forbidden', 403)));
      const photoUrl = 'data:image/jpeg;base64,/9j/AAAA';
      const { report, synced } = await store.create({ ...POS, category: 'bache', photoUrl });
      expect(await synced).toMatchObject({ kind: 'failed', reverted: false });
      expect(store.byId(report.id)).toMatchObject({ sync: 'error', photoUrl });
      expect(JSON.parse(mem.get(OfflineCacheService.outboxKey('u1'))!)).toHaveLength(1);
    });

    it('unauthorized sigue en la cola como pendiente (reintentable)', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('unauthorized', 401)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      expect(await synced).toMatchObject({ kind: 'queued' });
      expect(store.byId(report.id)!.sync).toBe('pendiente');
    });

    it('un alta rechazada con 4xx se puede borrar en local, sin tocar la red', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('validation', 400)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      await synced;
      await store.remove(report.id);
      expect(store.queue()).toEqual([]);
      expect(source.remove).not.toHaveBeenCalled();
    });

    it('retry no borra mayExist: un alta dudosa no vuelve a parecer «sin enviar»', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValue(throwError(() => new ApiError('timeout', 0)));
      const { report, synced } = await store.create({ ...POS, category: 'bache' });
      await synced;
      await store.retry(report.id);
      const saved = JSON.parse(mem.get(OfflineCacheService.outboxKey('u1'))!);
      expect(saved[0]).toMatchObject({ kind: 'create', mayExist: true });
    });

    it('un alta ya intentada con timeout no se borra en local: el borrado va aparte, después del alta', async () => {
      const store = setup([]);
      await store.reload();
      source.create.mockReturnValueOnce(throwError(() => new ApiError('timeout', 0)));
      const { report } = await store.create({ ...POS, category: 'bache' });
      const { synced } = await store.remove(report.id);
      await synced;
      expect(source.create).toHaveBeenCalledTimes(2);
      expect(source.remove).toHaveBeenCalledWith(report.id);
      expect(store.byId(report.id)).toBeUndefined();
    });
  });

  describe('dirección al enviar', () => {
    it('un alta guardada con coordenadas intenta una dirección real antes de enviarse', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache' });
      net.simulatedOffline.set(false);
      geocoding.addressFor.mockReturnValue(of('Av. Real 123, Santiago'));
      await store.syncPending();
      expect((source.create.mock.calls[0][0] as NewReportInput).address).toBe('Av. Real 123, Santiago');
    });

    it('sin dirección disponible se envía con las coordenadas; una dirección real no se consulta', async () => {
      const store = setup([]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache' });
      await store.create({ ...POS, category: 'fuga', address: 'Calle Real 1' });
      net.simulatedOffline.set(false);
      await store.syncPending();
      expect((source.create.mock.calls[0][0] as NewReportInput).address).toContain('-33.43780');
      expect((source.create.mock.calls[1][0] as NewReportInput).address).toBe('Calle Real 1');
      expect(geocoding.addressFor).toHaveBeenCalledTimes(1);
    });
  });

  describe('lastSync y privacidad', () => {
    it('lastSyncAt empieza en null y se fija con la primera carga correcta', async () => {
      const store = setup([ownReport('m1')]);
      expect(store.lastSyncAt()).toBeNull();
      await store.reload();
      expect(store.lastSyncAt()).toBeInstanceOf(Date);
    });

    it('forgetLocalData borra la caché y la cola vacía del usuario actual, y solo las suyas', async () => {
      const store = setup([ownReport('m1')]);
      await store.reload();
      mem.set(OfflineCacheService.cacheKey('u2'), '[]');
      await vi.waitFor(() => expect(mem.has(OfflineCacheService.cacheKey('u1'))).toBe(true));
      await store.forgetLocalData();
      expect(mem.has(OfflineCacheService.cacheKey('u1'))).toBe(false);
      expect(mem.has(OfflineCacheService.outboxKey('u1'))).toBe(false);
      expect(mem.has(OfflineCacheService.cacheKey('u2'))).toBe(true);
    });

    it('forgetLocalData(uid) tras cerrar sesión borra lo de ese uid y deja la memoria vacía', async () => {
      const store = setup([ownReport('m1')]);
      await store.reload();
      await vi.waitFor(() => expect(mem.has(OfflineCacheService.cacheKey('u1'))).toBe(true));
      sessionUser.set(null);
      await store.forgetLocalData('u1');
      expect(mem.has(OfflineCacheService.cacheKey('u1'))).toBe(false);
      expect(store.reports()).toEqual([]);
    });

    it('forgetLocalData conserva la cola si hay pendientes', async () => {
      const store = setup([ownReport('m1')]);
      await store.reload();
      net.simulatedOffline.set(true);
      await store.create({ ...POS, category: 'bache' });
      await store.forgetLocalData();
      expect(mem.has(OfflineCacheService.cacheKey('u1'))).toBe(false);
      expect(JSON.parse(mem.get(OfflineCacheService.outboxKey('u1'))!)).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------- Paginación

  describe('paginación', () => {
    let store: ReportsStore;
    beforeEach(async () => {
      store = setup();
      await store.reload();
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('pagina la lista: loadMore amplía y hasMore se apaga al final', async () => {
      TestBed.tick();
      expect(store.visible().length).toBe(8);
      expect(store.hasMore()).toBe(true);
      const p = store.loadMore();
      await vi.advanceTimersByTimeAsync(600);
      await p;
      expect(store.visibleCount()).toBe(16);
      expect(store.visible().length).toBe(14);
      expect(store.hasMore()).toBe(false);
    });

    it('loadMore no suma si los filtros cambiaron mientras esperaba', async () => {
      TestBed.tick();
      const p = store.loadMore();
      await vi.advanceTimersByTimeAsync(300);
      store.query.set('a');
      TestBed.tick();
      await vi.advanceTimersByTimeAsync(300);
      await p;
      expect(store.visibleCount()).toBe(8);
    });

    it('resetPaging vuelve a la primera página', async () => {
      const p = store.loadMore();
      await vi.advanceTimersByTimeAsync(600);
      await p;
      store.resetPaging();
      expect(store.visibleCount()).toBe(8);
    });
  });
});
