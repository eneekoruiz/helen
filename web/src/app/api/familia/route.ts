import { guestRoute } from '../../../server/guestRoute.ts';

export const runtime = 'nodejs';
export const maxDuration = 60;

/** Family guests: menu and shopping list only, with their code (73). */
export const POST = guestRoute;
