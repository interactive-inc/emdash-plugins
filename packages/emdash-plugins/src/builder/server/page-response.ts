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
