export interface ClusterInput {
  id: string;
  x: number;
  y: number;
}

export interface Cluster {
  ids: string[];
  x: number;
  y: number;
}

/** Agrupación voraz en píxeles: cada punto se une al primer grupo cuyo centro esté a menos de radiusPx. */
export function clusterPoints(points: ClusterInput[], radiusPx: number): Cluster[] {
  const clusters: Cluster[] = [];
  for (const p of points) {
    const target = clusters.find((c) => Math.hypot(c.x - p.x, c.y - p.y) <= radiusPx);
    if (target) {
      const n = target.ids.length;
      target.x = (target.x * n + p.x) / (n + 1);
      target.y = (target.y * n + p.y) / (n + 1);
      target.ids.push(p.id);
    } else {
      clusters.push({ ids: [p.id], x: p.x, y: p.y });
    }
  }
  return clusters;
}
