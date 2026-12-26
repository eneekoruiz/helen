import { exportRoute } from '../../../server/exportRoute.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The whole export, as a file to keep outside. */
export const GET = exportRoute;
