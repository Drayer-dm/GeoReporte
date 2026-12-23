import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  type OnInit,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, type ValidatorFn, Validators } from '@angular/forms';
import {
  IonButton,
  IonChip,
  IonIcon,
  IonInput,
  IonSelect,
  IonSelectOption,
  IonSkeletonText,
  IonSpinner,
  IonTextarea,
} from '@ionic/angular';
import { distinctUntilChanged, filter, map, startWith, switchMap } from 'rxjs';

import { type Coords, coordsKey, GeocodingService } from '../../core/api/geocoding.service';
import { WeatherService } from '../../core/api/weather.service';
import { toApiError } from '../../core/http/api-error';
import { DESCRIPTION_MAX, TITLE_MAX } from '../../core/models/report-limits';
import { CATEGORY_META, CATEGORY_ORDER, PRIORITY_META, PRIORITY_ORDER } from '../../core/models/report-meta';
import type { Report, ReportCategory, ReportPriority } from '../../core/models/report.model';
import { FeedbackService } from '../../core/services/feedback.service';
import {
  type LocationLevel,
  PeripheralsService,
  type PhotoResult,
  type PhotoSource,
} from '../../core/services/peripherals.service';
import { NetworkStatus } from '../../core/state/network-status';
import { ReportsStore } from '../../core/state/reports.store';
import { formatCoords, formatDimensions, formatFileSize } from '../../core/utils/format';
import { PlaceInfoComponent } from '../place-info/place-info.component';

/** Como Validators.required, pero un título de solo espacios también cuenta como vacío. */
const requiredText: ValidatorFn = (c) => (String(c.value ?? '').trim() ? null : { required: true });

/** Estado de la sección «Evidencia». */
export type PhotoState =
  | { status: 'capturing' }
  | { status: 'none' }
  | { status: 'ok'; webPath: string; width: number; height: number; sizeBytes: number }
  | { status: 'denied' }
  | { status: 'unavailable' };

export type LocationFallbackReason = 'denied' | 'timeout' | 'unavailable';

/** De dónde sale el punto de respaldo; null si es la posición por defecto o un reporte ya guardado. */
export type LocationFallbackSource = 'lastKnown' | 'mapCenter';

/** Estado de la sección «Ubicación». `reason` es null cuando se muestra un reporte ya guardado. */
export type LocationState =
  | { status: 'locating' }
  | { status: 'ok'; lat: number; lng: number; accuracyM: number; level: LocationLevel }
  | {
      status: 'fallback';
      lat: number;
      lng: number;
      reason: LocationFallbackReason | null;
      source: LocationFallbackSource | null;
    };

const FALLBACK_SOURCE_TEXT: Record<LocationFallbackSource, string> = {
  lastKnown: 'última conocida',
  mapCenter: 'centro del mapa',
};

const FALLBACK_REASON_TEXT: Record<LocationFallbackReason, string> = {
  denied: 'sin permiso',
  timeout: 'sin señal',
  unavailable: 'no disponible',
};
/** Clave de la posición para el clima: ~1 km (2 decimales). */
const weatherKey = (c: Coords): string => `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`;

/** Umbrales de precisión del GPS (m): hasta 20 buena, hasta 100 regular, más es baja. */
const ACCURACY_GOOD_M = 20;
const ACCURACY_FAIR_M = 100;

/**
 * Formulario de «reporte rápido», para crear y editar. La foto y el GPS llegan de PeripheralsService;
 * el envío va por ReportsStore: a la API REST con red, o a la cola persistente sin ella.
 */
