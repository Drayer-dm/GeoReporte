import { isDevMode } from '@angular/core';

/** Traduce los errores de Firebase Auth a mensajes en español para el usuario. */
const MESSAGES: Record<string, string> = {
  // los tres se unifican para no revelar si la cuenta existe
  'auth/invalid-credential': 'Correo o contraseña incorrectos',
  'auth/user-not-found': 'Correo o contraseña incorrectos',
  'auth/wrong-password': 'Correo o contraseña incorrectos',
  'auth/email-already-in-use': 'Ya existe una cuenta con ese correo',
  'auth/weak-password': 'La contraseña es demasiado débil',
  'auth/invalid-email': 'El correo no es válido',
  'auth/too-many-requests': 'Demasiados intentos. Espera un momento e inténtalo de nuevo',
  'auth/network-request-failed': 'Sin conexión. Revisa tu red',
  'auth/operation-not-allowed': 'El acceso con correo no está activado en Firebase',
  'auth/user-disabled': 'Esta cuenta está deshabilitada',
  'auth/missing-password': 'Escribe tu contraseña',
  'auth/password-does-not-meet-requirements': 'La contraseña no cumple la política de seguridad del proyecto',
  'auth/admin-restricted-operation': 'El registro de cuentas nuevas está desactivado en Firebase',
  'auth/configuration-not-found': 'Firebase Authentication no está configurado en el proyecto',
  'auth/invalid-api-key': 'La configuración de Firebase de la app no es válida',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'La configuración de Firebase de la app no es válida',
  'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase',
  'auth/missing-recaptcha-token': 'Firebase exige una verificación reCAPTCHA que la app no envía',
  'auth/invalid-recaptcha-token': 'Firebase exige una verificación reCAPTCHA que la app no envía',
};

const GENERIC = 'No se pudo completar la operación. Inténtalo de nuevo';

export function authErrorMessage(err: unknown): string {
  const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code: unknown }).code : null;
  if (isDevMode() && typeof code === 'string') {
    // Solo el código (nunca correo ni contraseña): sirve para diagnosticar la configuración de Firebase.
    console.warn(`[auth] ${code}`);
  }
  return (typeof code === 'string' && MESSAGES[code]) || GENERIC;
}
