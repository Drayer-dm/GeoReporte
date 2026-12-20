import type { NewReportInput, ReportChanges } from '../data/report-data-source';
import { parseReports } from '../models/report-guard';
import { DESCRIPTION_MAX, TITLE_MAX } from '../models/report-limits';
import { CATEGORY_META, PRIORITY_META, STATUS_META } from '../models/report-meta';
import type { Report } from '../models/report.model';
import { newUuid } from '../utils/uuid';

/**
 * Cola persistente de operaciones hechas sin confirmar por el servidor (offline-first).
 * Son funciones puras e inmutables: el store decide cuándo guardarlas y enviarlas.
 *
 * Formato (clave `gr.outbox.v1.<uid>`): arreglo JSON de operaciones en orden de llegada.
 * Las fotos locales viajan como data URL (un Blob no se puede serializar).
 */
export type OutboxChanges = Omit<ReportChanges, 'photo'>;
export type StoredNewReport = Omit<NewReportInput, 'photo'>;

interface OpBase {
  /** Identifica la operación (no el reporte): permite marcar cuál está enviándose. */
  opId: string;
  reportId: string;
  attempts: number;
  lastError?: string;
  /** Fallo no reintentable: espera a que la persona pulse «Reintentar». */
  failed?: boolean;
  queuedAt: string;
}
export interface CreateOp extends OpBase {
  kind: 'create';
  /** El servidor pudo haber insertado el alta (hubo un envío sin respuesta clara). No se borra al reintentar. */
  mayExist?: boolean;
  input: StoredNewReport;
  /** data URL de la foto. */
  photo?: string;
}
export interface UpdateOp extends OpBase {
  kind: 'update';
  changes: OutboxChanges;
  /** undefined = sin cambio de foto, null = quitar, string = data URL nueva. */
  photo?: string | null;
}
export interface DeleteOp extends OpBase {
  kind: 'delete';
}
export type OutboxOp = CreateOp | UpdateOp | DeleteOp;

const DATA_IMAGE = /^data:image\/(jpeg|png|webp);base64,/;
/** Tope de caracteres de una foto en la cola (~3,7 MB reales): protege el almacenamiento ante datos manipulados. */
const MAX_PHOTO_CHARS = 5_000_000;
const MAX_ADDRESS = 300;

function base(reportId: string, now: Date): OpBase {
  return { opId: newUuid(), reportId, attempts: 0, queuedAt: now.toISOString() };
}

function definedOnly(changes: OutboxChanges): OutboxChanges {
  return Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) as OutboxChanges;
}

/**
 * Alta que el servidor no pudo haber insertado (nunca se envió, o la rechazó con un 4xx): se puede fundir o
 * borrar en local. Si `mayExist`, el cambio o el borrado van aparte, después del alta.
 */
function pristineCreate(o: OutboxOp, reportId: string, lockedOpId: string | null): boolean {
  return o.kind === 'create' && o.reportId === reportId && o.opId !== lockedOpId && !o.mayExist;
}

export function opsFor(ops: readonly OutboxOp[], reportId: string): OutboxOp[] {
  return ops.filter((o) => o.reportId === reportId);
}

export function enqueueCreate(
  ops: readonly OutboxOp[],
  input: StoredNewReport,
  photo?: string,
  now = new Date(),
): OutboxOp[] {
  const op: CreateOp = { ...base(input.id, now), kind: 'create', input, ...(photo ? { photo } : {}) };
  return [...ops, op];
}

/**
 * Registra un cambio. Si el reporte aún no se creó en el servidor, el cambio se funde en el `create`
 * (salvo el estado, que el alta no admite: va en un `update` aparte). Varios `update` se funden en uno.
 * La operación que se está enviando (`lockedOpId`) nunca se modifica: el cambio va en otra posterior.
 */
export function enqueueUpdate(
  ops: readonly OutboxOp[],
  reportId: string,
  changes: OutboxChanges,
  photo: string | null | undefined,
  lockedOpId: string | null = null,
  now = new Date(),
): OutboxOp[] {
  const result = [...ops];
  let rest = definedOnly(changes);
  let restPhoto = photo;
  const createIdx = result.findIndex((o) => pristineCreate(o, reportId, lockedOpId));
  if (createIdx >= 0) {
    const create = result[createIdx] as CreateOp;
    const { status, ...fields } = rest;
    const merged: CreateOp = { ...create, input: { ...create.input, ...fields } };
    if (photo === null) {
      delete merged.photo;
    } else if (photo !== undefined) {
      merged.photo = photo;
    }
    // Corregir un alta rechazada permite reintentarla.
    if (merged.failed) {
      merged.failed = false;
      merged.attempts = 0;
      delete merged.lastError;
    }
    result[createIdx] = merged;
    rest = status === undefined ? {} : { status };
    restPhoto = undefined;
  }
  if (Object.keys(rest).length === 0 && restPhoto === undefined) {
    return result;
  }
  let updateIdx = -1;
  for (let i = result.length - 1; i >= 0; i--) {
    const o = result[i];
    if (o.kind === 'update' && o.reportId === reportId && o.opId !== lockedOpId) {
      updateIdx = i;
      break;
    }
  }
  if (updateIdx >= 0) {
    const prev = result[updateIdx] as UpdateOp;
    const merged: UpdateOp = { ...prev, changes: { ...prev.changes, ...rest } };
    if (restPhoto !== undefined) {
      merged.photo = restPhoto;
    }
    if (merged.failed) {
      merged.failed = false;
      merged.attempts = 0;
      delete merged.lastError;
    }
    result[updateIdx] = merged;
    return result;
  }
  const op: UpdateOp = {
    ...base(reportId, now),
    kind: 'update',
    changes: rest,
    ...(restPhoto !== undefined ? { photo: restPhoto } : {}),
  };
  return [...result, op];
}