@Component({
  selector: 'gr-quick-report',
  templateUrl: 'quick-report.component.html',
  styleUrl: 'quick-report.component.scss',
  imports: [
    ReactiveFormsModule,
    IonButton,
    IonChip,
    IonIcon,
    IonInput,
    IonSelect,
    IonSelectOption,
    IonSkeletonText,
    IonSpinner,
    IonTextarea,
    PlaceInfoComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickReportComponent implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly store = inject(ReportsStore);
  private readonly feedback = inject(FeedbackService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly peripherals = inject(PeripheralsService);
  private readonly geocoding = inject(GeocodingService);
  private readonly weather = inject(WeatherService);
  private readonly network = inject(NetworkStatus);

  readonly presetCategory = input<ReportCategory | null>(null);
  readonly online = input(true);
  /** Si viene un reporte, el formulario funciona en modo edición. */
  readonly editing = input<Report | null>(null);

  readonly saved = output<Report>();
  readonly categoryChange = output<ReportCategory | null>();

  protected readonly categories = CATEGORY_ORDER;
  protected readonly meta = CATEGORY_META;
  protected readonly priorities = PRIORITY_ORDER;
  protected readonly priorityMeta = PRIORITY_META;
  protected readonly titleMax = TITLE_MAX;
  protected readonly descriptionMax = DESCRIPTION_MAX;

  protected readonly form = this.fb.group({
    category: this.fb.control<ReportCategory | null>(null, Validators.required),
    title: this.fb.control('', Validators.maxLength(TITLE_MAX)),
    description: this.fb.control('', Validators.maxLength(DESCRIPTION_MAX)),
    priority: this.fb.control<ReportPriority>('media'),
  });

  private readonly editingId = computed(() => this.editing()?.id ?? null);

  protected readonly photo = signal<PhotoState>({ status: 'none' });
  private readonly live = signal<LocationState>({ status: 'locating' });
  /** Se incrementan en cada petición para descartar respuestas viejas (p. ej. dos toques en «Repetir»). */
  private photoSeq = 0;
  private locationSeq = 0;
  /** Se incrementa en reset(): un envío en vuelo que ve otro valor al volver sabe que se descartó el borrador. */
  private generation = 0;
  protected readonly sending = signal(false);
  protected readonly detailsOpen = signal(false);

  protected readonly category = toSignal(
    this.form.controls.category.valueChanges.pipe(startWith(this.form.controls.category.value)),
    { initialValue: null },
  );
  /** En edición se muestra el sitio ya guardado (no se vuelve a pedir el GPS). */
  protected readonly location = computed<LocationState>(() => {
    const r = this.editing();
    if (!r) {
      return this.live();
    }
    return r.accuracyM === null
      ? { status: 'fallback', lat: r.lat, lng: r.lng, reason: null, source: null }
      : { status: 'ok', lat: r.lat, lng: r.lng, accuracyM: r.accuracyM, level: 'precise' };
  });
  protected readonly coordsText = computed(() => {
    const loc = this.location();
    return loc.status === 'locating' ? '' : formatCoords(loc.lat, loc.lng);
  });
  /** Coordenadas a enriquecer: solo en modo nuevo y con posición ya resuelta (en edición no se consulta nada). */
  private readonly queryCoords = computed<Coords | null>(() => {
    if (this.editing()) {
      return null;
    }
    const live = this.live();
    return live.status === 'locating' ? null : { lat: live.lat, lng: live.lng };
  });
  private readonly coords$ = toObservable(this.queryCoords).pipe(filter((c): c is Coords => c !== null));
  /** Dirección: debounce + switchMap viven en GeocodingService.addressStream. */
  private readonly addressState = toSignal(this.geocoding.addressStream(this.coords$), { initialValue: null });
  /** Clima: una consulta por posición redondeada (~1 km); si el punto cambia, se cancela la anterior. */
  private readonly weatherState = toSignal(
    this.coords$.pipe(
      distinctUntilChanged((a, b) => weatherKey(a) === weatherKey(b)),
      switchMap((c) => {
        const key = weatherKey(c);
        return this.weather.currentFor(c.lat, c.lng).pipe(
          map((w) => ({ key, loading: false, w })),
          startWith({ key, loading: true, w: null }),
        );
      }),
    ),
    { initialValue: null },
  );
  /** Solo valen los resultados de la posición actual (descarta los de una posición anterior). */
  private readonly currentAddress = computed(() => {
    const s = this.addressState();
    const c = this.queryCoords();
    return s && c && s.key === coordsKey(c) ? s : null;
  });
  private readonly currentWeather = computed(() => {
    const s = this.weatherState();
    const c = this.queryCoords();
    return s && c && s.key === weatherKey(c) ? s : null;
  });
  protected readonly showPlace = computed(() => this.editing() !== null || this.queryCoords() !== null);
  /** Sin red y sin dirección ya resuelta (ni en caché) para esta posición: queda pendiente y no se envía address. */
  protected readonly offlineNew = computed(
    () => this.editing() === null && !this.network.online() && this.currentAddress()?.status !== 'ok',
  );
  protected readonly placeAddress = computed(() => {
    const r = this.editing();
    if (r) {
      return r.address;
    }
    const s = this.currentAddress();
    return s?.status === 'ok' ? s.address : null;
  });
  protected readonly placeAddressLoading = computed(
    () => this.editing() === null && (this.currentAddress()?.status ?? 'loading') === 'loading',
  );
  protected readonly placeTemp = computed(() => {
    const r = this.editing();
    return r ? (r.tempC ?? null) : (this.currentWeather()?.w?.tempC ?? null);
  });
  protected readonly placeWeatherCode = computed(() => {
    const r = this.editing();
    return r ? (r.weatherCode ?? null) : (this.currentWeather()?.w?.weatherCode ?? null);
  });
  protected readonly placeIsDay = computed(() => this.currentWeather()?.w?.isDay ?? true);
  protected readonly placeWeatherLoading = computed(
    () => this.editing() === null && (this.currentWeather()?.loading ?? true),
  );
  protected readonly accuracyDot = computed(() => {
    const loc = this.location();
    if (loc.status !== 'ok') {
      return 'gr-dot--pending';
    }
    if (loc.accuracyM <= ACCURACY_GOOD_M) {
      return 'gr-dot--ok';
    }
    return loc.accuracyM <= ACCURACY_FAIR_M ? 'gr-dot--pending' : 'gr-dot--error';
  });
  protected readonly accuracyRounded = computed(() => {
    const loc = this.location();
    return loc.status === 'ok' ? Math.round(loc.accuracyM) : 0;
  });
  protected readonly lowAccuracy = computed(() => {
    const loc = this.location();
    return loc.status === 'ok' && loc.accuracyM > ACCURACY_FAIR_M;
  });
  protected readonly approximateGps = computed(() => {
    const loc = this.location();
    return loc.status === 'ok' && loc.level === 'approximate';
  });
  protected readonly fallbackText = computed(() => {
    const loc = this.location();
    return loc.status === 'fallback' && loc.reason ? FALLBACK_REASON_TEXT[loc.reason] : '';
  });
  protected readonly fallbackSourceText = computed(() => {
    const loc = this.location();
    return loc.status === 'fallback' && loc.source ? FALLBACK_SOURCE_TEXT[loc.source] : '';
  });
  protected readonly photoDims = computed(() => {
    const p = this.photo();
    return p.status === 'ok' ? formatDimensions(p.width, p.height) : '';
  });
  protected readonly photoSize = computed(() => {
    const p = this.photo();
    return p.status === 'ok' ? formatFileSize(p.sizeBytes) : '';
  });
  protected readonly titlePlaceholder = computed(() => {
    const c = this.category();
    return c ? CATEGORY_META[c].label : 'Ej.: Bache frente al paradero';
  });

  constructor() {
    // Categoría preseleccionada (filtro activo del mapa): su setValue también emite categoryChange al iniciar.
    effect(() => {
      const preset = this.presetCategory();
      const ctrl = this.form.controls.category;
      if (preset !== null && ctrl.value === null) {
        ctrl.setValue(preset);
      }
    });

    // Modo edición: precarga el reporte y exige título (solo en este modo).
    // Depende solo del id: si retry/syncPending recrean el objeto no se pisa lo escrito.
    effect(() => {
      const id = this.editingId();
      const title = this.form.controls.title;
      if (id === null) {
        title.setValidators(Validators.maxLength(TITLE_MAX));
        title.updateValueAndValidity({ emitEvent: false });
        return;
      }
      title.setValidators([requiredText, Validators.maxLength(TITLE_MAX)]);
      if (this.form.dirty) {
        title.updateValueAndValidity({ emitEvent: false });
        return;
      }
      const r = untracked(() => this.editing());
      if (r === null) {
        return;
      }
      this.form.reset({
        category: r.category,
        title: r.title,
        description: r.description,
        priority: r.priority ?? 'media',
      });
      this.photo.set(
        r.photoUrl ? { status: 'ok', webPath: r.photoUrl, width: 0, height: 0, sizeBytes: 0 } : { status: 'none' },
      );
      this.detailsOpen.set(true);
    });

    this.form.controls.category.valueChanges.pipe(takeUntilDestroyed()).subscribe((c) => this.categoryChange.emit(c));
  }

  ngOnInit(): void {
    if (this.editing()) {
      return;
    }
    void this.startNewReport();
  }

  /** Primero la cámara y, al volver (con cualquier resultado), el GPS; mientras tanto la ubicación queda en «locating». */
  private async startNewReport(): Promise<void> {
    const generation = this.generation;
    await this.capture('camera');
    if (generation !== this.generation) {
      return;
    }
    await this.refreshLocation();
  }

  isSaving(): boolean {
    return this.sending();
  }

  isDirty(): boolean {
    const editing = this.editing();
    if (editing) {
      return this.form.dirty || this.currentPhotoUrl() !== editing.photoUrl;
    }
    return this.photo().status === 'ok' || this.form.dirty;
  }

  reset(): void {
    const preset = this.presetCategory();
    this.form.reset({ category: preset, title: '', description: '', priority: 'media' });
    // Se invalidan las peticiones en vuelo: nada debe reabrir la cámara ni pisar el estado tras descartar.
    this.photoSeq++;
    this.locationSeq++;
    this.generation++;
    // Una foto que no se guardó en un reporte se libera (al guardar, submit la quita del estado antes de llamar aquí).
    this.discardPhoto(this.photo());
    this.photo.set({ status: 'none' });
    this.detailsOpen.set(false);
    this.sending.set(false);
  }

  /** Ruta de la última foto guardada en un reporte: nunca se libera al destruir. */
  private savedPhotoUrl: string | undefined;

  /** Al salir sin guardar (p. ej. «Salir» desde la edición), la foto nueva se libera. */
  private readonly releaseOnDestroy = inject(DestroyRef).onDestroy(() => {
    const p = this.photo();
    if (p.status === 'ok' && p.webPath !== this.savedPhotoUrl) {
      this.discardPhoto(p);
    }
  });

  private currentPhotoUrl(): string | undefined {
    const p = this.photo();
    return p.status === 'ok' ? p.webPath : undefined;
  }

  /** Libera una foto sin guardar. La de un reporte existente (modo edición) no se toca hasta guardar. */
  private discardPhoto(p: PhotoState): void {
    if (p.status === 'ok' && p.webPath !== this.editing()?.photoUrl) {
      this.peripherals.releasePhoto(p.webPath);
    }
  }

  private toPhotoState(result: PhotoResult): PhotoState {
    switch (result.status) {
      case 'ok':
        return result;
      case 'denied':
        return { status: 'denied' };
      case 'unavailable':
        return { status: 'unavailable' };
      case 'cancelled':
        return { status: 'none' };
    }
  }

  /** Abre la cámara o la galería. Cancelar deja la sección en «Tomar foto» (o con la foto anterior si había). */
  protected async capture(source: PhotoSource): Promise<void> {
    const previous = this.photo();
    const seq = ++this.photoSeq;
    this.photo.set({ status: 'capturing' });
    const result = await this.peripherals.takeEvidencePhoto(source);
    if (seq !== this.photoSeq) {
      // Respuesta vieja (se descartó el borrador o hubo otra captura): su foto nadie la va a usar.
      if (result.status === 'ok') {
        this.peripherals.releasePhoto(result.webPath);
      }
      return;
    }
    if (previous.status === 'ok') {
      if (result.status === 'ok') {
        // «Repetir» con éxito: se libera la foto anterior.
        if (result.webPath !== previous.webPath) {
          this.discardPhoto(previous);
        }
      } else {
        // Cancelar o fallar no borra la foto buena.
        this.photo.set(previous);
        if (result.status !== 'cancelled') {
          void this.feedback.info('No se pudo abrir la cámara; se mantiene la foto anterior', 'camera-outline');
        }
        return;
      }
    }
    this.photo.set(this.toPhotoState(result));
  }

  protected removePhoto(): void {
    this.photoSeq++;
    this.discardPhoto(this.photo());
    this.photo.set({ status: 'none' });
  }

  protected selectCategory(c: ReportCategory): void {
    void this.peripherals.selection();
    const ctrl = this.form.controls.category;
    ctrl.setValue(c);
    ctrl.markAsDirty();
    ctrl.markAsTouched();
  }

  /**
   * Pide el GPS. Si falla, usa como respaldo (en este orden) la última posición de menos de 5 minutos,
   * el centro del mapa o la posición por defecto del store.
   */
  protected async refreshLocation(): Promise<void> {
    const seq = ++this.locationSeq;
    this.live.set({ status: 'locating' });
    const result = await this.peripherals.getPosition();
    if (seq !== this.locationSeq) {
      return;
    }
    if (result.status === 'ok') {
      this.store.setUserPosition({ lat: result.lat, lng: result.lng, accuracyM: result.accuracyM });
      this.live.set({
        status: 'ok',
        lat: result.lat,
        lng: result.lng,
        accuracyM: result.accuracyM,
        level: result.level,
      });
      return;
    }
    const reason: LocationFallbackReason =
      result.status === 'denied' ? 'denied' : result.status === 'timeout' ? 'timeout' : 'unavailable';
    this.live.set({ status: 'fallback', ...this.fallbackPoint(), reason });
  }

  private fallbackPoint(): { lat: number; lng: number; source: LocationFallbackSource | null } {
    const last = this.peripherals.freshLastPosition();
    if (last) {
      return { lat: last.lat, lng: last.lng, source: 'lastKnown' };
    }
    const center = this.store.mapCenter();
    if (center) {
      return { lat: center.lat, lng: center.lng, source: 'mapCenter' };
    }
    const user = this.store.userPosition();
    return { lat: user.lat, lng: user.lng, source: null };
  }

  protected titleErrorText(): string {
    const title = this.form.controls.title;
    if (title.hasError('required')) {
      return 'Escribe un título';
    }
    return title.hasError('maxlength') ? `Máximo ${TITLE_MAX} caracteres` : '';
  }

  protected showError(): boolean {
    const c = this.form.controls.category;
    return c.invalid && c.touched;
  }

  protected async submit(): Promise<void> {
    if (this.sending()) {
      return;
    }
    if (this.form.invalid) {
      void this.peripherals.warning();
      this.form.markAllAsTouched();
      this.form.updateValueAndValidity();
      // El mensaje aparece en el siguiente dibujado: buscarlo antes lo dejaría oculto bajo el pie fijo.
      afterNextRender(
        {
          read: () =>
            this.host.nativeElement
              .querySelector('.field-error')
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
        },
        { injector: this.injector },
      );
      return;
    }
    const { category, title, description, priority } = this.form.getRawValue();
    if (category === null) {
      return;
    }
    const editing = this.editing();
    const generation = this.generation;
    this.sending.set(true);
    try {
      if (editing) {
        const photoUrl = this.currentPhotoUrl();
        this.savedPhotoUrl = photoUrl;
        const photoChanged = photoUrl !== editing.photoUrl;
        const { report: updated, synced } = await this.store.update(editing.id, {
          category,
          title: title.trim(),
          description,
          priority,
          ...(photoChanged ? { photoUrl: photoUrl ?? null } : {}),
        });
        this.form.markAsPristine();
        if (updated) {
          // El store ya copió la foto nueva a la cola: la ruta local y la foto anterior ya no se usan.
          if (photoChanged) {
            this.peripherals.releasePhoto(editing.photoUrl);
            this.peripherals.releasePhoto(photoUrl);
          }
          void this.peripherals.success();
          void this.feedback.ok('Cambios guardados');
          void synced;
          this.saved.emit(updated);
        }
        return;
      }
      const loc = this.location();
      // Si el GPS aún busca, se envía con el mejor respaldo y precisión «aprox.».
      const point = loc.status === 'locating' ? this.fallbackPoint() : loc;
      const photoUrl = this.currentPhotoUrl();
      this.savedPhotoUrl = photoUrl;
      // Enriquecimiento opcional: solo si ya llegó para la posición actual; si no, el store usa las coordenadas.
      const addr = this.currentAddress();
      const wx = this.currentWeather()?.w;
      let created;
      try {
        created = await this.store.create({
          category,
          title,
          description,
          priority,
          lat: point.lat,
          lng: point.lng,
          accuracyM: loc.status === 'ok' ? loc.accuracyM : null,
          ...(photoUrl ? { photoUrl } : {}),
          ...(addr?.status === 'ok' ? { address: addr.address } : {}),
          ...(wx ? { tempC: wx.tempC, weatherCode: wx.weatherCode } : {}),
        });
      } catch (e) {
        this.savedPhotoUrl = undefined;
        void this.feedback.error(toApiError(e).message);
        return;
      }
      const { report, synced } = created;
      // La foto ya está copiada en el reporte: la ruta local se libera.
      this.peripherals.releasePhoto(photoUrl);
      if (generation !== this.generation) {
        // Se descartó el borrador mientras se guardaba: no se toca el formulario.
        return;
      }
      void this.peripherals.success();

      // Nuevo reporte = siempre desde el mapa: el aviso va arriba, bajo la franja
      // de búsqueda, porque abajo están el panel y el FAB.
      const anchor = document.getElementById('map-top') ? 'map-top' : undefined;
      const opts = { position: 'top' as const, positionAnchor: anchor };
      // El aviso espera al resultado real: con red, «enviado» (ya con folio); sin red, «en cola» al instante.
      void synced.then((outcome) => {
        if (outcome.kind === 'sent') {
          const folio = outcome.report?.folio;
          void this.feedback.ok(folio ? `Reporte enviado · #${folio}` : 'Reporte enviado', opts);
        } else if (outcome.kind === 'queued') {
          void this.feedback.pending('Guardado sin conexión · se enviará al volver la señal', opts);
        }
        // 'failed': el store ya mostró el mensaje del servidor
      });

      // La foto ya vive en el reporte: se quita del estado para que reset() no la libere.
      this.photo.set({ status: 'none' });
      this.reset();
      this.saved.emit(report);
    } finally {
      if (generation === this.generation) {
        this.sending.set(false);
      }
    }
  }
}
