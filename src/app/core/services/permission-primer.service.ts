import { inject, Injectable } from '@angular/core';
import { AlertController } from '@ionic/angular';

import { PERMISSION_COPY } from '../../pages/terminos/terminos.content';
import { KEY_VALUE_STORAGE } from '../storage/offline-cache.service';

export type PermissionKind = keyof typeof PERMISSION_COPY;

/** Clave de Preferences con los tipos de permiso ya explicados en este dispositivo (lista JSON). */
export const EXPLAINED_KEY = 'gr.permisos.explicados.v1';

const KINDS = Object.keys(PERMISSION_COPY) as PermissionKind[];

/**
 * Aviso previo al diálogo del sistema («pre-permiso»): explica para qué se usa la ubicación o la cámara.
 * Se muestra una sola vez por tipo y por dispositivo. Quien lo llama decide si procede (solo con el
 * permiso aún sin decidir); este servicio solo recuerda qué avisos ya se vieron. Nunca lanza errores.
 */
@Injectable({ providedIn: 'root' })
export class PermissionPrimerService {
  private readonly storage = inject(KEY_VALUE_STORAGE);
  private readonly alertCtrl = inject(AlertController);
  /** Si dos peticiones coinciden, comparten el mismo aviso en vez de abrir dos alertas. */
  private readonly inFlight = new Map<PermissionKind, Promise<void>>();

  /** Resuelve cuando el usuario pulsa «Continuar» (o enseguida si ya se explicó este permiso). */
  explainOnce(kind: PermissionKind): Promise<void> {
    let pending = this.inFlight.get(kind);
    if (!pending) {
      pending = this.run(kind).finally(() => this.inFlight.delete(kind));
      this.inFlight.set(kind, pending);
    }
    return pending;
  }

  private async run(kind: PermissionKind): Promise<void> {
    try {
      const seen = await this.load();
      if (seen.has(kind)) {
        return;
      }
      // Se marca antes de mostrarlo: si la app se cierra con el aviso abierto, no se repite.
      seen.add(kind);
      await this.storage.set(EXPLAINED_KEY, JSON.stringify([...seen]));
      const copy = PERMISSION_COPY[kind];
      const alert = await this.alertCtrl.create({
        header: copy.header,
        message: copy.message,
        backdropDismiss: false,
        buttons: [{ text: 'Continuar', role: 'confirm' }],
      });
      await alert.present();
      await alert.onDidDismiss();
    } catch {
      // sin almacenamiento o sin alertas: se sigue al diálogo del sistema sin aviso
    }
  }

  private async load(): Promise<Set<PermissionKind>> {
    try {
      const raw = await this.storage.get(EXPLAINED_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? KINDS.filter((k) => parsed.includes(k)) : []);
    } catch {
      return new Set();
    }
  }
}