/**
 * Registra un borrado. Si el reporte solo existe en la cola (nunca llegó al servidor) se borra todo
 * sin tocar la red (`localOnly`); si no, se descartan sus `update` pendientes y queda un `delete`.
 */
export function enqueueDelete(
  ops: readonly OutboxOp[],
  reportId: string,
  lockedOpId: string | null = null,
  now = new Date(),
): { ops: OutboxOp[]; localOnly: boolean } {
  const hasCreate = ops.some((o) => pristineCreate(o, reportId, lockedOpId));
  if (hasCreate) {
    return { ops: ops.filter((o) => o.reportId !== reportId), localOnly: true };
  }
  const kept = ops.filter((o) => !(o.reportId === reportId && o.kind === 'update' && o.opId !== lockedOpId));
  if (kept.some((o) => o.kind === 'delete' && o.reportId === reportId)) {
    return { ops: kept, localOnly: false };
  }
  const op: DeleteOp = { ...base(reportId, now), kind: 'delete' };
  return { ops: [...kept, op], localOnly: false };
}

export function dropReport(ops: readonly OutboxOp[], reportId: string): OutboxOp[] {
  return ops.filter((o) => o.reportId !== reportId);
}

/** Reporte tal como se ve mientras el alta espera: folio vacío, autor actual, foto local. */
export function reportFromCreate(op: CreateOp, ownerId: string): Report {
  const { input } = op;
  const report: Report = {
    id: input.id,
    folio: '',
    ownerId,
    category: input.category,
    title: input.title,
    description: input.description,
    status: 'pendiente',
    sync: 'pendiente',
    lat: input.lat,
    lng: input.lng,
    accuracyM: input.accuracyM,
    address: input.address,
    createdAt: input.createdAt,
  };
  if (input.priority) {
    report.priority = input.priority;
  }
  if (input.tempC !== undefined) {
    report.tempC = input.tempC;
  }
  if (input.weatherCode !== undefined) {
    report.weatherCode = input.weatherCode;
  }
  if (op.photo) {
    report.photoUrl = op.photo;
  }
  return report;
}

function applyGroup(initial: Report, group: readonly OutboxOp[]): Report | null {
  let report = initial;
  for (const op of group) {
    if (op.kind === 'delete') {
      return null;
    }
    if (op.kind === 'update') {
      const { photoUrl, photoPath, ...rest } = report;
      void photoUrl;
      void photoPath;
      report = op.photo === null ? { ...rest, ...op.changes } : { ...report, ...op.changes };
      if (typeof op.photo === 'string') {
        report.photoUrl = op.photo;
      }
    }
  }
  return { ...report, sync: group.some((o) => o.failed) ? 'error' : 'pendiente' };
}

/**
 * Lo que ve la persona: el estado del servidor con las operaciones pendientes aplicadas encima.
 * Los reportes creados sin conexión quedan arriba (el más reciente primero).
 */
export function projectReports(serverReports: readonly Report[], ops: readonly OutboxOp[], ownerId: string): Report[] {
  if (ops.length === 0) {
    return [...serverReports];
  }
  const groups = new Map<string, OutboxOp[]>();
  for (const op of ops) {
    groups.set(op.reportId, [...(groups.get(op.reportId) ?? []), op]);
  }
  const known = new Set(serverReports.map((r) => r.id));
  const local: Report[] = [];
  for (const op of ops) {
    if (op.kind === 'create' && !known.has(op.reportId)) {
      const r = applyGroup(reportFromCreate(op, ownerId), groups.get(op.reportId) ?? []);
      if (r) {
        local.unshift(r);
      }
    }
  }
  const projected: Report[] = [];
  for (const r of serverReports) {
    const group = groups.get(r.id);
    if (!group) {
      projected.push(r);
      continue;
    }
    const next = applyGroup(r, group);
    if (next) {
      projected.push(next);
    }
  }
  return [...local, ...projected];
}

