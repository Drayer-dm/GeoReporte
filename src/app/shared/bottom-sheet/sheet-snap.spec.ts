import { computeSnaps, FULL_TOP_GAP, nearestSnap, nextSnap } from './sheet-snap';

describe('sheet-snap', () => {
  const snaps = computeSnaps(800, 112);
  const FULL = 800 - FULL_TOP_GAP;

  it('calcula los ajustes', () => {
    expect(snaps).toEqual({ peek: 112, mid: 400, full: FULL });
  });

  it('garantiza peek < mid < full en contenedores pequeños', () => {
    const s = computeSnaps(100, 112);
    expect(s.peek).toBeLessThan(s.mid);
    expect(s.mid).toBeLessThan(s.full);
  });

  it('sin velocidad elige el más cercano', () => {
    expect(nearestSnap(150, 0, snaps)).toBe('peek');
    expect(nearestSnap(300, 0.1, snaps)).toBe('mid');
    expect(nearestSnap(700, -0.2, snaps)).toBe('full');
  });

  it('con fling hacia arriba salta al siguiente más alto', () => {
    expect(nearestSnap(112, -0.5, snaps)).toBe('mid');
    expect(nearestSnap(300, -0.5, snaps)).toBe('mid');
    expect(nearestSnap(400, -0.5, snaps)).toBe('full');
    expect(nearestSnap(FULL, -0.9, snaps)).toBe('full');
  });

  it('con fling hacia abajo salta al siguiente más bajo', () => {
    expect(nearestSnap(FULL, 0.5, snaps)).toBe('mid');
    expect(nearestSnap(500, 0.5, snaps)).toBe('mid');
    expect(nearestSnap(400, 0.5, snaps)).toBe('peek');
    expect(nearestSnap(112, 0.9, snaps)).toBe('peek');
  });

  it('cicla peek, mid, full', () => {
    expect(nextSnap('peek')).toBe('mid');
    expect(nextSnap('mid')).toBe('full');
    expect(nextSnap('full')).toBe('peek');
  });
});
