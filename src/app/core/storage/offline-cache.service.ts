import { inject, Injectable, InjectionToken } from '@angular/core';

import { parseReports } from '../models/report-guard';
import type { Report } from '../models/report.model';
import { type OutboxOp, parseOutbox } from '../state/outbox';

/** Máximo de reportes guardados en la caché (el servidor devuelve como mucho 200). */
export const MAX_CACHED_REPORTS = 200;

/** Almacenamiento clave-valor de texto. En la app es @capacitor/preferences; en las pruebas, un Map en memoria. */
export interface KeyValueStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

/** El plugin se importa al usarlo: así un fallo al cargarlo (o un mock parcial de Capacitor) no rompe el arranque. */
const preferencesStorage: KeyValueStorage = {
  async get(key) {
    const { Preferences } = await import('@capacitor/preferences');
    return (await Preferences.get({ key })).value;
  },
  async set(key, value) {
    const { Preferences } = await import('@capacitor/preferences');
    await Preferences.set({ key, value });
  },
  async remove(key) {
    const { Preferences } = await import('@capacitor/preferences');
    await Preferences.remove({ key });
  },
};

export const KEY_VALUE_STORAGE = new InjectionToken<KeyValueStorage>('KEY_VALUE_STORAGE', {
  providedIn: 'root',
  factory: () => preferencesStorage,
});

/**
 * Caché local y cola persistente sobre @capacitor/preferences (localStorage en web, SharedPreferences en Android).
 * Todo va por usuario: `gr.cache.v1.<uid>` (últimos reportes) y `gr.outbox.v1.<uid>` (operaciones pendientes).
 * Nada de lo leído se usa sin validar; un dato corrupto se descarta y la app sigue.
 */
@Injectable({ providedIn: 'root' })
export class OfflineCacheService {
  /** Escrituras en serie por clave: la última siempre gana, aunque Preferences responda desordenado. */
  private readonly storage = inject(KEY_VALUE_STORAGE);
  private readonly chains = new Map<string, Promise<void>>();

  static cacheKey(uid: string): string {
    return `gr.cache.v1.${uid}`;
  }

  static outboxKey(uid: string): string {
    return `gr.outbox.v1.${uid}`;
  }

  async loadReports(uid: string): Promise<Report[]> {
    const raw = await this.readJson(OfflineCacheService.cacheKey(uid));
    if (raw === undefined) {
      return [];
    }
    if (!Array.isArray(raw)) {
      await this.discard(OfflineCacheService.cacheKey(uid));
      return [];
    }
    const { valid } = parseReports(raw);
    // Lo cacheado viene del servidor: siempre con folio y sincronizado.
    return valid
      .filter((r) => r.folio !== '')
      .map((r) => ({ ...r, sync: 'sincronizado' as const }))
      .slice(0, MAX_CACHED_REPORTS);
  }

  /** Guarda los últimos reportes sin fotos locales (blob:/data:): las de la cola viven en la cola. */
  saveReports(uid: string, reports: readonly Report[]): Promise<void> {
    const slim = reports.slice(0, MAX_CACHED_REPORTS).map((r) => {
      if (r.photoUrl && !r.photoUrl.startsWith('https://')) {
        const { photoUrl, ...rest } = r;
        void photoUrl;
        return rest;
      }
      return r;
    });
    return this.writeJson(OfflineCacheService.cacheKey(uid), slim);
  }

  async loadOutbox(uid: string): Promise<OutboxOp[]> {
    const raw = await this.readJson(OfflineCacheService.outboxKey(uid));
    if (raw === undefined) {
      return [];
    }
    if (!Array.isArray(raw)) {
      await this.discard(OfflineCacheService.outboxKey(uid));
      return [];
    }
    return parseOutbox(raw);
  }

  saveOutbox(uid: string, ops: readonly OutboxOp[]): Promise<void> {
    return this.writeJson(OfflineCacheService.outboxKey(uid), ops);
  }

  clearReports(uid: string): Promise<void> {
    return this.removeKey(OfflineCacheService.cacheKey(uid));
  }

  clearOutbox(uid: string): Promise<void> {
    return this.removeKey(OfflineCacheService.outboxKey(uid));
  }

  /** Borra en la misma fila que las escrituras: una escritura anterior no puede reaparecer después. */
  private removeKey(key: string): Promise<void> {
    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.then(() => this.discard(key));
    this.chains.set(key, next);
    return next;
  }

  /** undefined = no hay dato o estaba corrupto (en ese caso se borra). */
  private async readJson(key: string): Promise<unknown> {
    let value: string | null;
    try {
      value = await this.storage.get(key);
    } catch {
      return undefined;
    }
    if (value === null || value === undefined) {
      return undefined;
    }
    try {
      return JSON.parse(value) as unknown;
    } catch {
      await this.discard(key);
      return undefined;
    }
  }

  private async discard(key: string): Promise<void> {
    try {
      await this.storage.remove(key);
    } catch {
      // sin almacenamiento: nada que borrar
    }
  }

  private writeJson(key: string, value: unknown): Promise<void> {
    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.then(async () => {
      try {
        await this.storage.set(key, JSON.stringify(value));
      } catch (e) {
        // cuota llena o sin almacenamiento: la app sigue funcionando en memoria
        console.warn('No se pudo guardar en el almacenamiento local', e);
      }
    });
    this.chains.set(key, next);
    return next;
  }
}
