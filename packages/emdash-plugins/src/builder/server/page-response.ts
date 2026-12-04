import { emptyDocument, readPage, type LoadedPage } from './load-page.ts';

import type { BuilderOptions } from '../options.ts';
import type { ComponentExtensions } from '../extensions.ts';

/** Status 200 without a page: the entry is visible and has no document to draw. */
type Result = { page: LoadedPage | null; status: number };
export async function pageResponse(identifier: string, options: BuilderOptions = {}, components: ComponentExtensions = {}): Promise<Result> {
  try {
    const page = await readPage(identifier, options, components);
    if (page === emptyDocument) return { page: null, status: 200 };
    return { page, status: page ? 200 : 404 };
  } catch (error) {
    console.error('[emdash-plugins/builder] Page resolution failed', error);
    return { page: null, status: 503 };
  }
}

/** The response of the host route: Astro.response, whose status may be unset. */
type RouteResponse = ResponseInit & { readonly headers: Headers };
/**
 * For the host route at a collection's documentPreviewPath: returns the document only when the
 * request's signed URL authorizes this entry, and sets the route's status and its private, unindexed headers.
 */
export async function documentPreview(response: RouteResponse, identifier: string | undefined, options: BuilderOptions & { collection: string }, components: ComponentExtensions = {}): Promise<LoadedPage | null> {
  const result = await pageResponse(identifier ?? '', options, components);
  // A guessed ID, another entry's token or a published entry all read what is public, and none of that is a preview.
  const page = result.page?.isPreview ? result.page : null;
  response.status = page ? 200 : result.status === 503 ? 503 : 404;
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return page;
}
