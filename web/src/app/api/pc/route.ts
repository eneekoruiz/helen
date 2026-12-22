import { after } from 'next/server';
import { pcRoute } from '../../../server/pcRoute.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = pcRoute((job) => after(job));
