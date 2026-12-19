import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { MOCK_REPORTS } from '../data/mock-reports';
import { REPORT_DATA_SOURCE } from '../data/report-data-source';

import { NetworkStatus } from './network-status';
import { ReportsStore } from './reports.store';

const POS = { lat: -33.4378, lng: -70.6504, accuracyM: 10 };

describe('ReportsStore', () => {
  let store: ReportsStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: REPORT_DATA_SOURCE, useValue: { list: () => of(MOCK_REPORTS) } }],
    });
    store = TestBed.inject(ReportsStore);
    store.load();
  });

  it('carga los reportes', () => {
    expect(store.reports().length).toBe(14);
    expect(store.loading()).toBe(false);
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

  it('la selección desaparece si el reporte sale del filtro', () => {
    const r = store.reports().find((x) => x.category === 'fuga');
    expect(r).toBeDefined();
    store.selectedId.set(r!.id);
    expect(store.selected()?.id).toBe(r!.id);
    store.categoryFilter.set('bache');
    expect(store.selected()).toBeUndefined();
  });

  it('clearFilters restablece también los estados', () => {
    store.statusFilter.set([]);
    store.clearFilters();
    expect(store.statusFilter().length).toBe(3);
    expect(store.activeFilterCount()).toBe(0);
  });
});

describe('ReportsStore.addLocal', () => {
  let store: ReportsStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: REPORT_DATA_SOURCE, useValue: { list: () => of(MOCK_REPORTS) } }],
    });
    store = TestBed.inject(ReportsStore);
    store.load();
  });

  it('incrementa el folio sobre el máximo y antepone el reporte', () => {
    const max = Math.max(...store.reports().map((r) => Number(r.folio.slice(3))));
    const a = store.addLocal({ ...POS, category: 'bache', online: true });
    const b = store.addLocal({ ...POS, category: 'fuga', online: true });
    expect(a.folio).toBe(`GR-${String(max + 1).padStart(4, '0')}`);
    expect(b.folio).toBe(`GR-${String(max + 2).padStart(4, '0')}`);
    expect(store.reports()[0].id).toBe(b.id);
    expect(store.reports().length).toBe(16);
  });

  it('usa la etiqueta de la categoría si el título está vacío', () => {
    expect(store.addLocal({ ...POS, category: 'fuga', title: '   ', online: true }).title).toBe('Fuga de agua');
    expect(store.addLocal({ ...POS, category: 'fuga', title: ' Tubo roto ', online: true }).title).toBe('Tubo roto');
  });

  it('marca la sincronización según la conexión', () => {
    expect(store.addLocal({ ...POS, category: 'bache', online: true }).sync).toBe('sincronizado');
    const off = store.addLocal({ ...POS, category: 'bache', online: false, priority: 'alta' });
    expect(off.sync).toBe('pendiente');
    expect(off.priority).toBe('alta');
    expect(off.status).toBe('pendiente');
    expect(off.description).toBe('');
  });

  it('guarda ubicación, precisión y foto del borrador; la precisión puede ser null', () => {
    const gps = store.addLocal({ ...POS, category: 'bache', online: true, photoUrl: 'blob:http://localhost/abc' });
    expect(gps.lat).toBe(POS.lat);
    expect(gps.accuracyM).toBe(10);
    expect(gps.photoUrl).toBe('blob:http://localhost/abc');
    const approx = store.addLocal({ ...POS, accuracyM: null, category: 'bache', online: true });
    expect(approx.accuracyM).toBeNull();
    expect(approx.photoUrl).toBeUndefined();
  });

  it('setUserPosition actualiza la posición y las distancias', () => {
    const before = store.withDistance()[0].distanceM;
    store.setUserPosition({ lat: -33.5, lng: -70.7, accuracyM: 9 });
    expect(store.userPosition()).toEqual({ lat: -33.5, lng: -70.7, accuracyM: 9 });
    expect(store.withDistance()[0].distanceM).not.toBe(before);
  });
});

describe('ReportsStore con error', () => {
  it('guarda el mensaje de error y lo limpia al reintentar', () => {
    let fail = true;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: REPORT_DATA_SOURCE,
          useValue: { list: () => (fail ? throwError(() => new Error('red')) : of(MOCK_REPORTS)) },
        },
      ],
    });
    const store = TestBed.inject(ReportsStore);
    store.load();
    expect(store.error()).toBe('No pudimos cargar las incidencias');
    expect(store.loading()).toBe(false);
    fail = false;
    store.load();
    expect(store.error()).toBeNull();
    expect(store.reports().length).toBe(14);
  });
});

