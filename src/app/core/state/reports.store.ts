import { computed, effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { GeocodingService } from '../api/geocoding.service';
import { AUTH_SESSION } from '../auth/auth-session';
import { MOCK_USER_POSITION } from '../data/mock-reports';
import { type NewReportInput, REPORT_DATA_SOURCE, type ReportChanges } from '../data/report-data-source';
import { ApiError, toApiError } from '../http/api-error';
import { parseReports } from '../models/report-guard';
import { DESCRIPTION_MAX, TITLE_MAX } from '../models/report-limits';
import { CATEGORY_META, CATEGORY_ORDER } from '../models/report-meta';
import type { Report, ReportCategory, ReportPriority, ReportStatus, SyncState } from '../models/report.model';
import { FeedbackService } from '../services/feedback.service';
import { OfflineCacheService } from '../storage/offline-cache.service';
import { blobToDataUrl, dataUrlToBlob, localPhotoToBlob } from '../storage/photo-codec';
import { formatCoords } from '../utils/format';
import { newUuid } from '../utils/uuid';

import { NetworkStatus } from './network-status';
import {
  dropReport,
  enqueueCreate,
  enqueueDelete,
  enqueueUpdate,
  type OutboxChanges,
  type OutboxOp,
  opsFor,
  projectReports,
} from './outbox';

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
  /** Ruta local de la foto (la que da la cámara): el store la lee, la guarda en la cola y la sube. */
  photoUrl?: string;
  title?: string;
  description?: string;
  priority?: ReportPriority;
  /** Dirección legible (Nominatim). Si falta se usan las coordenadas. */
  address?: string;
  tempC?: number | null;
  weatherCode?: number | null;
}
/** photoUrl: ruta local de la foto nueva; null = quitar la foto; ausente = sin cambio. */
export type ReportPatch = Partial<Pick<Report, 'category' | 'title' | 'description' | 'priority' | 'address'>> & {
  photoUrl?: string | null;
};
/**
 * Resultado de reintentar un envío: 'busy' ya había un reintento, 'missing' el reporte ya no existe,
 * 'error' el servidor lo rechazó (el mensaje ya se mostró).
 */
export type RetryResult = 'ok' | 'offline' | 'busy' | 'missing' | 'error';

/** Cómo terminó el envío de una operación: enviada, aún en la cola o rechazada. */
export type SyncOutcome =
  | { kind: 'sent'; report?: Report }
  | { kind: 'queued'; message?: string }
  | { kind: 'failed'; message: string; reverted: boolean };
/** Lo local ya está aplicado (`report`); `synced` se resuelve cuando el servidor responde o queda en cola. */
export interface MutationResult {
  report: Report | undefined;
  synced: Promise<SyncOutcome>;
}
export interface QueueEntry {
  id: string;
  kind: 'create' | 'update' | 'delete';
  report: Report;
  sync: SyncState;
  error: string | null;
  attempts: number;
}
export type ReportWithDistance = Report & { distanceM: number };

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const rad = (d: number): number => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

interface DrainSummary {
  /** Reportes cuya operación llegó al servidor en esta tanda. */
  sentIds: Set<string>;
  failed: Map<string, { message: string; reverted: boolean }>;
  needsList: boolean;
}

/** Tras tantos fallos transitorios seguidos una operación pasa a «error» y espera el reintento manual. */
const MAX_ATTEMPTS = 8;
const MAX_ADDRESS_CHARS = 300;
/** Dirección que es solo coordenadas («-33.43780, -70.65040», con o sin «(aprox.)»). */
const COORDS_ADDRESS = /^-?\d+\.\d+, -?\d+\.\d+/;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

@Injectable({ providedIn: 'root' })
export class ReportsStore {
  private readonly source = inject(REPORT_DATA_SOURCE);
  private readonly network = inject(NetworkStatus);
  private readonly auth = inject(AUTH_SESSION);
  private readonly cache = inject(OfflineCacheService);
  private readonly feedback = inject(FeedbackService);
  /** El geocodificador se pide al usarlo: depende de HttpClient y el store no debe exigirlo al construirse. */
  private readonly injector = inject(Injector);
  /** Se incrementa en cada resetPaging para descartar loadMore que quedaron en vuelo. */
  private pagingGeneration = 0;

