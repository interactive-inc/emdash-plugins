import { z } from 'zod';

const prefix = z.string().regex(/^(?:\/[a-zA-Z0-9_-]+)*$/);
const name = z.string().regex(/^[a-z][a-z0-9_]*$/).max(60);
// "data" is where EmDash keeps an entry's fields, so a field of that name could not be told apart from them.
const documentCollection = z.strictObject({ name, field: name.refine(value => value !== 'data', 'The document field cannot be named data').default('document') });
const optionsSchema = z.strictObject({
  // Served by the public and preview routes, and the default for the preview tool.
  collection: name.default('pages'),
  // More collections whose document field is validated and previewed; their pages are the host's own routes.
  collections: z.array(z.union([name.transform(value => ({ name: value, field: 'document' })), documentCollection])).default([]),
  basePath: prefix.default(''),
  previewPath: prefix.refine(value => value.length > 0 && !value.startsWith('/_emdash'), 'Preview path must be outside EmDash').default('/preview'),
  homeSlug: z.string().regex(/^[a-zA-Z0-9_-]+$/).max(200).default('home'),
  componentsModule: z.string().min(1).optional(),
  // false keeps every page script-free and keeps componentsModule out of the browser bundle.
  motion: z.boolean().default(true),
});
export type BuilderOptions = z.input<typeof optionsSchema>;
export type ResolvedOptions = z.output<typeof optionsSchema>;
/** The result always lists the default collection first, so resolving it again changes nothing. */
export function resolveOptions(options: BuilderOptions = {}): ResolvedOptions {
  const result = optionsSchema.parse(options);
  if (result.basePath.startsWith('/_emdash')) throw new Error('Page routes must be outside EmDash');
  if (result.basePath === result.previewPath || result.basePath.startsWith(`${result.previewPath}/`)) throw new Error('Page and preview routes overlap');
  const names = result.collections.map(item => item.name);
  if (new Set(names).size !== names.length) throw new Error('Each collection may be listed only once');
  const primary = result.collections.find(item => item.name === result.collection) ?? { name: result.collection, field: 'document' };
  return { ...result, collections: [primary, ...result.collections.filter(item => item !== primary)] };
}
