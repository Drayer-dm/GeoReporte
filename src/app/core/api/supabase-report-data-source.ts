import type { HttpContext } from '@angular/common/http';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { catchError, map, of, switchMap, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AUTH_SESSION } from '../auth/auth-session';
import type { NewReportInput, ReportChanges, ReportDataSource } from '../data/report-data-source';
import { ApiError } from '../http/api-error';
import { contextForUid } from '../http/http-context';
import { withResilience } from '../http/resilience';
import type { Report } from '../models/report.model';

import type { ReportInsertDto, ReportRowDto, ReportUpdateDto, SignedUrlDto } from './report.dto';
import { PHOTO_PATH_PATTERN, rowsToReports, toInsertDto, toUpdateDto, UUID_PATTERN } from './report.mapper';

/** Columnas que la app necesita (no se pide updated_at). */
const SELECT_COLUMNS =
  'id,folio,owner_id,category,title,description,status,priority,lat,lng,accuracy_m,address,photo_path,temp_c,weather_code,created_at';
const BUCKET = 'report-photos';
const SIGN_EXPIRES_S = 3600;
const LIST_LIMIT = 200;

/** Lecturas: 10 s por intento y 2 reintentos. Escrituras: idempotentes, 1 reintento. */
const READ = { timeoutMs: 10_000, retries: 2 } as const;
const WRITE = { timeoutMs: 15_000, retries: 1 } as const;
const UPLOAD = { timeoutMs: 30_000, retries: 1 } as const;

const EXT_BY_TYPE: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const PHOTO_EXTS = ['jpg', 'png', 'webp'] as const;

/** Cliente REST de reportes contra Supabase (PostgREST + Storage). */
@Injectable({ providedIn: 'root' })
export class SupabaseReportDataSource implements ReportDataSource {
  private readonly http = inject(HttpClient);
  private readonly session = inject(AUTH_SESSION);

  private readonly restUrl = `${environment.supabase.url}/rest/v1/reports`;
  private readonly storageUrl = `${environment.supabase.url}/storage/v1`;

  list(): Observable<Report[]> {
    return this.http
      .get<ReportRowDto[]>(`${this.restUrl}?select=${SELECT_COLUMNS}&order=created_at.desc&limit=${LIST_LIMIT}`)
      .pipe(
        withResilience(READ),
        switchMap((rows) => {
          const paths = this.photoPaths(rows);
          return this.signPaths(paths).pipe(map((urls) => rowsToReports(rows, urls).reports));
        }),
      );
  }

  create(input: NewReportInput): Observable<Report> {
    return this.guard(() => {
      const uid = this.requireUid();
      const context = contextForUid(uid);
      this.requireUuid(input.id);
      const upload$ = input.photo ? this.uploadPhoto(uid, input.id, input.photo, context) : of<string | null>(null);

      return upload$.pipe(
        switchMap((photoPath) => {
          const body: ReportInsertDto = toInsertDto(input, photoPath);
          const headers = new HttpHeaders({ Prefer: 'return=representation,resolution=ignore-duplicates' });
          return this.http
            .post<ReportRowDto[]>(`${this.restUrl}?on_conflict=id&select=${SELECT_COLUMNS}`, body, { headers, context })
            .pipe(withResilience(WRITE));
        }),
        // [] = ya existía (reintento de una creación anterior): se lee la fila existente.
        switchMap((rows) =>
          rows.length > 0
            ? of(rows)
            : this.fetchById(input.id, context).pipe(
                // Si la fila existente es de otro usuario, no se adopta como propia.
                map((existing) => {
                  if (existing[0]?.owner_id !== uid) {
                    throw new ApiError('conflict', 409, 'Ya existe otro reporte con ese identificador');
                  }
                  return existing;
                }),
              ),
        ),
        switchMap((rows) => this.toSingleReport(rows, context)),
      );
    });
  }

  update(id: string, changes: ReportChanges): Observable<Report> {
    return this.guard(() => {
      this.requireUuid(id);
      const uid = this.requireUid();
      const context = contextForUid(uid);
      let photoPath$: Observable<string | null | undefined> = of(undefined);
      if (changes.photo instanceof Blob) {
        photoPath$ = this.uploadPhoto(uid, id, changes.photo, context);
      } else if (changes.photo === null) {
        photoPath$ = of(null);
      }

      return photoPath$.pipe(
        switchMap((photoPath) => {
          const body: ReportUpdateDto = toUpdateDto(changes, photoPath);
          const headers = new HttpHeaders({ Prefer: 'return=representation' });
          return this.http
            .patch<ReportRowDto[]>(`${this.restUrl}?id=eq.${id}&select=${SELECT_COLUMNS}`, body, { headers, context })
            .pipe(withResilience(WRITE));
        }),
        switchMap((rows) => this.requireRow(rows)),
        switchMap((rows) => {
          // Foto quitada: borra el objeto (mejor esfuerzo; no se conoce la extensión anterior).
          if (changes.photo === null) {
            this.deleteObjects(
              PHOTO_EXTS.map((ext) => `${uid}/${id}.${ext}`),
              context,
            );
          }
          return this.toSingleReport(rows, context);
        }),
      );
    });
  }

