import { Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRouterOutlet,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';

import { toApiError } from '../../core/http/api-error';
import { STATUS_META } from '../../core/models/report-meta';
import type { Report } from '../../core/models/report.model';
import { FeedbackService } from '../../core/services/feedback.service';
import { ReportsStore } from '../../core/state/reports.store';
import { formatFolio } from '../../core/utils/format';
import { popOrElse } from '../../core/utils/navigation';
import { ReportDetailComponent } from '../../shared/report-detail/report-detail.component';

@Component({
  selector: 'app-reporte-detalle',
  templateUrl: 'reporte-detalle.page.html',
  styleUrl: 'reporte-detalle.page.scss',
  imports: [
    ReportDetailComponent,
    IonBackButton,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonTitle,
    IonToolbar,
  ],
})
export class ReporteDetallePage {
  readonly id = input<string>();
  protected readonly store = inject(ReportsStore);
  private readonly feedback = inject(FeedbackService);
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });

  protected readonly report = computed(() => this.store.byId(this.id()));
  /** Solo el autor edita, cambia el estado o borra; el resto ve la ficha de solo lectura. */
  protected readonly mine = computed(() => {
    const r = this.report();
    return r !== undefined && this.store.isMine(r);
  });
  protected readonly formatFolio = formatFolio;
  /** Evita abrir una segunda alerta u hoja con un doble toque. */
  protected readonly busy = signal(false);

  constructor() {
    if (this.store.reports().length === 0) {
      this.store.load();
    }
  }

  protected edit(): void {
    if (!this.mine()) {
      return;
    }
    void this.router.navigate(['/reporte', this.id(), 'editar']);
  }

  protected async changeStatus(r: Report): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const status = await this.feedback.chooseStatus(r.status);
      if (status === null || status === r.status) {
        return;
      }
      const { synced } = await this.store.setStatus(r.id, status);
      void this.feedback.ok(`Estado: ${STATUS_META[status].label}`);
      void synced;
    } finally {
      this.busy.set(false);
    }
  }

  protected showOnMap(id: string): void {
    this.store.selectedId.set(id);
    if (!this.store.withDistance().some((x) => x.id === id)) {
      this.store.clearFilters();
    }
    void this.router.navigateByUrl('/tabs/mapa');
  }

  protected async confirmRemove(r: Report): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const ok = await this.feedback.confirmDestructive({
        header: r.folio ? `¿Eliminar #${r.folio}?` : '¿Eliminar este reporte?',
        message: 'Esta acción no se puede deshacer.',
        confirmText: 'Eliminar',
      });
      if (!ok) {
        return;
      }
      // se navega antes de borrar para no mostrar un instante «No encontramos este reporte»
      await popOrElse(this.outlet, () => this.nav.navigateRoot('/tabs/reportes'));
      await this.store.remove(r.id);
      void this.feedback.ok('Reporte eliminado');
    } finally {
      this.busy.set(false);
    }
  }

  protected async retry(id: string): Promise<void> {
    try {
      const result = await this.store.retry(id);
      if (result === 'offline') {
        void this.feedback.pending('Sin conexión: se reintentará al volver la señal');
      } else if (result === 'ok') {
        void this.feedback.ok('Reporte enviado');
      }
    } catch (e) {
      void this.feedback.error(toApiError(e).message);
    }
  }
}
