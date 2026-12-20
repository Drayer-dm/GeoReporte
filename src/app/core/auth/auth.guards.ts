import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { Router } from '@angular/router';

import { AUTH_SESSION } from './auth-session';
import { DEFAULT_REDIRECT } from './redirect';

/** Exige sesión: si no hay usuario manda a /login conservando la ruta pedida. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const session = inject(AUTH_SESSION);
  const router = inject(Router);
  await session.whenReady();
  return session.user() ? true : router.createUrlTree(['/login'], { queryParams: { redirect: state.url } });
};

/** Para login/registro: si ya hay sesión va directo al mapa. */
export const guestGuard: CanActivateFn = async () => {
  const session = inject(AUTH_SESSION);
  const router = inject(Router);
  await session.whenReady();
  return session.user() ? router.createUrlTree([DEFAULT_REDIRECT]) : true;
};
