import type { ReportCategory, ReportPriority, ReportStatus } from '../models/report.model';

/** Fila de public.reports tal cual la devuelve PostgREST (snake_case). */
export interface ReportRowDto {
  id: string;
  folio: string;
  owner_id: string;
  category: ReportCategory;
  title: string;
  description: string;
  status: ReportStatus;
  priority: ReportPriority | null;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  address: string;
  photo_path: string | null;
  temp_c: number | null;
  weather_code: number | null;
  created_at: string;
  updated_at?: string;
}

/** Columnas que el cliente puede insertar (folio y owner_id los pone el servidor). */
export interface ReportInsertDto {
  id: string;
  category: ReportCategory;
  title: string;
  description: string;
  priority: ReportPriority | null;
  lat: number;
  lng: number;
  accuracy_m: number | null;
  address: string;
  photo_path: string | null;
  temp_c: number | null;
  weather_code: number | null;
  created_at: string;
}

/** Columnas que el cliente puede actualizar; solo viajan las que cambian. */
export interface ReportUpdateDto {
  category?: ReportCategory;
  title?: string;
  description?: string;
  status?: ReportStatus;
  priority?: ReportPriority | null;
  address?: string;
  photo_path?: string | null;
  temp_c?: number | null;
  weather_code?: number | null;
}

/** Un elemento de la respuesta de POST /storage/v1/object/sign/report-photos. */
export interface SignedUrlDto {
  path: string;
  /** Relativa al API de storage: "/object/sign/report-photos/...?token=...". */
  signedURL: string | null;
  error: string | null;
}
