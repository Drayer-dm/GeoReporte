import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NetworkStatus } from '../state/network-status';

import { WeatherService, type WeatherNow } from './weather.service';

const URL = 'https://api.open-meteo.com/v1/forecast';
const ok = { current: { time: '2026-01-01T12:00', temperature_2m: 14.2, weather_code: 3, is_day: 1 } };

describe('WeatherService', () => {
  let service: WeatherService;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(WeatherService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('pide con parámetros exactos y valida', () => {
    let result: WeatherNow | null | undefined;
    service.currentFor(-33.4512, -70.6649).subscribe((w) => (result = w));
    const req = http.expectOne((r) => r.url === URL);
    expect(req.request.params.get('latitude')).toBe('-33.45');
    expect(req.request.params.get('longitude')).toBe('-70.66');
    expect(req.request.params.get('current')).toBe('temperature_2m,weather_code,is_day');
    expect(req.request.params.get('timezone')).toBe('auto');
    req.flush(ok);
    expect(result).toEqual({ tempC: 14.2, weatherCode: 3, isDay: true });
  });

  it('cachea 10 min por coordenadas a 2 decimales', () => {
    service.currentFor(-33.451, -70.661).subscribe();
    http.expectOne((r) => r.url === URL).flush(ok);
    let result: WeatherNow | null | undefined;
    service.currentFor(-33.454, -70.664).subscribe((w) => (result = w));
    http.expectNone((r) => r.url === URL);
    expect(result?.tempC).toBe(14.2);

    vi.advanceTimersByTime(10 * 60 * 1000 + 1);
    service.currentFor(-33.451, -70.661).subscribe();
    http.expectOne((r) => r.url === URL).flush(ok);
  });

  it.each([
    [{}],
    [{ current: { temperature_2m: 200, weather_code: 3, is_day: 1 } }],
    [{ current: { temperature_2m: 10, weather_code: 3.5, is_day: 1 } }],
    [{ current: { temperature_2m: 10, weather_code: 100, is_day: 1 } }],
    [{ current: { temperature_2m: '10', weather_code: 3, is_day: 1 } }],
    ['nada'],
  ])('respuesta inválida %j -> null', (body) => {
    let result: WeatherNow | null | undefined;
    service.currentFor(1, 1).subscribe((w) => (result = w));
    http.expectOne((r) => r.url === URL).flush(body);
    expect(result).toBeNull();
  });

  it('is_day 0 -> isDay false', () => {
    let result: WeatherNow | null | undefined;
    service.currentFor(2, 2).subscribe((w) => (result = w));
    http.expectOne((r) => r.url === URL).flush({ current: { temperature_2m: 3, weather_code: 0, is_day: 0 } });
    expect(result?.isDay).toBe(false);
  });

  it('error HTTP 400 -> null', () => {
    let result: WeatherNow | null | undefined;
    service.currentFor(3, 3).subscribe((w) => (result = w));
    http.expectOne((r) => r.url === URL).flush('x', { status: 400, statusText: 'bad' });
    expect(result).toBeNull();
  });

  it('sin red -> null sin solicitud', () => {
    TestBed.inject(NetworkStatus).simulatedOffline.set(true);
    let result: WeatherNow | null | undefined;
    service.currentFor(4, 4).subscribe((w) => (result = w));
    http.expectNone((r) => r.url === URL);
    expect(result).toBeNull();
  });
});
