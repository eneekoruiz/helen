import { agentV2Routes } from '../../../../../../server/agentV2.ts';

export const runtime = 'nodejs';
export const GET = agentV2Routes.listFinanceRequests;
export const POST = agentV2Routes.createFinanceRequest;
