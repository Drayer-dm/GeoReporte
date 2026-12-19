import { clusterPoints } from './cluster';

describe('clusterPoints', () => {
  it('devuelve vacío sin puntos', () => {
    expect(clusterPoints([], 48)).toEqual([]);
  });

  it('agrupa los puntos cercanos', () => {
    const r = clusterPoints(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 10, y: 0 },
        { id: 'c', x: 0, y: 20 },
      ],
      48,
    );
    expect(r.length).toBe(1);
    expect(r[0].ids).toEqual(['a', 'b', 'c']);
  });

  it('mantiene separados los puntos lejanos', () => {
    const r = clusterPoints(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 200, y: 0 },
      ],
      48,
    );
    expect(r.map((c) => c.ids)).toEqual([['a'], ['b']]);
  });

  it('calcula el centroide del grupo', () => {
    const r = clusterPoints(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 10, y: 20 },
      ],
      48,
    );
    expect(r[0].x).toBe(5);
    expect(r[0].y).toBe(10);
  });

  it('un radio 0 solo agrupa puntos idénticos', () => {
    const r = clusterPoints(
      [
        { id: 'a', x: 1, y: 1 },
        { id: 'b', x: 1, y: 1 },
        { id: 'c', x: 2, y: 1 },
      ],
      0,
    );
    expect(r.map((c) => c.ids)).toEqual([['a', 'b'], ['c']]);
  });
});
