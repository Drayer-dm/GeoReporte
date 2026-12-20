const nf = (n: number, digits: number): string =>
  n.toLocaleString('es-CL', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function formatDistance(m: number): string {
  if (m < 1000) {
    return `${Math.round(m)} m`;
  }
  return `${nf(m / 1000, 1)} km`;
}

export function formatCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function formatRelative(iso: string, now: Date = new Date()): string {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) {
    return 'ahora';
  }
  if (min < 60) {
    return `hace ${min} min`;
  }
  const h = Math.floor(min / 60);
  if (h < 24) {
    return `hace ${h} h`;
  }
  const d = Math.floor(h / 24);
  if (d === 1) {
    return 'ayer';
  }
  return `hace ${d} días`;
}

/** Folio para mostrar: el servidor lo asigna al recibir el reporte, mientras tanto no hay. */
export function formatFolio(folio: string): string {
  return folio ? `#${folio}` : 'Folio por asignar';
}

/** Hora de la última sincronización, o «Aún sin sincronizar» si todavía no hubo ninguna. */
export function formatLastSync(d: Date | null): string {
  return d ? formatTime(d) : 'Aún sin sincronizar';
}

/** «1 reporte enviado» / «3 reportes enviados». */
export function formatSentCount(n: number): string {
  return n === 1 ? '1 reporte enviado' : `${n} reportes enviados`;
}

/** Hora local en formato 24 h (HH:MM). */
export function formatTime(d: Date): string {
  return d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Peso de un archivo: «8,4 KB», «182 KB» o «1,2 MB». Vacío si no se pudo medir (0 o inválido). */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  const kb = bytes / 1024;
  if (kb < 10) {
    return `${nf(kb, 1)} KB`;
  }
  if (kb < 1024) {
    return `${nf(Math.round(kb), 0)} KB`;
  }
  return `${nf(kb / 1024, 1)} MB`;
}

/** «1280×960». Vacío si no se pudo medir. */
export function formatDimensions(width: number, height: number): string {
  return width > 0 && height > 0 ? `${width}×${height}` : '';
}
