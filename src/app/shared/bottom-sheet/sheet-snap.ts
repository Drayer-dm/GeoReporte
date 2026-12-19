export type SheetSnap = 'peek' | 'mid' | 'full';

export interface SheetSnaps {
  peek: number;
  mid: number;
  full: number;
}

/** Velocidad (px/ms) a partir de la cual el gesto se considera un "fling". */
export const FLING_VELOCITY = 0.35;

const SNAP_ORDER: SheetSnap[] = ['peek', 'mid', 'full'];

/** Hueco que deja el panel expandido arriba: la cápsula de búsqueda sigue visible. */
export const FULL_TOP_GAP = 76;

export function computeSnaps(containerH: number, peek: number): SheetSnaps {
  const mid = Math.max(Math.round(containerH * 0.5), peek + 1);
  const full = Math.max(containerH - FULL_TOP_GAP, mid + 1);
  return { peek, mid, full };
}

/**
 * Elige el ajuste al soltar. `velocityY` en px/ms; negativa = hacia arriba (más alto).
 */
export function nearestSnap(visible: number, velocityY: number, snaps: SheetSnaps): SheetSnap {
  if (Math.abs(velocityY) > FLING_VELOCITY) {
    if (velocityY < 0) {
      return SNAP_ORDER.find((s) => snaps[s] > visible + 1) ?? 'full';
    }
    return [...SNAP_ORDER].reverse().find((s) => snaps[s] < visible - 1) ?? 'peek';
  }
  return SNAP_ORDER.reduce((best, s) => (Math.abs(snaps[s] - visible) < Math.abs(snaps[best] - visible) ? s : best));
}

export function nextSnap(current: SheetSnap): SheetSnap {
  return SNAP_ORDER[(SNAP_ORDER.indexOf(current) + 1) % SNAP_ORDER.length];
}
