import { Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { delay, of, throwError } from 'rxjs';

import type { Report } from '../models/report.model';

import { MOCK_REPORTS } from './mock-reports';
import type { NewReportInput, ReportChanges, ReportDataSource } from './report-data-source';

/** Backend simulado en memoria: para pruebas y para trabajar sin Supabase. */
@Injectable({ providedIn: 'root' })
export class MockReportDataSource implements ReportDataSource {
  private rows: Report[] = MOCK_REPORTS.map((r) => ({ ...r }));
  private nextFolio = 429;

  list(): Observable<Report[]> {
    return of(this.rows.map((r) => ({ ...r }))).pipe(delay(700));
  }

  create(input: NewReportInput): Observable<Report> {
    const existing = this.rows.find((r) => r.id === input.id);
    if (existing) {
      return of({ ...existing }).pipe(delay(300));
    }
    const { photo, ...data } = input;
    const report: Report = {
      ...data,
      folio: `GR-${String(this.nextFolio++).padStart(4, '0')}`,
      ownerId: 'usuario-demo',
      status: 'pendiente',
      sync: 'sincronizado',
      ...(photo ? { photoUrl: URL.createObjectURL(photo) } : {}),
    };
    this.rows = [report, ...this.rows];
    return of({ ...report }).pipe(delay(300));
  }

  update(id: string, changes: ReportChanges): Observable<Report> {
    const current = this.rows.find((r) => r.id === id);
    if (!current) {
      return throwError(() => new Error('not_found'));
    }
    const { photo, ...rest } = changes;
    const next: Report = { ...current, ...rest };
    if (photo === null) {
      delete next.photoUrl;
      delete next.photoPath;
    } else if (photo) {
      next.photoUrl = URL.createObjectURL(photo);
    }
    this.rows = this.rows.map((r) => (r.id === id ? next : r));
    return of({ ...next }).pipe(delay(300));
  }

  remove(id: string): Observable<void> {
    this.rows = this.rows.filter((r) => r.id !== id);
    return of(undefined).pipe(delay(300));
  }
}
