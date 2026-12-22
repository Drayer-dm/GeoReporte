import type { Routes } from '@angular/router';

import { authGuard, guestGuard } from './core/auth/auth.guards';
import { unsavedChangesGuard } from './pages/reporte-editar/unsaved-changes.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
    canActivate: [guestGuard],
  },
  {
    path: 'registro',
    loadComponent: () => import('./pages/registro/registro.page').then((m) => m.RegistroPage),
    canActivate: [guestGuard],
  },
  {
    // pública a propósito (sin guard): se abre desde el registro, antes de tener sesión
    path: 'terminos',
    loadComponent: () => import('./pages/terminos/terminos.page').then((m) => m.TerminosPage),
  },
  {
    path: 'tabs',
    canActivate: [authGuard],
    loadComponent: () => import('./tabs/tabs.page').then((m) => m.TabsPage),
    children: [
      {
        path: 'mapa',
        loadComponent: () => import('./pages/mapa/mapa.page').then((m) => m.MapaPage),
      },
      {
        path: 'reportes',
        loadComponent: () => import('./pages/reportes/reportes.page').then((m) => m.ReportesPage),
      },
      {
        path: 'cola',
        loadComponent: () => import('./pages/cola/cola.page').then((m) => m.ColaPage),
      },
      { path: '', redirectTo: 'mapa', pathMatch: 'full' },
    ],
  },
  {
    path: 'reporte/:id',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/reporte-detalle/reporte-detalle.page').then((m) => m.ReporteDetallePage),
  },
  {
    path: 'reporte/:id/editar',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/reporte-editar/reporte-editar.page').then((m) => m.ReporteEditarPage),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'guia-visual',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/guia-visual/guia-visual.page').then((m) => m.GuiaVisualPage),
  },
  { path: '', redirectTo: 'tabs/mapa', pathMatch: 'full' },
  { path: '**', redirectTo: 'tabs/mapa' },
];
