/**
 * A path of this site that a signed preview may point to, written as the router will read it:
 * plain segments only, so no URL parser or router can turn it into another origin or an EmDash route.
 */
export function isSitePath(path: string): boolean {
  if (!/^(?:\/[A-Za-z0-9._~!*'()%-]+)+$/.test(path)) return false;
  let decoded: string;
  try { decoded = decodeURIComponent(path).toLowerCase(); } catch { return false; }
  if (decoded === '/_emdash' || decoded.startsWith('/_emdash/')) return false;
  return path.split('/').every(segment => segment !== '.' && segment !== '..');
}
