export type MapLayerKey = 'light' | 'streets';

export interface TileLayerConfig {
  url: string;
  options: { maxZoom: number; attribution: string };
}

/**
 * Teselas estándar de OpenStreetMap: sin API key, con atribución obligatoria.
 * Ambas capas usan la misma fuente; el aspecto "claro" (mate y desaturado) o
 * "calles" (algo de color) lo da un filtro CSS en theme/_map.scss.
 *
 * Política de uso de OSM: válido para desarrollo y demostración; prohíbe la
 * descarga masiva (precarga offline). En producción conviene un proveedor
 * dedicado con su clave en una variable de entorno.
 * https://operations.osmfoundation.org/policies/tiles/
 */
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

export const TILE_LAYERS: Record<MapLayerKey, TileLayerConfig> = {
  light: { url: OSM_URL, options: { maxZoom: 19, attribution: ATTRIBUTION } },
  streets: { url: OSM_URL, options: { maxZoom: 19, attribution: ATTRIBUTION } },
};
