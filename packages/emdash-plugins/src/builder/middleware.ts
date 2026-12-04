import type { MiddlewareHandler } from 'astro';

export const onRequest: MiddlewareHandler = async (context, next) => {
  // A signed preview may be any host route; none of them belongs in a search index.
  const preview = context.url?.searchParams.has('_preview') ?? false;
  const response = await next();
  try {
    addSecurityHeaders(response.headers, preview);
    return response;
  } catch (error) {
    // Response.redirect() and fetch() responses have immutable headers, so copy them into a new response.
    if (!(error instanceof TypeError)) throw error;
    const copy = new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
    addSecurityHeaders(copy.headers, preview);
    return copy;
  }
};

function addSecurityHeaders(headers: Headers, preview: boolean) {
  if (preview) {
    // Directives after a crawler name apply to that crawler only, so the rule for everyone goes first; the host's own value follows.
    const own = headers.get('X-Robots-Tag');
    if (!own?.startsWith('noindex, nofollow')) headers.set('X-Robots-Tag', own ? `noindex, nofollow, ${own}` : 'noindex, nofollow');
  }
  if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'no-referrer');
  // The admin can embed its own site preview; other sites cannot frame this app.
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
}