// ----------------------------------------------------------------- Lectura segura

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validPhoto(v: unknown): v is string {
  return typeof v === 'string' && v.length <= MAX_PHOTO_CHARS && DATA_IMAGE.test(v);
}

function parseCreateInput(raw: unknown): StoredNewReport | null {
  if (!isRecord(raw)) {
    return null;
  }
  // Se reutiliza la validación de reportes completando lo que el servidor pondría.
  const { valid } = parseReports([{ ...raw, folio: '', ownerId: 'local', status: 'pendiente', sync: 'pendiente' }]);
  const r = valid[0];
  if (!r) {
    return null;
  }
  const input: StoredNewReport = {
    id: r.id,
    category: r.category,
    title: r.title,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    accuracyM: r.accuracyM,
    address: r.address,
    createdAt: r.createdAt,
  };
  if (r.priority) {
    input.priority = r.priority;
  }
  if (r.tempC !== undefined) {
    input.tempC = r.tempC;
  }
  if (r.weatherCode !== undefined) {
    input.weatherCode = r.weatherCode;
  }
  return input;
}

function inList(list: object, v: unknown): boolean {
  return typeof v === 'string' && Object.hasOwn(list, v);
}

function parseChanges(raw: unknown): OutboxChanges | null {
  if (!isRecord(raw)) {
    return null;
  }
  const out: OutboxChanges = {};
  if (raw['category'] !== undefined) {
    if (!inList(CATEGORY_META, raw['category'])) return null;
    out.category = raw['category'] as OutboxChanges['category'];
  }
  if (raw['title'] !== undefined) {
    if (typeof raw['title'] !== 'string' || raw['title'].length === 0 || raw['title'].length > TITLE_MAX) return null;
    out.title = raw['title'];
  }
  if (raw['description'] !== undefined) {
    if (typeof raw['description'] !== 'string' || raw['description'].length > DESCRIPTION_MAX) return null;
    out.description = raw['description'];
  }
  if (raw['priority'] !== undefined) {
    if (!inList(PRIORITY_META, raw['priority'])) return null;
    out.priority = raw['priority'] as OutboxChanges['priority'];
  }
  if (raw['status'] !== undefined) {
    if (!inList(STATUS_META, raw['status'])) return null;
    out.status = raw['status'] as OutboxChanges['status'];
  }
  if (raw['address'] !== undefined) {
    if (typeof raw['address'] !== 'string' || raw['address'].length === 0 || raw['address'].length > MAX_ADDRESS) {
      return null;
    }
    out.address = raw['address'];
  }
  return out;
}

function parseOp(raw: unknown): OutboxOp | null {
  if (!isRecord(raw)) {
    return null;
  }
  const { opId, reportId, attempts, lastError, failed, queuedAt, kind } = raw;
  if (
    typeof opId !== 'string' ||
    opId.length === 0 ||
    opId.length > 64 ||
    typeof reportId !== 'string' ||
    reportId.length === 0 ||
    reportId.length > 128 ||
    typeof attempts !== 'number' ||
    !Number.isInteger(attempts) ||
    attempts < 0 ||
    attempts > 1000 ||
    typeof queuedAt !== 'string' ||
    Number.isNaN(Date.parse(queuedAt)) ||
    (lastError !== undefined && (typeof lastError !== 'string' || lastError.length > 300)) ||
    (failed !== undefined && typeof failed !== 'boolean')
  ) {
    return null;
  }
  const common: OpBase = { opId, reportId, attempts, queuedAt };
  if (lastError !== undefined) common.lastError = lastError as string;
  if (failed === true) common.failed = true;
  if (raw['mayExist'] !== undefined && typeof raw['mayExist'] !== 'boolean') {
    return null;
  }

  if (kind === 'create') {
    const input = parseCreateInput(raw['input']);
    if (!input || input.id !== reportId || (raw['photo'] !== undefined && !validPhoto(raw['photo']))) {
      return null;
    }
    return {
      ...common,
      kind,
      input,
      ...(raw['mayExist'] === true ? { mayExist: true } : {}),
      ...(raw['photo'] !== undefined ? { photo: raw['photo'] as string } : {}),
    };
  }
  if (kind === 'update') {
    const changes = parseChanges(raw['changes']);
    const photo = raw['photo'];
    if (!changes || (photo !== undefined && photo !== null && !validPhoto(photo))) {
      return null;
    }
    return { ...common, kind, changes, ...(photo !== undefined ? { photo: photo as string | null } : {}) };
  }
  if (kind === 'delete') {
    return { ...common, kind };
  }
  return null;
}

/** Filtra lo leído del almacenamiento: solo pasan operaciones bien formadas. */
export function parseOutbox(input: unknown): OutboxOp[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const ops: OutboxOp[] = [];
  for (const item of input) {
    const op = parseOp(item);
    if (op) {
      ops.push(op);
    }
  }
  return ops;
}
