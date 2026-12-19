import type { ReportCategory } from '../models/report.model';

import { clusterIcon, draftPinIcon, pinIcon, safeCategory, selectedPinIcon } from './map-icons';

const EVIL = 'x"><img src=x onerror=alert(1)>' as ReportCategory;

function render(icon: L.DivIcon): HTMLElement {
  const host = document.createElement('div');
  const html = icon.options.html as HTMLElement;
  host.appendChild(html);
  return host;
}

describe('map-icons', () => {
  it('safeCategory acepta las 5 categorías y rechaza el resto', () => {
    for (const c of ['bache', 'luminaria', 'basural', 'senaletica', 'fuga']) {
      expect(safeCategory(c)).toBe(c);
    }
    for (const c of ['', 'otra', 'toString', '__proto__', EVIL, null, undefined, 1, {}]) {
      expect(safeCategory(c)).toBeNull();
    }
  });

  it('una categoría maliciosa no inyecta <img> ni onerror', () => {
    const icons = [pinIcon(EVIL, true, false), selectedPinIcon(EVIL, false), clusterIcon(3, [EVIL, 'bache'])];
    for (const icon of icons) {
      const host = render(icon);
      expect(host.querySelector('img')).toBeNull();
      expect(host.innerHTML).not.toContain('onerror');
    }
  });

  it('el pin con categoría desconocida usa el icono por defecto', () => {
    const host = render(pinIcon(EVIL, false, false));
    expect(host.querySelector('ion-icon')?.getAttribute('name')).toBe('alert-circle-outline');
    expect(host.querySelector('.gr-pin')?.className).toBe('gr-pin');
  });

  it('el pin borrador usa la categoría o el icono add-outline', () => {
    const con = render(draftPinIcon('fuga'));
    expect(con.querySelector('.gr-pin')?.className).toBe('gr-pin gr-pin--selected gr-pin--draft gr-pin--fuga');
    expect(con.querySelector('ion-icon')?.getAttribute('name')).toBe('water-outline');
    const sin = render(draftPinIcon(null));
    expect(sin.querySelector('.gr-pin')?.className).toBe('gr-pin gr-pin--selected gr-pin--draft');
    expect(sin.querySelector('ion-icon')?.getAttribute('name')).toBe('add-outline');
    const evil = render(draftPinIcon(EVIL));
    expect(evil.querySelector('img')).toBeNull();
    expect(evil.querySelector('.gr-pin')?.className).toBe('gr-pin gr-pin--selected gr-pin--draft');
  });

  it('el grupo omite categorías desconocidas', () => {
    const host = render(clusterIcon(120, [EVIL, 'fuga']));
    expect(host.querySelectorAll('.gr-cluster__dot').length).toBe(1);
    expect(host.querySelector('.gr-cluster__count')?.textContent).toBe('99+');
  });
});
