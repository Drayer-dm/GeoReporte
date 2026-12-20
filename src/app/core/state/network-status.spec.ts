import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { AUTH_SESSION } from '../auth/auth-session';
import { REPORT_DATA_SOURCE } from '../data/report-data-source';

import { ConnectivityStore } from './connectivity.store';
import { NetworkStatus } from './network-status';

describe('NetworkStatus', () => {
  let status: NetworkStatus;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: REPORT_DATA_SOURCE, useValue: { list: () => of([]) } },
        {
          provide: AUTH_SESSION,
          useValue: {
            ready: signal(true),
            user: signal({ uid: 'u1', email: null, displayName: null }),
            whenReady: () => Promise.resolve(),
            idToken: () => Promise.resolve(null),
          },
        },
      ],
    });
    status = TestBed.inject(NetworkStatus);
  });

  it('online combina la red real con el simulador', () => {
    expect(status.online()).toBe(true);

    status.simulatedOffline.set(true);
    expect(status.online()).toBe(false);

    status.simulatedOffline.set(false);
    status.realOnline.set(false);
    expect(status.online()).toBe(false);

    status.simulatedOffline.set(true);
    expect(status.online()).toBe(false);

    status.realOnline.set(true);
    status.simulatedOffline.set(false);
    expect(status.online()).toBe(true);
  });

  it('el interruptor del menú (setOnline) solo toca la parte simulada', () => {
    const connectivity = TestBed.inject(ConnectivityStore);
    connectivity.setOnline(false);
    expect(status.simulatedOffline()).toBe(true);
    expect(status.realOnline()).toBe(true);
    expect(connectivity.online()).toBe(false);
    connectivity.setOnline(true);
    expect(connectivity.online()).toBe(true);
  });
});
