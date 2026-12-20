import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { AppComponent } from './app.component';
import { AUTH_SESSION } from './core/auth/auth-session';
import { FirebaseAuthService } from './core/auth/firebase-auth.service';
import { REPORT_DATA_SOURCE } from './core/data/report-data-source';

const fakeSession = {
  ready: signal(true),
  user: signal({ uid: 'u1', email: 'a@b.com', displayName: 'Ana' }),
  whenReady: () => Promise.resolve(),
  idToken: () => Promise.resolve(null),
};

describe('AppComponent', () => {
  // ion-app programa temporizadores propios: se simulan y se vacían antes de desmontar jsdom
  // para que ninguno corra cuando `window` ya no existe.
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(async () => {
    TestBed.resetTestingModule();
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
  });

  it('should create the app', async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: REPORT_DATA_SOURCE, useValue: { list: () => of([]) } },
        { provide: AUTH_SESSION, useValue: fakeSession },
        { provide: FirebaseAuthService, useValue: { signOut: () => Promise.resolve() } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });
});
