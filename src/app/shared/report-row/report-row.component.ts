import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { IonBadge, IonIcon, IonItem, IonThumbnail } from '@ionic/angular';

import { CATEGORY_META, STATUS_META } from '../../core/models/report-meta';
import type { ReportWithDistance } from '../../core/state/reports.store';
import { formatDistance } from '../../core/utils/format';

@Component({
  selector: 'gr-report-row',
  templateUrl: 'report-row.component.html',
  styleUrl: 'report-row.component.scss',
  imports: [IonItem, IonThumbnail, IonBadge, IonIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.selected]': 'selected()' },
})
export class ReportRowComponent {
  readonly report = input.required<ReportWithDistance>();
  readonly selected = input(false);
  readonly lines = input<'full' | 'none'>('full');
  readonly pick = output<void>();

  protected readonly category = computed(() => CATEGORY_META[this.report().category]);
  protected readonly status = computed(() => STATUS_META[this.report().status]);
  protected readonly distance = computed(() => formatDistance(this.report().distanceM));
  protected readonly ariaLabel = computed(
    () => `${this.report().title}, ${this.category().chipLabel}, a ${this.distance()}, ${this.status().label}`,
  );
}
