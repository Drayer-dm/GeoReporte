/**
 * Respuestas de las APIs externas de enriquecimiento. Son datos NO confiables:
 * todos los campos son opcionales y los servicios validan los tipos antes de usarlos.
 */

/** Nominatim `GET /reverse?format=jsonv2`. */
export interface NominatimAddressDto {
  road?: string;
  house_number?: string;
  pedestrian?: string;
  footway?: string;
  suburb?: string;
  neighbourhood?: string;
  city_district?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  state?: string;
  country?: string;
  [key: string]: string | undefined;
}

export interface NominatimReverseDto {
  display_name?: string;
  address?: NominatimAddressDto;
  /** Presente cuando no hay resultado, p. ej. «Unable to geocode». */
  error?: string;
}

/** Open-Meteo `GET /v1/forecast?current=...`. */
export interface OpenMeteoCurrentDto {
  time?: string;
  temperature_2m?: number;
  weather_code?: number;
  is_day?: number;
}

export interface OpenMeteoForecastDto {
  current?: OpenMeteoCurrentDto;
}
