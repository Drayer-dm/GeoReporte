import type { IonRouterOutlet } from '@ionic/angular';

/**
 * Vuelve con pop() si la pila del outlet lo permite; si no (enlace directo, recarga),
 * usa `fallback`. Nunca navigateBack hacia una vista que no está en la pila:
 * eso destruye las pestañas.
 */
export async function popOrElse(outlet: IonRouterOutlet | null, fallback: () => Promise<unknown>): Promise<void> {
  if (outlet?.canGoBack()) {
    await outlet.pop();
    return;
  }
  await fallback();
}
