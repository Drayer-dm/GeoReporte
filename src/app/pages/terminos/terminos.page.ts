import { Component, inject } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRouterOutlet,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular';

import { AUTH_SESSION } from '../../core/auth/auth-session';
import { popOrElse } from '../../core/utils/navigation';

import { TERMS_DISCLAIMER, TERMS_INTRO, TERMS_SECTIONS, TERMS_UPDATED, TERMS_VERSION } from './terminos.content';

/**
 * Términos de uso y política de privacidad. Ruta pública: se abre desde el registro, sin sesión.
 * El contenido vive en terminos.content.ts.
 */
@Component({
  selector: 'gr-terminos',
  templateUrl: 'terminos.page.html',
  styleUrl: 'terminos.page.scss',
  imports: [IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar],
})
export class TerminosPage {
  private readonly nav = inject(NavController);
  private readonly session = inject(AUTH_SESSION);
  private readonly outlet = inject(IonRouterOutlet, { optional: true });

  protected readonly intro = TERMS_INTRO;
  protected readonly sections = TERMS_SECTIONS;
  protected readonly version = TERMS_VERSION;
  protected readonly updated = TERMS_UPDATED;
  protected readonly disclaimer = TERMS_DISCLAIMER;

  /** Con historial vuelve a la pantalla anterior (el registro conserva lo escrito); sin él, al inicio que toque. */
  protected back(): Promise<void> {
    return popOrElse(this.outlet, () => this.nav.navigateRoot(this.session.user() ? '/tabs/mapa' : '/login'));
  }

  /** Scroll suave hasta la sección, dentro del ion-content (sin tocar la URL). */
  protected goTo(event: Event, id: string): void {
    event.preventDefault();
    const target = document.getElementById(`terminos-${id}`);
    if (!target) {
      return;
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    // el foco acompaña al lector de pantalla hasta el título de la sección
    target.focus({ preventScroll: true });
  }
}
