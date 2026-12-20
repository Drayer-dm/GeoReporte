import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import type { Report } from '../models/report.model';
import { enqueueDelete } from '../state/outbox';

import {
  KEY_VALUE_STORAGE,
  type KeyValueStorage,
  MAX_CACHED_REPORTS,
  OfflineCacheService,
} from './offline-cache.service';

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

const report = (id: string, patch: Partial<Report> = {}): Report => ({
  id,
  folio: 'GR-0001',
  ownerId: 'u1',
  category: 'bache',
  title: 'Bache',
  description: '',
  status: 'pendiente',
  sync: 'sincronizado',
  lat: 0,
  lng: 0,
  accuracyM: null,
  address: 'x',
  createdAt: '2026-12-01T10:00:00.000Z',
  ...patch,
});

describe('OfflineCacheService', () => {
  let cache: OfflineCacheService;
  beforeEach(() => {
    mem.clear();
    TestBed.configureTestingModule({ providers: [{ provide: KEY_VALUE_STORAGE, useValue: memoryStorage }] });
    cache = TestBed.inject(OfflineCacheService);
  });

  it('usa claves por usuario', () => {
    expect(OfflineCacheService.cacheKey('abc')).toBe('gr.cache.v1.abc');
    expect(OfflineCacheService.outboxKey('abc')).toBe('gr.outbox.v1.abc');
  });

  it('guarda y recupera los reportes de cada usuario por separado', async () => {
    await cache.saveReports('u1', [report('a')]);
    await cache.saveReports('u2', [report('b')]);
    expect((await cache.loadReports('u1')).map((r) => r.id)).toEqual(['a']);
    expect((await cache.loadReports('u2')).map((r) => r.id)).toEqual(['b']);
    expect(await cache.loadReports('u3')).toEqual([]);
  });

  it('no guarda más de 200 reportes ni fotos locales (blob:/data:), pero sí las https', async () => {
    const many = Array.from({ length: 250 }, (_, i) => report(`r${i}`));
    many[0] = report('r0', { photoUrl: 'blob:http://localhost/x' });
    many[1] = report('r1', { photoUrl: 'data:image/jpeg;base64,AAAA' });
    many[2] = report('r2', { photoUrl: 'https://signed.example/a.jpg' });
    await cache.saveReports('u1', many);
    const raw = JSON.parse(mem.get('gr.cache.v1.u1')!) as Report[];
    expect(raw).toHaveLength(MAX_CACHED_REPORTS);
    expect(raw[0].photoUrl).toBeUndefined();
    expect(raw[1].photoUrl).toBeUndefined();
    expect(raw[2].photoUrl).toBe('https://signed.example/a.jpg');
  });

  it('un JSON corrupto se descarta (y se borra la clave)', async () => {
    mem.set('gr.cache.v1.u1', '{roto');
    expect(await cache.loadReports('u1')).toEqual([]);
    expect(mem.has('gr.cache.v1.u1')).toBe(false);
    mem.set('gr.outbox.v1.u1', 'nada de json');
    expect(await cache.loadOutbox('u1')).toEqual([]);
    expect(mem.has('gr.outbox.v1.u1')).toBe(false);
  });

  it('un JSON que no es lista se descarta', async () => {
    mem.set('gr.cache.v1.u1', JSON.stringify({ a: 1 }));
    expect(await cache.loadReports('u1')).toEqual([]);
    expect(mem.has('gr.cache.v1.u1')).toBe(false);
  });

  it('valida lo leído: descarta registros inválidos y fuerza sync sincronizado', async () => {
    mem.set(
      'gr.cache.v1.u1',
      JSON.stringify([
        report('ok', { sync: 'error' }),
        { ...report('malo'), category: 'inventada' },
        report('sin-folio', { folio: '', sync: 'pendiente' }),
        report('foto-rara', { photoUrl: 'javascript:alert(1)' }),
      ]),
    );
    const list = await cache.loadReports('u1');
    expect(list.map((r) => r.id)).toEqual(['ok', 'foto-rara']);
    expect(list.every((r) => r.sync === 'sincronizado')).toBe(true);
    expect(list[1].photoUrl).toBeUndefined();
  });

  it('guarda y recupera la cola', async () => {
    const { ops } = enqueueDelete([], 's1');
    await cache.saveOutbox('u1', ops);
    expect(await cache.loadOutbox('u1')).toEqual(ops);
    expect(await cache.loadOutbox('u2')).toEqual([]);
  });

  it('si el almacenamiento falla al leer devuelve vacío; al escribir no lanza', async () => {
    const broken: KeyValueStorage = {
      get: () => Promise.reject(new Error('sin plugin')),
      set: () => Promise.reject(new Error('cuota')),
      remove: () => Promise.reject(new Error('sin plugin')),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: KEY_VALUE_STORAGE, useValue: broken }] });
    const failing = TestBed.inject(OfflineCacheService);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await failing.loadReports('u1')).toEqual([]);
    await expect(failing.saveReports('u1', [report('a')])).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
