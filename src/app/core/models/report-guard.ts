import { DESCRIPTION_MAX, FOLIO_PATTERN, TITLE_MAX } from './report-limits';
import { CATEGORY_META, PRIORITY_META, STATUS_META, SYNC_META } from './report-meta';
import type { Report } from './report.model';

const MAX_SHORT = 300;
const PHOTO_PATH = /^[A-Za-z0-9_-]{1,128}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const DATA_IMAGE = /^data:image\/(jpeg|png|webp);base64,/;

function str(v: unknown, max: number, allowEmpty = false): v is string {
  return typeof v === 'string' && v.length <= max && (allowEmpty || v.length > 0);
}

function inList(list: object, v: unknown): boolean {
  return typeof v === 'string' && Object.hasOwn(list, v);
}

function num(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

/** El folio lo asigna el servidor: vacío solo vale en un reporte que aún no está sincronizado. */
function validFolio(folio: string, sync: unknown): boolean {
  return folio === '' ? sync === 'pendiente' || sync === 'error' : FOLIO_PATTERN.test(folio);
}

function parseReport(raw: unknown): Report | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    !str(r['id'], MAX_SHORT) ||
    !str(r['folio'], MAX_SHORT, true) ||
    !str(r['ownerId'], 128) ||
    !validFolio(r['folio'], r['sync']) ||
    !str(r['title'], TITLE_MAX) ||
    !str(r['address'], MAX_SHORT, true) ||
    !str(r['description'], DESCRIPTION_MAX, true) ||
    !inList(CATEGORY_META, r['category']) ||
    !inList(STATUS_META, r['status']) ||
    !inList(SYNC_META, r['sync']) ||
    !num(r['lat'], -90, 90) ||
    !num(r['lng'], -180, 180) ||
    !(r['accuracyM'] === null || num(r['accuracyM'], 0, Number.POSITIVE_INFINITY)) ||
    typeof r['createdAt'] !== 'string' ||
    Number.isNaN(Date.parse(r['createdAt']))
  ) {
    return null;
  }
  const report: Report = {
    id: r['id'],
    folio: r['folio'],
    ownerId: r['ownerId'],
    category: r['category'] as Report['category'],
    title: r['title'],
    description: r['description'],
    status: r['status'] as Report['status'],
    sync: r['sync'] as Report['sync'],
    lat: r['lat'],
    lng: r['lng'],
    accuracyM: r['accuracyM'] as number | null,
    address: r['address'],
    createdAt: r['createdAt'],
  };
  // Solo https (URL firmada del servidor) o data:image (foto local guardada en caché/cola).
  const photo = r['photoUrl'];
  if (typeof photo === 'string' && (photo.startsWith('https://') || DATA_IMAGE.test(photo))) {
    report.photoUrl = photo;
  }
  const photoPath = r['photoPath'];
  if (typeof photoPath === 'string' && PHOTO_PATH.test(photoPath)) {
    report.photoPath = photoPath;
  }
  if (r['tempC'] === null || num(r['tempC'], -90, 70)) {
    report.tempC = r['tempC'] as number | null;
  }
  if (r['weatherCode'] === null || (num(r['weatherCode'], 0, 99) && Number.isInteger(r['weatherCode']))) {
    report.weatherCode = r['weatherCode'] as number | null;
  }
  if (inList(PRIORITY_META, r['priority'])) {
    report.priority = r['priority'] as Report['priority'];
  }
  return report;
}

/** Filtra una respuesta externa no confiable: solo devuelve registros bien formados. */
export function parseReports(input: unknown): { valid: Report[]; discarded: number } {
  if (!Array.isArray(input)) {
    return { valid: [], discarded: 0 };
  }
  const valid: Report[] = [];
  for (const item of input) {
    const r = parseReport(item);
    if (r) {
      valid.push(r);
    }
  }
  return { valid, discarded: input.length - valid.length };
}
