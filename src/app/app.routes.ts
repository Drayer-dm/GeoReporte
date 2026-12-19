import type { Routes } from '@angular/router';

import { unsavedChangesGuard } from './pages/reporte-editar/unsaved-changes.guard';

export const routes: Routes = [
  {
    path: 'tabs',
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
    loadComponent: () => import('./pages/reporte-detalle/reporte-detalle.page').then((m) => m.ReporteDetallePage),
  },
  {
    path: 'reporte/:id/editar',
    loadComponent: () => import('./pages/reporte-editar/reporte-editar.page').then((m) => m.ReporteEditarPage),
    canDeactivate: [unsavedChangesGuard],
  },
  {
    path: 'guia-visual',
    loadComponent: () => import('./pages/guia-visual/guia-visual.page').then((m) => m.GuiaVisualPage),
  },
  { path: '', redirectTo: 'tabs/mapa', pathMatch: 'full' },
  { path: '**', redirectTo: 'tabs/mapa' },
];
