import type { Provider } from '@angular/core';

import { AUTH_SESSION } from './auth-session';
import { FirebaseAuthService } from './firebase-auth.service';

/** Registra la sesión de Firebase como implementación de AUTH_SESSION. */
export function provideAuth(): Provider[] {
  return [{ provide: AUTH_SESSION, useExisting: FirebaseAuthService }];
}
