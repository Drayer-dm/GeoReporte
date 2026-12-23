import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Camera } from '@capacitor/camera';
import { Geolocation } from '@capacitor/geolocation';
import { Haptics } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { AUTH_SESSION } from '../auth/auth-session';
import { REPORT_DATA_SOURCE } from '../data/report-data-source';
import { ConnectivityStore } from '../state/connectivity.store';
import { NetworkStatus } from '../state/network-status';

import { FeedbackService } from './feedback.service';
import { PeripheralsService } from './peripherals.service';
import { PermissionPrimerService } from './permission-primer.service';

vi.mock('@capacitor/camera', () => ({
  Camera: {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    takePhoto: vi.fn(),
    chooseFromGallery: vi.fn(),
  },
}));
vi.mock('@capacitor/geolocation', () => ({
  Geolocation: { checkPermissions: vi.fn(), requestPermissions: vi.fn(), getCurrentPosition: vi.fn() },
}));
vi.mock('@capacitor/haptics', () => ({
  Haptics: { notification: vi.fn(), impact: vi.fn() },
  NotificationType: { Success: 'SUCCESS', Warning: 'WARNING', Error: 'ERROR' },
  ImpactStyle: { Heavy: 'HEAVY', Medium: 'MEDIUM', Light: 'LIGHT' },
}));
vi.mock('@capacitor/network', () => ({ Network: { getStatus: vi.fn(), addListener: vi.fn() } }));
vi.mock('@capacitor/status-bar', () => ({
  StatusBar: { setStyle: vi.fn(), setBackgroundColor: vi.fn() },
  Style: { Dark: 'DARK', Light: 'LIGHT', Default: 'DEFAULT' },
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })) } }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' } }));

const permissions = (camera: string) => ({ camera, photos: 'granted' }) as never;
const geoPermissions = (location: string, coarseLocation = location) => ({ location, coarseLocation }) as never;
const fix = (accuracy: number) =>
  ({ timestamp: 1700, coords: { latitude: -33.44, longitude: -70.65, accuracy } }) as never;

