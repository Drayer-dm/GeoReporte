import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { catchError, map, of, tap } from 'rxjs';

import { withResilience } from '../http/resilience';
import { NetworkStatus } from '../state/network-status';

import type { OpenMeteoForecastDto } from './enrichment.dto';

export interface WeatherNow {
  tempC: number;
  weatherCode: number;
  isDay: boolean;
}

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const CACHE_TTL_MS = 10 * 60 * 1000;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Valida la respuesta externa (no confiable); null si algo no cuadra. */
export function parseWeather(body: unknown): WeatherNow | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const current = (body as OpenMeteoForecastDto).current;
  if (typeof current !== 'object' || current === null) {
    return null;
  }
  const { temperature_2m: temp, weather_code: code, is_day: day } = current;
  if (typeof temp !== 'number' || !Number.isFinite(temp) || temp < -90 || temp > 70) {
    return null;
  }
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 0 || code > 99) {
    return null;
  }
  return { tempC: temp, weatherCode: code, isDay: day !== 0 };
}

/** Clima actual con Open-Meteo. Opcional: ante cualquier fallo devuelve null. */
@Injectable({ providedIn: 'root' })
export class WeatherService {
  private readonly http = inject(HttpClient);
  private readonly network = inject(NetworkStatus);
  private readonly cache = new Map<string, { at: number; value: WeatherNow }>();

  currentFor(lat: number, lng: number): Observable<WeatherNow | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return of(null);
    }
    const key = `${round2(lat).toFixed(2)},${round2(lng).toFixed(2)}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return of(hit.value);
    }
    if (!this.network.online()) {
      return of(null);
    }
    const params = new HttpParams()
      // Privacidad: se envía el punto ya redondeado (~1 km), igual que la caché.
      .set('latitude', String(round2(lat)))
      .set('longitude', String(round2(lng)))
      .set('current', 'temperature_2m,weather_code,is_day')
      .set('timezone', 'auto');
    return this.http.get<unknown>(OPEN_METEO_URL, { params }).pipe(
      withResilience({ timeoutMs: 8000, retries: 1 }),
      map((body) => parseWeather(body)),
      tap((value) => {
        if (value) {
          this.cache.set(key, { at: Date.now(), value });
        }
      }),
      catchError(() => of(null)),
    );
  }
}
