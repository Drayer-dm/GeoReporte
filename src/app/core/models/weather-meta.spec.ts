import { describe, expect, it } from 'vitest';

import { weatherMeta } from './weather-meta';

describe('weatherMeta', () => {
  it('despejado cambia entre sol y luna', () => {
    expect(weatherMeta(0)).toEqual({ label: 'Despejado', icon: 'sunny-outline' });
    expect(weatherMeta(0, false).icon).toBe('moon-outline');
  });
  it('mapea familias', () => {
    expect(weatherMeta(2).icon).toBe('partly-sunny-outline');
    expect(weatherMeta(3).label).toBe('Nublado');
    expect(weatherMeta(45).icon).toBe('cloud-outline');
    expect(weatherMeta(53).icon).toBe('rainy-outline');
    expect(weatherMeta(66).label).toContain('helada');
    expect(weatherMeta(73).icon).toBe('snow-outline');
    expect(weatherMeta(81).label).toBe('Chubascos');
    expect(weatherMeta(95).icon).toBe('thunderstorm-outline');
  });
  it('desconocido', () => {
    expect(weatherMeta(42)).toEqual({ label: 'Condición desconocida', icon: 'thermometer-outline' });
    expect(weatherMeta(-1).icon).toBe('thermometer-outline');
  });
});
