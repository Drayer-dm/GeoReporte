import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { AUTH_SESSION } from '../../core/auth/auth-session';

import { TERMS_SECTIONS, TERMS_UPDATED, TERMS_VERSION } from './terminos.content';
import { TerminosPage } from './terminos.page';

describe('TerminosPage', () => {
  // ion-content programa temporizadores propios: se simulan para que no corran tras desmontar jsdom.
  beforeEach(() => vi.useFakeTimers());
  afterEach(async () => {
    TestBed.resetTestingModule();
    await vi.runOnlyPendingTimersAsync();
    vi.useRealTimers();
  });

  it('renderiza todas las secciones, el índice y la versión', async () => {
    await TestBed.configureTestingModule({
      imports: [TerminosPage],
      providers: [provideRouter([]), { provide: AUTH_SESSION, useValue: { user: signal(null), ready: signal(true) } }],
    }).compileComponents();
    const fixture = TestBed.createComponent(TerminosPage);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const titles = Array.from(root.querySelectorAll('h2')).map((h) => h.textContent ?? '');
    expect(titles).toHaveLength(TERMS_SECTIONS.length);
    TERMS_SECTIONS.forEach((s, i) => {
      expect(titles[i]).toContain(s.title);
      expect(root.querySelector(`#terminos-${s.id}`)).not.toBeNull();
    });
    expect(root.querySelectorAll('.terms-index a')).toHaveLength(TERMS_SECTIONS.length);
    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(root.textContent).toContain(`Versión ${TERMS_VERSION} · ${TERMS_UPDATED}`);
  });
});
