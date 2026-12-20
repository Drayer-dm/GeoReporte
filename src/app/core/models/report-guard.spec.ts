import { MOCK_REPORTS } from '../data/mock-reports';

import { parseReports } from './report-guard';

const base = {
  id: '1',
  folio: 'GR-0001',
  ownerId: 'uid-1',
  category: 'bache',
  title: 'Bache',
  description: '',
  status: 'pendiente',
  sync: 'sincronizado',
  lat: -33.4,
  lng: -70.6,
  accuracyM: 5,
  address: 'Calle 1',
  createdAt: '2026-01-01T10:00:00Z',
};

describe('parseReports', () => {
  it('acepta los datos de ejemplo', () => {
    const { valid, discarded } = parseReports(MOCK_REPORTS);
    expect(valid.length).toBe(MOCK_REPORTS.length);
    expect(discarded).toBe(0);
  });

  it('acepta un registro válido con descripción vacía', () => {
    expect(parseReports([base]).valid.length).toBe(1);
  });

  it('acepta los límites exactos de título, descripción y folio', () => {
    const { valid } = parseReports([
      { ...base, title: 'x'.repeat(80), description: 'y'.repeat(500) },
      { ...base, id: '2', folio: 'GR-000001' },
    ]);
    expect(valid.length).toBe(2);
  });

  it('descarta lo que no es un array', () => {
    expect(parseReports(null)).toEqual({ valid: [], discarded: 0 });
    expect(parseReports({})).toEqual({ valid: [], discarded: 0 });
  });

  it('acepta folio vacío solo si el reporte aún no está sincronizado', () => {
    expect(parseReports([{ ...base, folio: '', sync: 'pendiente' }]).valid.length).toBe(1);
    expect(parseReports([{ ...base, folio: '', sync: 'error' }]).valid.length).toBe(1);
    expect(parseReports([{ ...base, folio: '', sync: 'sincronizado' }]).discarded).toBe(1);
  });

  it('acepta una dirección vacía (hasta 300) y descarta una más larga', () => {
    expect(parseReports([{ ...base, address: '' }]).valid.length).toBe(1);
    expect(parseReports([{ ...base, address: 'x'.repeat(300) }]).valid.length).toBe(1);
    expect(parseReports([{ ...base, address: 'x'.repeat(301) }]).discarded).toBe(1);
  });

  it('descarta registros inválidos y cuenta los descartados', () => {
    const bad: unknown[] = [
      null,
      'texto',
      { ...base, id: '' },
      { ...base, title: 'x'.repeat(81) },
      { ...base, description: 'x'.repeat(501) },
      { ...base, folio: 'GR-1' },
      { ...base, folio: 'GR-1234567' },
      { ...base, folio: 'XX-0001' },
      { ...base, folio: 'GR-0001\n' },
      { ...base, category: 'toString' },
      { ...base, status: 'otro' },
      { ...base, sync: 1 },
      { ...base, lat: 91 },
      { ...base, lng: Number.NaN },
      { ...base, accuracyM: -1 },
      { ...base, createdAt: 'no-es-fecha' },
    ];
    const { valid, discarded } = parseReports([base, ...bad]);
    expect(valid.length).toBe(1);
    expect(discarded).toBe(bad.length);
  });

  it('acepta accuracyM null (ubicación aproximada) pero no texto ni undefined', () => {
    const { valid, discarded } = parseReports([
      { ...base, accuracyM: null },
      { ...base, id: '2', accuracyM: '5' },
      { ...base, id: '3', accuracyM: undefined },
    ]);
    expect(valid.length).toBe(1);
    expect(valid[0].accuracyM).toBeNull();
    expect(discarded).toBe(2);
  });

  it('elimina priority fuera de la lista blanca pero conserva el registro', () => {
    const { valid, discarded } = parseReports([
      { ...base, priority: 'urgente' },
      { ...base, id: '2', priority: 'toString' },
      { ...base, id: '3', priority: 'alta' },
    ]);
    expect(discarded).toBe(0);
    expect(valid[0].priority).toBeUndefined();
    expect(valid[1].priority).toBeUndefined();
    expect(valid[2].priority).toBe('alta');
  });

  it('elimina photoUrl no https pero conserva el registro', () => {
    const { valid, discarded } = parseReports([
      { ...base, photoUrl: 'javascript:alert(1)' },
      { ...base, id: '2', photoUrl: 'http://x.test/a.jpg' },
      { ...base, id: '3', photoUrl: 'https://x.test/a.jpg' },
    ]);
    expect(discarded).toBe(0);
    expect(valid[0].photoUrl).toBeUndefined();
    expect(valid[1].photoUrl).toBeUndefined();
    expect(valid[2].photoUrl).toBe('https://x.test/a.jpg');
  });
});
