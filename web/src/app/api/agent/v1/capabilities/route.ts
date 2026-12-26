import { agentRoutes } from '../../../../../server/agentApi.ts';

export const runtime = 'nodejs';

export const GET = agentRoutes(() => undefined).capabilities;
