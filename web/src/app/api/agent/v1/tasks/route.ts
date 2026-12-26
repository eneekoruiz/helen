import { after } from 'next/server';
import { agentRoutes } from '../../../../../server/agentApi.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

const routes = agentRoutes((job) => after(job));
export const POST = routes.createTask;
export const GET = routes.listTasks;
