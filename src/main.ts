import { bootstrapApplication } from '@angular/platform-browser';
import {
  RouteReuseStrategy,
  provideRouter,
  withComponentInputBinding,
  withPreloading,
  withRouterConfig,
  PreloadAllModules,
} from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular';
import { defineCustomElements } from '@ionic/pwa-elements/loader';

import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { MockReportDataSource } from './app/core/data/mock-report-data-source';
import { REPORT_DATA_SOURCE } from './app/core/data/report-data-source';
import { registerIcons } from './app/core/icons';

registerIcons();
// Elementos web de la cámara (modal de captura) para cuando la app corre en el navegador.
void defineCustomElements(window);

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular({
      mode: 'md',
      rippleEffect: false,
      backButtonText: '',
      backButtonIcon: 'arrow-back-outline',
      // textos de alert/toast siempre como texto plano (nunca HTML)
      innerHTMLTemplatesEnabled: false,
    }),
    { provide: REPORT_DATA_SOURCE, useExisting: MockReportDataSource },
    provideRouter(
      routes,
      withPreloading(PreloadAllModules),
      withComponentInputBinding(),
      // Si un guard (salir sin guardar) cancela un "atrás" del navegador, Angular
      // restaura la posición moviéndose en el historial en vez de reemplazar la
      // entrada; así el historial no queda desfasado.
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
  ],
});
