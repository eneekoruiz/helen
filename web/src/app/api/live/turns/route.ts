import { after } from 'next/server';
import { liveTurns } from '../../../../server/live.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = liveTurns((job) => after(job));
