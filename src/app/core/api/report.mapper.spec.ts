import type { NewReportInput } from '../data/report-data-source';

import type { ReportRowDto } from './report.dto';
import { rowsToReports, rowToReport, toInsertDto, toUpdateDto } from './report.mapper';

const ID = '3f2b8c1e-5a7d-4e2a-9c1b-0d4e6f8a1b2c';

function row(over: Partial<ReportRowDto> = {}): ReportRowDto {
  return {
    id: ID,
    folio: 'GR-0429',
    owner_id: 'uid-1',
    category: 'bache',
    title: 'Bache grande',
    description: '',
    status: 'pendiente',
    priority: null,
    lat: -33.4,
    lng: -70.6,
    accuracy_m: 5,
    address: 'Calle 1',
    photo_path: null,
    temp_c: 18.5,
    weather_code: 3,
    created_at: '2026-01-01T10:00:00Z',
    ...over,
  };
}

describe('rowToReport', () => {
  beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => undefined));

  it('mapea una fila válida a camelCase y sincronizado', () => {
    const r = rowToReport(row())!;
    expect(r.ownerId).toBe('uid-1');
    expect(r.accuracyM).toBe(5);
    expect(r.tempC).toBe(18.5);
    expect(r.sync).toBe('sincronizado');
    expect(r.priority).toBeUndefined();
    expect(r.photoUrl).toBeUndefined();
  });

  it('añade photoPath y photoUrl https', () => {
    const path = `uid-1/${ID}.jpg`;
    const r = rowToReport(row({ photo_path: path, priority: 'alta' }), 'https://x.test/a')!;
    expect(r.photoPath).toBe(path);
    expect(r.photoUrl).toBe('https://x.test/a');
    expect(r.priority).toBe('alta');
  });

  it('ignora una photoUrl que no sea https', () => {
    const r = rowToReport(row({ photo_path: `uid-1/${ID}.png` }), 'javascript:alert(1)')!;
    expect(r.photoUrl).toBeUndefined();
  });

  it.each([
    ['id no uuid', { id: '1' }],
    ['folio malo', { folio: 'X-1' }],
    ['categoría desconocida', { category: 'otra' }],
    ['título vacío', { title: '' }],
    ['título largo', { title: 'a'.repeat(81) }],
    ['descripción larga', { description: 'a'.repeat(501) }],
    ['estado malo', { status: 'borrado' }],
    ['prioridad mala', { priority: 'urgente' }],
    ['lat fuera de rango', { lat: 91 }],
    ['lng NaN', { lng: Number.NaN }],
    ['accuracy negativa', { accuracy_m: -1 }],
    ['dirección larga', { address: 'a'.repeat(301) }],
    ['photo_path con traversal', { photo_path: '../x/y.jpg' }],
    ['weather_code fuera de rango', { weather_code: 100 }],
    ['fecha inválida', { created_at: 'ayer' }],
  ])('descarta %s', (_n, over) => {
    expect(rowToReport({ ...row(), ...over })).toBeNull();
  });

  it('descarta valores que no son objeto', () => {
    expect(rowToReport(null)).toBeNull();
    expect(rowToReport('x')).toBeNull();
  });
});

describe('rowsToReports', () => {
  it('cuenta los descartes y no incluye datos personales en el log', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { reports, discarded } = rowsToReports([row(), { ...row(), id: 'malo', title: 'SECRETO' }]);
    expect(reports.length).toBe(1);
    expect(discarded).toBe(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SECRETO');
  });

  it('resuelve la URL por photo_path', () => {
    const path = `uid-1/${ID}.webp`;
    const { reports } = rowsToReports([row({ photo_path: path })], new Map([[path, 'https://x.test/u']]));
    expect(reports[0].photoUrl).toBe('https://x.test/u');
  });
});

describe('DTOs de escritura', () => {
  const input: NewReportInput = {
    id: ID,
    category: 'fuga',
    title: 'Fuga',
    description: 'd',
    lat: 1,
    lng: 2,
    accuracyM: null,
    address: 'a',
    createdAt: '2026-01-01T10:00:00Z',
  };

  it('insert solo lleva columnas permitidas', () => {
    const dto = toInsertDto(input, null);
    expect(Object.keys(dto).sort()).toEqual(
      [
        'id',
        'category',
        'title',
        'description',
        'priority',
        'lat',
        'lng',
        'accuracy_m',
        'address',
        'photo_path',
        'temp_c',
        'weather_code',
        'created_at',
      ].sort(),
    );
    expect(dto.priority).toBeNull();
    expect(dto).not.toHaveProperty('owner_id');
    expect(dto).not.toHaveProperty('folio');
  });

  it('update solo lleva lo que cambia y la foto', () => {
    expect(toUpdateDto({ title: 'N', status: 'resuelto' })).toEqual({ title: 'N', status: 'resuelto' });
    expect(toUpdateDto({}, null)).toEqual({ photo_path: null });
    expect(toUpdateDto({}, 'u/x.jpg')).toEqual({ photo_path: 'u/x.jpg' });
  });

  it('ida y vuelta: insert -> fila -> Report conserva los datos', () => {
    const dto = toInsertDto({ ...input, priority: 'media', tempC: 10, weatherCode: 61 }, null);
    const r = rowToReport({ ...dto, folio: 'GR-0001', owner_id: 'u', status: 'pendiente' })!;
    expect(r.title).toBe('Fuga');
    expect(r.priority).toBe('media');
    expect(r.weatherCode).toBe(61);
    expect(r.createdAt).toBe(input.createdAt);
  });
});
