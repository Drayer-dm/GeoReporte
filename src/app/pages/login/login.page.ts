import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AlertController, IonButton, IonContent, IonIcon, IonInput, IonSpinner } from '@ionic/angular';

import { authErrorMessage } from '../../core/auth/auth-errors';
import { FirebaseAuthService } from '../../core/auth/firebase-auth.service';
import { safeRedirect } from '../../core/auth/redirect';
import { FeedbackService } from '../../core/services/feedback.service';
import { NetworkStatus } from '../../core/state/network-status';

@Component({
  selector: 'gr-login',
  templateUrl: 'login.page.html',
  styleUrl: 'login.page.scss',
  imports: [ReactiveFormsModule, RouterLink, IonButton, IonContent, IonIcon, IonInput, IonSpinner],
})
export class LoginPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(FirebaseAuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly feedback = inject(FeedbackService);
  private readonly alertCtrl = inject(AlertController);
  protected readonly network = inject(NetworkStatus);

  protected readonly form = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]],
  });
  protected readonly showPassword = signal(false);
  protected readonly sending = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected emailError(): string {
    return this.form.controls.email.hasError('required') ? 'Escribe tu correo' : 'El correo no es válido';
  }

  protected passwordError(): string {
    return 'Escribe tu contraseña';
  }

  protected async submit(): Promise<void> {
    if (this.sending() || !this.network.online()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, password } = this.form.getRawValue();
    this.serverError.set(null);
    this.sending.set(true);
    try {
      await this.auth.signIn(email.trim(), password);
      const name = this.auth.user()?.displayName ?? this.auth.user()?.email ?? '';
      await this.router.navigateByUrl(safeRedirect(this.route.snapshot.queryParamMap.get('redirect')), {
        replaceUrl: true,
      });
      void this.feedback.ok(name ? `Bienvenido, ${name}` : 'Bienvenido');
    } catch (err) {
      this.serverError.set(authErrorMessage(err));
    } finally {
      this.sending.set(false);
    }
  }

  protected async forgotPassword(): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Recuperar contraseña',
      message: 'Escribe tu correo y te enviaremos un enlace.',
      inputs: [
        {
          name: 'email',
          type: 'email',
          placeholder: 'tu@correo.com',
          value: this.form.controls.email.value,
          attributes: { autocomplete: 'email', inputmode: 'email' },
        },
      ],
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Enviar enlace', role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values?: { email?: string } }>();
    const email = data?.values?.email?.trim();
    if (role !== 'confirm' || !email) {
      return;
    }
    try {
      await this.auth.sendPasswordReset(email);
    } catch {
      // se ignora a propósito: la respuesta es siempre genérica para no revelar qué cuentas existen
    }
    void this.feedback.ok('Si el correo está registrado, te enviamos un enlace');
  }
}
