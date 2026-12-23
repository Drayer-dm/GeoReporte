import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { AUTH_SESSION } from '../../core/auth/auth-session';
import { REPORT_DATA_SOURCE } from '../../core/data/report-data-source';
import { FeedbackService } from '../../core/services/feedback.service';
import {
  type LastPosition,
  PeripheralsService,
  type PhotoResult,
  type PositionResult,
} from '../../core/services/peripherals.service';
import { NetworkStatus } from '../../core/state/network-status';
import { ReportsStore } from '../../core/state/reports.store';

import { QuickReportComponent } from './quick-report.component';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const photoOk = (webPath: string): PhotoResult => ({ status: 'ok', webPath, width: 10, height: 10, sizeBytes: 10 });
const positionOk: PositionResult = {
  status: 'ok',
  lat: -33,
  lng: -70,
  accuracyM: 8,
  timestamp: 1,
  level: 'precise',
};

/** Acceso a lo que el componente deja protegido para la plantilla. */
interface Internals {
  photo: () => { status: string; webPath?: string };
  location: () => { status: string; source?: string | null; reason?: string | null };
  capture: (source: 'camera' | 'gallery') => Promise<void>;
  refreshLocation: () => Promise<void>;
  selectCategory: (c: 'bache') => void;
  submit: () => Promise<void>;
}

