import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { catchError, debounceTime, defer, distinctUntilChanged, map, of, startWith, switchMap, tap, timer } from 'rxjs';

import { withResilience } from '../http/resilience';
import { NetworkStatus } from '../state/network-status';

import type { NominatimReverseDto } from './enrichment.dto';

export interface Coords {
  lat: number;
  lng: number;
}

/** `key` identifica las coordenadas consultadas (ver `coordsKey`): permite descartar estados de otra posición. */
export type AddressState =
  | { status: 'loading'; key: string }
  | { status: 'ok'; key: string; address: string }
  | { status: 'unavailable'; key: string };

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse';
/** Política de uso de Nominatim: máximo 1 solicitud/s. Dejamos un margen. */
const MIN_INTERVAL_MS = 1100;
const CACHE_SIZE = 100;
const MAX_LEN = 300;
const DEBOUNCE_MS = 600;

const ROAD_KEYS = ['road', 'pedestrian', 'footway'] as const;
const AREA_KEYS = ['city_district', 'suburb', 'town', 'city', 'village', 'municipality'] as const;

/** Texto no vacío o undefined (la respuesta externa no es confiable). */
function str(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const t = value.trim();
  return t.length > 0 ? t : undefined;
}

function firstOf(address: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const k of keys) {
    const v = str(address[k]);
    if (v) {
      return v;
    }
  }
  return undefined;
}

/** Convierte la respuesta de Nominatim en «<calle> <número>, <comuna>» o null. */
export function formatAddress(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const dto = body as NominatimReverseDto;
  if (typeof dto.error === 'string') {
    return null;
  }
  const address: Record<string, unknown> = typeof dto.address === 'object' && dto.address !== null ? dto.address : {};
  const road = firstOf(address, ROAD_KEYS);
  const area = firstOf(address, AREA_KEYS);
  let text: string | undefined;
  if (road) {
    const number = str(address['house_number']);
    const street = number ? `${road} ${number}` : road;
    text = area ? `${street}, ${area}` : street;
  } else {
    const display = str(dto.display_name);
    if (display) {
      text = display
        .split(',')
        .slice(0, 2)
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
        .join(', ');
    }
  }
  return text ? text.slice(0, MAX_LEN) : null;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
export const coordsKey = (c: Coords): string => `${round4(c.lat).toFixed(4)},${round4(c.lng).toFixed(4)}`;
const cacheKey = coordsKey;

/**
 * Geocodificación inversa con OpenStreetMap Nominatim.
 * El enriquecimiento es opcional: ante cualquier fallo devuelve null y nunca bloquea el reporte.
 */
@Injectable({ providedIn: 'root' })
export class GeocodingService {
  private readonly http = inject(HttpClient);
  private readonly network = inject(NetworkStatus);

  /** LRU en memoria (Map conserva el orden de inserción). */
  private readonly cache = new Map<string, string>();
  /** Instante (ms) a partir del cual puede salir la próxima solicitud real. Cola serial global. */
  private nextSlot = 0;

  /** Dirección legible de unas coordenadas, o null si no se pudo obtener. */
  addressFor(lat: number, lng: number): Observable<string | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return of(null);
    }
    const key = cacheKey({ lat, lng });
    const hit = this.cache.get(key);
    if (hit !== undefined) {
      this.cache.delete(key);
      this.cache.set(key, hit); // lo marca como el más reciente
      return of(hit);
    }
    if (!this.network.online()) {
      return of(null);
    }
    return defer(() => {
      // Reserva el siguiente hueco: separa 1100 ms las solicitudes reales entre sí.
      const now = Date.now();
      const start = Math.max(now, this.nextSlot);
      this.nextSlot = start + MIN_INTERVAL_MS;
      return timer(start - now);
    }).pipe(
      switchMap(() => this.http.get<unknown>(NOMINATIM_URL, { params: this.params(lat, lng) })),
      withResilience({ timeoutMs: 8000, retries: 1 }),
      map((body) => formatAddress(body)),
      tap((address) => {
        if (address) {
          this.remember(key, address);
        }
      }),
      catchError(() => of(null)),
    );
  }

  /**
   * Flujo para el pin del mapa. Evidencia de eficiencia de red:
   * - debounceTime(600): no consulta mientras el usuario sigue arrastrando el pin.
   * - distinctUntilChanged (coordenadas redondeadas): no repite la misma posición.
   * - switchMap: al moverse el pin se CANCELA la solicitud anterior (se desuscribe el HTTP en vuelo).
   */
  addressStream(coords$: Observable<Coords>): Observable<AddressState> {
    return coords$.pipe(
      debounceTime(DEBOUNCE_MS),
      distinctUntilChanged((a, b) => cacheKey(a) === cacheKey(b)),
      switchMap((c) => {
        const key = coordsKey(c);
        return this.addressFor(c.lat, c.lng).pipe(
          map((address): AddressState => (address ? { status: 'ok', key, address } : { status: 'unavailable', key })),
          startWith<AddressState>({ status: 'loading', key }),
        );
      }),
    );
  }

  private params(lat: number, lng: number): HttpParams {
    // Solo coordenadas: ningún dato personal (ni email) en la URL.
    return new HttpParams()
      .set('format', 'jsonv2')
      .set('lat', String(lat))
      .set('lon', String(lng))
      .set('zoom', '18')
      .set('addressdetails', '1')
      .set('accept-language', 'es');
  }

  private remember(key: string, address: string): void {
    this.cache.delete(key);
    this.cache.set(key, address);
    if (this.cache.size > CACHE_SIZE) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) {
        this.cache.delete(oldest);
      }
    }
  }
}
