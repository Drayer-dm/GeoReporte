import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Camera, type MediaResult } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { Geolocation, type PositionOptions } from '@capacitor/geolocation';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { StatusBar, Style } from '@capacitor/status-bar';

import { ConnectivityStore } from '../state/connectivity.store';
import { NetworkStatus } from '../state/network-status';
import { localPhotoToBlob, shrinkPhoto } from '../storage/photo-codec';
import { formatSentCount } from '../utils/format';

import { FeedbackService } from './feedback.service';
import { PermissionPrimerService } from './permission-primer.service';

export type PhotoSource = 'camera' | 'gallery';

/** Nivel de permiso concedido: en Android 12+ el usuario puede dar solo ubicación aproximada. */
export type LocationLevel = 'precise' | 'approximate';
/** Estado compartido de la ubicación: lo escriben todas las peticiones de GPS y lo leen mapa y formulario. */
export type LocationStatus = 'unknown' | 'ok' | 'denied' | 'unavailable' | 'timeout';

export type PhotoResult =
  | { status: 'ok'; webPath: string; width: number; height: number; sizeBytes: number }
  | { status: 'cancelled' }
  | { status: 'denied' }
  | { status: 'unavailable'; reason: string };

export type PositionResult =
  | { status: 'ok'; lat: number; lng: number; accuracyM: number; timestamp: number; level: LocationLevel }
  | { status: 'denied' }
  | { status: 'unavailable'; reason: string }
  | { status: 'timeout' };

export interface LastPosition {
  lat: number;
  lng: number;
  accuracyM: number;
  timestamp: number;
}

/** Calidad JPEG y lado máximo de la foto de evidencia: bajan el peso sin perder lo que se ve en pantalla. */
const PHOTO_QUALITY = 70;
const PHOTO_MAX_SIDE_PX = 1280;
/** Tiempo máximo para medir la imagen antes de rendirse (queda 0×0). */
const MEASURE_TIMEOUT_MS = 4000;

/** Una posición más vieja que esto no sirve como respaldo del formulario. */
const LAST_POSITION_MAX_AGE_MS = 5 * 60_000;
/** Mínimo entre dos avisos de «Sin conexión». */
const OFFLINE_NOTICE_GAP_MS = 30_000;

const HIGH_ACCURACY: PositionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 };
const LOW_ACCURACY: PositionOptions = { enableHighAccuracy: false, timeout: 8000 };
/** Con permiso solo aproximado: sin alta precisión, para no provocar un segundo diálogo de permiso preciso. */
const APPROXIMATE: PositionOptions = { enableHighAccuracy: false, timeout: 10_000, maximumAge: 30_000 };

/** Códigos de error del plugin de cámara (README, sección Errors). */
const CAMERA_CANCEL_CODES = new Set(['OS-PLUG-CAMR-0006', 'OS-PLUG-CAMR-0013', 'OS-PLUG-CAMR-0020']);
const CAMERA_DENIED_CODES = new Set(['OS-PLUG-CAMR-0003', 'OS-PLUG-CAMR-0005']);
const CAMERA_NO_DEVICE_CODE = 'OS-PLUG-CAMR-0007';

/** Códigos de error del plugin de ubicación (README, sección Errors). */
const GEO_SERVICES_OFF_CODE = 'OS-PLUG-GLOC-0007';
const GEO_DENIED_CODES = new Set(['OS-PLUG-GLOC-0003', 'OS-PLUG-GLOC-0008']);
const GEO_TIMEOUT_CODES = new Set(['OS-PLUG-GLOC-0010']);
// 0009: el usuario rechazó activar la ubicación del sistema; el permiso de la app sigue concedido.
const GEO_UNAVAILABLE_CODES = new Set([
  GEO_SERVICES_OFF_CODE,
  'OS-PLUG-GLOC-0009',
  'OS-PLUG-GLOC-0017',
  'OS-PLUG-GLOC-0018',
]);

