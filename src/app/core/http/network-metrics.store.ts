import { computed, Injectable, signal } from '@angular/core';

export interface NetworkEntry {
  method: string;
  host: string;
  /** Ruta sin query string (puede llevar coordenadas o tokens). */
  path: string;
  /** 0 = sin respuesta (red caída, timeout). */
  status: number;
  ms: number;
  at: number;
  ok: boolean;
}

const MAX_ENTRIES = 20;

/** Últimas peticiones HTTP con su latencia. Lo alimenta latencyInterceptor. */
@Injectable({ providedIn: 'root' })
export class NetworkMetricsStore {
  private readonly _entries = signal<readonly NetworkEntry[]>([]);

  readonly entries = this._entries.asReadonly();
  readonly lastLatencyMs = computed(() => this._entries().at(-1)?.ms ?? null);
  readonly avgLatencyMs = computed(() => {
    const list = this._entries();
    return list.length === 0 ? null : Math.round(list.reduce((s, e) => s + e.ms, 0) / list.length);
  });
  readonly errorCount = computed(() => this._entries().filter((e) => !e.ok).length);

  record(entry: NetworkEntry): void {
    this._entries.update((list) => [...list, entry].slice(-MAX_ENTRIES));
  }
}
