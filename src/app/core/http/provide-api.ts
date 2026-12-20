import { provideHttpClient, withInterceptors } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';

import { SupabaseReportDataSource } from '../api/supabase-report-data-source';
import { REPORT_DATA_SOURCE } from '../data/report-data-source';

import { latencyInterceptor } from './latency.interceptor';
import { supabaseAuthInterceptor } from './supabase-auth.interceptor';

/** HttpClient con interceptores (auth primero, latencia por fuera de los reintentos de red) + backend real. */
export function provideApi(): (Provider | EnvironmentProviders)[] {
  return [
    provideHttpClient(withInterceptors([supabaseAuthInterceptor, latencyInterceptor])),
    { provide: REPORT_DATA_SOURCE, useExisting: SupabaseReportDataSource },
  ];
}
