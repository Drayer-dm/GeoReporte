import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';

import { MOCK_USER_POSITION } from '../data/mock-reports';
import { REPORT_DATA_SOURCE } from '../data/report-data-source';
import { parseReports } from '../models/report-guard';
import { CATEGORY_META, CATEGORY_ORDER } from '../models/report-meta';
import type { Report, ReportCategory, ReportPriority, ReportStatus } from '../models/report.model';
import { formatCoords } from '../utils/format';

import { NetworkStatus } from './network-status';

export type CategoryFilter = 'todas' | ReportCategory;
export const ALL_STATUSES: ReportStatus[] = ['pendiente', 'en_revision', 'resuelto'];
export interface UserPosition {
  lat: number;
  lng: number;
  accuracyM: number;
}
/** Radio del círculo de precisión mientras no hay GPS (respaldo simulado). */
const FALLBACK_ACCURACY_M = 25;

export interface ReportDraft {
  category: ReportCategory;
  lat: number;
  lng: number;
  /** null si la ubicación es aproximada (sin GPS). */
  accuracyM: number | null;
  photoUrl?: string;
  title?: string;
  description?: string;
  priority?: ReportPriority;
  online: boolean;
}
export type ReportPatch = Partial<Pick<Report, 'category' | 'title' | 'description' | 'priority' | 'photoUrl'>>;
/** Resultado de reintentar un envío: 'busy' ya había un reintento, 'missing' el reporte se borró durante la espera. */
export type RetryResult = 'ok' | 'offline' | 'busy' | 'missing';
export type ReportWithDistance = Report & { distanceM: number };

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** crypto.randomUUID solo existe en contextos seguros: por http en la red local hay que tener respaldo. */
function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable({ providedIn: 'root' })
export class ReportsStore {
  private readonly source = inject(REPORT_DATA_SOURCE);
  private readonly network = inject(NetworkStatus);
  /** Se incrementa en cada resetPaging para descartar loadMore que quedaron en vuelo. */
  private pagingGeneration = 0;

