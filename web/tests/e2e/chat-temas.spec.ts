import { expect, test } from '@playwright/test';

import type { ChatEvent, HelenState, Turn } from '../../src/lib/contract';
import type { Persona, PersonaId } from '../../src/lib/equipo';

import { base, open } from './fixture';

/** Changing topic in the conversation: the specialist of each topic signs its own answer, and the one before stays signed. */

test.use({ locale: 'es-ES', timezoneId: 'Europe/Madrid' });

const persona = (id: PersonaId, name: string, area: Persona['area']): Persona => ({ id, name, role: name.toLowerCase(), area, personality: '', voice: { description: '', rate: 1, pitch: 1 } });
const equipo: NonNullable<HelenState['equipo']> = {
  personas: [persona('dinero', 'Gerente', 'dinero'), persona('profesor', 'Profesora', 'estudio')],
  own: [],
  goals: [],
  quarter: '2026-T4',
  mode: null,
  debates: [],
  proposals: [],
};
const turn = (id: string, role: Turn['role'], text: string, who?: PersonaId): Turn => ({ id, at: new Date().toISOString(), channel: 'web', role, text, ...(who ? { who } : {}) });
const answer = (who: PersonaId, text: string): ChatEvent[] => [
  { type: 'status', label: 'Mirando lo tuyo', who },
  { type: 'text', delta: text },
  { type: 'done', turn: turn(`h-${who}`, 'helen', text, who) },
];

test('two topics in the conversation, each signed by its specialist', async ({ page }) => {
  const turns = [
    turn('u1', 'user', '¿Cuánto me deben?'),
    turn('h1', 'helen', 'Te deben 30 €.', 'dinero'),
    turn('u2', 'user', '¿Y cuándo es el examen de Robótica?'),
    turn('h2', 'helen', 'El 7 de enero.', 'profesor'),
  ];
  await open(page, { state: { ...base(), turns, equipo } });
  await expect(page.locator('.turn__who')).toHaveText(['Gerente', 'Profesora']);
  await expect(page.getByText('Te deben 30 €.')).toBeVisible();
  await expect(page.getByText('El 7 de enero.')).toBeVisible();
  await expect(page.getByLabel('Escribe a Helen')).toBeVisible();
});

test('he changes topic and the new specialist signs, without the first answer losing its signature', async ({ page }) => {
  const server = await open(page, { state: { ...base(), equipo }, answers: [answer('dinero', 'Te deben 30 €.'), answer('profesor', 'El examen es el 7 de enero.')] });

  await page.getByLabel('Escribe a Helen').fill('¿Cuánto me deben?');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('Te deben 30 €.')).toBeVisible();
  await expect(page.locator('.turn__who')).toHaveText(['Gerente']);

  await page.getByLabel('Escribe a Helen').fill('cambio de tema: ¿cuándo es el examen de Robótica?');
  await page.getByRole('button', { name: 'Enviar' }).click();
  await expect(page.getByText('El examen es el 7 de enero.')).toBeVisible();
  await expect(page.locator('.turn__who')).toHaveText(['Gerente', 'Profesora']);
  expect(server.asked.map(({ text }) => text)).toEqual(['¿Cuánto me deben?', 'cambio de tema: ¿cuándo es el examen de Robótica?']);
});
