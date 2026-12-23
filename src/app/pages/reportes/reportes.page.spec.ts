import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { GeocodingService } from '../../core/api/geocoding.service';
import { AUTH_SESSION } from '../../core/auth/auth-session';
import { MOCK_REPORTS } from '../../core/data/mock-reports';
import { REPORT_DATA_SOURCE } from '../../core/data/report-data-source';
import { ApiError } from '../../core/http/api-error';
import { FeedbackService } from '../../core/services/feedback.service';
import { ReportsStore } from '../../core/state/reports.store';
import { KEY_VALUE_STORAGE } from '../../core/storage/offline-cache.service';

import { ReportesPage } from './reportes.page';

describe('ReportesPage', () => {
  const list = vi.fn();
  let fixture: ComponentFixture<ReportesPage>;
  let store: ReportsStore;

  const text = (): string => (fixture.nativeElement as HTMLElement).textContent.replace(/\s+/g, ' ');
  const button = (label: string): HTMLElement | undefined =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ion-button')].find((b) =>
      b.textContent.includes(label),
    );

  async function open(): Promise<void> {
    await store.reload();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  beforeEach(() => {
    list.mockReset();
    TestBed.configureTestingModule({
      imports: [ReportesPage],
      providers: [
        provideRouter([]),
        { provide: REPORT_DATA_SOURCE, useValue: { list } },
        { provide: FeedbackService, useValue: { ok: vi.fn(), pending: vi.fn(), info: vi.fn(), error: vi.fn() } },
        { provide: GeocodingService, useValue: { addressFor: () => of(null) } },
        {
          provide: KEY_VALUE_STORAGE,
          useValue: { get: () => Promise.resolve(null), set: () => Promise.resolve(), remove: () => Promise.resolve() },
        },
        {
          provide: AUTH_SESSION,
          useValue: {
            ready: signal(true),
            user: signal({ uid: 'u1', email: null, displayName: null }),
            whenReady: () => Promise.resolve(),
            idToken: () => Promise.resolve(null),
          },
        },
      ],
    });
    store = TestBed.inject(ReportsStore);
    fixture = TestBed.createComponent(ReportesPage);
  });

  it('si la carga falla sin datos guardados, muestra el error y «Reintentar» lo resuelve', async () => {
    list.mockReturnValue(throwError(() => new ApiError('server', 500)));
    await open();
    expect(text()).toContain('No pudimos cargar los reportes');
    expect(text()).toContain('El servidor tuvo un problema');
    expect(text()).not.toContain('Sin incidencias para este filtro');

    list.mockReturnValue(of(MOCK_REPORTS));
    button('Reintentar')?.click();
    await vi.waitFor(() => expect(store.reports().length).toBe(MOCK_REPORTS.length));
    await fixture.whenStable();
    expect(text()).not.toContain('No pudimos cargar los reportes');
  });

  it('sin ningún reporte invita a crear el primero y abre el formulario en el mapa', async () => {
    list.mockReturnValue(of([]));
    await open();
    expect(text()).toContain('Aún no hay reportes');

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    button('Crear primer reporte')?.click();
    expect(store.newReportRequested()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/tabs/mapa');
  });

  it('un filtro sin resultados ofrece «Ver todas», y el contador respeta el singular', async () => {
    list.mockReturnValue(of(MOCK_REPORTS));
    await open();
    store.query.set('no existe esta calle');
    await fixture.whenStable();
    expect(text()).toContain('Sin incidencias para este filtro');
    expect(button('Ver todas')).toBeDefined();

    store.query.set(MOCK_REPORTS[0].folio);
    await fixture.whenStable();
    expect(text()).toContain('1 incidencia · por cercanía');
  });
});
