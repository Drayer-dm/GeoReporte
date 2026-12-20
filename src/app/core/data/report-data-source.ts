import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { Report, ReportCategory, ReportPriority, ReportStatus } from '../models/report.model';

/** Datos para crear un reporte. El id lo genera el cliente (uuid v4) para que reintentar sea idempotente. */
export interface NewReportInput {
  id: string;
  category: ReportCategory;
  title: string;
  description: string;
  priority?: ReportPriority;
  lat: number;
  lng: number;
  accuracyM: number | null;
  address: string;
  tempC?: number | null;
  weatherCode?: number | null;
  /** Hora de captura (ISO). Un reporte hecho sin conexión conserva su hora real. */
  createdAt: string;
  /** Foto ya comprimida por PeripheralsService. */
  photo?: Blob;
}

/** Cambios de un reporte existente. photo: Blob = reemplazar, null = quitar, ausente = sin cambio. */
export interface ReportChanges {
  category?: ReportCategory;
  title?: string;
  description?: string;
  priority?: ReportPriority;
  status?: ReportStatus;
  address?: string;
  photo?: Blob | null;
}

/**
 * Contrato del backend de reportes (patrón Repositorio + Inyección de Dependencias).
 * Implementaciones: SupabaseReportDataSource (API REST real) y MockReportDataSource (pruebas).
 * Los errores llegan como ApiError (ver core/http/api-error.ts).
 */
export interface ReportDataSource {
  /** Reportes más recientes (máximo 200), ya validados y con URL de foto lista para mostrar. */
  list(): Observable<Report[]>;
  create(input: NewReportInput): Observable<Report>;
  update(id: string, changes: ReportChanges): Observable<Report>;
  remove(id: string): Observable<void>;
}

export const REPORT_DATA_SOURCE = new InjectionToken<ReportDataSource>('REPORT_DATA_SOURCE');
