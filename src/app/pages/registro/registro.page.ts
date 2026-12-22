import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonButton, IonCheckbox, IonContent, IonIcon, IonInput, IonSpinner } from '@ionic/angular';

import { authErrorMessage } from '../../core/auth/auth-errors';
import { FirebaseAuthService } from '../../core/auth/firebase-auth.service';
import { safeRedirect } from '../../core/auth/redirect';
import { passwordsMatch, passwordStrength } from '../../core/auth/register-validators';
import { FeedbackService } from '../../core/services/feedback.service';
import { NetworkStatus } from '../../core/state/network-status';

@Component({
  selector: 'gr-registro',
  templateUrl: 'registro.page.html',
  styleUrl: 'registro.page.scss',
  imports: [ReactiveFormsModule, RouterLink, IonButton, IonCheckbox, IonContent, IonIcon, IonInput, IonSpinner],
})
export class RegistroPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(FirebaseAuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly feedback = inject(FeedbackService);
  protected readonly network = inject(NetworkStatus);

  protected readonly form = this.fb.group(
    {
      name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(40)]],
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, passwordStrength]],
      confirm: ['', [Validators.required]],
      acceptTerms: [false, [Validators.requiredTrue]],
    },
    { validators: passwordsMatch },
  );
  protected readonly showPassword = signal(false);
  protected readonly sending = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected nameError(): string {
    return this.form.controls.name.hasError('required') ? 'Escribe tu nombre' : 'Entre 2 y 40 caracteres';
  }

  protected emailError(): string {
    return this.form.controls.email.hasError('required') ? 'Escribe tu correo' : 'El correo no es válido';
  }

  protected passwordError(): string {
    const c = this.form.controls.password;
    if (c.hasError('required')) return 'Escribe una contraseña';
    if (c.hasError('minlength')) return 'Mínimo 8 caracteres';
    return 'Incluye al menos una letra y un número';
  }

  protected confirmMismatch(): boolean {
    return this.form.hasError('mismatch');
  }

  protected confirmError(): string {
    return this.form.controls.confirm.hasError('required') ? 'Repite la contraseña' : 'Las contraseñas no coinciden';
  }

  protected async submit(): Promise<void> {
    if (this.sending() || !this.network.online()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { name, email, password } = this.form.getRawValue();
    this.serverError.set(null);
    this.sending.set(true);
    try {
      await this.auth.register(name.trim(), email.trim(), password);
      await this.router.navigateByUrl(safeRedirect(this.route.snapshot.queryParamMap.get('redirect')), {
        replaceUrl: true,
      });
      void this.feedback.ok(`Bienvenido, ${name.trim()}`);
    } catch (err) {
      this.serverError.set(authErrorMessage(err));
    } finally {
      this.sending.set(false);
    }
  }
}
