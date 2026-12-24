import { accessRoute, readAccessRoute } from '../../../server/accessRoute.ts';

export const runtime = 'nodejs';
/** Locking all there is, document by document, may take a while the first time. */
export const maxDuration = 60;

export const GET = readAccessRoute;
export const POST = accessRoute;
