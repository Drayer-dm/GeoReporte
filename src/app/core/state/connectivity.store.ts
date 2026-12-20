import { computed, inject, Injectable, signal } from '@angular/core';

import { NetworkStatus } from './network-status';
import { ReportsStore } from './reports.store';

@Injectable({ providedIn: 'root' })
export class ConnectivityStore {
  private readonly reportsStore = inject(ReportsStore);

  private readonly network = inject(NetworkStatus);

  readonly online = this.network.online;
  readonly simulatedOffline = this.network.simulatedOffline;
  /** Última respuesta correcta del servidor (carga o envío); null = aún sin sincronizar. */
  readonly lastSync = this.reportsStore.lastSyncAt;
  readonly syncing = signal(false);
  /** La cola real del store: reportes con operaciones pendientes o rechazadas. */
  readonly queue = this.reportsStore.queue;
  readonly queueCount = computed(() => this.queue().length);
  readonly canSync = computed(() => this.online() && this.queueCount() > 0 && !this.syncing());

  /** Interruptor del simulador: `false` fuerza «sin conexión» aunque haya red real. */
  setOnline(value: boolean): void {
    this.network.simulatedOffline.set(!value);
  }

  /** Envía la cola. Devuelve cuántos reportes se enviaron. */
  async syncNow(): Promise<number> {
    if (this.syncing()) {
      return 0;
    }
    this.syncing.set(true);
    try {
      const count = await this.reportsStore.syncPending();
      return count;
    } finally {
      this.syncing.set(false);
    }
  }
}