  readonly reports = signal<Report[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly categoryFilter = signal<CategoryFilter>('todas');
  readonly query = signal('');
  readonly statusFilter = signal<ReportStatus[]>([...ALL_STATUSES]);
  readonly selectedId = signal<string | null>(null);
  /** Plaza de Armas simulada como respaldo hasta que llega el GPS (o si no hay permiso). */
  readonly userPosition = signal<UserPosition>({ ...MOCK_USER_POSITION, accuracyM: FALLBACK_ACCURACY_M });
  /** Centro visible del mapa (lo actualiza MapaPage en moveend); respaldo de ubicación del formulario. */
  readonly mapCenter = signal<{ lat: number; lng: number } | null>(null);
  readonly retryingIds = signal<ReadonlySet<string>>(new Set());

  readonly filtered = computed(() => {
    const cat = this.categoryFilter();
    const statuses = this.statusFilter();
    const q = this.query().trim().toLowerCase();
    return this.reports().filter(
      (r) =>
        (cat === 'todas' || r.category === cat) &&
        statuses.includes(r.status) &&
        (!q || r.address.toLowerCase().includes(q) || r.folio.toLowerCase().includes(q)),
    );
  });

  readonly withDistance = computed<ReportWithDistance[]>(() => {
    const pos = this.userPosition();
    return this.filtered()
      .map((r) => ({ ...r, distanceM: haversineM(pos.lat, pos.lng, r.lat, r.lng) }))
      .sort((a, b) => a.distanceM - b.distanceM);
  });

  /** Paginación simulada para el scroll infinito de la lista. */
  readonly pageSize = 8;
  readonly visibleCount = signal(this.pageSize);
  readonly visible = computed(() => this.withDistance().slice(0, this.visibleCount()));
  readonly hasMore = computed(() => this.visibleCount() < this.withDistance().length);

  readonly activeFilterCount = computed(() => ALL_STATUSES.filter((s) => !this.statusFilter().includes(s)).length);

  readonly selected = computed<ReportWithDistance | undefined>(() => {
    const id = this.selectedId();
    return id === null ? undefined : this.withDistance().find((x) => x.id === id);
  });

  readonly countByCategory = computed(() => {
    const counts = Object.fromEntries(CATEGORY_ORDER.map((c) => [c, 0])) as Record<ReportCategory, number>;
    for (const r of this.reports()) {
      counts[r.category]++;
    }
    return counts;
  });

  constructor() {
    // Al cambiar filtros o búsqueda la lista vuelve a la primera página.
    effect(() => {
      this.categoryFilter();
      this.statusFilter();
      this.query();
      untracked(() => this.resetPaging());
    });
  }

  byId(id: string | undefined): Report | undefined {
    return this.reports().find((r) => r.id === id);
  }

  clearFilters(): void {
    this.categoryFilter.set('todas');
    this.query.set('');
    this.statusFilter.set([...ALL_STATUSES]);
  }

  setUserPosition(pos: UserPosition): void {
    this.userPosition.set({ lat: pos.lat, lng: pos.lng, accuracyM: pos.accuracyM });
  }

  /** Crea un reporte simulado a partir del borrador y lo antepone a la lista. */
  addLocal(draft: ReportDraft): Report {
    const max = this.reports().reduce((m, r) => {
      const n = /^GR-(\d+)$/.exec(r.folio);
      return n ? Math.max(m, Number(n[1])) : m;
    }, 0);
    const report: Report = {
      id: newId(),
      folio: `GR-${String(max + 1).padStart(4, '0')}`,
      category: draft.category,
      title: draft.title?.trim() || CATEGORY_META[draft.category].label,
      description: draft.description ?? '',
      status: 'pendiente',
      sync: draft.online ? 'sincronizado' : 'pendiente',
      lat: draft.lat,
      lng: draft.lng,
      accuracyM: draft.accuracyM,
      address: `${formatCoords(draft.lat, draft.lng)}${draft.accuracyM === null ? ' (aprox.)' : ''}`,
      createdAt: new Date().toISOString(),
    };
    if (draft.priority) {
      report.priority = draft.priority;
    }
    if (draft.photoUrl) {
      report.photoUrl = draft.photoUrl;
    }
    this.reports.update((list) => [report, ...list]);
    return report;
  }

  /** Aplica el cambio y devuelve el reporte actualizado, o undefined si ya no existe. */
  update(id: string, patch: ReportPatch): Report | undefined {
    this.reports.update((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    return this.byId(id);
  }

  setStatus(id: string, status: ReportStatus): void {
    this.reports.update((list) => list.map((r) => (r.id === id ? { ...r, status } : r)));
  }

  remove(id: string): void {
    this.reports.update((list) => list.filter((r) => r.id !== id));
    if (this.selectedId() === id) {
      this.selectedId.set(null);
    }
  }

  isRetrying(id: string): boolean {
    return this.retryingIds().has(id);
  }

  /** Reenvío simulado de un reporte con error. */
  async retry(id: string): Promise<RetryResult> {
    if (this.isRetrying(id)) {
      return 'busy';
    }
    if (!this.network.online()) {
      return 'offline';
    }
    this.retryingIds.update((set) => new Set(set).add(id));
    try {
      await wait(900);
      if (!this.byId(id)) {
        return 'missing';
      }
      this.reports.update((list) => list.map((r) => (r.id === id ? { ...r, sync: 'sincronizado' } : r)));
      return 'ok';
    } finally {
      this.retryingIds.update((set) => {
        const next = new Set(set);
        next.delete(id);
        return next;
      });
    }
  }

  /** Sincronización simulada de la cola tal como estaba al empezar. Devuelve cuántos reportes marcó. */
  async syncPending(): Promise<number> {
    const ids = new Set(
      this.reports()
        .filter((r) => r.sync !== 'sincronizado')
        .map((r) => r.id),
    );
    await wait(1200);
    // lo creado durante la espera no estaba en la cola inicial: no se marca
    const toMark = this.reports().filter((r) => ids.has(r.id) && r.sync !== 'sincronizado');
    if (toMark.length > 0) {
      const marked = new Set(toMark.map((r) => r.id));
      this.reports.update((list) => list.map((r) => (marked.has(r.id) ? { ...r, sync: 'sincronizado' } : r)));
    }
    return toMark.length;
  }

  /** Recarga simulada (pull-to-refresh). Devuelve cuántos reportes hay. */
  async refresh(): Promise<number> {
    await wait(800);
    return this.reports().length;
  }

  async loadMore(): Promise<void> {
    const generation = this.pagingGeneration;
    await wait(600);
    if (generation !== this.pagingGeneration) {
      return;
    }
    this.visibleCount.update((n) => n + this.pageSize);
  }

  resetPaging(): void {
    this.pagingGeneration++;
    this.visibleCount.set(this.pageSize);
  }

  load(): void {
    if (this.loading()) {
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    this.source.list().subscribe({
      next: (list) => {
        const { valid, discarded } = parseReports(list);
        if (discarded > 0) {
          console.warn(`Se descartaron ${discarded} reportes inválidos`);
        }
        this.reports.set(valid);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('No pudimos cargar las incidencias');
        this.loading.set(false);
      },
    });
  }
}
