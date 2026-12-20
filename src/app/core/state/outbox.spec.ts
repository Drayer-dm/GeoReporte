import type { Report } from '../models/report.model';

import {
  enqueueCreate,
  enqueueDelete,
  enqueueUpdate,
  type OutboxOp,
  opsFor,
  parseOutbox,
  projectReports,
  type StoredNewReport,
} from './outbox';

const input = (id: string): StoredNewReport => ({
  id,
  category: 'bache',
  title: 'Bache',
  description: '',
  lat: -33.4,
  lng: -70.6,
  accuracyM: 8,
  address: 'Calle 1',
  createdAt: '2026-12-01T10:00:00.000Z',
});
const PHOTO = 'data:image/jpeg;base64,AAAA';
const serverReport: Report = {
  id: 's1',
  folio: 'GR-0001',
  ownerId: 'u1',
  category: 'bache',
  title: 'Servidor',
  description: '',
  status: 'pendiente',
  sync: 'sincronizado',
  lat: 0,
  lng: 0,
  accuracyM: null,
  address: 'x',
  createdAt: '2026-12-01T10:00:00.000Z',
};

describe('outbox: fusiones', () => {
  it('un update sobre un alta pendiente se funde en el alta', () => {
    let ops = enqueueCreate([], input('a'));
    ops = enqueueUpdate(ops, 'a', { title: 'Nuevo', priority: 'alta' }, PHOTO);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'create', photo: PHOTO, input: { title: 'Nuevo', priority: 'alta' } });
  });

  it('quitar la foto de un alta pendiente la elimina del alta', () => {
    let ops = enqueueCreate([], input('a'), PHOTO);
    ops = enqueueUpdate(ops, 'a', {}, null);
    expect(ops).toHaveLength(1);
    expect((ops[0] as { photo?: string }).photo).toBeUndefined();
  });

  it('el estado no cabe en el alta: queda en un update aparte', () => {
    let ops = enqueueCreate([], input('a'));
    ops = enqueueUpdate(ops, 'a', { title: 'T', status: 'resuelto' }, undefined);
    expect(ops.map((o) => o.kind)).toEqual(['create', 'update']);
    expect(ops[1]).toMatchObject({ changes: { status: 'resuelto' } });
    expect(ops[0]).toMatchObject({ input: { title: 'T' } });
  });

  it('varios update del mismo reporte se funden en uno', () => {
    let ops: OutboxOp[] = [];
    ops = enqueueUpdate(ops, 's1', { title: 'A' }, undefined);
    ops = enqueueUpdate(ops, 's1', { description: 'B' }, PHOTO);
    ops = enqueueUpdate(ops, 's1', { title: 'C' }, undefined);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ changes: { title: 'C', description: 'B' }, photo: PHOTO });
  });

  it('un cambio vacío no añade operaciones', () => {
    expect(enqueueUpdate([], 's1', { title: undefined }, undefined)).toEqual([]);
  });

  it('la operación que se está enviando no se modifica: el cambio va en otra posterior', () => {
    const created = enqueueCreate([], input('a'));
    const locked = created[0].opId;
    const ops = enqueueUpdate(created, 'a', { title: 'Tarde' }, undefined, locked);
    expect(ops.map((o) => o.kind)).toEqual(['create', 'update']);
    expect(ops[0]).toMatchObject({ input: { title: 'Bache' } });
  });

  it('borrar algo que solo existe en la cola elimina todo sin tocar la red', () => {
    let ops = enqueueCreate([], input('a'));
    ops = enqueueUpdate(ops, 'a', { status: 'resuelto' }, undefined);
    const res = enqueueDelete(ops, 'a');
    expect(res.localOnly).toBe(true);
    expect(res.ops).toEqual([]);
  });

  it('borrar un reporte del servidor descarta sus update y deja un solo delete', () => {
    let ops = enqueueUpdate([], 's1', { title: 'A' }, undefined);
    const first = enqueueDelete(ops, 's1');
    expect(first.localOnly).toBe(false);
    expect(first.ops.map((o) => o.kind)).toEqual(['delete']);
    ops = first.ops;
    expect(enqueueDelete(ops, 's1').ops).toHaveLength(1);
  });

  it('si el alta se está enviando, el borrado no es solo local', () => {
    const created = enqueueCreate([], input('a'));
    const res = enqueueDelete(created, 'a', created[0].opId);
    expect(res.localOnly).toBe(false);
    expect(res.ops.map((o) => o.kind)).toEqual(['create', 'delete']);
  });
});

