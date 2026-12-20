export type ReportCategory = 'bache' | 'luminaria' | 'basural' | 'senaletica' | 'fuga';
export type ReportStatus = 'pendiente' | 'en_revision' | 'resuelto';
export type SyncState = 'sincronizado' | 'pendiente' | 'error';
export type ReportPriority = 'baja' | 'media' | 'alta';

export interface Report {
  id: string;
  folio: string;
  /** uid de Firebase del autor. Solo el autor puede editar, cambiar estado o borrar. */
  ownerId: string;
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
  /** URL lista para <img>: firmada (https) si viene del servidor, blob:/data: si aún es local. */
  photoUrl?: string;
  /** Ruta de la foto en el bucket del servidor (<uid>/<id>.jpg). */
  photoPath?: string;
  /** Clima al registrar (Open-Meteo): temperatura en °C y código WMO. */
  tempC?: number | null;
  weatherCode?: number | null;
  createdAt: string;
}
