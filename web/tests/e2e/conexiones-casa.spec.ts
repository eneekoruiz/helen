import { expect, test } from '@playwright/test';

import { open } from './fixture';

/** Connecting the house from Ajustes: Philips Air+ by mailed code, Meross by its account. No real account is touched. */

test.use({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });

test('connects Philips Air+ with the code Philips mails him, sees his purifier, and can disconnect it', async ({ page }) => {
  const server = await open(page, {}, '/settings#philips');
  const philips = page.locator('#philips');
  await expect(philips).toHaveJSProperty('open', true);
  await expect(philips.getByText('sin contraseña y sin tocar ningún servidor')).toBeVisible();

  await philips.getByLabel('Correo de Philips Air+').fill('eneko@example.com');
  await philips.getByRole('button', { name: 'Mandarme el código' }).click();
  await expect(philips.getByText('Philips te ha mandado un código a eneko@example.com')).toBeVisible();
  await expect(philips.getByLabel('Correo de Philips Air+')).toHaveCount(0);

  await philips.getByLabel('Código de Philips').fill('123456');
  await philips.getByRole('button', { name: 'Conectar Philips Air+' }).click();
  await expect(philips.getByText('Conectado como eneko@example.com. Tu purificador: Purificador del salón.')).toBeVisible();
  await expect(philips.getByText('Al llegar a casa lo dejo en sueño y al salir, en turbo.')).toBeVisible();
  expect(server.philips.calls.filter(({ method }) => method === 'POST')).toEqual([
    { method: 'POST', action: 'otp', email: 'eneko@example.com' },
    { method: 'POST', action: 'connect', email: 'eneko@example.com', code: '123456' },
  ]);

  await philips.getByRole('button', { name: 'Desconectar Philips' }).click();
  await expect(page.getByText('Philips desconectado.')).toBeVisible();
  await expect(philips.getByLabel('Correo de Philips Air+')).toBeVisible();
  expect(server.philips.calls).toContainEqual({ method: 'DELETE' });
  expect(server.philips.connected).toBe(false);
});

test('Philips does not mail the code, then the code is wrong: she says so and what he wrote stays for another try', async ({ page }) => {
  const server = await open(
    page,
    { philips: { connected: false, devices: ['Purificador del salón'], otpFails: 1, connectFails: 1, calls: [] } },
    '/settings#philips',
  );
  const philips = page.locator('#philips');
  await philips.getByLabel('Correo de Philips Air+').fill('eneko@example.com');
  await philips.getByRole('button', { name: 'Mandarme el código' }).click();
  await expect(philips.getByRole('alert')).toHaveText('Philips no ha mandado el código. Prueba otra vez en un momento.');
  await expect(philips.getByLabel('Correo de Philips Air+')).toHaveValue('eneko@example.com');

  await philips.getByRole('button', { name: 'Mandarme el código' }).click();
  await philips.getByLabel('Código de Philips').fill('000000');
  await philips.getByRole('button', { name: 'Conectar Philips Air+' }).click();
  await expect(philips.getByRole('alert')).toHaveText('Ese código de Philips no vale o ha caducado.');
  await expect(philips.getByLabel('Código de Philips')).toHaveValue('000000');
  await expect(philips.getByText('Conectado como')).toHaveCount(0);

  await philips.getByLabel('Código de Philips').fill('123456');
  await philips.getByRole('button', { name: 'Conectar Philips Air+' }).click();
  await expect(philips.getByText('Conectado como eneko@example.com')).toBeVisible();
  expect(server.philips.calls.filter(({ method }) => method === 'POST').map(({ action }) => action)).toEqual(['otp', 'otp', 'connect', 'connect']);
});

test('connects Meross with its account, sees his devices, and can disconnect it', async ({ page }) => {
  const server = await open(page, {}, '/settings#meross');
  const meross = page.locator('#meross');
  await expect(meross).toHaveJSProperty('open', true);
  await expect(meross.getByText('los guarda cifrados. No hay que tocar ningún servidor.')).toBeVisible();

  await meross.getByLabel('Correo de Meross').fill('eneko@example.com');
  await meross.getByLabel('Contraseña de Meross').fill('clave-de-prueba');
  await meross.getByRole('button', { name: 'Conectar Meross' }).click();

  await expect(meross.getByText('Conectado como eneko@example.com. Tus aparatos: Estufa del salón.')).toBeVisible();
  await expect(meross.getByText('lo que calienta te pide el sí y se apaga solo')).toBeVisible();
  expect(server.meross.calls.filter(({ method }) => method === 'POST')).toEqual([{ method: 'POST', email: 'eneko@example.com', password: 'clave-de-prueba' }]);
  await expect(page.locator('body')).not.toContainText('clave-de-prueba');

  await meross.getByRole('button', { name: 'Desconectar Meross' }).click();
  await expect(page.getByText('Meross desconectado.')).toBeVisible();
  await expect(meross.getByLabel('Correo de Meross')).toBeVisible();
  expect(server.meross.calls).toContainEqual({ method: 'DELETE' });
  expect(server.meross.connected).toBe(false);
});

test('Meross already works from the server, and a refused account is told without losing what he wrote', async ({ page }) => {
  const server = await open(
    page,
    { meross: { connected: false, devices: ['Estufa del salón'], fromServer: true, connectFails: 1, calls: [] } },
    '/settings#meross',
  );
  const meross = page.locator('#meross');
  await expect(meross.getByText('Meross ya funciona desde el servidor. Si conectas tu cuenta aquí, manda la tuya')).toBeVisible();

  await meross.getByLabel('Correo de Meross').fill('eneko@example.com');
  await meross.getByLabel('Contraseña de Meross').fill('clave-de-prueba');
  await meross.getByRole('button', { name: 'Conectar Meross' }).click();
  await expect(meross.getByRole('alert')).toHaveText('Meross no reconoce ese correo o esa contraseña.');
  await expect(meross.getByLabel('Correo de Meross')).toHaveValue('eneko@example.com');
  await expect(meross.getByLabel('Contraseña de Meross')).toHaveValue('clave-de-prueba');
  await expect(meross.getByText('Conectado como')).toHaveCount(0);

  await meross.getByRole('button', { name: 'Conectar Meross' }).click();
  await expect(meross.getByText('Conectado como eneko@example.com')).toBeVisible();
  expect(server.meross.calls.filter(({ method }) => method === 'POST')).toHaveLength(2);
});
