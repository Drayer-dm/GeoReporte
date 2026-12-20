export const DEFAULT_REDIRECT = '/tabs/mapa';

/** Solo se aceptan rutas internas: empieza por '/', no por '//' y sin '://' (evita open redirect). */
export function safeRedirect(value: unknown): string {
  if (
    typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !value.includes('://') &&
    !value.includes('\\')
  ) {
    return value;
  }
  return DEFAULT_REDIRECT;
}
