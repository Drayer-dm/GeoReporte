import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PlaceInfoComponent } from './place-info.component';

async function setup(inputs: Record<string, unknown>) {
  await TestBed.configureTestingModule({ imports: [PlaceInfoComponent] }).compileComponents();
  const fixture = TestBed.createComponent(PlaceInfoComponent);
  for (const [k, v] of Object.entries(inputs)) {
    fixture.componentRef.setInput(k, v);
  }
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('PlaceInfoComponent', () => {
  it('dirección y clima con atribución completa', async () => {
    const el = await setup({ address: 'Merced 350, Santiago', tempC: 14.4, weatherCode: 3 });
    const text = el.textContent ?? '';
    expect(text).toContain('Merced 350, Santiago');
    expect(text).toContain('14\u00a0°C');
    expect(text).toContain('Nublado');
    expect(text).toContain('Dirección © OpenStreetMap');
    expect(text).toContain('Clima Open-Meteo');
    expect(el.querySelector('[aria-live="polite"]')).toBeTruthy();
  });

  it('cargando muestra skeletons y sin atribución', async () => {
    const el = await setup({ addressLoading: true, weatherLoading: true });
    expect(el.querySelectorAll('ion-skeleton-text').length).toBe(2);
    expect(el.querySelector('.pi-credit')).toBeNull();
  });

  it('sin datos: dirección no disponible, sin chip ni atribución', async () => {
    const el = await setup({});
    expect(el.textContent).toContain('Dirección no disponible');
    expect(el.querySelector('.pi-chip')).toBeNull();
    expect(el.querySelector('.pi-credit')).toBeNull();
  });

  it('solo clima: atribución solo de Open-Meteo', async () => {
    const el = await setup({ tempC: 3, weatherCode: 0, isDay: false });
    const credit = el.querySelector('.pi-credit')?.textContent ?? '';
    expect(credit).toContain('Open-Meteo');
    expect(credit).not.toContain('OpenStreetMap');
  });

  it('solo coordenadas: no es dirección ni lleva atribución de OpenStreetMap', async () => {
    for (const address of ['-33.43720, -70.65060', '-33.43720, -70.65060 (aprox.)']) {
      TestBed.resetTestingModule();
      const el = await setup({ address, tempC: 10, weatherCode: 0 });
      expect(el.textContent).toContain('Sin dirección (solo coordenadas)');
      expect(el.textContent).not.toContain('-33.4372');
      const credit = el.querySelector('.pi-credit')?.textContent ?? '';
      expect(credit).not.toContain('OpenStreetMap');
      expect(credit).toContain('Open-Meteo');
    }
  });

  it('variante detail no repite el icono de ubicación; form sí', async () => {
    const detail = await setup({ address: 'Merced 350', variant: 'detail' });
    expect(detail.querySelector('.pi-address ion-icon')).toBeNull();
    TestBed.resetTestingModule();
    const form = await setup({ address: 'Merced 350', variant: 'form' });
    expect(form.querySelector('.pi-address ion-icon')).toBeTruthy();
  });
});