describe('ReportsStore (mutaciones, sincronización y paginación)', () => {
  let store: ReportsStore;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [{ provide: REPORT_DATA_SOURCE, useValue: { list: () => of(MOCK_REPORTS) } }],
    });
    store = TestBed.inject(ReportsStore);
    store.load();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('update modifica solo los campos indicados del reporte', () => {
    const target = store.reports()[0];
    store.update(target.id, { title: 'Nuevo título', priority: 'alta' });
    const after = store.byId(target.id)!;
    expect(after.title).toBe('Nuevo título');
    expect(after.priority).toBe('alta');
    expect(after.category).toBe(target.category);
    expect(after.folio).toBe(target.folio);
  });

  it('setStatus cambia el estado', () => {
    const target = store.reports().find((r) => r.status !== 'resuelto')!;
    store.setStatus(target.id, 'resuelto');
    expect(store.byId(target.id)!.status).toBe('resuelto');
  });

  it('remove elimina el reporte y limpia la selección', () => {
    const target = store.reports()[0];
    store.selectedId.set(target.id);
    store.remove(target.id);
    expect(store.byId(target.id)).toBeUndefined();
    expect(store.reports().length).toBe(13);
    expect(store.selectedId()).toBeNull();
  });

  it('retry marca el reporte como sincronizado tras 900 ms', async () => {
    const target = store.addLocal({ ...POS, category: 'bache', online: false });
    store.reports.update((l) => l.map((r) => (r.id === target.id ? { ...r, sync: 'error' } : r)));
    const p = store.retry(target.id);
    await vi.advanceTimersByTimeAsync(899);
    expect(store.byId(target.id)!.sync).toBe('error');
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBe('ok');
    expect(store.byId(target.id)!.sync).toBe('sincronizado');
    expect(store.isRetrying(target.id)).toBe(false);
  });

  it('retry ignora un segundo reintento del mismo id mientras está en curso', async () => {
    const target = store.addLocal({ ...POS, category: 'bache', online: false });
    const first = store.retry(target.id);
    expect(store.isRetrying(target.id)).toBe(true);
    expect(await store.retry(target.id)).toBe('busy');
    await vi.advanceTimersByTimeAsync(900);
    expect(await first).toBe('ok');
    expect(store.isRetrying(target.id)).toBe(false);
  });

  it('retry devuelve offline sin esperar ni marcar nada si no hay conexión', async () => {
    TestBed.inject(NetworkStatus).simulatedOffline.set(true);
    const target = store.addLocal({ ...POS, category: 'bache', online: false });
    expect(await store.retry(target.id)).toBe('offline');
    expect(store.isRetrying(target.id)).toBe(false);
    expect(store.byId(target.id)!.sync).toBe('pendiente');
  });

  it('retry no hace nada si el reporte se borró durante la espera', async () => {
    const target = store.addLocal({ ...POS, category: 'bache', online: false });
    const p = store.retry(target.id);
    store.remove(target.id);
    await vi.advanceTimersByTimeAsync(900);
    expect(await p).toBe('missing');
    expect(store.byId(target.id)).toBeUndefined();
    expect(store.isRetrying(target.id)).toBe(false);
  });

  it('update devuelve el reporte actualizado, o undefined si no existe', () => {
    const target = store.reports()[0];
    expect(store.update(target.id, { title: 'Otro' })?.title).toBe('Otro');
    expect(store.update('no-existe', { title: 'x' })).toBeUndefined();
  });

  it('syncPending sincroniza toda la cola y devuelve cuántos envió', async () => {
    store.addLocal({ ...POS, category: 'bache', online: false });
    store.addLocal({ ...POS, category: 'fuga', online: false });
    const queued = store.reports().filter((r) => r.sync !== 'sincronizado').length;
    expect(queued).toBeGreaterThanOrEqual(2);
    const p = store.syncPending();
    await vi.advanceTimersByTimeAsync(1200);
    expect(await p).toBe(queued);
    expect(store.reports().every((r) => r.sync === 'sincronizado')).toBe(true);
  });

  it('syncPending solo marca lo que estaba en la cola al empezar', async () => {
    const before = store.addLocal({ ...POS, category: 'bache', online: false });
    const p = store.syncPending();
    await vi.advanceTimersByTimeAsync(600);
    const during = store.addLocal({ ...POS, category: 'fuga', online: false });
    await vi.advanceTimersByTimeAsync(600);
    const marked = await p;
    const queuedBefore = 1 + MOCK_REPORTS.filter((r) => r.sync !== 'sincronizado').length;
    expect(marked).toBe(queuedBefore);
    expect(store.byId(before.id)!.sync).toBe('sincronizado');
    expect(store.byId(during.id)!.sync).toBe('pendiente');
  });

  it('syncPending devuelve 0 si no hay nada pendiente', async () => {
    store.reports.update((l) => l.map((r) => ({ ...r, sync: 'sincronizado' as const })));
    const p = store.syncPending();
    await vi.advanceTimersByTimeAsync(1200);
    expect(await p).toBe(0);
  });

  it('refresh resuelve tras 800 ms', async () => {
    let done = false;
    const p = store.refresh().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(799);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBe(true);
    expect(done).toBe(true);
  });

  it('refresh devuelve cuántos reportes hay', async () => {
    const p = store.refresh();
    await vi.advanceTimersByTimeAsync(800);
    expect(await p).toBe(14);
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

  it('al cambiar filtros o búsqueda se reinicia la paginación', async () => {
    TestBed.tick();
    const p = store.loadMore();
    await vi.advanceTimersByTimeAsync(600);
    await p;
    expect(store.visibleCount()).toBe(16);
    store.query.set('a');
    TestBed.tick();
    expect(store.visibleCount()).toBe(8);
  });
});
