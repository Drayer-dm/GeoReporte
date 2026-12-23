import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  type InfiniteScrollCustomEvent,
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonItem,
  IonItemOption,
  IonItemOptions,
  IonItemSliding,
  IonLabel,
  IonList,
  IonRefresher,
  IonRefresherContent,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonSkeletonText,
  IonThumbnail,
  IonTitle,
  IonToolbar,
  type RefresherCustomEvent,
} from '@ionic/angular';

import { toApiError } from '../../core/http/api-error';
import type { ReportStatus } from '../../core/models/report.model';
import { FeedbackService } from '../../core/services/feedback.service';
import { ALL_STATUSES, ReportsStore, type ReportWithDistance } from '../../core/state/reports.store';
import { CategoryChipsComponent } from '../../shared/category-chips/category-chips.component';
import { ReportRowComponent } from '../../shared/report-row/report-row.component';

type SegmentValue = 'todos' | ReportStatus;

@Component({
  selector: 'app-reportes',
  templateUrl: 'reportes.page.html',
  styleUrl: 'reportes.page.scss',
  imports: [
    CategoryChipsComponent,
    ReportRowComponent,
    IonButton,
    IonContent,
    IonHeader,
    IonIcon,
    IonInfiniteScroll,
    IonInfiniteScrollContent,
    IonItem,
    IonItemOption,
    IonItemOptions,
    IonItemSliding,
    IonLabel,
    IonList,
    IonRefresher,
    IonRefresherContent,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    IonSkeletonText,
    IonThumbnail,
    IonTitle,
    IonToolbar,
  ],
})
export class ReportesPage {
  protected readonly store = inject(ReportsStore);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);
  protected readonly placeholders = [1, 2, 3, 4, 5];

  /** Evita abrir una segunda alerta con un doble toque. */
  private readonly busy = signal(false);

  /** «Todos» solo con los 3 estados; uno solo marca ese; cualquier otra combinación no marca ningún botón. */
  protected readonly segment = computed<SegmentValue | undefined>(() => {
    const s = this.store.statusFilter();
    if (ALL_STATUSES.every((x) => s.includes(x))) {
      return 'todos';
    }
    return s.length === 1 ? s[0] : undefined;
  });

  protected open(id: string): void {
    void this.router.navigate(['/reporte', id]);
  }

  /** El formulario vive en el mapa: se cambia de pestaña y MapaPage lo abre al entrar. */
  protected createFirst(): void {
    this.store.newReportRequested.set(true);
    void this.router.navigateByUrl('/tabs/mapa');
  }

  protected onSearch(event: Event): void {
    this.store.query.set((event as CustomEvent<{ value?: string | null }>).detail.value ?? '');
  }

  protected onSegment(event: Event): void {
    const value = (event as CustomEvent<{ value?: string | number | null }>).detail.value;
    // value nulo: el segment se quedó sin botón marcado (combinación intermedia), no es un toque del usuario
    if (value == null || value === this.segment()) {
      return;
    }
    this.store.statusFilter.set(value === 'todos' ? [...ALL_STATUSES] : [value as ReportStatus]);
  }

  protected async onRefresh(event: RefresherCustomEvent): Promise<void> {
    try {
      const total = await this.store.refresh();
      void this.feedback.ok(`Lista actualizada · ${total} ${total === 1 ? 'incidencia' : 'incidencias'}`);
    } catch (e) {
      void this.feedback.error(toApiError(e).message);
    } finally {
      await event.target.complete();
    }
  }

  protected async onInfinite(event: InfiniteScrollCustomEvent): Promise<void> {
    try {
      await this.store.loadMore();
    } catch {
      void this.feedback.error('No se pudo cargar más');
    } finally {
      await event.target.complete();
    }
  }

  protected edit(id: string, sliding: IonItemSliding): void {
    void sliding.close();
    const r = this.store.byId(id);
    if (!r || !this.store.isMine(r)) {
      return;
    }
    void this.router.navigate(['/reporte', id, 'editar']);
  }

  protected async confirmRemove(r: ReportWithDistance, sliding: IonItemSliding): Promise<void> {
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
      await sliding.close();
      if (ok) {
        await this.store.remove(r.id);
        void this.feedback.ok('Reporte eliminado');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