interface GeoPermissionState {
  location: string;
  coarseLocation: string;
}
const isPrompt = (state: string): boolean => state === 'prompt' || state === 'prompt-with-rationale';
/** En Android 12+ basta con la ubicación aproximada (coarseLocation). */
const isGranted = (s: GeoPermissionState): boolean => s.location === 'granted' || s.coarseLocation === 'granted';

interface ErrorLike {
  code?: unknown;
  message?: unknown;
}

function errorInfo(e: unknown): { code: string | number | undefined; message: string } {
  const err = (typeof e === 'object' && e !== null ? e : {}) as ErrorLike;
  const code = typeof err.code === 'string' || typeof err.code === 'number' ? err.code : undefined;
  const message = typeof err.message === 'string' ? err.message : typeof e === 'string' ? e : '';
  return { code, message };
}

function parseResolution(resolution: string | undefined): { width: number; height: number } | null {
  const m = /^(\d+)x(\d+)$/i.exec(resolution ?? '');
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

/** Rutas que se pueden leer sin salir a la red: blob o archivo de Capacitor. */
const isLocalPhoto = (webPath: string): boolean =>
  webPath.startsWith('blob:') || webPath.includes('/_capacitor_file_/');

/**
 * Fachada única de los periféricos (cámara, GPS, red, vibración, barra de estado).
 * Los componentes no importan plugins de Capacitor: pasan por aquí. Ningún método lanza
 * errores hacia la interfaz; devuelven un resultado tipado.
 */
@Injectable({ providedIn: 'root' })
export class PeripheralsService {
  private readonly network = inject(NetworkStatus);
  private readonly connectivity = inject(ConnectivityStore);
  private readonly feedback = inject(FeedbackService);
  private readonly primer = inject(PermissionPrimerService);

  /** Última posición GPS buena. Para usarla como respaldo, mejor `freshLastPosition()`. */
  readonly lastPosition = signal<LastPosition | null>(null);
  /** Resultado de la última petición de ubicación, compartido entre el mapa y el formulario. */
  readonly locationStatus = signal<LocationStatus>('unknown');
  /** Nivel de permiso con el que se obtuvo la última posición. */
  readonly locationLevel = signal<LocationLevel | null>(null);

  private monitoring = false;
  private listenerFired = false;
  private prevOnline = this.network.online();
  private lastOfflineNoticeAt = 0;
  private positionInFlight: Promise<PositionResult> | null = null;

  constructor() {
    // Único punto de la sincronización automática: cubre la red real y el simulador del menú.
    effect(() => {
      const online = this.network.online();
      untracked(() => {
        const was = this.prevOnline;
        this.prevOnline = online;
        if (!was && online) {
          void this.autoSync();
        } else if (was && !online) {
          this.notifyOffline();
        }
      });
    });
  }

  // ---------------------------------------------------------------- Cámara

  /**
   * Limitación conocida: si Android mata la app mientras la cámara está abierta, la captura se pierde
   * (la API takePhoto/chooseFromGallery no la recupera). Mitigarlo exige persistir el borrador; queda
   * para la fase de caché offline.
   */
  async takeEvidencePhoto(source: PhotoSource): Promise<PhotoResult> {
    try {
      // La galería usa el selector del sistema y no necesita el permiso de cámara.
      if (source === 'camera' && (await this.ensureCameraPermission()) === 'denied') {
        return { status: 'denied' };
      }
      const options = {
        quality: PHOTO_QUALITY,
        targetWidth: PHOTO_MAX_SIDE_PX,
        targetHeight: PHOTO_MAX_SIDE_PX,
        correctOrientation: true,
        includeMetadata: true,
      };
      const media: MediaResult | undefined =
        source === 'camera'
          ? await Camera.takePhoto({ ...options, saveToGallery: false })
          : (await Camera.chooseFromGallery(options)).results[0];
      if (!media) {
        return { status: 'cancelled' };
      }
      return await this.buildPhotoResult(media);
    } catch (e) {
      return this.classifyCameraError(e);
    }
  }

  /**
   * Libera la memoria de una foto descartada. Solo las URLs `blob:` (fotos reducidas y capturas web)
   * ocupan memoria; los archivos de la cámara nativa están en la caché de la app y el sistema los limpia.
   */
  releasePhoto(webPath?: string): void {
    if (!webPath?.startsWith('blob:')) {
      return;
    }
    try {
      URL.revokeObjectURL(webPath);
    } catch {
      // nada que liberar
    }
  }

  /** checkPermissions → requestPermissions si hace falta. En web puede no estar implementado: se sigue adelante. */
  private async ensureCameraPermission(): Promise<'granted' | 'denied'> {
    try {
      let state = await Camera.checkPermissions();
      if (state.camera === 'prompt' || state.camera === 'prompt-with-rationale') {
        // Aviso previo, solo con el permiso sin decidir. Si checkPermissions falla (web) ni se llega aquí.
        await this.primer.explainOnce('camera');
        state = await Camera.requestPermissions({ permissions: ['camera'] });
      }
      // Tras un primer «No permitir» Android responde 'prompt-with-rationale', no 'denied': seguir adelante
      // haría que el plugin mostrara el diálogo otra vez. Solo cuenta el permiso realmente concedido.
      return state.camera === 'granted' || state.camera === 'limited' ? 'granted' : 'denied';
    } catch {
      return 'granted';
    }
  }

  private classifyCameraError(e: unknown): PhotoResult {
    const { code, message } = errorInfo(e);
    // Nativo: código estructurado. Web: CapacitorException('User cancelled photos app') sin código.
    if ((typeof code === 'string' && CAMERA_CANCEL_CODES.has(code)) || /cancel/i.test(message)) {
      return { status: 'cancelled' };
    }
    if (typeof code === 'string' && CAMERA_DENIED_CODES.has(code)) {
      return { status: 'denied' };
    }
    if (code === CAMERA_NO_DEVICE_CODE) {
      return { status: 'unavailable', reason: 'No hay cámara disponible' };
    }
    if (/denied|permission|not\s?allowed/i.test(message)) {
      return { status: 'denied' };
    }
    return { status: 'unavailable', reason: message || 'No se pudo abrir la cámara' };
  }

  /** Usa los metadatos del plugin; solo si faltan mide la imagen (resolución) o el archivo (peso). */
  private async buildPhotoResult(media: MediaResult): Promise<PhotoResult> {
    const webPath = media.webPath;
    if (!webPath) {
      return { status: 'unavailable', reason: 'La foto no devolvió una ruta' };
    }
    const resolution = parseResolution(media.metadata?.resolution);
    if (!resolution || Math.max(resolution.width, resolution.height) > PHOTO_MAX_SIDE_PX) {
      const reduced = await this.reducePhoto(webPath);
      if (reduced) {
        return reduced;
      }
    }
    const metaSize = media.metadata?.size;
    const [size, bytes] = await Promise.all([
      resolution ?? this.measureImage(webPath),
      typeof metaSize === 'number' && metaSize > 0 ? metaSize : this.measureBytes(webPath),
    ]);
    return { status: 'ok', webPath, width: size.width, height: size.height, sizeBytes: bytes };
  }

  /**
   * Aplica el límite de tamaño en la app: en Android el plugin ignora `targetWidth`/`targetHeight` al
   * tomar la foto. Devuelve null si la foto ya cabe o no se puede reducir (se usa la original).
   */
  private async reducePhoto(webPath: string): Promise<PhotoResult | null> {
    if (!isLocalPhoto(webPath)) {
      return null;
    }
    try {
      const photo = await shrinkPhoto(await localPhotoToBlob(webPath), PHOTO_MAX_SIDE_PX, PHOTO_QUALITY / 100);
      if (!photo) {
        return null;
      }
      const reducedPath = URL.createObjectURL(photo.blob);
      this.releasePhoto(webPath);
      return {
        status: 'ok',
        webPath: reducedPath,
        width: photo.width,
        height: photo.height,
        sizeBytes: photo.blob.size,
      };
    } catch {
      return null;
    }
  }

  /** Ancho y alto cargando la imagen. Si falla, 0×0. */
  private measureImage(webPath: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve) => {
      const fail = { width: 0, height: 0 };
      try {
        const img = new Image();
        const timer = setTimeout(() => resolve(fail), MEASURE_TIMEOUT_MS);
        img.onload = (): void => {
          clearTimeout(timer);
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        };
        img.onerror = (): void => {
          clearTimeout(timer);
          resolve(fail);
        };
        img.src = webPath;
      } catch {
        resolve(fail);
      }
    });
  }

  /** Peso en bytes con fetch, solo para rutas locales (blob o archivo de Capacitor). Si falla, 0. */
  private async measureBytes(webPath: string): Promise<number> {
    if (!isLocalPhoto(webPath)) {
      return 0;
    }
    try {
      const blob = await fetch(webPath).then((r) => (r.ok ? r.blob() : null));
      return blob?.size ?? 0;
    } catch {
      return 0;
    }
  }

  // ------------------------------------------------------------- Ubicación

  /** Solo consulta: no pide ningún permiso. Cuenta la ubicación aproximada como concedida. */
  async hasLocationPermission(): Promise<boolean> {
    try {
      const state = await Geolocation.checkPermissions();
      if (isGranted(state)) {
        return true;
      }
      if (state.location === 'denied' && state.coarseLocation === 'denied') {
        this.locationStatus.set('denied');
      }
    } catch {
      // sin API de permisos (web): no se sabe, así que no se asume
    }
    return false;
  }

  /** La última posición buena, solo si tiene menos de 5 minutos. */
  freshLastPosition(): LastPosition | null {
    const last = this.lastPosition();
    return last && Date.now() - last.timestamp <= LAST_POSITION_MAX_AGE_MS ? last : null;
  }

  /** Si ya hay una petición en curso devuelve esa misma promesa (nada de diálogos ni lecturas duplicadas). */
  getPosition(): Promise<PositionResult> {
    this.positionInFlight ??= this.resolvePosition().finally(() => {
      this.positionInFlight = null;
    });
    return this.positionInFlight;
  }

  private async resolvePosition(): Promise<PositionResult> {
    const { blocked, level } = await this.ensureLocationPermission();
    let result: PositionResult;
    if (blocked) {
      result = blocked;
    } else if (level === 'approximate') {
      result = await this.readPosition(APPROXIMATE, level);
    } else {
      result = await this.readPosition(HIGH_ACCURACY, level);
      if (result.status === 'timeout') {
        // Un solo reintento con baja precisión (red/WiFi), que responde más rápido bajo techo.
        result = await this.readPosition(LOW_ACCURACY, level);
      }
    }
    this.locationStatus.set(result.status === 'ok' ? 'ok' : result.status);
    return result;
  }

  /** `blocked` trae un resultado si el GPS no se puede usar; null si se puede seguir. */
  private async ensureLocationPermission(): Promise<{ blocked: PositionResult | null; level: LocationLevel }> {
    try {
      let state = await Geolocation.checkPermissions();
      if (!isGranted(state) && (isPrompt(state.location) || isPrompt(state.coarseLocation))) {
        // Aviso previo, solo con el permiso sin decidir. Si checkPermissions falla (web) ni se llega aquí.
        await this.primer.explainOnce('location');
        state = await Geolocation.requestPermissions({ permissions: ['location'] });
      }
      if (!isGranted(state)) {
        return { blocked: { status: 'denied' }, level: 'precise' };
      }
      return { blocked: null, level: state.location === 'granted' ? 'precise' : 'approximate' };
    } catch (e) {
      // GPS del sistema apagado: getCurrentPosition muestra el diálogo nativo para activarlo.
      if (errorInfo(e).code === GEO_SERVICES_OFF_CODE) {
        return { blocked: null, level: 'precise' };
      }
      // En web checkPermissions/requestPermissions pueden no existir: getCurrentPosition pedirá el permiso.
      // En nativo un fallo aquí sí es definitivo.
      return { blocked: Capacitor.isNativePlatform() ? this.classifyGeoError(e) : null, level: 'precise' };
    }
  }

  private async readPosition(options: PositionOptions, level: LocationLevel): Promise<PositionResult> {
    try {
      const pos = await Geolocation.getCurrentPosition(options);
      const result: PositionResult = {
        status: 'ok',
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracyM: pos.coords.accuracy,
        timestamp: pos.timestamp,
        level,
      };
      this.lastPosition.set({
        lat: result.lat,
        lng: result.lng,
        accuracyM: result.accuracyM,
        timestamp: result.timestamp,
      });
      this.locationLevel.set(level);
      return result;
    } catch (e) {
      return this.classifyGeoError(e);
    }
  }

  private classifyGeoError(e: unknown): PositionResult {
    const { code, message } = errorInfo(e);
    // Web: GeolocationPositionError con code numérico 1/2/3. Nativo: códigos 'OS-PLUG-GLOC-xxxx'.
    if (code === 1 || (typeof code === 'string' && GEO_DENIED_CODES.has(code))) {
      return { status: 'denied' };
    }
    if (code === 3 || (typeof code === 'string' && GEO_TIMEOUT_CODES.has(code)) || /time(d)?\s?out/i.test(message)) {
      return { status: 'timeout' };
    }
    if (code === 2 || (typeof code === 'string' && GEO_UNAVAILABLE_CODES.has(code))) {
      return { status: 'unavailable', reason: message || 'Ubicación no disponible' };
    }
    if (/denied|not\s?allowed/i.test(message)) {
      return { status: 'denied' };
    }
    return { status: 'unavailable', reason: message || 'Ubicación no disponible' };
  }

  // ------------------------------------------------------------------ Red

  /** Escucha los cambios de la red real y después lee su estado actual. Es seguro llamarlo varias veces. */
  async startNetworkMonitoring(): Promise<void> {
    if (this.monitoring) {
      return;
    }
    this.monitoring = true;
    // Primero el listener: un cambio entre getStatus y addListener se perdería.
    try {
      await Network.addListener('networkStatusChange', (status) => {
        this.listenerFired = true;
        this.network.realOnline.set(status.connected);
      });
    } catch {
      // sin plugin: no hay cambios que escuchar
    }
    try {
      const status = await Network.getStatus();
      // Si el listener ya informó algo más reciente, no se pisa con esta lectura.
      if (!this.listenerFired) {
        this.network.realOnline.set(status.connected);
      }
    } catch {
      // sin plugin: se asume en línea
    }
  }

  private notifyOffline(): void {
    const now = Date.now();
    if (now - this.lastOfflineNoticeAt < OFFLINE_NOTICE_GAP_MS) {
      return;
    }
    this.lastOfflineNoticeAt = now;
    void this.feedback.pending('Sin conexión: los reportes quedarán en cola');
  }

  /** Sincroniza la cola al recuperar internet (no hace nada si no hay cola o ya se está sincronizando). */
  private async autoSync(): Promise<void> {
    if (!this.connectivity.canSync()) {
      return;
    }
    try {
      const n = await this.connectivity.syncNow();
      if (n > 0) {
        void this.feedback.ok(formatSentCount(n));
      }
    } catch {
      void this.feedback.error('No se pudo sincronizar');
    }
  }

  // ------------------------------------------------------------ Vibración

  success(): Promise<void> {
    return this.haptic(() => Haptics.notification({ type: NotificationType.Success }));
  }

  warning(): Promise<void> {
    return this.haptic(() => Haptics.notification({ type: NotificationType.Warning }));
  }

  selection(): Promise<void> {
    return this.haptic(() => Haptics.impact({ style: ImpactStyle.Light }));
  }

  /** En web no existe la vibración: cualquier fallo se ignora. */
  private async haptic(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch {
      // en silencio
    }
  }

  // -------------------------------------------------------- Barra de estado

  async configureStatusBar(): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    try {
      // Style.Light = texto oscuro para fondos claros.
      await StatusBar.setStyle({ style: Style.Light });
      // ÚNICO lugar donde se permite este hex: es el lienzo del tema (--gr-canvas) y la API
      // nativa de la barra de estado no puede leer variables CSS.
      await StatusBar.setBackgroundColor({ color: '#f7f6f2' });
    } catch {
      // plataforma sin soporte (p. ej. Android con barra transparente): se deja el valor por defecto
    }
  }
}
