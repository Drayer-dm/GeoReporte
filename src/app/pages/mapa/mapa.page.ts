import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  effect,
  inject,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonCheckbox,
  IonContent,
  IonFab,
  IonFabButton,
  IonIcon,
  IonItem,
  IonList,
  IonMenuButton,
  IonPopover,
  IonRadio,
  IonRadioGroup,
  IonSkeletonText,
  IonSpinner,
} from '@ionic/angular';
import * as L from 'leaflet';

import { clusterPoints } from '../../core/map/cluster';
import { clusterIcon, draftPinIcon, pinIcon, selectedPinIcon, userIcon } from '../../core/map/map-icons';
import { type MapLayerKey, TILE_LAYERS } from '../../core/map/tile-layers';
import { CATEGORY_META, STATUS_META } from '../../core/models/report-meta';
import type { Report, ReportCategory, ReportStatus } from '../../core/models/report.model';
import { FeedbackService } from '../../core/services/feedback.service';
import { PeripheralsService } from '../../core/services/peripherals.service';
import { ConnectivityStore } from '../../core/state/connectivity.store';
import { ALL_STATUSES, ReportsStore } from '../../core/state/reports.store';
import { formatFolio, formatLastSync } from '../../core/utils/format';
import { BottomSheetComponent, type SheetSnap } from '../../shared/bottom-sheet/bottom-sheet.component';
import { CategoryChipsComponent } from '../../shared/category-chips/category-chips.component';
import { QuickReportComponent } from '../../shared/quick-report/quick-report.component';
import { ReportDetailComponent } from '../../shared/report-detail/report-detail.component';
import { ReportRowComponent } from '../../shared/report-row/report-row.component';

const CLUSTER_RADIUS_PX = 48;
const NO_CLUSTER_FROM_ZOOM = 18;
/** Alturas de la cabecera del panel: resumen de zona / fila del reporte elegido. */
const PEEK_SUMMARY_PX = 120;
const PEEK_SELECTED_PX = 136;

