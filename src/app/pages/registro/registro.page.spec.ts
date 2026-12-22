import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AlertController, ToastController } from '@ionic/angular';
import { vi } from 'vitest';

import { FirebaseAuthService } from '../../core/auth/firebase-auth.service';

import { RegistroPage } from './registro.page';

interface Internals {
  submit(): Promise<void>;
  form: {
    controls: { acceptTerms: { touched: boolean; setValue(v: boolean): void; errors: unknown } };
    patchValue(v: Record<string, unknown>): void;
  };
}

describe('RegistroPage', () => {
  let register: ReturnType<typeof vi.fn>;
  let page: Internals;

  beforeEach(async () => {
    register = vi.fn().mockResolvedValue(undefined);
    await TestBed.configureTestingModule({
      imports: [RegistroPage],
      providers: [
        provideRouter([]),
        { provide: FirebaseAuthService, useValue: { register, user: () => null } },
        { provide: AlertController, useValue: {} },
        { provide: ToastController, useValue: { create: vi.fn() } },
      ],
    }).compileComponents();
    page = TestBed.createComponent(RegistroPage).componentInstance as unknown as Internals;
    page.form.patchValue({ name: 'Ana', email: 'ana@correo.com', password: 'abc12345', confirm: 'abc12345' });
  });

  it('no envía sin aceptar los términos y deja el error visible', async () => {
    await page.submit();
    expect(register).not.toHaveBeenCalled();
    expect(page.form.controls.acceptTerms.errors).toEqual({ required: true });
    expect(page.form.controls.acceptTerms.touched).toBe(true);
  });

  it('el campo del formulario muestra el mensaje de error de los términos', async () => {
    const fixture = TestBed.createComponent(RegistroPage);
    fixture.detectChanges();
    const checkbox = (fixture.nativeElement as HTMLElement).querySelector('ion-checkbox');
    expect(checkbox?.getAttribute('errortext') ?? (checkbox as unknown as { errorText?: string })?.errorText).toBe(
      'Debes aceptar los términos para crear la cuenta',
    );
  });

  it('envía cuando los términos están aceptados', async () => {
    page.form.controls.acceptTerms.setValue(true);
    await page.submit();
    expect(register).toHaveBeenCalledWith('Ana', 'ana@correo.com', 'abc12345');
  });
});
