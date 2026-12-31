import { expect, test } from '@playwright/test';

import { base, day, open, says } from './fixture';

/** Work in progress is seen while it happens: in the conversation, and behind her face with everything else she is on. */

test.use({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });

test('while she is answering, what he said and that she is thinking are on screen until the answer lands', async ({ page }) => {
  let release!: () => void;
  const holdChat = new Promise<void>((done) => (release = done));
  await open(page, { answers: [says('Ya está revisado.')], holdChat });

  await page.getByLabel('Escribe a Helen').fill('revisa el correo');
  await page.getByRole('button', { name: 'Enviar' }).click();

  const now = page.getByRole('region', { name: 'Ahora' });
  await expect(now).toHaveAttribute('aria-busy', 'true');
  await expect(now.getByText('revisa el correo')).toBeVisible();
  await expect(now.getByText('Pensando', { exact: true })).toBeVisible();
  await expect(page.getByText('Ya está revisado.')).toHaveCount(0);

  release();
  await expect(page.getByText('Ya está revisado.')).toBeVisible();
  await expect(now.getByText('Pensando', { exact: true })).toHaveCount(0);
  await expect(now).toHaveAttribute('aria-busy', 'false');
});

test('behind her face, «En marcha» says what she is on and what is only watched or timed, and an errand can be dropped', async ({ page }) => {
  const at = day(0);
  const errand = (id: string, title: string, status: 'active' | 'waiting' | 'done', detail: string) => ({
    id,
    kind: 'cita' as const,
    title,
    via: 'whatsapp' as const,
    status,
    detail,
    createdAt: at,
    updatedAt: at,
  });
  const server = await open(page, {
    state: {
      ...base(),
      errands: [
        errand('e1', 'Cita con el dentista', 'active', 'Estoy hablando con la clínica.'),
        errand('e2', 'Respuesta de la aseguradora', 'waiting', 'Ya les escribí; falta que contesten.'),
        errand('e3', 'Reserva ya hecha', 'done', 'Quedó cerrada.'),
      ],
      watches: [{ id: 'w1', what: 'El precio de la bici', url: 'https://example.com/bici', every: 'hour', checkedAt: at, status: 'watching' }],
      timers: [{ id: 't1', label: 'La estufa se apaga', minutes: 45, endsAt: new Date(Date.now() + 45 * 60_000).toISOString() }],
    },
  });

  await page.getByRole('button', { name: /^Helen\. / }).click();
  const behind = page.getByRole('dialog', { name: 'Helen' });
  await expect(behind.getByRole('tab', { name: 'Ahora' })).toHaveAttribute('aria-selected', 'true');
  await expect(behind.getByRole('heading', { name: 'En marcha' })).toBeVisible();
  await expect(behind.getByText('Ahora mismo no llevo nada tuyo.')).toHaveCount(0);

  const active = behind.getByRole('region', { name: 'Cita con el dentista' });
  await expect(active).toContainText('En ello');
  await expect(active).toContainText('Estoy hablando con la clínica.');
  const waiting = behind.getByRole('region', { name: 'Respuesta de la aseguradora' });
  await expect(waiting).toContainText('Esperando respuesta');
  await expect(waiting).toContainText('falta que contesten');
  await expect(behind.getByText('Reserva ya hecha')).toHaveCount(0);

  await expect(behind.getByRole('button', { name: 'El precio de la bici', exact: true })).toBeVisible();
  await expect(behind.getByText(/Miro la web cada hora/)).toBeVisible();
  await expect(behind.getByText('La estufa se apaga')).toBeVisible();
  await expect(behind.getByText(/Suena a las \d{1,2}:\d{2}/)).toBeVisible();

  await active.getByRole('button', { name: 'Déjalo' }).click();
  await expect.poll(() => server.actions.at(-1)).toEqual({ action: 'cancelErrand', id: 'e1' });
});
