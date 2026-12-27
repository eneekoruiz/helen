import { agentV2Routes } from '../../../../../../server/agentV2.ts';

export const runtime = 'nodejs';
export const GET = agentV2Routes.getApproval;
export const DELETE = agentV2Routes.withdrawApproval;