describe('outbox: altas con mayExist', () => {
  const maybeSent = (): OutboxOp[] =>
    enqueueCreate([], input('a')).map((o) => ({ ...o, attempts: 1, lastError: 'x', mayExist: true }));
  const rejected = (): OutboxOp[] =>
    enqueueCreate([], input('a')).map((o) => ({ ...o, attempts: 1, lastError: 'x', failed: true }));

  it('si el servidor pudo insertarla, un update va aparte, después del alta', () => {
    const ops = enqueueUpdate(maybeSent(), 'a', { title: 'Nuevo' }, undefined);
    expect(ops.map((o) => o.kind)).toEqual(['create', 'update']);
    expect(ops[0]).toMatchObject({ input: { title: 'Bache' } });
  });

  it('si el servidor pudo insertarla, el borrado no es local: queda un delete después del alta', () => {
    const res = enqueueDelete(maybeSent(), 'a');
    expect(res.localOnly).toBe(false);
    expect(res.ops.map((o) => o.kind)).toEqual(['create', 'delete']);
  });

  it('un alta rechazada con 4xx se corrige: la edición se funde y queda lista para reintentar', () => {
    const ops = enqueueUpdate(rejected(), 'a', { title: 'Corregido' }, undefined);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ kind: 'create', input: { title: 'Corregido' }, attempts: 0 });
    expect(ops[0].failed).toBeFalsy();
    expect(ops[0].lastError).toBeUndefined();
  });

  it('un alta rechazada con 4xx se puede descartar en local', () => {
    const res = enqueueDelete(rejected(), 'a');
    expect(res.localOnly).toBe(true);
    expect(res.ops).toEqual([]);
  });

  it('mayExist sobrevive a la serialización y se valida', () => {
    const ops = maybeSent();
    expect(parseOutbox(JSON.parse(JSON.stringify(ops)))).toEqual(ops);
    expect(parseOutbox([{ ...ops[0], mayExist: 'sí' }])).toEqual([]);
  });
});

describe('outbox: proyección', () => {
  it('sin operaciones devuelve la lista del servidor', () => {
    expect(projectReports([serverReport], [], 'u1')).toEqual([serverReport]);
  });

  it('un alta aparece arriba con folio vacío, autor y foto local; el servidor sigue debajo', () => {
    const ops = enqueueCreate([], input('a'), PHOTO);
    const list = projectReports([serverReport], ops, 'u1');
    expect(list.map((r) => r.id)).toEqual(['a', 's1']);
    expect(list[0]).toMatchObject({ folio: '', ownerId: 'u1', sync: 'pendiente', photoUrl: PHOTO });
  });

  it('los cambios y borrados se aplican sobre el reporte del servidor', () => {
    const upd = enqueueUpdate([], 's1', { title: 'Local' }, null);
    expect(projectReports([serverReport], upd, 'u1')[0]).toMatchObject({ title: 'Local', sync: 'pendiente' });
    const del = enqueueDelete([], 's1').ops;
    expect(projectReports([serverReport], del, 'u1')).toEqual([]);
  });

  it('un alta rechazada se ve con sync error', () => {
    const ops = enqueueCreate([], input('a')).map((o) => ({ ...o, failed: true }));
    expect(projectReports([], ops, 'u1')[0].sync).toBe('error');
  });

  it('no duplica un alta que ya está en la lista del servidor', () => {
    const ops = enqueueCreate([], { ...input('s1') });
    expect(projectReports([serverReport], ops, 'u1').filter((r) => r.id === 's1')).toHaveLength(1);
  });
});

describe('outbox: lectura segura', () => {
  it('conserva las operaciones válidas tras serializar', () => {
    let ops = enqueueCreate([], input('a'), PHOTO);
    ops = enqueueUpdate(ops, 's1', { title: 'T', status: 'resuelto' }, null);
    ops = enqueueDelete(ops, 's2').ops;
    const back = parseOutbox(JSON.parse(JSON.stringify(ops)));
    expect(back).toEqual(ops);
    expect(opsFor(back, 's1')).toHaveLength(1);
  });

  it('descarta lo que no es un arreglo y las operaciones mal formadas', () => {
    expect(parseOutbox({ no: 'arreglo' })).toEqual([]);
    const good = enqueueDelete([], 's2').ops[0];
    const bad = [
      null,
      'texto',
      { ...good, kind: 'otra' },
      { ...good, attempts: -1 },
      { ...good, opId: '' },
      { ...good, queuedAt: 'ayer' },
      { ...enqueueCreate([], input('a'))[0], photo: 'javascript:alert(1)' },
      { ...enqueueCreate([], input('a'))[0], input: { ...input('a'), lat: 999 } },
      { ...enqueueUpdate([], 's1', { title: 'T' }, undefined)[0], changes: { status: 'inventado' } },
    ];
    expect(parseOutbox([...bad, good])).toEqual([good]);
  });
});
