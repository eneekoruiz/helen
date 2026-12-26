import { after } from 'next/server';
import { agentRoutes } from '../../../../../server/agentApi.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const POST = agentRoutes((job) => after(job)).ask;