  /** Estado confirmado por el servidor (o por la caché local). Solo se cambia con setBase. */
  private readonly base = signal<Report[]>([]);
  /** Operaciones pendientes de enviar (cola persistente). */
  private readonly outbox = signal<OutboxOp[]>([]);
  /** uid de la sesión actual; null sin sesión. */
  readonly uid = computed(() => this.auth.user()?.uid ?? null);
  /** Lo que se muestra: el estado del servidor con la cola aplicada encima (optimista). */
  readonly reports = computed(() => projectReports(this.base(), this.outbox(), this.uid() ?? ''));
  /** Skeleton: solo mientras no hay nada que mostrar (ni caché ni cola). */
  readonly loading = signal(false);
  /** Actualización en segundo plano en curso (con datos ya visibles). */
  readonly refreshing = signal(false);
  /** Última vez que el servidor respondió bien (carga o envío de la cola); null si aún no ocurrió en esta sesión. */
  readonly lastSyncAt = signal<Date | null>(null);
  readonly error = signal<string | null>(null);
  readonly categoryFilter = signal<CategoryFilter>('todas');
  readonly query = signal('');
  readonly statusFilter = signal<ReportStatus[]>([...ALL_STATUSES]);
  readonly selectedId = signal<string | null>(null);
  /** Otra pantalla pidió crear un reporte: MapaPage abre el formulario al entrar y lo vuelve a false. */
  readonly newReportRequested = signal(false);
  /** Plaza de Armas simulada como respaldo hasta que llega el GPS (o si no hay permiso). */
  readonly userPosition = signal<UserPosition>({ ...MOCK_USER_POSITION, accuracyM: FALLBACK_ACCURACY_M });
  /** Centro visible del mapa (lo actualiza MapaPage en moveend); respaldo de ubicación del formulario. */
  readonly mapCenter = signal<{ lat: number; lng: number } | null>(null);
  readonly retryingIds = signal<ReadonlySet<string>>(new Set());

  /** Un elemento por reporte con operaciones pendientes o rechazadas (pantalla Cola). */
  readonly queue = computed<QueueEntry[]>(() => {
    const ops = this.outbox();
    const visible = this.reports();
    const base = this.base();
    const entries: QueueEntry[] = [];
    for (const id of new Set(ops.map((o) => o.reportId))) {
      const group = opsFor(ops, id);
      const kind = group.some((o) => o.kind === 'delete')
        ? 'delete'
        : group.some((o) => o.kind === 'create')
          ? 'create'
          : 'update';
      const report = kind === 'delete' ? base.find((r) => r.id === id) : visible.find((r) => r.id === id);
      if (!report) {
        continue;
      }
      const failed = group.find((o) => o.failed);
      entries.push({
        id,
        kind,
        report,
        sync: failed ? 'error' : 'pendiente',
        error: (failed ?? group.find((o) => o.lastError))?.lastError ?? null,
        attempts: Math.max(...group.map((o) => o.attempts)),
      });
    }
    return entries;
  });
  /** El reporte elegido en el mapa es del usuario actual (puede editarlo, cambiar su estado o borrarlo). */
  readonly canEdit = computed(() => {
    const r = this.selected();
    return r !== undefined && this.isMine(r);
  });