@Component({
  selector: 'app-mapa',
  templateUrl: 'mapa.page.html',
  styleUrl: 'mapa.page.scss',
  encapsulation: ViewEncapsulation.None,
  imports: [
    BottomSheetComponent,
    CategoryChipsComponent,
    QuickReportComponent,
    ReportDetailComponent,
    ReportRowComponent,
    RouterLink,
    IonButton,
    IonCheckbox,
    IonContent,
    IonFab,
    IonFabButton,
    IonIcon,
    IonItem,
    IonList,
    IonMenuButton,
    IonPopover,
    IonRadio,
    IonRadioGroup,
    IonSkeletonText,
    IonSpinner,
  ],
})
export class MapaPage {
  protected readonly store = inject(ReportsStore);
  protected readonly connectivity = inject(ConnectivityStore);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);
  private readonly alertCtrl = inject(AlertController);
  private readonly peripherals = inject(PeripheralsService);

  protected readonly statuses = ALL_STATUSES;
  protected readonly statusMeta = STATUS_META;

  /** Alto visible del panel inferior (px): sube el FAB, los controles y la atribución. */
  protected readonly sheetH = signal(PEEK_SUMMARY_PX);
  protected readonly sheetSnap = signal<SheetSnap>('peek');
  /** Con un reporte elegido la cabecera muestra su fila, que necesita algo más de alto. */
  protected readonly peekH = computed(() =>
    this.store.selected() !== undefined && this.sheetSnap() !== 'full' ? PEEK_SELECTED_PX : PEEK_SUMMARY_PX,
  );
  protected readonly areaLabel = computed(() => {
    const cat = this.store.categoryFilter();
    return cat === 'todas' ? 'Cerca de ti' : `${CATEGORY_META[cat].chipLabel} cerca de ti`;
  });
  protected readonly layer = signal<MapLayerKey>('light');

  /** 'new': el panel muestra el formulario de reporte rápido. */
  protected readonly sheetMode = signal<'browse' | 'new'>('browse');
  /** Categoría elegida en el borrador (para el pin borrador y la cabecera plegada). */
  protected readonly draftCategory = signal<ReportCategory | null>(null);
  protected readonly presetCategory = computed<ReportCategory | null>(() => {
    const cat = this.store.categoryFilter();
    return cat === 'todas' ? null : cat;
  });
  /** Buscando el GPS (spinner en el botón «Centrar en mi ubicación»). */
  protected readonly locating = signal(false);
  /** Permiso denegado o ubicación no disponible (estado compartido del servicio): badge «!» en el botón. */
  protected readonly locationIssue = computed(() => {
    const status = this.peripherals.locationStatus();
    return status === 'denied' || status === 'unavailable';
  });
  protected readonly categoryMeta = CATEGORY_META;
  protected readonly formatFolio = formatFolio;
  private readonly quickReport = viewChild(QuickReportComponent);

  private readonly mapEl = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly map = signal<L.Map | null>(null);
  private readonly zoom = signal(16);

  private tiles: L.TileLayer | null = null;
  private tilesUrl: string | null = null;
  private readonly markers = L.layerGroup();
  private readonly userLayer = L.layerGroup();
  private readonly draftLayer = L.layerGroup();
  private userMarker: L.Marker | null = null;
  private userCircle: L.Circle | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private firstEnterDone = false;

  constructor() {
    afterNextRender(() => this.initMap());

    effect(() => {
      const map = this.map();
      if (!map) {
        return;
      }
      const cfg = TILE_LAYERS[this.layer()];
      if (cfg.url === this.tilesUrl) {
        return;
      }
      this.tilesUrl = cfg.url;
      this.tiles?.remove();
      this.tiles = L.tileLayer(cfg.url, cfg.options).addTo(map);
    });

    effect(() => {
      const map = this.map();
      if (map) {
        this.renderMarkers(map, this.zoom());
      }
    });

    effect(() => {
      const pos = this.store.userPosition();
      if (this.map()) {
        this.userMarker?.setLatLng(pos);
        this.userCircle?.setLatLng(pos);
        this.userCircle?.setRadius(pos.accuracyM);
      }
    });

    effect(() => {
      const map = this.map();
      if (!map) {
        return;
      }
      this.draftLayer.clearLayers();
      if (this.sheetMode() === 'new') {
        const pos = this.store.userPosition();
        L.marker([pos.lat, pos.lng], {
          icon: draftPinIcon(this.draftCategory()),
          zIndexOffset: 2000,
          interactive: false,
          keyboard: false,
        }).addTo(this.draftLayer);
      }
    });

    inject(DestroyRef).onDestroy(() => {
      this.resizeObserver?.disconnect();
      this.map()?.remove();
    });
  }

  ionViewDidEnter(): void {
    this.map()?.invalidateSize();
    if (!this.firstEnterDone) {
      this.firstEnterDone = true;
      void this.locateOnEnter();
    }
    if (this.store.newReportRequested()) {
      this.store.newReportRequested.set(false);
      this.report();
    }
  }

  /** Al entrar solo localiza si el permiso ya está concedido; si no, se pedirá en contexto al tocar un botón. */
  private async locateOnEnter(): Promise<void> {
    if (await this.peripherals.hasLocationPermission()) {
      await this.locate();
    }
  }

  private initMap(): void {
    const el = this.mapEl().nativeElement;
    const pos = this.store.userPosition();
    const map = L.map(el, { zoomControl: false, minZoom: 12, maxZoom: 19 }).setView([pos.lat, pos.lng], 16);
    map.attributionControl.setPrefix(false);
    map.attributionControl.setPosition('bottomleft');

    this.markers.addTo(map);
    this.userLayer.addTo(map);
    this.draftLayer.addTo(map);
    this.userCircle = L.circle(pos, { radius: pos.accuracyM, className: 'gr-accuracy', interactive: false }).addTo(
      this.userLayer,
    );
    this.userMarker = L.marker(pos, { icon: userIcon(), interactive: false, keyboard: false }).addTo(this.userLayer);

    map.on('zoomend', () => this.zoom.set(map.getZoom()));
    const publishCenter = (): void => {
      const c = map.getCenter();
      this.store.mapCenter.set({ lat: c.lat, lng: c.lng });
    };
    map.on('moveend', publishCenter);
    publishCenter();
    map.on('click', () => {
      if (this.store.selectedId() !== null) {
        this.store.selectedId.set(null);
        if (this.sheetSnap() === 'full') {
          this.sheetSnap.set('peek');
        }
      }
    });

    this.resizeObserver = new ResizeObserver(() => map.invalidateSize());
    this.resizeObserver.observe(el);

    this.zoom.set(map.getZoom());
    this.map.set(map);
  }

  private renderMarkers(map: L.Map, zoom: number): void {
    this.markers.clearLayers();
    const reports = this.store.filtered();
    const byId = new Map(reports.map((r) => [r.id, r]));

    const selected = this.store.selected();
    const rest = reports.filter((r) => r.id !== selected?.id);

    if (selected) {
      L.marker([selected.lat, selected.lng], {
        icon: selectedPinIcon(selected.category, selected.sync !== 'sincronizado'),
        zIndexOffset: 1000,
        title: selected.title,
      })
        .on('click', () => this.selectReport(selected.id, selected.lat, selected.lng))
        .addTo(this.markers);
    }

    const groups =
      zoom >= NO_CLUSTER_FROM_ZOOM
        ? rest.map((r) => ({ ids: [r.id] }))
        : clusterPoints(
            rest.map((r) => {
              const p = map.project([r.lat, r.lng], zoom);
              return { id: r.id, x: p.x, y: p.y };
            }),
            CLUSTER_RADIUS_PX,
          );

    for (const g of groups) {
      const members = g.ids.map((id) => byId.get(id)).filter((r) => r !== undefined);
      if (members.length === 1) {
        const r = members[0];
        L.marker([r.lat, r.lng], {
          icon: pinIcon(r.category, r.sync !== 'sincronizado', r.status === 'resuelto'),
          title: r.title,
        })
          .on('click', () => this.selectReport(r.id, r.lat, r.lng))
          .addTo(this.markers);
      } else if (members.length > 1) {
        const latlngs = members.map((r) => L.latLng(r.lat, r.lng));
        const cats = [...new Set(members.map((r) => r.category))];
        const bounds = L.latLngBounds(latlngs);
        const center = bounds.getCenter();
        L.marker(center, { icon: clusterIcon(members.length, cats), title: `${members.length} reportes` })
          .on('click', () =>
            map.flyToBounds(bounds, {
              paddingTopLeft: [48, 160],
              paddingBottomRight: [48, this.sheetH() + 48],
              maxZoom: 19,
            }),
          )
          .addTo(this.markers);
      }
    }
  }

  /** Toque en un pin: la cabecera del panel pasa a mostrar ese reporte. */
  private selectReport(id: string, lat: number, lng: number): void {
    this.store.selectedId.set(id);
    if (this.sheetSnap() === 'full') {
      this.sheetSnap.set('peek');
    }
    this.panTo(lat, lng, Math.max(this.sheetH(), PEEK_SELECTED_PX));
  }

  /** Toque en una fila de la lista: se abre su ficha completa. */
  protected openFromList(r: { id: string; lat: number; lng: number }): void {
    this.store.selectedId.set(r.id);
    this.sheetSnap.set('full');
    this.panTo(r.lat, r.lng, PEEK_SELECTED_PX);
  }

  protected closeDetail(): void {
    this.store.selectedId.set(null);
    this.sheetSnap.set('mid');
  }

  /** Baja el panel y deja el pin elegido a la vista. */
  protected showOnMap(): void {
    const r = this.store.selected();
    this.sheetSnap.set('peek');
    if (r) {
      this.panTo(r.lat, r.lng, PEEK_SELECTED_PX);
    }
  }

  private panTo(lat: number, lng: number, bottomPx: number): void {
    this.map()?.panInside([lat, lng], {
      paddingBottomRight: [0, bottomPx + 24],
      paddingTopLeft: [0, 140],
    });
  }

  /** Reenvía el reporte elegido (ficha del panel), igual que en la página de detalle. */
  protected async retry(id: string): Promise<void> {
    const result = await this.store.retry(id);
    if (result === 'offline') {
      void this.feedback.pending('Sin conexión: se reintentará al volver la señal', {
        position: 'top',
        positionAnchor: 'map-top',
      });
    } else if (result === 'ok') {
      void this.feedback.ok('Reporte enviado', { position: 'top', positionAnchor: 'map-top' });
    }
  }

  protected lastSyncText(): string {
    return formatLastSync(this.connectivity.lastSync());
  }

  protected onQuery(event: Event): void {
    this.store.query.set((event.target as HTMLInputElement).value);
  }

  protected toggleStatus(status: ReportStatus, checked: boolean): void {
    const current = this.store.statusFilter();
    const without = current.filter((s) => s !== status);
    this.store.statusFilter.set(checked ? ALL_STATUSES.filter((s) => s === status || without.includes(s)) : without);
  }

  protected resetStatuses(): void {
    this.store.statusFilter.set([...ALL_STATUSES]);
  }

  protected setLayer(value: unknown): void {
    if (value === 'light' || value === 'streets') {
      this.layer.set(value);
    }
  }

  /** Pide el GPS real, centra el mapa y ajusta el círculo de precisión. Si falla, queda el respaldo y se avisa. */
  protected async locate(): Promise<void> {
    if (this.locating()) {
      return;
    }
    this.locating.set(true);
    try {
      const result = await this.peripherals.getPosition();
      if (result.status === 'ok') {
        this.store.setUserPosition({ lat: result.lat, lng: result.lng, accuracyM: result.accuracyM });
        this.map()?.flyTo([result.lat, result.lng], 16);
        return;
      }
      void this.feedback.info('Sin ubicación: activa el GPS o el permiso', 'locate-outline', {
        position: 'top',
        positionAnchor: 'map-top',
      });
    } finally {
      this.locating.set(false);
    }
  }

  protected goToQueue(): void {
    void this.router.navigateByUrl('/tabs/cola');
  }

  protected connLabel(): string {
    const n = this.connectivity.queueCount();
    const state = this.connectivity.online() ? 'En línea' : 'Sin conexión';
    return `${state}, ${n} ${n === 1 ? 'reporte' : 'reportes'} en cola`;
  }

  /**
   * Botón «Reportar»: abre el panel completo en modo nuevo reporte. Al crearse, el formulario
   * abre la cámara y, al volver de ella, busca el GPS (mientras tanto: photo = 'capturing', ubicación = 'locating').
   */
  protected report(): void {
    this.store.selectedId.set(null);
    this.sheetMode.set('new');
    this.sheetSnap.set('full');
  }

  /** Reporte guardado: vuelve a la lista con el nuevo reporte elegido. */
  protected onSaved(r: Report): void {
    this.sheetMode.set('browse');
    this.draftCategory.set(null);
    // Quien acaba de reportar espera ver su reporte: si el filtro activo lo
    // ocultaría (otra categoría, búsqueda o estado), se limpia el filtro.
    if (!this.store.filtered().some((x) => x.id === r.id)) {
      this.store.clearFilters();
    }
    this.store.selectedId.set(r.id);
    this.sheetSnap.set('peek');
    this.panTo(r.lat, r.lng, PEEK_SELECTED_PX);
  }

  /** Cerrar el borrador: si hay datos, pide confirmación. */
  protected async closeDraft(): Promise<void> {
    const form = this.quickReport();
    if (form?.isSaving()) {
      return;
    }
    if (form?.isDirty()) {
      const alert = await this.alertCtrl.create({
        header: '¿Descartar este reporte?',
        message: 'Se perderán la foto y los datos que ingresaste.',
        buttons: [
          { text: 'Seguir editando', role: 'cancel' },
          { text: 'Descartar', role: 'destructive' },
        ],
      });
      await alert.present();
      const { role } = await alert.onDidDismiss();
      if (role !== 'destructive' || form.isSaving()) {
        return;
      }
    }
    form?.reset();
    this.draftCategory.set(null);
    this.sheetMode.set('browse');
    this.sheetSnap.set('peek');
  }
}
