import { computed, Injectable, signal } from '@angular/core';

/**
 * Estado de conexión. Vive aparte para que el store de reportes lo consulte sin dependencia circular.
 * `realOnline` lo alimenta el plugin de red; `simulatedOffline` el interruptor «Simular sin conexión» del menú.
 */
@Injectable({ providedIn: 'root' })
export class NetworkStatus {
  readonly realOnline = signal(true);
  readonly simulatedOffline = signal(false);
  readonly online = computed(() => this.realOnline() && !this.simulatedOffline());
}
