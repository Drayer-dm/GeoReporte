import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IonBadge, IonButton, IonIcon, IonSpinner } from '@ionic/angular';

import { CATEGORY_META, PRIORITY_META, STATUS_META } from '../../core/models/report-meta';
import type { Report } from '../../core/models/report.model';
import { formatCoords, formatDistance, formatRelative } from '../../core/utils/format';
import { PlaceInfoComponent } from '../place-info/place-info.component';

/**
 * Ficha completa de un reporte: evidencia fotográfica, estado, ubicación y
 * descripción. La usan el panel inferior expandido del mapa y la página
 * /reporte/:id, para que ambas vistas sean idénticas.
 * Las acciones propias de cada contexto se proyectan con [detailActions].
 */
@Component({
  selector: 'gr-report-detail',
  templateUrl: 'report-detail.component.html',
  styleUrl: 'report-detail.component.scss',
  imports: [IonBadge, IonButton, IonIcon, IonSpinner, PlaceInfoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReportDetailComponent {
  readonly report = input.required<Report & { distanceM?: number }>();
  /** Pide reenviar un reporte cuyo envío falló. */
  readonly retry = output<void>();
  /** Hay un reintento en curso: deshabilita el botón y muestra el spinner. */
  readonly retrying = input(false);
  /** El reporte es de otra persona: se muestra una nota de solo lectura. */
  readonly foreign = input(false);

  protected readonly category = computed(() => CATEGORY_META[this.report().category]);
  protected readonly status = computed(() => STATUS_META[this.report().status]);
  protected readonly priority = computed(() => {
    const p = this.report().priority;
    return p ? PRIORITY_META[p].label : null;
  });
  protected readonly coords = computed(() => formatCoords(this.report().lat, this.report().lng));
  protected readonly created = computed(() => formatRelative(this.report().createdAt));
  protected readonly distance = computed(() => {
    const d = this.report().distanceM;
    return d === undefined ? null : formatDistance(d);
  });
}
