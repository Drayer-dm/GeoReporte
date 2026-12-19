import { Component, type ElementRef, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonProgressBar,
  IonRefresher,
  IonRefresherContent,
  IonSpinner,
  IonTitle,
  IonToolbar,
  type RefresherCustomEvent,
} from '@ionic/angular';

import { CATEGORY_META, SYNC_META } from '../../core/models/report-meta';
import { FeedbackService } from '../../core/services/feedback.service';
import { ConnectivityStore } from '../../core/state/connectivity.store';
import { ReportsStore } from '../../core/state/reports.store';
import { formatRelative, formatSentCount, formatTime } from '../../core/utils/format';

@Component({
  selector: 'app-cola',
  templateUrl: 'cola.page.html',
  styleUrl: 'cola.page.scss',
  imports: [
    RouterLink,
    IonButton,
    IonContent,
    IonHeader,
    IonIcon,
    IonProgressBar,
    IonRefresher,
    IonRefresherContent,
    IonSpinner,
    IonTitle,
    IonToolbar,
  ],
})
export class ColaPage {
  protected readonly connectivity = inject(ConnectivityStore);
  private readonly store = inject(ReportsStore);
  private readonly feedback = inject(FeedbackService);
  protected readonly categoryMeta = CATEGORY_META;
  protected readonly syncMeta = SYNC_META;
  protected readonly formatRelative = formatRelative;

  private readonly summary = viewChild<ElementRef<HTMLElement>>('summary');

  protected isRetrying(id: string): boolean {
    return this.store.isRetrying(id);
  }

  protected lastSyncText(): string {
    return formatTime(this.connectivity.lastSync());
  }

  protected async sync(): Promise<void> {
    if (!this.connectivity.canSync()) {
      return;
    }
    try {
      const n = await this.connectivity.syncNow();
      if (n > 0) {
        void this.feedback.ok(formatSentCount(n));
      }
    } catch {
      void this.feedback.error('No se pudo sincronizar');
    }
  }

  protected async onRefresh(event: RefresherCustomEvent): Promise<void> {
    try {
      if (this.connectivity.online()) {
        await this.sync();
      } else {
        void this.feedback.pending('Sin conexión: la cola sigue guardada');
      }
    } finally {
      await event.target.complete();
    }
  }

  protected async retry(event: Event, id: string): Promise<void> {
    event.stopPropagation();
    try {
      const result = await this.store.retry(id);
      if (result === 'offline') {
        void this.feedback.pending('Sin conexión: se reintentará al volver la señal');
      } else if (result === 'ok') {
        void this.feedback.ok('Reporte enviado');
        // el botón desaparece de la cola: el foco pasa al resumen para no perderlo
        this.summary()?.nativeElement.focus();
      }
    } catch {
      void this.feedback.error('No se pudo reenviar el reporte');
    }
  }
}
