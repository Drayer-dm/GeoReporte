import { inject, Injectable } from '@angular/core';
import { ActionSheetController, AlertController, ToastController } from '@ionic/angular';

import { STATUS_META } from '../models/report-meta';
import type { ReportStatus } from '../models/report.model';

const TOAST_MS = 2600;

export interface ToastOptions {
  position?: 'top' | 'bottom' | 'middle';
  /** id del elemento al que se ancla el toast (p. ej. el borde superior del mapa) */
  positionAnchor?: string;
}

export interface ConfirmOptions {
  header: string;
  message: string;
  confirmText: string;
}

/** id que lleva el ion-tab-bar en tabs.page.html. */
export const TAB_BAR_ID = 'gr-tabbar';

/** Fachada sobre toasts, alertas y hojas de acción para que las páginas no repitan configuración. */

@Injectable({ providedIn: 'root' })
export class FeedbackService {
  private readonly toastCtrl = inject(ToastController);
  private readonly alertCtrl = inject(AlertController);
  private readonly sheetCtrl = inject(ActionSheetController);

  ok(message: string, opts?: ToastOptions): Promise<void> {
    return this.toast(message, 'checkmark-circle-outline', 'gr-toast--ok', opts);
  }

  pending(message: string, opts?: ToastOptions): Promise<void> {
    return this.toast(message, 'cloud-offline-outline', 'gr-toast--pending', opts);
  }

  /** Aviso ámbar con icono propio (p. ej. «Sin ubicación»), para cuando el de la nube no encaja. */
  info(message: string, icon: string, opts?: ToastOptions): Promise<void> {
    return this.toast(message, icon, 'gr-toast--pending', opts);
  }

  error(message: string, opts?: ToastOptions): Promise<void> {
    return this.toast(message, 'alert-circle-outline', 'gr-toast--error', opts);
  }

  async confirmDestructive({ header, message, confirmText }: ConfirmOptions): Promise<boolean> {
    const alert = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: confirmText, role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'destructive';
  }

  async chooseStatus(current: ReportStatus): Promise<ReportStatus | null> {
    const statuses = Object.keys(STATUS_META) as ReportStatus[];
    const sheet = await this.sheetCtrl.create({
      header: 'Cambiar estado',
      buttons: [
        ...statuses.map((s) => ({
          text: STATUS_META[s].label,
          icon: STATUS_META[s].icon,
          data: s,
          cssClass: s === current ? 'gr-action--current' : '',
          htmlAttributes: { role: 'radio', 'aria-checked': String(s === current) },
        })),
        { text: 'Cancelar', role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data, role } = await sheet.onDidDismiss<ReportStatus>();
    return role === 'cancel' || role === 'backdrop' || !data ? null : data;
  }

  private async toast(message: string, icon: string, cssClass: string, opts?: ToastOptions): Promise<void> {
    const toast = await this.toastCtrl.create({
      message,
      icon,
      cssClass,
      duration: TOAST_MS,
      // Por defecto abajo, sobre la barra de pestañas si está visible (convención
      // de Android y cerca del pulgar). El mapa pide 'top' porque abajo tiene el
      // panel y el FAB.
      position: opts?.position ?? 'bottom',
      positionAnchor: opts?.positionAnchor ?? this.visibleTabBarId(),
    });
    await toast.present();
  }

  /** id de la barra de pestañas solo si se ve (fuera de las pestañas queda oculta). */
  private visibleTabBarId(): string | undefined {
    const bar = document.getElementById(TAB_BAR_ID);
    return bar && bar.offsetParent !== null ? TAB_BAR_ID : undefined;
  }
}
