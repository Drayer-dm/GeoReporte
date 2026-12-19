import { Component, inject, input } from '@angular/core';
import { IonChip, IonIcon } from '@ionic/angular';

import { CATEGORY_META, CATEGORY_ORDER } from '../../core/models/report-meta';
import { ReportsStore } from '../../core/state/reports.store';

@Component({
  selector: 'gr-category-chips',
  templateUrl: 'category-chips.component.html',
  styleUrl: 'category-chips.component.scss',
  imports: [IonChip, IonIcon],
  host: { '[class.floating]': 'floating()' },
})
export class CategoryChipsComponent {
  protected readonly store = inject(ReportsStore);
  protected readonly categories = CATEGORY_ORDER;
  protected readonly meta = CATEGORY_META;

  readonly floating = input(false);
}
