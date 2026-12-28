import { oauthRoutes } from '../../../../server/oauth.ts';

export const runtime = 'nodejs';

export const GET = oauthRoutes.asking;
export const POST = oauthRoutes.allow;
