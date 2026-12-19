import { Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { delay, of } from 'rxjs';

import type { Report } from '../models/report.model';

import { MOCK_REPORTS } from './mock-reports';
import type { ReportDataSource } from './report-data-source';

@Injectable({ providedIn: 'root' })
export class MockReportDataSource implements ReportDataSource {
  list(): Observable<Report[]> {
    return of(MOCK_REPORTS).pipe(delay(700));
  }
}
