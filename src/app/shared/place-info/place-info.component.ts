import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { IonIcon, IonSkeletonText } from '@ionic/angular';

import { weatherMeta } from '../../core/models/weather-meta';

/** Texto de coordenadas del store (formatCoords, con o sin « (aprox.)»): no es una dirección real. */
const COORDS_ONLY = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?(\s*\(aprox\.\))?$/;
export const isCoordsOnly = (text: string): boolean => COORDS_ONLY.test(text.trim());

/** Dirección legible + clima de un punto. Presentacional: los datos los entrega el padre. */
@Component({
  selector: 'gr-place-info',
  templateUrl: 'place-info.component.html',
  styleUrl: 'place-info.component.scss',
  imports: [IonIcon, IonSkeletonText],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.detail]': "variant() === 'detail'" },
})
export class PlaceInfoComponent {
  readonly address = input<string | null>(null);
  readonly addressLoading = input(false);
  readonly tempC = input<number | null>(null);
  readonly weatherCode = input<number | null>(null);
  readonly isDay = input(true);
  readonly weatherLoading = input(false);
  readonly variant = input<'form' | 'detail'>('form');
  protected readonly isDetail = computed(() => this.variant() === 'detail');

  protected readonly hasWeather = computed(() => this.tempC() !== null && this.weatherCode() !== null);
  protected readonly meta = computed(() => weatherMeta(this.weatherCode() ?? -1, this.isDay()));
  protected readonly temp = computed(() => Math.round(this.tempC() ?? 0));
  /** Dirección real (no vacía ni solo coordenadas). */
  protected readonly realAddress = computed(() => {
    const a = this.address();
    return a && !isCoordsOnly(a) ? a : null;
  });
  protected readonly coordsOnly = computed(() => !!this.address() && !this.realAddress());
  protected readonly showAddressCredit = computed(() => !this.addressLoading() && !!this.realAddress());
  protected readonly showWeatherCredit = computed(() => this.hasWeather() && !this.weatherLoading());
  protected readonly showCredit = computed(() => this.showAddressCredit() || this.showWeatherCredit());
}
