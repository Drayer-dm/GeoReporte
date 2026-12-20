import type { NewReportInput, ReportChanges } from '../data/report-data-source';
import { DESCRIPTION_MAX, FOLIO_PATTERN, TITLE_MAX } from '../models/report-limits';
import { CATEGORY_META, PRIORITY_META, STATUS_META } from '../models/report-meta';
import type { Report } from '../models/report.model';

import type { ReportInsertDto, ReportUpdateDto } from './report.dto';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PHOTO_PATH_PATTERN = /^[A-Za-z0-9_-]{1,128}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const ADDRESS_MAX = 300;

function inList(list: object, v: unknown): boolean {
  return typeof v === 'string' && Object.hasOwn(list, v);
}

function num(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function strMax(v: unknown, max: number, allowEmpty = false): v is string {
  return typeof v === 'string' && v.length <= max && (allowEmpty || v.length > 0);
}

/**
 * Convierte una fila no confiable del servidor en Report. Devuelve null si algo no cuadra.
 * photoUrl es la URL firmada ya resuelta (la firma se pide aparte, por lotes).
 */
export function rowToReport(raw: unknown, photoUrl?: string): Report | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  const photoPath = r['photo_path'];
  if (
    typeof r['id'] !== 'string' ||
    !UUID_PATTERN.test(r['id']) ||
    typeof r['folio'] !== 'string' ||
    !FOLIO_PATTERN.test(r['folio']) ||
    !strMax(r['owner_id'], 128) ||
    !inList(CATEGORY_META, r['category']) ||
    !strMax(r['title'], TITLE_MAX) ||
    !strMax(r['description'], DESCRIPTION_MAX, true) ||
    !inList(STATUS_META, r['status']) ||
    !(r['priority'] === null || inList(PRIORITY_META, r['priority'])) ||
    !num(r['lat'], -90, 90) ||
    !num(r['lng'], -180, 180) ||
    !(r['accuracy_m'] === null || num(r['accuracy_m'], 0, Number.POSITIVE_INFINITY)) ||
    !strMax(r['address'], ADDRESS_MAX, true) ||
    !(photoPath === null || (typeof photoPath === 'string' && PHOTO_PATH_PATTERN.test(photoPath))) ||
    !(r['temp_c'] === null || num(r['temp_c'], -100, 100)) ||
    !(r['weather_code'] === null || (num(r['weather_code'], 0, 99) && Number.isInteger(r['weather_code']))) ||
    typeof r['created_at'] !== 'string' ||
    Number.isNaN(Date.parse(r['created_at']))
  ) {
    return null;
  }
  const report: Report = {
    id: r['id'],
    folio: r['folio'],
    ownerId: r['owner_id'],
    category: r['category'] as Report['category'],
    title: r['title'],
    description: r['description'],
    status: r['status'] as Report['status'],
    sync: 'sincronizado',
    lat: r['lat'],
    lng: r['lng'],
    accuracyM: r['accuracy_m'] as number | null,
    address: r['address'],
    tempC: r['temp_c'] as number | null,
    weatherCode: r['weather_code'] as number | null,
    createdAt: r['created_at'],
  };
  if (r['priority'] !== null) {
    report.priority = r['priority'] as Report['priority'];
  }
  if (typeof photoPath === 'string') {
    report.photoPath = photoPath;
    if (photoUrl && photoUrl.startsWith('https://')) {
      report.photoUrl = photoUrl;
    }
  }
  return report;
}

/** Mapea una lista de filas descartando las inválidas (sin datos personales en el log). */
export function rowsToReports(
  rows: unknown,
  urlByPath: ReadonlyMap<string, string> = new Map(),
): { reports: Report[]; discarded: number } {
  if (!Array.isArray(rows)) {
    console.warn('[API] Respuesta de reportes con formato inesperado');
    return { reports: [], discarded: 0 };
  }
  const reports: Report[] = [];
  let discarded = 0;
  for (const row of rows as unknown[]) {
    const path = typeof row === 'object' && row !== null ? (row as { photo_path?: unknown }).photo_path : undefined;
    const report = rowToReport(row, typeof path === 'string' ? urlByPath.get(path) : undefined);
    if (report) {
      reports.push(report);
    } else {
      discarded++;
    }
  }
  if (discarded > 0) {
    console.warn(`[API] ${discarded} reporte(s) descartado(s) por formato inválido`);
  }
  return { reports, discarded };
}

/** DTO de inserción: solo columnas permitidas. photoPath ya subido (o null). */
export function toInsertDto(input: NewReportInput, photoPath: string | null): ReportInsertDto {
  return {
    id: input.id,
    category: input.category,
    title: input.title,
    description: input.description,
    priority: input.priority ?? null,
    lat: input.lat,
    lng: input.lng,
    accuracy_m: input.accuracyM,
    address: input.address,
    photo_path: photoPath,
    temp_c: input.tempC ?? null,
    weather_code: input.weatherCode ?? null,
    created_at: input.createdAt,
  };
}

/** DTO de actualización: solo viajan los campos presentes. photoPath: undefined = sin cambio. */
export function toUpdateDto(changes: ReportChanges, photoPath?: string | null): ReportUpdateDto {
  const dto: ReportUpdateDto = {};
  if (changes.category !== undefined) dto.category = changes.category;
  if (changes.title !== undefined) dto.title = changes.title;
  if (changes.description !== undefined) dto.description = changes.description;
  if (changes.status !== undefined) dto.status = changes.status;
  if (changes.priority !== undefined) dto.priority = changes.priority;
  if (changes.address !== undefined) dto.address = changes.address;
  if (photoPath !== undefined) dto.photo_path = photoPath;
  return dto;
}