  private activeUid: string | null = null;
  /** Cambia con cada sesión: lo que vuelve de la red tras un cambio de usuario se descarta. */
  private epoch = 0;
  private hydration: Promise<void> = Promise.resolve();
  private loadInFlight: Promise<void> | null = null;
  /** Cambia con cada modificación de `base`: detecta una lista que llegó ya vieja. */
  private baseVersion = 0;
  private draining: Promise<DrainSummary> | null = null;
  private drainAgain = false;
  /** Operación que se está enviando ahora: no se funde con cambios nuevos. */
  private lockedOpId: string | null = null;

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
    // Sesión: sin usuario se vacía todo lo que hay en memoria; con usuario se carga su caché y su cola.
    effect(() => {
      const uid = this.uid();
      untracked(() => {
        if (this.activate(uid) && uid !== null) {
          void this.reload();
        }
      });
    });
  }

  // ------------------------------------------------------------------ Lectura

  byId(id: string | undefined): Report | undefined {
    return this.reports().find((r) => r.id === id);
  }

  /** Solo el autor puede editar, cambiar el estado o borrar. */
  isMine(report: Pick<Report, 'ownerId'>): boolean {
    const uid = this.uid();
    return uid !== null && report.ownerId === uid;
  }

  clearFilters(): void {
    this.categoryFilter.set('todas');
    this.query.set('');
    this.statusFilter.set([...ALL_STATUSES]);
  }

  setUserPosition(pos: UserPosition): void {
    this.userPosition.set({ lat: pos.lat, lng: pos.lng, accuracyM: pos.accuracyM });
  }

  isRetrying(id: string): boolean {
    return this.retryingIds().has(id);
  }

  // ------------------------------------------------------------------- Sesión

  /** Cambia de usuario: vacía lo de memoria y empieza a leer la caché del nuevo. true si hubo cambio. */
  private activate(uid: string | null): boolean {
    if (uid === this.activeUid) {
      return false;
    }
    this.epoch++;
    this.activeUid = uid;
    this.baseVersion++;
    this.base.set([]);
    this.outbox.set([]);
    this.selectedId.set(null);
    this.error.set(null);
    this.retryingIds.set(new Set());
    this.refreshing.set(false);
    this.lastSyncAt.set(null);
    this.loading.set(uid !== null);
    this.loadInFlight = null;
    this.draining = null;
    this.drainAgain = false;
    this.lockedOpId = null;
    this.hydration = uid === null ? Promise.resolve() : this.hydrate(uid, this.epoch);
    return true;
  }

  /** Muestra al instante lo guardado: caché de reportes y cola de ese usuario. */
  private async hydrate(uid: string, epoch: number): Promise<void> {
    const [cached, ops] = await Promise.all([this.cache.loadReports(uid), this.cache.loadOutbox(uid)]);
    if (epoch !== this.epoch) {
      return;
    }
    this.baseVersion++;
    this.base.set(cached);
    this.outbox.set(ops);
    if (this.reports().length > 0) {
      this.loading.set(false);
    }
  }

  // -------------------------------------------------------------------- Carga

  /** Carga en segundo plano (la usan las páginas): caché al instante y luego el servidor. */
  load(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    await this.auth.whenReady();
    const uid = this.uid();
    if (uid === null) {
      return;
    }
    this.activate(uid);
    if (this.loadInFlight) {
      return this.loadInFlight;
    }
    const run: Promise<void> = this.doLoad(this.epoch).finally(() => {
      if (this.loadInFlight === run) {
        this.loadInFlight = null;
      }
    });
    this.loadInFlight = run;
    return run;
  }

  private async doLoad(epoch: number): Promise<void> {
    await this.hydration;
    if (epoch !== this.epoch) {
      return;
    }
    this.error.set(null);
    const hasData = this.reports().length > 0;
    this.loading.set(!hasData);
    try {
      if (!this.network.online()) {
        if (!hasData) {
          this.error.set('Sin conexión y sin reportes guardados todavía');
        }
        return;
      }
      this.refreshing.set(true);
      await this.drainAndCollect();
      await this.fetchList(epoch);
    } catch (e) {
      if (epoch !== this.epoch) {
        return;
      }
      if (this.reports().length > 0) {
        // Hay caché: no se muestra pantalla de error, solo un aviso discreto.
        void this.feedback.pending('No se pudo actualizar: se muestran los últimos reportes guardados');
      } else {
        this.error.set(toApiError(e).message);
      }
    } finally {
      if (epoch === this.epoch) {
        this.loading.set(false);
        this.refreshing.set(false);
      }
    }
  }

  /** Recarga real del servidor (pull-to-refresh). Devuelve cuántos reportes hay; lanza ApiError si falla. */
  async refresh(): Promise<number> {
    await this.auth.whenReady();
    if (this.uid() === null) {
      return 0;
    }
    await this.hydration;
    if (!this.network.online()) {
      throw new ApiError('offline', 0);
    }
    const epoch = this.epoch;
    this.refreshing.set(true);
    try {
      await this.drainAndCollect();
      await this.fetchList(epoch);
      if (epoch === this.epoch) {
        this.error.set(null);
      }
      return this.reports().length;
    } catch (e) {
      throw toApiError(e);
    } finally {
      if (epoch === this.epoch) {
        this.refreshing.set(false);
      }
    }
  }

  /** Pide la lista; si mientras tanto cambió la base local (una operación llegó al servidor) la pide otra vez. */
  private async fetchList(epoch: number): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const version = this.baseVersion;
      const list = await firstValueFrom(this.source.list(), { defaultValue: [] });
      if (epoch !== this.epoch) {
        return;
      }
      if (version !== this.baseVersion) {
        continue;
      }
      const { valid, discarded } = parseReports(list);
      if (discarded > 0) {
        console.warn(`Se descartaron ${discarded} reportes inválidos`);
      }
      this.setBase(valid.map((r) => ({ ...r, sync: 'sincronizado' as const })));
      this.lastSyncAt.set(new Date());
      return;
    }
  }

  private setBase(list: Report[]): void {
    this.baseVersion++;
    this.base.set(list);
    const uid = this.activeUid;
    if (uid !== null) {
      void this.cache.saveReports(uid, list);
    }
  }

  private commitOutbox(ops: OutboxOp[]): void {
    this.outbox.set(ops);
    const uid = this.activeUid;
    if (uid !== null) {
      void this.cache.saveOutbox(uid, ops);
    }
  }

  /**
   * Privacidad al cerrar sesión: borra la caché de reportes del usuario actual y también su cola si está vacía.
   * Si hay pendientes, la cola se conserva para la próxima sesión de ese usuario.
   */
  async forgetLocalData(uid: string | null = this.activeUid): Promise<void> {
    if (uid === null) {
      return;
    }
    const current = uid === this.activeUid;
    if (current) {
      await this.hydration;
    }
    const keepOutbox = current ? this.outbox().length > 0 : (await this.cache.loadOutbox(uid)).length > 0;
    // La sesión ya se cerró: se vacía la memoria (y se descarta lo que esté en vuelo) antes de borrar lo guardado.
    if (current && this.uid() === null) {
      this.activate(null);
    }
    await this.cache.clearReports(uid);
    if (!keepOutbox) {
      await this.cache.clearOutbox(uid);
    }
  }

  // ---------------------------------------------------------------- Mutaciones

  /**
   * Crea un reporte: aparece al instante como «pendiente» (folio vacío), se guarda en la cola persistente
   * y, si hay red, se envía. `synced` informa cómo terminó. Lanza si no hay sesión o no se puede leer la foto.
   */
  async create(draft: ReportDraft): Promise<MutationResult & { report: Report }> {
    const epoch = this.epoch;
    await this.hydration;
    if (this.activeUid === null || epoch !== this.epoch) {
      throw new ApiError('unauthorized', 0);
    }
    const photo = draft.photoUrl ? await blobToDataUrl(await localPhotoToBlob(draft.photoUrl)) : undefined;
    if (epoch !== this.epoch) {
      throw new ApiError('unauthorized', 0);
    }
    const approx = draft.accuracyM === null ? ' (aprox.)' : '';
    const input: NewReportInput = {
      id: newUuid(),
      category: draft.category,
      title: (draft.title?.trim() || CATEGORY_META[draft.category].label).slice(0, TITLE_MAX),
      description: (draft.description ?? '').slice(0, DESCRIPTION_MAX),
      lat: draft.lat,
      lng: draft.lng,
      accuracyM: draft.accuracyM,
      address: (draft.address?.trim() || `${formatCoords(draft.lat, draft.lng)}${approx}`).slice(0, MAX_ADDRESS_CHARS),
      createdAt: new Date().toISOString(),
    };
    if (draft.priority) {
      input.priority = draft.priority;
    }
    if (draft.tempC !== undefined) {
      input.tempC = draft.tempC;
    }
    if (draft.weatherCode !== undefined) {
      input.weatherCode = draft.weatherCode;
    }
    this.commitOutbox(enqueueCreate(this.outbox(), input, photo));
    const report = this.byId(input.id);
    if (!report) {
      throw new ApiError('unknown', 0);
    }
    return { report, synced: this.settle(input.id) };
  }

  /** Edita un reporte propio. Si el servidor lo rechaza (sin permiso / ya no existe) el cambio se revierte. */
  async update(id: string, patch: ReportPatch): Promise<MutationResult> {
    const { photoUrl, ...fields } = patch;
    let photo: string | null | undefined;
    if (photoUrl === null) {
      photo = null;
    } else if (photoUrl !== undefined) {
      try {
        photo = await blobToDataUrl(await localPhotoToBlob(photoUrl));
      } catch {
        return this.refuse('No se pudo leer la foto');
      }
    }
    return this.mutate(id, fields, photo);
  }

  setStatus(id: string, status: ReportStatus): Promise<MutationResult> {
    return this.mutate(id, { status }, undefined);
  }

  private async mutate(id: string, changes: OutboxChanges, photo: string | null | undefined): Promise<MutationResult> {
    const gate = await this.gateOwn(id);
    if (gate !== null) {
      return gate;
    }
    this.commitOutbox(enqueueUpdate(this.outbox(), id, changes, photo, this.lockedOpId));
    return { report: this.byId(id), synced: this.settle(id) };
  }

  /** Borra un reporte propio: desaparece al instante; si solo existía en la cola no se toca la red. */
  async remove(id: string): Promise<MutationResult> {
    const gate = await this.gateOwn(id);
    if (gate !== null) {
      return gate;
    }
    if (this.selectedId() === id) {
      this.selectedId.set(null);
    }
    const { ops, localOnly } = enqueueDelete(this.outbox(), id, this.lockedOpId);
    this.commitOutbox(ops);
    return { report: undefined, synced: localOnly ? Promise.resolve({ kind: 'sent' }) : this.settle(id) };
  }

  /** Comprueba que el reporte existe y es del usuario. Devuelve el rechazo, o null si se puede seguir. */
  private async gateOwn(id: string): Promise<MutationResult | null> {
    await this.hydration;
    const current = this.byId(id);
    if (!current) {
      return this.refuse(new ApiError('not_found', 404).message, false);
    }
    if (!this.isMine(current)) {
      return this.refuse(new ApiError('forbidden', 403).message);
    }
    return null;
  }

  private refuse(message: string, toast = true): MutationResult {
    if (toast) {
      void this.feedback.error(message);
    }
    return { report: undefined, synced: Promise.resolve({ kind: 'failed', message, reverted: true }) };
  }

  /** Envía ahora si hay red y devuelve cómo quedó la operación del reporte. */
  private settle(id: string): Promise<SyncOutcome> {
    if (!this.network.online()) {
      return Promise.resolve({ kind: 'queued' });
    }
    return this.drain()
      .then((summary): SyncOutcome => {
        const failed = summary.failed.get(id);
        if (failed) {
          return { kind: 'failed', ...failed };
        }
        const pending = opsFor(this.outbox(), id);
        if (pending.length === 0) {
          const report = this.byId(id);
          return report ? { kind: 'sent', report } : { kind: 'sent' };
        }
        const message = pending.find((o) => o.lastError)?.lastError;
        return message ? { kind: 'queued', message } : { kind: 'queued' };
      })
      .catch((): SyncOutcome => ({ kind: 'queued' }));
  }

  // ------------------------------------------------------------ Sincronización

  /** Envía la cola en orden, de uno en uno; se detiene si se pierde la red. Devuelve cuántos reportes sincronizó. */
  async syncPending(): Promise<number> {
    await this.hydration;
    if (this.activeUid === null || !this.network.online() || this.outbox().length === 0) {
      return 0;
    }
    const summary = await this.drainAndCollect();
    return summary.sentIds.size;
  }

  /** Reintenta las operaciones de un reporte (las rechazadas también). */
  async retry(id: string): Promise<RetryResult> {
    if (this.isRetrying(id)) {
      return 'busy';
    }
    if (!this.network.online()) {
      return 'offline';
    }
    await this.hydration;
    if (opsFor(this.outbox(), id).length === 0) {
      return this.byId(id) ? 'ok' : 'missing';
    }
    this.retryingIds.update((set) => new Set(set).add(id));
    try {
      this.commitOutbox(
        this.outbox().map((o) => {
          if (o.reportId !== id || !o.failed) {
            return o;
          }
          const { lastError, ...rest } = o;
          void lastError;
          return { ...rest, failed: false, attempts: 0 };
        }),
      );
      const summary = await this.drainAndCollect();
      if (summary.failed.has(id)) {
        return 'error';
      }
      const left = opsFor(this.outbox(), id);
      if (left.length === 0) {
        return this.byId(id) || summary.sentIds.has(id) ? 'ok' : 'missing';
      }
      return left.some((o) => o.failed) ? 'error' : 'offline';
    } finally {
      this.retryingIds.update((set) => {
        const next = new Set(set);
        next.delete(id);
        return next;
      });
    }
  }

  private async drainAndCollect(): Promise<DrainSummary> {
    const summary = await this.drain();
    if (summary.needsList) {
      summary.needsList = false;
      try {
        await this.fetchList(this.epoch);
      } catch {
        // la lista se actualizará en la próxima carga
      }
    }
    return summary;
  }

  /**
   * Una sola tanda de envío a la vez: si llega otra petición mientras corre, se anota y la misma tanda
   * vuelve a pasar por la cola al terminar. El resumen acumula todo lo ocurrido en la tanda.
   */
  private drain(): Promise<DrainSummary> {
    if (this.draining) {
      this.drainAgain = true;
      return this.draining;
    }
    const epoch = this.epoch;
    const summary: DrainSummary = { sentIds: new Set(), failed: new Map(), needsList: false };
    let run: Promise<DrainSummary> | null = null;
    run = (async () => {
      await Promise.resolve(); // deja que `this.draining` quede asignado antes de terminar
      try {
        do {
          this.drainAgain = false;
          await this.drainPass(epoch, summary);
        } while (this.drainAgain && epoch === this.epoch);
      } finally {
        if (this.draining === run) {
          this.draining = null;
        }
      }
      return summary;
    })();
    this.draining = run;
    return run;
  }

  private nextOp(): OutboxOp | undefined {
    const ops = this.outbox();
    // si una operación de un reporte falló, las siguientes de ese reporte esperan
    const blocked = new Set(ops.filter((o) => o.failed).map((o) => o.reportId));
    return ops.find((o) => !o.failed && !blocked.has(o.reportId));
  }

  private async drainPass(epoch: number, summary: DrainSummary): Promise<void> {
    while (epoch === this.epoch && this.network.online()) {
      const op = this.nextOp();
      if (!op) {
        return;
      }
      this.lockedOpId = op.opId;
      let keepGoing: boolean;
      try {
        keepGoing = await this.processOp(op, epoch, summary);
      } finally {
        if (epoch === this.epoch) {
          this.lockedOpId = null;
        }
      }
      if (!keepGoing) {
        return;
      }
    }
  }

  /** Envía una operación. Devuelve false si hay que parar la tanda (sin red, sesión vencida, servidor caído). */
  private async processOp(op: OutboxOp, epoch: number, summary: DrainSummary): Promise<boolean> {
    try {
      const result = await this.send(op);
      if (epoch !== this.epoch) {
        return false;
      }
      this.commitOutbox(this.outbox().filter((o) => o.opId !== op.opId));
      this.applyServerResult(op, result);
      summary.sentIds.add(op.reportId);
      this.lastSyncAt.set(new Date());
      return true;
    } catch (e) {
      if (epoch !== this.epoch) {
        return false;
      }
      return this.handleFailure(op, toApiError(e), summary);
    }
  }

  private async send(op: OutboxOp): Promise<Report | undefined> {
    switch (op.kind) {
      case 'create': {
        const address = await this.addressForCreate(op.input);
        const input: NewReportInput = {
          ...op.input,
          address,
          ...(op.photo ? { photo: dataUrlToBlob(op.photo) } : {}),
        };
        return firstValueFrom(this.source.create(input));
      }
      case 'update': {
        const changes: ReportChanges = { ...op.changes };
        if (op.photo === null) {
          changes.photo = null;
        } else if (op.photo !== undefined) {
          changes.photo = dataUrlToBlob(op.photo);
        }
        return firstValueFrom(this.source.update(op.reportId, changes));
      }
      case 'delete':
        return firstValueFrom(this.source.remove(op.reportId), { defaultValue: undefined }).then(() => undefined);
    }
  }

  /** Un alta guardada sin red puede traer solo coordenadas: antes de enviarla se intenta una dirección real. */
  private async addressForCreate(input: NewReportInput | Omit<NewReportInput, 'photo'>): Promise<string> {
    if (input.address.trim() !== '' && !COORDS_ADDRESS.test(input.address)) {
      return input.address;
    }
    try {
      const geocoding = this.injector.get(GeocodingService);
      const found = await firstValueFrom(geocoding.addressFor(input.lat, input.lng), { defaultValue: null });
      return found ? found.slice(0, MAX_ADDRESS_CHARS) : input.address || formatCoords(input.lat, input.lng);
    } catch {
      return input.address || formatCoords(input.lat, input.lng);
    }
  }

  private applyServerResult(op: OutboxOp, server: Report | undefined): void {
    if (op.kind === 'delete') {
      this.setBase(this.base().filter((r) => r.id !== op.reportId));
      return;
    }
    if (!server) {
      return;
    }
    const synced: Report = { ...server, sync: 'sincronizado' };
    if (op.kind === 'create') {
      this.setBase([synced, ...this.base().filter((r) => r.id !== synced.id)]);
    } else {
      this.setBase(this.base().map((r) => (r.id === synced.id ? synced : r)));
    }
  }

  private handleFailure(op: OutboxOp, err: ApiError, summary: DrainSummary): boolean {
    const id = op.reportId;
    // Con un fallo ambiguo (sin respuesta, 5xx, desconocido) el servidor pudo haber insertado el alta.
    const ambiguous = ['offline', 'timeout', 'rate_limited', 'server', 'unknown'].includes(err.kind);
    const mark = (failed: boolean): void => {
      this.commitOutbox(
        this.outbox().map((o) =>
          o.opId === op.opId
            ? {
                ...o,
                attempts: o.attempts + 1,
                lastError: err.message,
                ...(failed ? { failed: true } : {}),
                ...(ambiguous && o.kind === 'create' ? { mayExist: true } : {}),
              }
            : o,
        ),
      );
    };
    switch (err.kind) {
      case 'offline':
        mark(false);
        return false;
      case 'unauthorized':
        // La sesión se renueva sola o la persona vuelve a entrar: la operación sigue en la cola.
        mark(false);
        void this.feedback.error(err.message);
        return false;
      case 'timeout':
      case 'rate_limited':
      case 'server':
        if (op.attempts + 1 >= MAX_ATTEMPTS) {
          mark(true);
          summary.failed.set(id, { message: err.message, reverted: false });
          void this.feedback.error(err.message);
          return true;
        }
        mark(false);
        return false;
      case 'forbidden':
      case 'not_found':
        if (op.kind === 'create') {
          // Un alta rechazada nunca se descarta: el reporte local y su foto se conservan para reintentar.
          mark(true);
          summary.failed.set(id, { message: err.message, reverted: false });
          void this.feedback.error(err.message);
          return true;
        }
        if (op.kind === 'delete' && err.kind === 'not_found') {
          // ya no estaba en el servidor: el borrado está hecho
          this.commitOutbox(dropReport(this.outbox(), id));
          this.setBase(this.base().filter((r) => r.id !== id));
          summary.sentIds.add(id);
          return true;
        }
        // Se revierte lo local: sin sus operaciones el reporte vuelve a como lo tiene el servidor.
        this.commitOutbox(dropReport(this.outbox(), id));
        if (err.kind === 'not_found') {
          this.setBase(this.base().filter((r) => r.id !== id));
        }
        summary.failed.set(id, { message: err.message, reverted: true });
        void this.feedback.error(err.message);
        return true;
      default:
        // conflict (también en altas), validation y desconocidos: queda «error» con su mensaje en la cola
        mark(true);
        summary.failed.set(id, { message: err.message, reverted: false });
        void this.feedback.error(err.message);
        return true;
    }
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
}
