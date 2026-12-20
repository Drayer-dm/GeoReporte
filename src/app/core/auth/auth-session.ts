import { InjectionToken } from '@angular/core';
import type { Signal } from '@angular/core';

export interface SessionUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

/**
 * Sesión del usuario, independiente del proveedor (hoy Firebase Auth).
 * La capa HTTP y el store dependen de este contrato, no de Firebase.
 */
export interface AuthSession {
  /** true cuando Firebase ya restauró (o descartó) la sesión guardada. */
  readonly ready: Signal<boolean>;
  readonly user: Signal<SessionUser | null>;
  /** Espera a que la sesión inicial esté resuelta. */
  whenReady(): Promise<void>;
  /** JWT de Firebase del usuario actual o null. forceRefresh = true tras un 401 del servidor. */
  idToken(forceRefresh?: boolean): Promise<string | null>;
}

export const AUTH_SESSION = new InjectionToken<AuthSession>('AUTH_SESSION');
