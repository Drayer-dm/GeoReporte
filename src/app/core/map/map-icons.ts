import * as L from 'leaflet';

import { CATEGORY_META } from '../models/report-meta';
import type { ReportCategory } from '../models/report.model';

// Leaflet inserta estos iconos en el DOM. Se construyen con nodos DOM
// (createElement + textContent) y una lista blanca de categorías (safeCategory),
// nunca interpolando texto en HTML: los datos del reporte no son confiables.

const FALLBACK_ICON = 'alert-circle-outline';

/** Devuelve la categoría solo si pertenece a la lista blanca; si no, null. */
export function safeCategory(c: unknown): ReportCategory | null {
  return typeof c === 'string' && Object.hasOwn(CATEGORY_META, c) ? (c as ReportCategory) : null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, ...classes: string[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.classList.add(...classes);
  return node;
}

function ionIcon(cat: ReportCategory | null): HTMLElement {
  const icon = document.createElement('ion-icon');
  icon.setAttribute('name', cat ? CATEGORY_META[cat].icon : FALLBACK_ICON);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

export function pinIcon(category: ReportCategory, pending: boolean, resolved: boolean): L.DivIcon {
  const cat = safeCategory(category);
  const pin = el('div', 'gr-pin');
  if (cat) {
    pin.classList.add(`gr-pin--${cat}`);
  }
  if (pending) {
    pin.classList.add('gr-pin--pending');
  }
  if (resolved) {
    pin.classList.add('gr-pin--resolved');
  }
  pin.appendChild(ionIcon(cat));
  return L.divIcon({
    className: 'gr-pin-host',
    html: pin,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}

export function selectedPinIcon(category: ReportCategory, pending: boolean): L.DivIcon {
  const cat = safeCategory(category);
  const pin = el('div', 'gr-pin', 'gr-pin--selected');
  if (cat) {
    pin.classList.add(`gr-pin--${cat}`);
  }
  if (pending) {
    pin.classList.add('gr-pin--pending');
  }
  const head = el('span', 'gr-pin__head');
  head.appendChild(ionIcon(cat));
  pin.appendChild(head);
  return L.divIcon({
    className: 'gr-pin-host',
    html: pin,
    iconSize: [44, 54],
    iconAnchor: [22, 54],
  });
}

/** Pin borrador del reporte en curso: como el elegido, pero sin categoría hasta que se escoja. */
export function draftPinIcon(category: ReportCategory | null): L.DivIcon {
  const cat = safeCategory(category);
  const pin = el('div', 'gr-pin', 'gr-pin--selected', 'gr-pin--draft');
  if (cat) {
    pin.classList.add(`gr-pin--${cat}`);
  }
  const head = el('span', 'gr-pin__head');
  const icon = ionIcon(cat);
  if (!cat) {
    icon.setAttribute('name', 'add-outline');
  }
  head.appendChild(icon);
  pin.appendChild(head);
  return L.divIcon({
    className: 'gr-pin-host',
    html: pin,
    iconSize: [44, 54],
    iconAnchor: [22, 54],
  });
}

export function clusterIcon(count: number, categories: ReportCategory[]): L.DivIcon {
  const n = count > 99 ? '99+' : String(Math.trunc(count));
  const root = el('div', 'gr-cluster');
  const countEl = el('span', 'gr-cluster__count');
  countEl.textContent = n;
  const cats = el('span', 'gr-cluster__cats');
  for (const c of categories) {
    const safe = safeCategory(c);
    if (safe) {
      cats.appendChild(el('i', 'gr-cluster__dot', `gr-cluster__dot--${safe}`));
    }
  }
  root.append(countEl, cats);
  return L.divIcon({
    className: 'gr-pin-host',
    html: root,
    iconSize: [52, 52],
    iconAnchor: [26, 26],
  });
}

export function userIcon(): L.DivIcon {
  const dot = el('div', 'gr-user-dot');
  dot.appendChild(el('span', 'gr-user-dot__pulse'));
  return L.divIcon({
    className: 'gr-pin-host',
    html: dot,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}
