import { callRoute } from '../../../../server/gestiones/calls.ts';

export const runtime = 'nodejs';
export const maxDuration = 30;

export const POST = callRoute('voice');
