import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';
import { vi } from 'vitest';

import { FirebaseAuthService } from '../../core/auth/firebase-auth.service';

import { LoginPage } from './login.page';

describe('LoginPage', () => {
  it('no envía con el formulario inválido', async () => {
    const signIn = vi.fn();
    await TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        provideRouter([]),
        { provide: FirebaseAuthService, useValue: { signIn, user: () => null } },
        { provide: AlertController, useValue: {} },
        { provide: ToastController, useValue: {} },
      ],
    }).compileComponents();
    const page = TestBed.createComponent(LoginPage).componentInstance as unknown as {
      submit(): Promise<void>;
      form: { controls: { email: { touched: boolean } } };
    };
    await page.submit();
    expect(signIn).not.toHaveBeenCalled();
    expect(page.form.controls.email.touched).toBe(true);
  });
});
