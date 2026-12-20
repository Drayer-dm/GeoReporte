import { signal } from '@angular/core';
import type { Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';

import { AUTH_SESSION } from './auth-session';
import type { SessionUser } from './auth-session';
import { authGuard, guestGuard } from './auth.guards';

function setup(user: SessionUser | null) {
  const fake = {
    ready: signal(true) as Signal<boolean>,
    user: signal(user),
    whenReady: () => Promise.resolve(),
    idToken: () => Promise.resolve(null),
  };
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AUTH_SESSION, useValue: fake }] });
  return TestBed.inject(Router);
}

const run = (guard: typeof authGuard, url = '/reporte/3') =>
  TestBed.runInInjectionContext(() => guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot));

describe('guards de sesión', () => {
  it('authGuard redirige a /login con redirect si no hay usuario', async () => {
    const router = setup(null);
    const res = await run(authGuard);
    expect(res instanceof UrlTree).toBe(true);
    expect(router.serializeUrl(res as UrlTree)).toBe('/login?redirect=%2Freporte%2F3');
  });

  it('authGuard deja pasar con usuario', async () => {
    setup({ uid: '1', email: 'a@b.com', displayName: null });
    expect(await run(authGuard)).toBe(true);
  });

  it('guestGuard manda al mapa si ya hay sesión', async () => {
    const router = setup({ uid: '1', email: 'a@b.com', displayName: null });
    const res = await run(guestGuard);
    expect(router.serializeUrl(res as UrlTree)).toBe('/tabs/mapa');
  });

  it('guestGuard deja pasar sin sesión', async () => {
    setup(null);
    expect(await run(guestGuard)).toBe(true);
  });
});
