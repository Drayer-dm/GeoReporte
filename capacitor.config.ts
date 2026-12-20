import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Identificador único del paquete (Android applicationId / iOS bundle id).
  appId: 'cl.georeporte.app',
  appName: 'GeoReporte',
  webDir: 'www',
  // La política de uso de Nominatim pide identificar la aplicación; en el WebView el Referer
  // es https://localhost, así que se añade el nombre de la app al User-Agent.
  appendUserAgent: 'GeoReporte/0.1 (app academica)',
};

export default config;
