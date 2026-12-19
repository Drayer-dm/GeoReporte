import { computed, inject, Injectable, signal } from '@angular/core';

import { NetworkStatus } from './network-status';
import { ReportsStore } from './reports.store';

@Injectable({ providedIn: 'root' })
export class ConnectivityStore {
  private readonly reportsStore = inject(ReportsStore);

  private readonly network = inject(NetworkStatus);

  readonly online = this.network.online;
  readonly simulatedOffline = this.network.simulatedOffline;
  readonly lastSync = signal(new Date(2026, 11, 18, 10, 42));
  readonly syncing = signal(false);
  readonly queue = computed(() => this.reportsStore.reports().filter((r) => r.sync !== 'sincronizado'));
  readonly queueCount = computed(() => this.queue().length);
  readonly canSync = computed(() => this.online() && this.queueCount() > 0 && !this.syncing());

  /** Interruptor del simulador: `false` fuerza «sin conexión» aunque haya red real. */
  setOnline(value: boolean): void {
    this.network.simulatedOffline.set(!value);
  }

  /** Envía la cola (simulado) y guarda la hora. Devuelve cuántos reportes se enviaron. */
  async syncNow(): Promise<number> {
    if (this.syncing()) {
      return 0;
    }
    this.syncing.set(true);
    try {
      const count = await this.reportsStore.syncPending();
      this.lastSync.set(new Date());
      return count;
    } finally {
      this.syncing.set(false);
    }
  }
}
