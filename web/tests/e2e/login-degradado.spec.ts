import { expect, test, type Route } from '@playwright/test';

import { open } from './fixture';

/** Her door when Recordatorios, or the connection itself, does not answer. The server is the fake one of fixture.ts. */

test.use({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });

test('with no connection she opens with what this phone last saw, and does not ask him to sign in again', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();

  const down = (route: Route) => route.abort('connectionrefused');
  await page.route('**/api/session', down);
  await page.route('**/api/state', down);
  await page.reload();

  const notice = page.getByRole('status').filter({ hasText: 'Sin conexión: ves lo de la última vez' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Despierta a Helen' })).toHaveCount(0);

  // When it answers again, one tap brings her up to date and the notice goes.
  await page.unroute('**/api/session', down);
  await page.unroute('**/api/state', down);
  await notice.getByRole('button', { name: 'Reintentar' }).click();
  await expect(notice).toBeHidden();
  await expect(page.getByRole('checkbox', { name: 'Pagar el alquiler' }).first()).toBeVisible();
});

test('Recordatorios down and her door not seeded: she says that, not that his password is wrong, and he can try again', async ({ page }) => {
  const server = await open(page, { signedIn: false, signInDown: true });
  await expect(page.getByText('aunque no responda, esta puerta es suya')).toBeVisible();
  await page.getByLabel('Correo').fill('eneko@example.com');
  await page.getByLabel('Contraseña').fill('buena');
  await page.getByRole('button', { name: 'Entrar' }).click();

  const alert = page.getByRole('alert').filter({ hasText: 'Tu identidad de Helen' });
  await expect(alert).toContainText('Tu identidad de Helen aún no está sembrada y Recordatorios no responde');
  await expect(alert).toContainText('en Ajustes, Cuenta, guarda tu contraseña de Helen');
  await expect(alert).not.toContainText('no son correctos');
  // What he wrote stays, and the button is his again.
  await expect(page.getByLabel('Correo')).toHaveValue('eneko@example.com');
  await expect(page.getByLabel('Contraseña')).toHaveValue('buena');
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeEnabled();

  server.signInDown = false;
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByLabel('Código de verificación').fill('123456');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Eneko');
  await expect(alert).toHaveCount(0);
});

test('he seeds her own password from Cuenta, and from then on the door is hers', async ({ page }) => {
  const server = await open(page, { ownPassword: { seeded: false, fromServer: false } }, '/settings#cuenta');
  await expect(page.getByText('Tu identidad de Helen aún no está sembrada')).toBeVisible();
  await expect(page.getByText('entrar depende de que Recordatorios responda')).toBeVisible();

  await page.getByLabel('Contraseña de Helen').fill('clave-propia-de-prueba');
  await page.getByRole('button', { name: 'Guardar mi contraseña de Helen' }).click();

  await expect(page.getByText('Contraseña de Helen guardada: ya entras sin Recordatorios.')).toBeVisible();
  await expect(page.getByText('Tu contraseña de Helen está guardada: entras aunque Recordatorios no responda.')).toBeVisible();
  await expect(page.getByLabel('Contraseña de Helen')).toHaveValue('');
  expect(server.ownSaved).toEqual(['clave-propia-de-prueba']);

  // It stays seeded when he comes back.
  await page.reload();
  await expect(page.getByText('Tu contraseña de Helen está guardada')).toBeVisible();
  await expect(page.getByText('aún no está sembrada')).toHaveCount(0);
});