describe('QuickReportComponent', () => {
  const lastPosition = signal<LastPosition | null>(null);
  let peripherals: {
    takeEvidencePhoto: ReturnType<typeof vi.fn>;
    getPosition: ReturnType<typeof vi.fn>;
    freshLastPosition: ReturnType<typeof vi.fn>;
    releasePhoto: ReturnType<typeof vi.fn>;
    selection: ReturnType<typeof vi.fn>;
    success: ReturnType<typeof vi.fn>;
    warning: ReturnType<typeof vi.fn>;
  };
  let feedback: { ok: ReturnType<typeof vi.fn>; pending: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    lastPosition.set(null);
    peripherals = {
      takeEvidencePhoto: vi.fn(),
      getPosition: vi.fn(),
      freshLastPosition: vi.fn(() => null),
      releasePhoto: vi.fn(),
      selection: vi.fn(),
      success: vi.fn(),
      warning: vi.fn(),
    };
    feedback = { ok: vi.fn(), pending: vi.fn(), info: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [QuickReportComponent],
      providers: [
        { provide: REPORT_DATA_SOURCE, useValue: { list: () => of([]) } },
        {
          provide: AUTH_SESSION,
          useValue: {
            ready: signal(true),
            user: signal({ uid: 'u1', email: null, displayName: null }),
            whenReady: () => Promise.resolve(),
            idToken: () => Promise.resolve(null),
          },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PeripheralsService, useValue: peripherals },
        { provide: FeedbackService, useValue: feedback },
      ],
    }).compileComponents();
  });

  function create(): { fixture: ReturnType<typeof TestBed.createComponent<QuickReportComponent>>; c: Internals } {
    const fixture = TestBed.createComponent(QuickReportComponent);
    fixture.detectChanges();
    return { fixture, c: fixture.componentInstance as unknown as Internals };
  }

  it('el GPS se pide después de la cámara, no en paralelo', async () => {
    const camera = deferred<PhotoResult>();
    peripherals.takeEvidencePhoto.mockReturnValue(camera.promise);
    peripherals.getPosition.mockResolvedValue(positionOk);
    const { c } = create();

    expect(c.photo().status).toBe('capturing');
    expect(c.location().status).toBe('locating');
    expect(peripherals.getPosition).not.toHaveBeenCalled();

    camera.resolve({ status: 'cancelled' });
    await vi.waitFor(() => expect(c.location().status).toBe('ok'));
    expect(peripherals.getPosition).toHaveBeenCalledTimes(1);
  });

  it('«Repetir» fallido conserva la foto buena y avisa', async () => {
    peripherals.takeEvidencePhoto.mockResolvedValueOnce(photoOk('blob:a')).mockResolvedValueOnce({ status: 'denied' });
    peripherals.getPosition.mockResolvedValue(positionOk);
    const { c } = create();
    await vi.waitFor(() => expect(c.photo().webPath).toBe('blob:a'));

    await c.capture('camera');

    expect(c.photo()).toMatchObject({ status: 'ok', webPath: 'blob:a' });
    expect(feedback.info).toHaveBeenCalledWith(
      'No se pudo abrir la cámara; se mantiene la foto anterior',
      expect.any(String),
    );
    expect(peripherals.releasePhoto).not.toHaveBeenCalled();
  });

  it('«Repetir» con éxito libera la foto anterior', async () => {
    peripherals.takeEvidencePhoto.mockResolvedValueOnce(photoOk('blob:a')).mockResolvedValueOnce(photoOk('blob:b'));
    peripherals.getPosition.mockResolvedValue(positionOk);
    const { c } = create();
    await vi.waitFor(() => expect(c.photo().webPath).toBe('blob:a'));

    await c.capture('camera');

    expect(c.photo().webPath).toBe('blob:b');
    expect(peripherals.releasePhoto).toHaveBeenCalledWith('blob:a');
  });

  it('una captura vieja que llega tarde se descarta y se libera', async () => {
    const first = deferred<PhotoResult>();
    const second = deferred<PhotoResult>();
    peripherals.takeEvidencePhoto.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    peripherals.getPosition.mockResolvedValue(positionOk);
    const { c } = create();

    const repeated = c.capture('gallery');
    second.resolve(photoOk('blob:new'));
    await repeated;
    first.resolve(photoOk('blob:old'));
    await Promise.resolve();
    await Promise.resolve();

    expect(c.photo().webPath).toBe('blob:new');
    expect(peripherals.releasePhoto).toHaveBeenCalledWith('blob:old');
  });

  it('una respuesta de GPS vieja no pisa a la nueva', async () => {
    peripherals.takeEvidencePhoto.mockResolvedValue({ status: 'cancelled' });
    const slow = deferred<PositionResult>();
    const fast = deferred<PositionResult>();
    peripherals.getPosition.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);
    const { c } = create();
    await vi.waitFor(() => expect(peripherals.getPosition).toHaveBeenCalledTimes(1));

    const second = c.refreshLocation();
    fast.resolve({ ...positionOk, accuracyM: 5 });
    await second;
    slow.resolve({ status: 'denied' });
    await Promise.resolve();
    await Promise.resolve();

    expect(c.location()).toMatchObject({ status: 'ok', accuracyM: 5 });
  });

  it('sin GPS usa la última posición reciente y, si no hay, el centro del mapa', async () => {
    peripherals.takeEvidencePhoto.mockResolvedValue({ status: 'cancelled' });
    peripherals.getPosition.mockResolvedValue({ status: 'denied' });
    peripherals.freshLastPosition.mockReturnValue({ lat: 1, lng: 2, accuracyM: 5, timestamp: 1 });
    const { c } = create();
    await vi.waitFor(() =>
      expect(c.location()).toMatchObject({ status: 'fallback', source: 'lastKnown', reason: 'denied' }),
    );

    peripherals.freshLastPosition.mockReturnValue(null);
    TestBed.inject(ReportsStore).mapCenter.set({ lat: 3, lng: 4 });
    await c.refreshLocation();
    expect(c.location()).toMatchObject({ status: 'fallback', source: 'mapCenter', lat: 3, lng: 4 });
  });

  it('sin categoría, el primer envío ya desplaza hasta el mensaje de error', async () => {
    peripherals.takeEvidencePhoto.mockResolvedValue({ status: 'cancelled' });
    peripherals.getPosition.mockResolvedValue(positionOk);
    const { fixture } = create();
    await fixture.whenStable();
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element): void {
      scrolled.push(this.textContent.trim());
    };
    try {
      (fixture.nativeElement as HTMLElement).querySelector('form')?.dispatchEvent(new Event('submit'));
      await fixture.whenStable();
      expect(scrolled).toEqual(['Elige una categoría para enviar']);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('envía address, tempC y weatherCode al store al guardar', async () => {
    peripherals.takeEvidencePhoto.mockResolvedValue({ status: 'cancelled' });
    peripherals.getPosition.mockResolvedValue(positionOk);
    const http = TestBed.inject(HttpTestingController);
    const createSpy = vi
      .spyOn(TestBed.inject(ReportsStore), 'create')
      .mockResolvedValue({ report: { id: 'r' }, synced: Promise.resolve({ kind: 'queued' }) } as never);
    const { c } = create();
    await vi.waitFor(() => expect(c.location().status).toBe('ok'));

    await vi.waitFor(
      () =>
        http
          .expectOne((r) => r.url.startsWith('https://nominatim.openstreetmap.org/reverse'))
          .flush({
            address: { road: 'Merced', house_number: '350', suburb: 'Santiago' },
          }),
      { timeout: 3000 },
    );
    http
      .expectOne((r) => r.url.startsWith('https://api.open-meteo.com/v1/forecast'))
      .flush({ current: { temperature_2m: 14, weather_code: 3, is_day: 1 } });
    await Promise.resolve();

    c.selectCategory('bache');
    await c.submit();

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({ address: 'Merced 350, Santiago', tempC: 14, weatherCode: 3 }),
    );
  });

  it('sin red no consulta y muestra «Dirección pendiente»', async () => {
    TestBed.inject(NetworkStatus).realOnline.set(false);
    peripherals.takeEvidencePhoto.mockResolvedValue({ status: 'cancelled' });
    peripherals.getPosition.mockResolvedValue(positionOk);
    const http = TestBed.inject(HttpTestingController);
    const { fixture, c } = create();
    await vi.waitFor(() => expect(c.location().status).toBe('ok'));
    await new Promise((r) => setTimeout(r, 900));
    fixture.detectChanges();

    http.expectNone(() => true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Dirección pendiente: sin conexión');
  });
});
