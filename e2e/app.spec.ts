import { expect, type Page, test } from '@playwright/test';

/** Botón de Ionic por su texto exacto (el <button> real vive dentro de su Shadow DOM). */
const ionButton = (page: Page, text: string) =>
  page.locator('ion-button:visible').filter({ hasText: new RegExp(`^\\s*${text}\\s*$`) });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('sin sesión, la app lleva al inicio de sesión y recuerda la ruta pedida', async ({ page }) => {
  await expect(page).toHaveURL(/\/login\?redirect=%2Ftabs%2Fmapa$/);
  await expect(page.getByRole('heading', { name: 'Iniciar sesión' })).toBeVisible();
});

test('entrar con los campos vacíos muestra un error en cada campo', async ({ page }) => {
  await ionButton(page, 'Entrar').click();
  await expect(page.getByText('Escribe tu correo')).toBeVisible();
  await expect(page.getByText('Escribe tu contraseña')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test('el registro valida los datos y exige aceptar los términos', async ({ page }) => {
  await ionButton(page, 'Crear cuenta').click();
  await expect(page).toHaveURL(/\/registro$/);
  // Durante la transición la página de login sigue visible: se apunta al botón de envío del formulario.
  await page.locator('ion-button[type=submit]:visible', { hasText: 'Crear cuenta' }).click();
  await expect(page.getByText('Escribe tu nombre')).toBeVisible();
  await expect(page.getByText('Repite la contraseña')).toBeVisible();
  await expect(page.getByText('Debes aceptar los términos para crear la cuenta')).toBeVisible();
});

test('los términos se leen sin sesión', async ({ page }) => {
  await page.getByRole('link', { name: 'Términos y la Política de privacidad' }).click();
  await expect(page).toHaveURL(/\/terminos$/);
  await expect(page.getByRole('heading', { name: 'Términos y privacidad', level: 1 })).toBeVisible();
});

test('sin conexión avisa y desactiva el botón de entrar', async ({ page, context }) => {
  await expect(ionButton(page, 'Entrar')).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText('Necesitas conexión para entrar')).toBeVisible();
  await expect(ionButton(page, 'Entrar')).toHaveAttribute('aria-disabled', 'true');
});
