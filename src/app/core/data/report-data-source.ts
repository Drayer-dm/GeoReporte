import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { Report } from '../models/report.model';

export interface ReportDataSource {
  list(): Observable<Report[]>;
}

export const REPORT_DATA_SOURCE = new InjectionToken<ReportDataSource>('REPORT_DATA_SOURCE');
