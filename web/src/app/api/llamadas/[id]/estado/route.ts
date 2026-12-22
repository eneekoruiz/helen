import { callRoute } from '../../../../../server/gestiones/calls.ts';

export const runtime = 'nodejs';

export const POST = callRoute('status');
