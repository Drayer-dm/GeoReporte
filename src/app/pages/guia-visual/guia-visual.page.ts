import { afterNextRender, Component, signal } from '@angular/core';
import {
  IonBadge,
  IonAlert,
  IonBackButton,
  IonButton,
  IonButtons,
  IonChip,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonList,
  IonSelect,
  IonSelectOption,
  IonSkeletonText,
  IonTextarea,
  IonThumbnail,
  IonTitle,
  IonToast,
  IonToolbar,
} from '@ionic/angular';
import type { AlertButton } from '@ionic/angular';

import { MOCK_REPORTS } from '../../core/data/mock-reports';
import { CATEGORY_META, CATEGORY_ORDER, STATUS_META, SYNC_META } from '../../core/models/report-meta';
import { formatDistance } from '../../core/utils/format';

interface ColorSwatch {
  token: string;
  hex: string;
}

const COLOR_TOKENS = [
  '--gr-canvas',
  '--gr-surface-2',
  '--gr-surface-3',
  '--gr-ink',
  '--gr-ink-2',
  '--gr-ink-3',
  '--gr-hairline',
  '--gr-accent',
  '--gr-accent-tint',
  '--gr-map-bg',
  '--gr-cat-bache',
  '--gr-cat-luminaria',
  '--gr-cat-basural',
  '--gr-cat-senaletica',
  '--gr-cat-fuga',
  '--gr-sync-ok',
  '--gr-sync-pending',
  '--gr-sync-error',
];

@Component({
  selector: 'app-guia-visual',
  templateUrl: 'guia-visual.page.html',
  styleUrl: 'guia-visual.page.scss',
  imports: [
    IonBadge,
    IonAlert,
    IonBackButton,
    IonButton,
    IonButtons,
    IonChip,
    IonContent,
    IonHeader,
    IonIcon,
    IonInput,
    IonItem,
    IonList,
    IonSelect,
    IonSelectOption,
    IonSkeletonText,
    IonTextarea,
    IonThumbnail,
    IonTitle,
    IonToast,
    IonToolbar,
  ],
})
export class GuiaVisualPage {
  protected readonly swatches = signal<ColorSwatch[]>(COLOR_TOKENS.map((token) => ({ token, hex: '' })));
  protected readonly categories = CATEGORY_ORDER;
  protected readonly categoryMeta = CATEGORY_META;
  protected readonly statusMeta = STATUS_META;
  protected readonly syncMeta = SYNC_META;
  protected readonly statuses = Object.keys(STATUS_META) as (keyof typeof STATUS_META)[];
  protected readonly syncs = Object.keys(SYNC_META) as (keyof typeof SYNC_META)[];
  protected readonly samples = MOCK_REPORTS.slice(0, 2);
  protected readonly formatDistance = formatDistance;
  protected readonly typeScale = [
    { cls: 'gr-title-xl', label: 'Título XL' },
    { cls: 'gr-title', label: 'Título' },
    { cls: 'gr-headline', label: 'Encabezado' },
    { cls: 'gr-body', label: 'Cuerpo de texto' },
    { cls: 'gr-meta', label: 'Metadato' },
    { cls: 'gr-overline', label: 'Sobretítulo' },
  ];

  protected readonly toastOpen = signal(false);
  protected readonly alertOpen = signal(false);
  protected readonly alertButtons: AlertButton[] = [
    { text: 'Cancelar', role: 'cancel' },
    { text: 'Eliminar', role: 'destructive' },
  ];

  constructor() {
    afterNextRender(() => {
      const style = getComputedStyle(document.documentElement);
      this.swatches.set(COLOR_TOKENS.map((token) => ({ token, hex: style.getPropertyValue(token).trim() })));
    });
  }
}
