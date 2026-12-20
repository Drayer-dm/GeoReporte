import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NetworkStatus } from '../state/network-status';

import { type AddressState, type Coords, formatAddress, GeocodingService } from './geocoding.service';

const URL = 'https://nominatim.openstreetmap.org/reverse';

describe('formatAddress', () => {
  it('calle, número y comuna', () => {
    expect(
      formatAddress({
        address: { road: 'Avenida Libertador Bernardo O’Higgins', house_number: '1058', suburb: 'Santiago' },
      }),
    ).toBe('Avenida Libertador Bernardo O’Higgins 1058, Santiago');
  });
  it('sin número y con city_district prioritario', () => {
    expect(
      formatAddress({ address: { pedestrian: 'Paseo Ahumada', city_district: 'Santiago Centro', city: 'Santiago' } }),
    ).toBe('Paseo Ahumada, Santiago Centro');
  });
  it('sin comuna', () => {
    expect(formatAddress({ address: { footway: 'Sendero 5', house_number: '2' } })).toBe('Sendero 5 2');
  });
  it('sin calle usa las dos primeras partes de display_name', () => {
    expect(
      formatAddress({ address: {}, display_name: 'Cerro San Cristóbal, Recoleta, Región Metropolitana, Chile' }),
    ).toBe('Cerro San Cristóbal, Recoleta');
  });
  it('recorta a 300 caracteres', () => {
    expect(formatAddress({ address: { road: 'x'.repeat(500) } })?.length).toBe(300);
  });
  it('respuesta inválida -> null', () => {
    expect(formatAddress(null)).toBeNull();
    expect(formatAddress('texto')).toBeNull();
    expect(formatAddress({ error: 'Unable to geocode' })).toBeNull();
    expect(formatAddress({ address: { road: 42 }, display_name: 7 })).toBeNull();
  });
});

describe('GeocodingService', () => {
  let service: GeocodingService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(GeocodingService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('pide con URL y parámetros exactos y formatea', async () => {
    let result: string | null | undefined;
    service.addressFor(-33.4372, -70.6506).subscribe((a) => (result = a));
    await vi.advanceTimersByTimeAsync(1);
    const req = http.expectOne((r) => r.url === URL);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('format')).toBe('jsonv2');
    expect(req.request.params.get('lat')).toBe('-33.4372');
    expect(req.request.params.get('lon')).toBe('-70.6506');
    expect(req.request.params.get('zoom')).toBe('18');
    expect(req.request.params.get('addressdetails')).toBe('1');
    expect(req.request.params.get('accept-language')).toBe('es');
    expect(req.request.params.keys().sort()).toEqual(
      ['accept-language', 'addressdetails', 'format', 'lat', 'lon', 'zoom'].sort(),
    );
    req.flush({ address: { road: 'Merced', house_number: '350', suburb: 'Santiago' } });
    expect(result).toBe('Merced 350, Santiago');
  });

  it('cachea por coordenadas redondeadas a 4 decimales', async () => {
    service.addressFor(-33.43721, -70.65061).subscribe();
    await vi.advanceTimersByTimeAsync(1);
    http.expectOne((r) => r.url === URL).flush({ address: { road: 'Merced' } });
    let result: string | null | undefined;
    service.addressFor(-33.43724, -70.65063).subscribe((a) => (result = a));
    http.expectNone((r) => r.url === URL);
    expect(result).toBe('Merced');
  });

  it('respeta 1100 ms entre solicitudes reales', async () => {
    service.addressFor(1, 1).subscribe();
    service.addressFor(2, 2).subscribe();
    await vi.advanceTimersByTimeAsync(1);
    http.expectOne((r) => r.url === URL && r.params.get('lat') === '1').flush({ address: { road: 'A' } });
    await vi.advanceTimersByTimeAsync(1000);
    http.expectNone((r) => r.url === URL);
    await vi.advanceTimersByTimeAsync(100);
    http.expectOne((r) => r.url === URL && r.params.get('lat') === '2').flush({ address: { road: 'B' } });
  });

  it('error HTTP -> null (tras el reintento)', async () => {
    let result: string | null | undefined;
    service.addressFor(5, 5).subscribe((a) => (result = a));
    await vi.advanceTimersByTimeAsync(1);
    http.expectOne((r) => r.url === URL).flush('x', { status: 500, statusText: 'err' });
    // el reintento también pasa por la cola: espera backoff + intervalo mínimo
    await vi.advanceTimersByTimeAsync(2000);
    http.expectOne((r) => r.url === URL).flush('x', { status: 500, statusText: 'err' });
    expect(result).toBeNull();
  });

  it('respuesta inválida -> null y no se cachea', async () => {
    let result: string | null | undefined;
    service.addressFor(6, 6).subscribe((a) => (result = a));
    await vi.advanceTimersByTimeAsync(1);
    http.expectOne((r) => r.url === URL).flush({ error: 'Unable to geocode' });
    expect(result).toBeNull();
  });

  it('sin red -> null sin solicitud', () => {
    TestBed.inject(NetworkStatus).realOnline.set(false);
    let result: string | null | undefined;
    service.addressFor(7, 7).subscribe((a) => (result = a));
    http.expectNone((r) => r.url === URL);
    expect(result).toBeNull();
  });

  it('addressStream espera el debounce y cancela la solicitud anterior (switchMap)', async () => {
    const coords$ = new Subject<Coords>();
    const states: AddressState[] = [];
    service.addressStream(coords$).subscribe((s) => states.push(s));

    coords$.next({ lat: 10, lng: 10 });
    await vi.advanceTimersByTimeAsync(500);
    http.expectNone((r) => r.url === URL);
    expect(states).toEqual([]);

    await vi.advanceTimersByTimeAsync(150); // 650 ms: ya pasó el debounce
    expect(states).toEqual([{ status: 'loading', key: '10.0000,10.0000' }]);
    const first = http.expectOne((r) => r.url === URL && r.params.get('lat') === '10');

    coords$.next({ lat: 20, lng: 20 });
    await vi.advanceTimersByTimeAsync(650);
    expect(first.cancelled).toBe(true);
    await vi.advanceTimersByTimeAsync(1200);
    http.expectOne((r) => r.url === URL && r.params.get('lat') === '20').flush({ address: { road: 'Final' } });
    expect(states.at(-1)).toEqual({ status: 'ok', key: '20.0000,20.0000', address: 'Final' });
  });

  it('addressStream emite unavailable si no hay dirección', async () => {
    const coords$ = new Subject<Coords>();
    const states: AddressState[] = [];
    service.addressStream(coords$).subscribe((s) => states.push(s));
    coords$.next({ lat: 30, lng: 30 });
    await vi.advanceTimersByTimeAsync(700);
    http.expectOne((r) => r.url === URL).flush({ error: 'x' });
    expect(states.at(-1)).toEqual({ status: 'unavailable', key: '30.0000,30.0000' });
  });
});
