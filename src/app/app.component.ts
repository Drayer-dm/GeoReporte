import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController,
  IonApp,
  IonButton,
  IonContent,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonMenu,
  IonMenuToggle,
  IonRouterOutlet,
  IonSpinner,
  IonToggle,
} from '@ionic/angular';

import { CATEGORY_META, CATEGORY_ORDER } from './core/models/report-meta';
import type { ReportCategory } from './core/models/report.model';
import { FeedbackService } from './core/services/feedback.service';
import { PeripheralsService } from './core/services/peripherals.service';
import { ConnectivityStore } from './core/state/connectivity.store';
import { ReportsStore } from './core/state/reports.store';
import { formatSentCount, formatTime } from './core/utils/format';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrl: 'app.component.scss',
  imports: [
    RouterLink,
    IonApp,
    IonButton,
    IonContent,
    IonIcon,
    IonItem,
    IonLabel,
    IonList,
    IonListHeader,
    IonMenu,
    IonMenuToggle,
    IonRouterOutlet,
    IonSpinner,
    IonToggle,
  ],
})
export class AppComponent {
  protected readonly reports = inject(ReportsStore);
  protected readonly connectivity = inject(ConnectivityStore);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);
  private readonly alertCtrl = inject(AlertController);
  private readonly peripherals = inject(PeripheralsService);

  protected readonly categories = CATEGORY_ORDER;
  protected readonly meta = CATEGORY_META;

  constructor() {
    this.reports.load();
    void this.peripherals.configureStatusBar();
    void this.peripherals.startNetworkMonitoring();
  }

  protected lastSyncText(): string {
    return formatTime(this.connectivity.lastSync());
  }

  protected async syncNow(): Promise<void> {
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

  protected async showAbout(): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'GeoReporte',
      subHeader: 'Versión 0.1',
      message: 'Reporta incidencias urbanas y sigue su estado.',
      buttons: ['Cerrar'],
    });
    await alert.present();
  }

  protected filterBy(category: ReportCategory): void {
    this.reports.categoryFilter.set(category);
    void this.router.navigateByUrl('/tabs/mapa');
  }
}
