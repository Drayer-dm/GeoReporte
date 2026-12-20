export interface WeatherMeta {
  label: string;
  /** Nombre de ionicon outline (ya registrado en icons.ts). */
  icon: string;
}

const UNKNOWN: WeatherMeta = { label: 'Condición desconocida', icon: 'thermometer-outline' };

/** Tabla WMO (código «weather_code» de Open-Meteo) en español. */
const WMO: Record<number, WeatherMeta> = {
  0: { label: 'Despejado', icon: 'sunny-outline' },
  1: { label: 'Mayormente despejado', icon: 'sunny-outline' },
  2: { label: 'Parcialmente nublado', icon: 'partly-sunny-outline' },
  3: { label: 'Nublado', icon: 'cloudy-outline' },
  45: { label: 'Niebla', icon: 'cloud-outline' },
  48: { label: 'Niebla con escarcha', icon: 'cloud-outline' },
  51: { label: 'Llovizna ligera', icon: 'rainy-outline' },
  53: { label: 'Llovizna', icon: 'rainy-outline' },
  55: { label: 'Llovizna intensa', icon: 'rainy-outline' },
  56: { label: 'Lluvia helada ligera', icon: 'rainy-outline' },
  57: { label: 'Lluvia helada intensa', icon: 'rainy-outline' },
  61: { label: 'Lluvia ligera', icon: 'rainy-outline' },
  63: { label: 'Lluvia', icon: 'rainy-outline' },
  65: { label: 'Lluvia intensa', icon: 'rainy-outline' },
  66: { label: 'Lluvia helada', icon: 'rainy-outline' },
  67: { label: 'Lluvia helada intensa', icon: 'rainy-outline' },
  71: { label: 'Nevada ligera', icon: 'snow-outline' },
  73: { label: 'Nevada', icon: 'snow-outline' },
  75: { label: 'Nevada intensa', icon: 'snow-outline' },
  77: { label: 'Granos de nieve', icon: 'snow-outline' },
  80: { label: 'Chubascos ligeros', icon: 'rainy-outline' },
  81: { label: 'Chubascos', icon: 'rainy-outline' },
  82: { label: 'Chubascos violentos', icon: 'rainy-outline' },
  85: { label: 'Chubascos de nieve', icon: 'snow-outline' },
  86: { label: 'Chubascos de nieve intensos', icon: 'snow-outline' },
  95: { label: 'Tormenta', icon: 'thunderstorm-outline' },
  96: { label: 'Tormenta con granizo', icon: 'thunderstorm-outline' },
  99: { label: 'Tormenta con granizo fuerte', icon: 'thunderstorm-outline' },
};

/** Etiqueta e icono para un código WMO. De noche, cielo despejado usa la luna. */
export function weatherMeta(code: number, isDay = true): WeatherMeta {
  const meta = Object.hasOwn(WMO, code) ? WMO[code] : undefined;
  if (!meta) {
    return UNKNOWN;
  }
  if (!isDay && (code === 0 || code === 1)) {
    return { label: meta.label, icon: 'moon-outline' };
  }
  return meta;
}
