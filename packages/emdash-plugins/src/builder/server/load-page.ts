import { resolveOptions, type BuilderOptions } from '../options.ts';
import type { ComponentExtensions } from '../extensions.ts';
import { getEmDashCollection, getEmDashEntry, type EntryResult } from 'emdash';
import { validateDocument, type PageDocument, type PageState } from '../document.ts';
import { defaultListItems } from '../list-limits.ts';
import { resolvePage, type ResolvedView } from '../resolve-page.ts';

export type LoadedPage = {
  id: string;
  title: string;
  description: string;
  slug: string;
  document: PageDocument;
  state: PageState;
  /** What the page renders; the only page data that reaches the browser. */
  view: ResolvedView;
  isPreview: boolean;
};

type Entry = EntryResult<Record<string, unknown>>;
// entry.id is the slug when there is one; the row's own ID is in its data.
const databaseId = (entry: NonNullable<Entry['entry']>) => typeof entry.data.id === 'string' ? entry.data.id : entry.id;

/**
 * EmDash 1.3.1 counts a preview token as valid for whatever row a read by the token's entry ID returns,
 * and a row whose slug is that ID may answer first. A preview read that found its row by slug is read
 * again by the row's own ID, so the token counts only if it was issued for that row.
 */
async function readEntry(collection: string, identifier: string): Promise<Entry> {
  const result = await getEmDashEntry<string, Record<string, unknown>>(collection, identifier);
  if (!result.isPreview || !result.entry || databaseId(result.entry) === identifier) return result;
  const id = databaseId(result.entry);
  const again = await getEmDashEntry<string, Record<string, unknown>>(collection, id);
  // Yet another row may take this ID as its slug; then nothing here is shown.
  return again.entry && databaseId(again.entry) !== id ? { ...again, entry: null, isPreview: false } : again;
}

/** The entry is visible but its document field is empty, as an added collection allows. */
export const emptyDocument = Symbol('emptyDocument');

/** A page always has a document; an entry without one is an error here. */
export async function loadPage(identifier: string, input: BuilderOptions = {}, components: ComponentExtensions = {}): Promise<LoadedPage | null> {
  const page = await readPage(identifier, input, components);
  if (page === emptyDocument) throw new Error('Stored page JSON is invalid');
  return page;
}

/** All reads go through EmDash's published-entry and scoped preview checks. */
export async function readPage(identifier: string, input: BuilderOptions = {}, components: ComponentExtensions = {}): Promise<LoadedPage | typeof emptyDocument | null> {
  const options = resolveOptions(input);
  const { entry, error, isPreview } = await readEntry(options.collection, identifier);
  if (error) throw new Error('Could not load page');
  if (!entry) return null;
  const stored = entry.data[options.collections[0]!.field];
  if (stored == null) return emptyDocument;
  const validated = validateDocument(stored, components, options);
  if (!validated.success) throw new Error('Stored page JSON is invalid');
  const document = validated.document;
  const title = typeof entry.data.title === 'string' ? entry.data.title : '';
  const description = typeof entry.data.description === 'string' ? entry.data.description : '';
  const slug = typeof entry.data.slug === 'string' ? entry.data.slug : identifier;
  const data = Object.fromEntries(await Promise.all(Object.entries(document.data ?? {}).map(async ([name, query]) => {
    if (query.id) {
      const result = await readEntry(query.collection, query.id);
      if (result.error) throw new Error(`Could not load data source ${name}`);
      return [name, result.entry ? { ...result.entry.data, id: result.entry.id } : null];
    }
    const result = await getEmDashCollection(query.collection, { limit: query.limit ?? defaultListItems });
    if (result.error) throw new Error(`Could not load data source ${name}`);
    return [name, result.entries.map(item => ({ ...item.data, id: item.id }))];
  })));
  const state: PageState = { page: { title, description, slug }, data };
  const view = resolvePage(document, state, components, { motion: options.motion, builtinComponents: options.builtinComponents });
  return { id: entry.id, title, description, slug, document, state, view, isPreview };
}