describe('PeripheralsService', () => {
  let service: PeripheralsService;
  const explainOnce = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    // la medición de la foto: sin imagen real, fetch y Image se simulan
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve({ size: 186_000 }) })),
    );
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 1280;
        naturalHeight = 960;
        onload: (() => void) | null = null;
        set src(_v: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
    TestBed.configureTestingModule({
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
        { provide: FeedbackService, useValue: { ok: vi.fn(), pending: vi.fn(), error: vi.fn(), info: vi.fn() } },
        { provide: PermissionPrimerService, useValue: { explainOnce } },
      ],
    });
    explainOnce.mockResolvedValue(undefined);
    service = TestBed.inject(PeripheralsService);
  });

  afterEach(() => vi.unstubAllGlobals());

  describe('cámara', () => {
    it('avisa antes de pedir el permiso solo si está sin decidir', async () => {
      const order: string[] = [];
      explainOnce.mockImplementation(() => {
        order.push('aviso');
        return Promise.resolve();
      });
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('prompt'));
      vi.mocked(Camera.requestPermissions).mockImplementation(() => {
        order.push('sistema');
        return Promise.resolve(permissions('denied'));
      });
      await service.takeEvidencePhoto('camera');
      expect(explainOnce).toHaveBeenCalledWith('camera');
      expect(order).toEqual(['aviso', 'sistema']);

      explainOnce.mockClear();
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('denied'));
      await service.takeEvidencePhoto('camera');
      vi.mocked(Camera.checkPermissions).mockRejectedValue(new Error('no implementado'));
      vi.mocked(Camera.takePhoto).mockResolvedValue({ webPath: 'blob:x', saved: false, type: 0 } as never);
      await service.takeEvidencePhoto('camera');
      expect(explainOnce).not.toHaveBeenCalled();
    });

    it('permiso denegado tras pedirlo devuelve denied y no abre la cámara', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('prompt'));
      vi.mocked(Camera.requestPermissions).mockResolvedValue(permissions('denied'));

      expect(await service.takeEvidencePhoto('camera')).toEqual({ status: 'denied' });
      expect(Camera.requestPermissions).toHaveBeenCalledWith({ permissions: ['camera'] });
      expect(Camera.takePhoto).not.toHaveBeenCalled();
    });

    it('el primer «No permitir» de Android (prompt-with-rationale) cuenta como denegado', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('prompt'));
      vi.mocked(Camera.requestPermissions).mockResolvedValue(permissions('prompt-with-rationale'));

      expect(await service.takeEvidencePhoto('camera')).toEqual({ status: 'denied' });
      expect(Camera.requestPermissions).toHaveBeenCalledTimes(1);
      expect(Camera.takePhoto).not.toHaveBeenCalled();
    });

    it('la cancelación del usuario (código nativo o texto web) devuelve cancelled', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
      vi.mocked(Camera.takePhoto).mockRejectedValueOnce({ code: 'OS-PLUG-CAMR-0006', message: 'canceled' });
      expect(await service.takeEvidencePhoto('camera')).toEqual({ status: 'cancelled' });

      vi.mocked(Camera.takePhoto).mockRejectedValueOnce(new Error('User cancelled photos app'));
      expect(await service.takeEvidencePhoto('camera')).toEqual({ status: 'cancelled' });
    });

    it('un error real no es una cancelación', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
      vi.mocked(Camera.takePhoto).mockRejectedValue({ code: 'OS-PLUG-CAMR-0007', message: 'No camera' });
      expect((await service.takeEvidencePhoto('camera')).status).toBe('unavailable');
    });

    it('foto correcta: pide 70 % y 1280 px, y mide tamaño y peso', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
      vi.mocked(Camera.takePhoto).mockResolvedValue({ webPath: 'blob:x', saved: false, type: 0 } as never);

      expect(await service.takeEvidencePhoto('camera')).toEqual({
        status: 'ok',
        webPath: 'blob:x',
        width: 1280,
        height: 960,
        sizeBytes: 186_000,
      });
      expect(Camera.takePhoto).toHaveBeenCalledWith(
        expect.objectContaining({
          includeMetadata: true,
          quality: 70,
          targetWidth: 1280,
          targetHeight: 1280,
          correctOrientation: true,
          saveToGallery: false,
        }),
      );
    });

    it('usa los metadatos del plugin y no mide si vienen completos', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
      vi.mocked(Camera.takePhoto).mockResolvedValue({
        webPath: 'blob:x',
        saved: false,
        type: 0,
        metadata: { size: 5000, resolution: '640x480', format: 'jpeg' },
      } as never);

      expect(await service.takeEvidencePhoto('camera')).toEqual({
        status: 'ok',
        webPath: 'blob:x',
        width: 640,
        height: 480,
        sizeBytes: 5000,
      });
      expect(fetch).not.toHaveBeenCalled();
    });

    it('no mide el peso de rutas que no son blob ni de Capacitor', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
      vi.mocked(Camera.takePhoto).mockResolvedValue({
        webPath: 'https://x.test/a.jpg',
        saved: false,
        type: 0,
      } as never);
      expect(await service.takeEvidencePhoto('camera')).toMatchObject({ status: 'ok', sizeBytes: 0, width: 1280 });
      expect(fetch).not.toHaveBeenCalled();
    });

    describe('foto más grande que el límite', () => {
      const small = new Blob(['x'.repeat(400)], { type: 'image/jpeg' });
      const close = vi.fn();
      const drawImage = vi.fn();
      const revoke = vi.fn();
      const toBlob = vi.fn();

      beforeEach(() => {
        toBlob.mockImplementation((done: BlobCallback) => done(small));
        vi.stubGlobal(
          'createImageBitmap',
          vi.fn(() => Promise.resolve({ width: 1440, height: 1920, close })),
        );
        vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:reducida'), revokeObjectURL: revoke });
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob);
        vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
        vi.mocked(Camera.takePhoto).mockResolvedValue({
          webPath: 'https://localhost/_capacitor_file_/foto.jpg',
          saved: false,
          type: 0,
          metadata: { size: 64_000, resolution: '1920x1440', format: 'jpeg' },
        } as never);
      });

      afterEach(() => vi.restoreAllMocks());

      it('la reduce a 1280 px de lado mayor, sin deformarla', async () => {
        expect(await service.takeEvidencePhoto('camera')).toEqual({
          status: 'ok',
          webPath: 'blob:reducida',
          width: 960,
          height: 1280,
          sizeBytes: 400,
        });
        expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 960, 1280);
        expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.7);
        expect(close).toHaveBeenCalled();
      });

      it('si no se puede reducir conserva la original', async () => {
        toBlob.mockImplementation((done: BlobCallback) => done(null));
        expect(await service.takeEvidencePhoto('camera')).toEqual({
          status: 'ok',
          webPath: 'https://localhost/_capacitor_file_/foto.jpg',
          width: 1920,
          height: 1440,
          sizeBytes: 64_000,
        });
        expect(revoke).not.toHaveBeenCalled();
      });
    });

    it('releasePhoto revoca solo URLs blob', () => {
      const revoke = vi.fn();
      vi.stubGlobal('URL', { revokeObjectURL: revoke });
      service.releasePhoto('blob:abc');
      service.releasePhoto('https://x.test/a.jpg');
      service.releasePhoto(undefined);
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(revoke).toHaveBeenCalledWith('blob:abc');
    });

    it('si falla la medición deja 0 sin romper', async () => {
      vi.mocked(Camera.checkPermissions).mockResolvedValue(permissions('granted'));
      vi.mocked(Camera.takePhoto).mockResolvedValue({ webPath: 'blob:x', saved: false, type: 0 } as never);
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.reject(new Error('x'))),
      );
      vi.stubGlobal(
        'Image',
        class {
          onerror: (() => void) | null = null;
          set src(_v: string) {
            queueMicrotask(() => this.onerror?.());
          }
        },
      );
      expect(await service.takeEvidencePhoto('camera')).toEqual({
        status: 'ok',
        webPath: 'blob:x',
        width: 0,
        height: 0,
        sizeBytes: 0,
      });
    });

    it('galería: no pide el permiso de cámara y vacío es cancelled', async () => {
      vi.mocked(Camera.chooseFromGallery).mockResolvedValue({ results: [] });
      expect(await service.takeEvidencePhoto('gallery')).toEqual({ status: 'cancelled' });
      expect(Camera.checkPermissions).not.toHaveBeenCalled();
    });

    it('en web, si checkPermissions no está implementado, sigue adelante', async () => {
      vi.mocked(Camera.checkPermissions).mockRejectedValue(new Error('Not implemented'));
      vi.mocked(Camera.takePhoto).mockResolvedValue({ webPath: 'blob:y', saved: false, type: 0 } as never);
      expect((await service.takeEvidencePhoto('camera')).status).toBe('ok');
    });
  });

  describe('ubicación', () => {
    it('avisa antes de pedir el permiso solo si está sin decidir', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('prompt'));
      vi.mocked(Geolocation.requestPermissions).mockResolvedValue(geoPermissions('denied'));
      await service.getPosition();
      expect(explainOnce).toHaveBeenCalledWith('location');
      expect(explainOnce.mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(Geolocation.requestPermissions).mock.invocationCallOrder[0],
      );

      explainOnce.mockClear();
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('denied'));
      await service.getPosition();
      vi.mocked(Geolocation.checkPermissions).mockRejectedValue(new Error('no implementado'));
      await service.getPosition();
      expect(explainOnce).not.toHaveBeenCalled();
    });

    it('permiso denegado devuelve denied', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('prompt'));
      vi.mocked(Geolocation.requestPermissions).mockResolvedValue(geoPermissions('denied'));
      expect(await service.getPosition()).toEqual({ status: 'denied' });
      expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
    });

    it('timeout con alta precisión y reintento único de baja precisión devuelve ok', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('granted'));
      vi.mocked(Geolocation.getCurrentPosition)
        .mockRejectedValueOnce({ code: 'OS-PLUG-GLOC-0010', message: 'timeout' })
        .mockResolvedValueOnce(fix(35));

      const result = await service.getPosition();

      expect(result).toEqual({
        status: 'ok',
        lat: -33.44,
        lng: -70.65,
        accuracyM: 35,
        timestamp: 1700,
        level: 'precise',
      });
      expect(Geolocation.getCurrentPosition).toHaveBeenNthCalledWith(1, {
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: 30_000,
      });
      expect(Geolocation.getCurrentPosition).toHaveBeenNthCalledWith(2, { enableHighAccuracy: false, timeout: 8000 });
      expect(service.lastPosition()?.accuracyM).toBe(35);
    });

    it('dos timeouts seguidos devuelven timeout (sin tercer intento)', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('granted'));
      vi.mocked(Geolocation.getCurrentPosition).mockRejectedValue({ code: 3, message: 'Timeout expired' });
      expect(await service.getPosition()).toEqual({ status: 'timeout' });
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
      expect(service.lastPosition()).toBeNull();
    });

    it('ubicación aproximada (Android 12+) sirve, sin alta precisión y con nivel approximate', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('denied', 'granted'));
      vi.mocked(Geolocation.getCurrentPosition).mockResolvedValue(fix(900));

      const result = await service.getPosition();

      expect(result).toMatchObject({ status: 'ok', accuracyM: 900, level: 'approximate' });
      expect(Geolocation.requestPermissions).not.toHaveBeenCalled();
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledWith(
        expect.objectContaining({ enableHighAccuracy: false }),
      );
      expect(service.locationLevel()).toBe('approximate');
      expect(service.locationStatus()).toBe('ok');
    });

    it('dos llamadas simultáneas comparten una sola petición', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('granted'));
      vi.mocked(Geolocation.getCurrentPosition).mockResolvedValue(fix(10));

      const [a, b] = await Promise.all([service.getPosition(), service.getPosition()]);

      expect(a).toBe(b);
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
      // terminada la petición, la siguiente llamada vuelve a leer
      await service.getPosition();
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(2);
    });

    it('hasLocationPermission solo consulta y nunca pide el permiso', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('prompt'));
      expect(await service.hasLocationPermission()).toBe(false);
      expect(service.locationStatus()).toBe('unknown');

      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('denied', 'granted'));
      expect(await service.hasLocationPermission()).toBe(true);

      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('denied'));
      expect(await service.hasLocationPermission()).toBe(false);
      expect(service.locationStatus()).toBe('denied');
      expect(Geolocation.requestPermissions).not.toHaveBeenCalled();
    });

    it('locationStatus refleja el último resultado', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('granted'));
      vi.mocked(Geolocation.getCurrentPosition).mockRejectedValueOnce({ code: 'OS-PLUG-GLOC-0017', message: 'off' });
      await service.getPosition();
      expect(service.locationStatus()).toBe('unavailable');

      vi.mocked(Geolocation.getCurrentPosition).mockResolvedValueOnce(fix(10));
      await service.getPosition();
      expect(service.locationStatus()).toBe('ok');
    });

    it('GPS del sistema apagado en checkPermissions (0007) intenta igualmente getCurrentPosition', async () => {
      vi.mocked(Geolocation.checkPermissions).mockRejectedValue({ code: 'OS-PLUG-GLOC-0007', message: 'off' });
      vi.mocked(Geolocation.getCurrentPosition).mockResolvedValue(fix(15));
      expect((await service.getPosition()).status).toBe('ok');
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
    });

    it('rechazar activar la ubicación (0009) es unavailable, no denied', async () => {
      vi.mocked(Geolocation.checkPermissions).mockResolvedValue(geoPermissions('granted'));
      vi.mocked(Geolocation.getCurrentPosition).mockRejectedValue({ code: 'OS-PLUG-GLOC-0009', message: 'no' });
      expect((await service.getPosition()).status).toBe('unavailable');
    });

    it('freshLastPosition descarta posiciones de más de 5 minutos', async () => {
      const now = 1_700_000_000_000;
      vi.spyOn(Date, 'now').mockReturnValue(now);
      service.lastPosition.set({ lat: 1, lng: 2, accuracyM: 5, timestamp: now - 4 * 60_000 });
      expect(service.freshLastPosition()).not.toBeNull();
      service.lastPosition.set({ lat: 1, lng: 2, accuracyM: 5, timestamp: now - 6 * 60_000 });
      expect(service.freshLastPosition()).toBeNull();
      vi.restoreAllMocks();
    });

    it('error web de permiso (code 1) devuelve denied sin reintentar', async () => {
      vi.mocked(Geolocation.checkPermissions).mockRejectedValue(new Error('no permissions api'));
      vi.mocked(Geolocation.getCurrentPosition).mockRejectedValue({ code: 1, message: 'User denied Geolocation' });
      expect(await service.getPosition()).toEqual({ status: 'denied' });
      expect(Geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
    });
  });

  describe('vibración', () => {
    it('un error de haptics se silencia', async () => {
      vi.mocked(Haptics.notification).mockRejectedValue(new Error('no existe en web'));
      vi.mocked(Haptics.impact).mockRejectedValue(new Error('no existe en web'));
      await expect(service.success()).resolves.toBeUndefined();
      await expect(service.warning()).resolves.toBeUndefined();
      await expect(service.selection()).resolves.toBeUndefined();
    });

    it('usa notification para success y warning, e impact para selection', async () => {
      await service.success();
      await service.warning();
      await service.selection();
      expect(Haptics.notification).toHaveBeenNthCalledWith(1, { type: 'SUCCESS' });
      expect(Haptics.notification).toHaveBeenNthCalledWith(2, { type: 'WARNING' });
      expect(Haptics.impact).toHaveBeenCalledWith({ style: 'LIGHT' });
    });
  });

  describe('red', () => {
    let listener: ((s: { connected: boolean }) => void) | undefined;
    let syncNow: ReturnType<typeof vi.spyOn>;
    let canSync: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      listener = undefined;
      vi.mocked(Network.getStatus).mockResolvedValue({ connected: true, connectionType: 'wifi' });
      vi.mocked(Network.addListener).mockImplementation(((_e: string, cb: typeof listener) => {
        listener = cb;
        return Promise.resolve({ remove: vi.fn() });
      }) as never);
      const connectivity = TestBed.inject(ConnectivityStore);
      syncNow = vi.spyOn(connectivity, 'syncNow').mockResolvedValue(2);
      canSync = vi.spyOn(connectivity, 'canSync').mockReturnValue(true);
    });

    it('al volver la red con cola, sincroniza solo y avisa', async () => {
      const network = TestBed.inject(NetworkStatus);
      await service.startNetworkMonitoring();
      listener?.({ connected: false });
      TestBed.tick();
      expect(network.realOnline()).toBe(false);

      listener?.({ connected: true });
      TestBed.tick();
      await vi.waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));
      expect(TestBed.inject(FeedbackService).ok).toHaveBeenCalledWith('2 reportes enviados');
    });

    it('no sincroniza si canSync es false', async () => {
      canSync.mockReturnValue(false);
      await service.startNetworkMonitoring();
      listener?.({ connected: false });
      TestBed.tick();
      listener?.({ connected: true });
      TestBed.tick();
      await Promise.resolve();
      expect(syncNow).not.toHaveBeenCalled();
    });

    it('apagar el simulador de «sin conexión» también sincroniza', async () => {
      const network = TestBed.inject(NetworkStatus);
      network.simulatedOffline.set(true);
      TestBed.tick();
      network.simulatedOffline.set(false);
      TestBed.tick();
      await vi.waitFor(() => expect(syncNow).toHaveBeenCalledTimes(1));
    });

    it('el aviso de sin conexión sale como mucho una vez cada 30 s', () => {
      const network = TestBed.inject(NetworkStatus);
      const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
      const toggle = (): void => {
        network.simulatedOffline.set(true);
        TestBed.tick();
        network.simulatedOffline.set(false);
        TestBed.tick();
      };
      toggle();
      toggle();
      expect(TestBed.inject(FeedbackService).pending).toHaveBeenCalledTimes(1);
      now.mockReturnValue(1_000_000 + 31_000);
      toggle();
      expect(TestBed.inject(FeedbackService).pending).toHaveBeenCalledTimes(2);
      now.mockRestore();
    });

    it('llamar dos veces a startNetworkMonitoring no duplica el listener', async () => {
      await service.startNetworkMonitoring();
      await service.startNetworkMonitoring();
      expect(Network.addListener).toHaveBeenCalledTimes(1);
      expect(Network.getStatus).toHaveBeenCalledTimes(1);
    });

    it('registra el listener antes de leer el estado', async () => {
      await service.startNetworkMonitoring();
      expect(vi.mocked(Network.addListener).mock.invocationCallOrder[0]).toBeLessThan(
        vi.mocked(Network.getStatus).mock.invocationCallOrder[0],
      );
    });
  });
});
