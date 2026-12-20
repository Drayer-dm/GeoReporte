import { HttpContext, HttpContextToken } from '@angular/common/http';

/**
 * uid con el que empezó una operación. Si la sesión cambia a mitad (otro usuario),
 * el interceptor de auth aborta la petición en vez de enviarla con otra identidad.
 */
export const EXPECTED_UID = new HttpContextToken<string | null>(() => null);

export function contextForUid(uid: string): HttpContext {
  return new HttpContext().set(EXPECTED_UID, uid);
}
