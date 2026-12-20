import {
  formatCoords,
  formatDimensions,
  formatDistance,
  formatFileSize,
  formatRelative,
  formatLastSync,
  formatSentCount,
} from './format';

describe('format', () => {
  it('formatDistance usa metros bajo 1 km y km sobre 1 km', () => {
    expect(formatDistance(120)).toBe('120 m');
    expect(formatDistance(1234)).toBe('1,2 km');
  });

  it('formatCoords entrega 5 decimales', () => {
    expect(formatCoords(-33.4378, -70.6504)).toBe('-33.43780, -70.65040');
  });

  it('formatFileSize usa un decimal bajo 10 KB y enteros después', () => {
    expect(formatFileSize(8600)).toBe('8,4 KB');
    expect(formatFileSize(186_368)).toBe('182 KB');
    expect(formatFileSize(1_572_864)).toBe('1,5 MB');
    expect(formatFileSize(0)).toBe('');
  });

  it('formatDimensions', () => {
    expect(formatDimensions(1280, 960)).toBe('1280×960');
    expect(formatDimensions(0, 0)).toBe('');
  });

  it('formatRelative', () => {
    const now = new Date('2026-12-18T15:00:00Z');
    expect(formatRelative('2026-12-18T13:00:00Z', now)).toBe('hace 2 h');
    expect(formatRelative('2026-12-17T13:00:00Z', now)).toBe('ayer');
  });

  it('formatLastSync avisa si aún no hubo sincronización', () => {
    expect(formatLastSync(null)).toBe('Aún sin sincronizar');
    expect(formatLastSync(new Date(2026, 0, 1, 9, 5))).toBe('09:05');
  });

  it('formatSentCount usa singular y plural', () => {
    expect(formatSentCount(1)).toBe('1 reporte enviado');
    expect(formatSentCount(3)).toBe('3 reportes enviados');
  });
});
