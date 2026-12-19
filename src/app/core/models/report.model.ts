export type ReportCategory = 'bache' | 'luminaria' | 'basural' | 'senaletica' | 'fuga';
export type ReportStatus = 'pendiente' | 'en_revision' | 'resuelto';
export type SyncState = 'sincronizado' | 'pendiente' | 'error';
export type ReportPriority = 'baja' | 'media' | 'alta';

export interface Report {
  id: string;
  folio: string;
  category: ReportCategory;
  title: string;
  description: string;
  status: ReportStatus;
  sync: SyncState;
  lat: number;
  lng: number;
  /** Precisión del GPS en metros; null si la ubicación es aproximada (sin GPS). */
  accuracyM: number | null;
  address: string;
  priority?: ReportPriority;
  photoUrl?: string;
  createdAt: string;
}