  remove(id: string): Observable<void> {
    return this.guard(() => {
      this.requireUuid(id);
      const context = contextForUid(this.requireUid());
      const headers = new HttpHeaders({ Prefer: 'return=representation' });
      return this.http
        .delete<{ id: string; photo_path: string | null }[]>(`${this.restUrl}?id=eq.${id}&select=id,photo_path`, {
          headers,
          context,
        })
        .pipe(
          withResilience(WRITE),
          switchMap((rows) => {
            if (rows.length > 0) {
              const path = rows[0]?.photo_path;
              if (typeof path === 'string' && PHOTO_PATH_PATTERN.test(path)) {
                this.deleteObjects([path], context);
              }
              return of(undefined);
            }
            // [] = ya no existía (reintento de un borrado hecho) o no es tuyo: se comprueba.
            return this.fetchById(id, context).pipe(
              switchMap((existing) => (existing.length === 0 ? of(undefined) : this.requireRow<unknown>([]))),
              map(() => undefined),
            );
          }),
        );
    });
  }

  // ---- utilidades ----

  /** Convierte excepciones síncronas (validaciones previas) en errores del Observable. */
  private guard<T>(factory: () => Observable<T>): Observable<T> {
    try {
      return factory();
    } catch (e) {
      return throwError(() => e);
    }
  }

  private requireUid(): string {
    const uid = this.session.user()?.uid;
    if (!uid) {
      throw new ApiError('unauthorized', 401);
    }
    return uid;
  }

  private requireUuid(id: string): void {
    if (!UUID_PATTERN.test(id)) {
      throw new ApiError('validation', 400, 'Identificador de reporte inválido');
    }
  }

  /** PATCH/DELETE sobre fila ajena o inexistente: RLS responde 200 con []. */
  private requireRow<T>(rows: T[]): Observable<T[]> {
    return rows.length > 0
      ? of(rows)
      : throwError(() => new ApiError('forbidden', 403, 'No se pudo modificar: el reporte no existe o no es tuyo'));
  }

  private fetchById(id: string, context: HttpContext): Observable<ReportRowDto[]> {
    return this.http
      .get<ReportRowDto[]>(`${this.restUrl}?select=${SELECT_COLUMNS}&id=eq.${id}`, { context })
      .pipe(withResilience(READ));
  }

  /** Mapea la primera fila validada y le pone la URL firmada de la foto. */
  private toSingleReport(rows: ReportRowDto[], context: HttpContext): Observable<Report> {
    return this.signPaths(this.photoPaths(rows), context).pipe(
      map((urls) => {
        const report = rowsToReports(rows.slice(0, 1), urls).reports[0];
        if (!report) {
          throw new ApiError('unknown', 0, 'El servidor devolvió un reporte con formato inválido');
        }
        return report;
      }),
    );
  }

  private photoPaths(rows: unknown): string[] {
    if (!Array.isArray(rows)) return [];
    const paths = new Set<string>();
    for (const r of rows as { photo_path?: unknown }[]) {
      const p = r?.photo_path;
      if (typeof p === 'string' && PHOTO_PATH_PATTERN.test(p)) paths.add(p);
    }
    return [...paths];
  }

  /** Firma todas las rutas en un solo request. Si falla, devuelve un mapa vacío (sin fotos). */
  private signPaths(paths: string[], context?: HttpContext): Observable<Map<string, string>> {
    if (paths.length === 0) {
      return of(new Map());
    }
    return this.http
      .post<SignedUrlDto[]>(
        `${this.storageUrl}/object/sign/${BUCKET}`,
        { expiresIn: SIGN_EXPIRES_S, paths },
        { context },
      )
      .pipe(
        withResilience({ timeoutMs: 10_000, retries: 1 }),
        map((items) => {
          const urls = new Map<string, string>();
          if (Array.isArray(items)) {
            for (const it of items) {
              if (it && typeof it.path === 'string' && typeof it.signedURL === 'string' && !it.error) {
                urls.set(it.path, `${this.storageUrl}${it.signedURL}`);
              }
            }
          }
          return urls;
        }),
        catchError(() => {
          console.warn('[API] No se pudieron firmar las fotos; se muestran los reportes sin foto');
          return of(new Map<string, string>());
        }),
      );
  }

  /** Sube (upsert) la foto a <uid>/<id>.<ext> y devuelve la ruta. */
  private uploadPhoto(uid: string, id: string, blob: Blob, context: HttpContext): Observable<string> {
    const ext = EXT_BY_TYPE[blob.type];
    if (!ext) {
      return throwError(() => new ApiError('validation', 400, 'Formato de foto no admitido (usa JPG, PNG o WebP)'));
    }
    const path = `${uid}/${id}.${ext}`;
    const headers = new HttpHeaders({ 'content-type': blob.type, 'x-upsert': 'true' });
    return this.http.post(`${this.storageUrl}/object/${BUCKET}/${path}`, blob, { headers, context }).pipe(
      withResilience(UPLOAD),
      map(() => path),
    );
  }

  /** Borra objetos del bucket. Mejor esfuerzo: nunca falla ni bloquea. */
  private deleteObjects(paths: string[], context: HttpContext): void {
    this.http
      .request('DELETE', `${this.storageUrl}/object/${BUCKET}`, { body: { prefixes: paths }, context })
      .pipe(
        withResilience({ timeoutMs: 10_000, retries: 0 }),
        catchError(() => of(null)),
      )
      .subscribe();
  }
}
