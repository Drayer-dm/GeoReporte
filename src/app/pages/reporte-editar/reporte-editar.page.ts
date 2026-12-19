import { Component, computed, inject, input, signal, viewChild } from '@angular/core';
import {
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

import { FeedbackService } from '../../core/services/feedback.service';
import { ReportsStore } from '../../core/state/reports.store';
import { popOrElse } from '../../core/utils/navigation';
import { QuickReportComponent } from '../../shared/quick-report/quick-report.component';

import type { HasUnsavedChanges } from './unsaved-changes.guard';

@Component({
  selector: 'app-reporte-editar',
  templateUrl: 'reporte-editar.page.html',
  styleUrl: 'reporte-editar.page.scss',
  imports: [QuickReportComponent, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar],
})
export class ReporteEditarPage implements HasUnsavedChanges {
  readonly id = input<string>();
  private readonly store = inject(ReportsStore);
  private readonly feedback = inject(FeedbackService);
  private readonly nav = inject(NavController);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });
  private readonly form = viewChild(QuickReportComponent);

  protected readonly report = computed(() => this.store.byId(this.id()));
  /** Evita abrir dos confirmaciones o dos navegaciones por un doble toque. */
  protected readonly busy = signal(false);
  private confirming = false;

  constructor() {
    if (this.store.reports().length === 0) {
      this.store.load();
    }
  }

  /** Lo consulta el guard canDeactivate en toda salida de la página. */
  async canLeave(): Promise<boolean> {
    const form = this.form();
    if (form?.isSaving()) {
      void this.feedback.pending('Guardando cambios…');
      return false;
    }
    if (!form?.isDirty()) {
      return true;
    }
    if (this.confirming) {
      return false;
    }
    this.confirming = true;
    try {
      return await this.feedback.confirmDestructive({
        header: '¿Salir sin guardar?',
        message: 'Se perderán los cambios.',
        confirmText: 'Salir',
      });
    } finally {
      this.confirming = false;
    }
  }

  /** Solo navega: la confirmación la hace el guard. */
  protected async back(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.leave();
    } finally {
      this.busy.set(false);
    }
  }

  protected async onSaved(): Promise<void> {
    await this.leave();
  }

  private leave(): Promise<void> {
    return popOrElse(this.outlet, () => this.nav.navigateRoot('/reporte/' + (this.id() ?? '')));
  }
}
