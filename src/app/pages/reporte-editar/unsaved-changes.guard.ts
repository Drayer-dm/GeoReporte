import type { CanDeactivateFn } from '@angular/router';

/** Lo que una página con formulario ofrece al guard para decidir si se puede salir. */
export interface HasUnsavedChanges {
  canLeave(): boolean | Promise<boolean>;
}

/**
 * canDeactivate de la edición. Se ejecuta en cualquier salida: botón de volver de la
 * página, botón atrás de Android (IonRouterOutlet.pop), atrás del navegador o menú.
 * La decisión (guardando / cambios sin guardar) vive en canLeave() de la página.
 */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (component) => component.canLeave();
