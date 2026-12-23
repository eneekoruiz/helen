/**
 * Where other apps share something with her. The service worker answers before it gets here; without one yet (she has
 * just been installed) nothing can be kept, and he only has to share it again.
 */
export const POST = (request: Request): Response => Response.redirect(new URL('/?compartido=1', request.url), 303);
export const GET = POST;
