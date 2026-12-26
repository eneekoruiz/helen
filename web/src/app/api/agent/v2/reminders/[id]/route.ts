import { agentV2Routes } from '../../../../../../server/agentV2.ts';

export const runtime = 'nodejs';
export const PATCH = agentV2Routes.updateReminder;
export const DELETE = agentV2Routes.deleteReminder;
