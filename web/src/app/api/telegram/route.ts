import { after } from 'next/server';
import { telegramRoute } from '../../../server/telegram.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = telegramRoute((job) => after(job));
