import { after } from 'next/server';
import { askRoute } from '../../../server/askRoute.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = askRoute((job) => after(job));
