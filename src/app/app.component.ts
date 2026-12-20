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
  MenuController,
} from '@ionic/angular';

import { AUTH_SESSION } from './core/auth/auth-session';
import { FirebaseAuthService } from './core/auth/firebase-auth.service';
import { CATEGORY_META, CATEGORY_ORDER } from './core/models/report-meta';
import type { ReportCategory } from './core/models/report.model';
import { FeedbackService } from './core/services/feedback.service';
import { PeripheralsService } from './core/services/peripherals.service';
import { ConnectivityStore } from './core/state/connectivity.store';
import { ReportsStore } from './core/state/reports.store';
import { formatLastSync, formatSentCount } from './core/utils/format';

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
  protected readonly session = inject(AUTH_SESSION);
  private readonly firebaseAuth = inject(FirebaseAuthService);
  private readonly menuCtrl = inject(MenuController);
  private readonly peripherals = inject(PeripheralsService);

  protected readonly categories = CATEGORY_ORDER;
  protected readonly meta = CATEGORY_META;

  constructor() {
    this.reports.load();
    void this.peripherals.configureStatusBar();
    void this.peripherals.startNetworkMonitoring();
  }

  protected lastSyncText(): string {
    return formatLastSync(this.connectivity.lastSync());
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

  protected async logout(): Promise<void> {
    const pending = this.connectivity.queueCount();
    const ok = await this.feedback.confirmDestructive({
      header: 'Cerrar sesión',
      message:
        pending > 0
          ? `Tienes ${pending} ${pending === 1 ? 'reporte sin enviar' : 'reportes sin enviar'}: se enviarán cuando vuelvas a entrar.`
          : '¿Seguro que quieres cerrar sesión?',
      confirmText: 'Cerrar sesión',
    });
    if (!ok) {
      return;
    }
    const uid = this.reports.uid();
    try {
      // signOut no forma parte del contrato AuthSession: se pide al servicio concreto
      await this.firebaseAuth.signOut();
    } catch {
      // la sesión sigue abierta: no se toca nada de lo guardado
      void this.feedback.error('No se pudo cerrar la sesión');
      return;
    }
    // Privacidad: con la sesión ya cerrada se borra la caché de ese usuario (la cola solo si está vacía).
    if (uid !== null) {
      await this.reports.forgetLocalData(uid);
    }
    await this.menuCtrl.close();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  protected filterBy(category: ReportCategory): void {
    this.reports.categoryFilter.set(category);
    void this.router.navigateByUrl('/tabs/mapa');
  }
}
