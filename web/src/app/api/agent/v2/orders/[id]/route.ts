import { agentV2Routes } from '../../../../../../server/agentV2.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

export const GET = agentV2Routes.getOrder;
export const DELETE = agentV2Routes.cancelOrder;
