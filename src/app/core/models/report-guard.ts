import { DESCRIPTION_MAX, FOLIO_PATTERN, TITLE_MAX } from './report-limits';
import { CATEGORY_META, PRIORITY_META, STATUS_META, SYNC_META } from './report-meta';
import type { Report } from './report.model';

const MAX_SHORT = 300;

function str(v: unknown, max: number, allowEmpty = false): v is string {
  return typeof v === 'string' && v.length <= max && (allowEmpty || v.length > 0);
}

function inList(list: object, v: unknown): boolean {
  return typeof v === 'string' && Object.hasOwn(list, v);
}

function num(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
}

function parseReport(raw: unknown): Report | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const r = raw as Record<string, unknown>;
  if (
    !str(r['id'], MAX_SHORT) ||
    !str(r['folio'], MAX_SHORT) ||
    !FOLIO_PATTERN.test(r['folio']) ||
    !str(r['title'], TITLE_MAX) ||
    !str(r['address'], MAX_SHORT) ||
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
  const photo = r['photoUrl'];
  if (typeof photo === 'string' && photo.startsWith('https://')) {
    report.photoUrl = photo;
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
