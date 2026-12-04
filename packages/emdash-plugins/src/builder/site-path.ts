/**
 * A path of this site that a signed preview may point to. Every segment must mean the same thing to
 * a URL parser and to the router, which decodes more than once: after one decoding nothing is left
 * to decode, and no segment is a separator, a dot segment or EmDash's own prefix (wherever the site is mounted).
 */
export function isSitePath(path: string): boolean {
  if (!/^(?:\/[A-Za-z0-9._~!*'()%-]+)+$/.test(path)) return false;
  return path.slice(1).split('/').every(segment => {
    let decoded: string;
    try { decoded = decodeURIComponent(segment); } catch { return false; }
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must not pass
    return !/[%/\\\u0000-\u001f\u007f-\u009f]/.test(decoded) && decoded !== '.' && decoded !== '..' && decoded.toLowerCase() !== '_emdash';
  });
}
