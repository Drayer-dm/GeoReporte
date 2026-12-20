import { safeRedirect } from './redirect';

describe('safeRedirect', () => {
  it('acepta rutas internas', () => {
    expect(safeRedirect('/reporte/5?x=1')).toBe('/reporte/5?x=1');
  });

  it.each(['//evil.com', 'https://evil.com', '/a://b', 'reporte/1', '/\\evil.com', '', null, undefined, 3])(
    'rechaza %s',
    (v) => {
      expect(safeRedirect(v)).toBe('/tabs/mapa');
    },
  );
});
