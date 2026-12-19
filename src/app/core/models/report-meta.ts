import type { ReportCategory, ReportPriority, ReportStatus, SyncState } from './report.model';

export interface CategoryMeta {
  label: string;
  chipLabel: string;
  icon: string;
  cssClass: string;
  ionColor: string;
}

export const CATEGORY_META: Record<ReportCategory, CategoryMeta> = {
  bache: {
    label: 'Bache en calzada',
    chipLabel: 'Baches',
    icon: 'warning-outline',
    cssClass: 'gr-cat--bache',
    ionColor: 'bache',
  },
  luminaria: {
    label: 'Luminaria apagada',
    chipLabel: 'Luminarias',
    icon: 'bulb-outline',
    cssClass: 'gr-cat--luminaria',
    ionColor: 'luminaria',
  },
  basural: {
    label: 'Microbasural',
    chipLabel: 'Basurales',
    icon: 'trash-outline',
    cssClass: 'gr-cat--basural',
    ionColor: 'basural',
  },
  senaletica: {
    label: 'Señalética dañada',
    chipLabel: 'Señalética',
    icon: 'trail-sign-outline',
    cssClass: 'gr-cat--senaletica',
    ionColor: 'senaletica',
  },
  fuga: {
    label: 'Fuga de agua',
    chipLabel: 'Fugas',
    icon: 'water-outline',
    cssClass: 'gr-cat--fuga',
    ionColor: 'fuga',
  },
};

export const CATEGORY_ORDER: ReportCategory[] = ['bache', 'luminaria', 'basural', 'senaletica', 'fuga'];

export const STATUS_META: Record<ReportStatus, { label: string; icon: string; cssClass: string }> = {
  pendiente: { label: 'Pendiente', icon: 'time-outline', cssClass: 'gr-badge--pendiente' },
  en_revision: { label: 'En revisión', icon: 'construct-outline', cssClass: 'gr-badge--en-revision' },
  resuelto: { label: 'Resuelto', icon: 'checkmark-circle-outline', cssClass: 'gr-badge--resuelto' },
};

export const SYNC_META: Record<SyncState, { label: string; cssClass: string }> = {
  sincronizado: { label: 'Sincronizado', cssClass: 'gr-dot--ok' },
  pendiente: { label: 'En cola', cssClass: 'gr-dot--pending' },
  error: { label: 'Error de envío', cssClass: 'gr-dot--error' },
};

export const PRIORITY_ORDER: ReportPriority[] = ['baja', 'media', 'alta'];

export const PRIORITY_META: Record<ReportPriority, { label: string }> = {
  baja: { label: 'Baja' },
  media: { label: 'Media' },
  alta: { label: 'Alta' },
};
