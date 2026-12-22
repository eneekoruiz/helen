import { after } from 'next/server';
import { alexaRoute } from '../../../server/alexa.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = alexaRoute((job) => after(job));
