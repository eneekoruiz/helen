import { after } from 'next/server';
import { actionsRoute } from '../../../server/actionsRoute.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** What the buttons do. */
export const POST = actionsRoute((job) => after(job));
