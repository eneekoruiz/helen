import { agentRoutes } from '../../../../../../../server/agentApi.ts';

export const runtime = 'nodejs';

export const POST = agentRoutes(() => undefined).cancelTask;
