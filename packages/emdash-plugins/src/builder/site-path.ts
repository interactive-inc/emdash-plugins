/**
 * A path of this site that a signed preview may point to. Every segment must mean the same thing to
 * a URL parser and to the router, which decodes more than once: after one decoding nothing is left
 * to decode, and no segment is a separator, a dot segment or EmDash's own prefix (wherever the site is mounted).
 */
export function isSitePath(path: string): boolean {
  // EmDash's request context skips every path that starts with /_emdash, so a preview there never activates.
  if (!/^(?:\/[A-Za-z0-9._~!*'()%-]+)+$/.test(path) || path.startsWith('/_emdash')) return false;
  return path.slice(1).split('/').every(segment => {
    let decoded: string;
    try { decoded = decodeURIComponent(segment); } catch { return false; }
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must not pass
    return !/[%/\\\u0000-\u001f\u007f-\u009f]/.test(decoded) && decoded !== '.' && decoded !== '..' && decoded.toLowerCase() !== '_emdash';
  });
}

/** An entry's site path from a pattern of {slug} and {id}; null when the result is not a site path. */
export function fillSitePath(pattern: string, entry: { id: string; slug: string | null }): string | null {
  const filled = pattern.replaceAll('{slug}', encodeURIComponent(entry.slug || entry.id)).replaceAll('{id}', encodeURIComponent(entry.id)).replace(/\/{2,}/g, '/');
  const path = filled.length > 1 && filled.endsWith('/') ? filled.slice(0, -1) : filled;
  // Date tokens have no value before publication, and EmDash's own routes never show a page.
  return isSitePath(path) ? path : null;
}
