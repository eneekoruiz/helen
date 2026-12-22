import { after } from 'next/server';
import { chatRoute } from '../../../server/chatRoute.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = chatRoute((job) => after(job));
