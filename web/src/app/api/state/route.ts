import { after } from 'next/server';
import { stateRoute } from '../../../server/stateRoute.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const GET = stateRoute((job) => after(job));
export const POST = GET;
