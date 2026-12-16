import { z } from 'zod';
import { isSitePath } from './site-path.ts';

const prefix = z.string().regex(/^(?:\/[a-zA-Z0-9_-]+)*$/);
const name = z.string().regex(/^[a-z][a-z0-9_]*$/).max(60);
// A site path the host draws the document alone at; every {id} and {slug} is filled per entry.
const entryPreviewPath = z.string().max(200).refine(
  value => /\{(?:id|slug)\}/.test(value) && isSitePath(value.replaceAll('{id}', 'id').replaceAll('{slug}', 'slug')),
  'documentPreviewPath must be a site path outside /_emdash that contains {id} or {slug} and no other tokens, dot segments, backslashes, query or fragment',
);
const documentCollection = z.strictObject({
  name,
  // "data" is where EmDash keeps an entry's fields, so a field of that name could not be told apart from them.
  field: name.refine(value => value !== 'data', 'The document field cannot be named data').default('document'),
  // Omitted: the preview is the entry's site URL from its EmDash URL pattern.
  documentPreviewPath: entryPreviewPath.optional(),
});
type DocumentCollection = z.output<typeof documentCollection>;
/** The built-in components, in catalog order. catalog.ts keys its schemas by exactly these names. */
export const builtinComponentNames = ['Section', 'Container', 'Stack', 'Grid', 'Heading', 'Text', 'Link', 'Image', 'Card', 'Badge', 'Divider', 'PortableText'] as const;
export type BuiltinComponentName = (typeof builtinComponentNames)[number];
const isBuiltin = (value: string): value is BuiltinComponentName => (builtinComponentNames as readonly string[]).includes(value);
// Input stays string[]: a host's .mjs config infers its arrays as string[]. Output is deduplicated in catalog order, so resolving again changes nothing.
const builtinComponentsSchema = z.array(z.string().refine(isBuiltin, { error: issue => `${String(issue.input)} is not a built-in component; use ${builtinComponentNames.join(', ')}` }))
  .transform(names => builtinComponentNames.filter(name => names.includes(name)));
/** Parses an allowlist of built-in components. Omitted means every built-in, including ones a later version adds. */
export function parseBuiltinComponents(names?: readonly string[]): BuiltinComponentName[] | undefined {
  return names === undefined ? undefined : builtinComponentsSchema.parse(names);
}
const previewWidth = z.number().int().min(240).max(3840);
/** CSS pixel widths the admin preview frame lays the page out at. `.default({})` would skip the inner defaults. */
export const previewWidthsSchema = z.strictObject({ desktop: previewWidth.default(1280), mobile: previewWidth.default(390) }).prefault({});
export type PreviewWidths = z.output<typeof previewWidthsSchema>;
const optionsSchema = z.strictObject({
  // Served by the public and preview routes, and the default for the preview tool.
  collection: name.default('pages'),
  // More collections whose document field is validated and previewed; their pages are the host's own routes.
  collections: z.array(z.union([name.transform((value): DocumentCollection => ({ name: value, field: 'document' })), documentCollection])).default([]),
  basePath: prefix.default(''),
  previewPath: prefix.refine(value => value.length > 0 && !value.startsWith('/_emdash'), 'Preview path must be outside EmDash').default('/preview'),
  homeSlug: z.string().regex(/^[a-zA-Z0-9_-]+$/).max(200).default('home'),
  componentsModule: z.string().min(1).optional(),
  // false keeps every page script-free and keeps componentsModule out of the browser bundle.
  motion: z.boolean().default(true),
  previewWidths: previewWidthsSchema,
  // Omitted: every built-in, so built-ins a later version adds appear only where nothing was narrowed.
  builtinComponents: builtinComponentsSchema.optional(),
  // Appended to the MCP guide.
  guide: z.string().min(1).max(4000).optional(),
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
  // Compared as the router sees them: decoded.
  const routed = (path: string) => decodeURIComponent(path);
  const builderPreview = `${routed(result.previewPath)}/`;
  for (const item of result.collections) {
    // The builder's own preview route draws only the default collection, so it cannot serve another one.
    const path = item.documentPreviewPath && routed(item.documentPreviewPath);
    if (path?.startsWith(builderPreview) && !path.slice(builderPreview.length).includes('/')) throw new Error(`documentPreviewPath of collection ${item.name} overlaps the builder preview route ${result.previewPath}/{id}`);
  }
  const primary = result.collections.find(item => item.name === result.collection) ?? { name: result.collection, field: 'document' } satisfies DocumentCollection;
  return { ...result, collections: [primary, ...result.collections.filter(item => item !== primary)] };
}
