import { ContentSaveRejectedError, definePlugin, getPreviewUrl } from 'emdash';
import { z } from 'zod';
import { componentSchemas, createPageGuide, staggerComponentNames } from './catalog.ts';
import { validateDocument } from './document.ts';
import { pluginId, pluginVersion } from './constants.ts';
import { resolveOptions, type BuilderOptions } from './options.ts';
import { componentContract, type ComponentExtensions } from './extensions.ts';
import { maxMotionElements, motionTokens } from './motion-tokens.ts';
import { isSitePath } from './site-path.ts';

// EmDash's Contributor role is the lowest role that may read drafts.
const contributorRole = 20;
const documentInput = z.object({ document: z.unknown() });
const pageInput = z.object({ collection: z.string().regex(/^[a-z][a-z0-9_]*$/).max(60).optional(), id: z.string().min(1).max(200) });

/** The entry's own site path from its collection's URL pattern; null when the pattern cannot address a draft. */
function entryPath(pattern: string, entry: { id: string; slug: string | null }): string | null {
  const filled = pattern.replaceAll('{slug}', encodeURIComponent(entry.slug || entry.id)).replaceAll('{id}', encodeURIComponent(entry.id)).replace(/\/{2,}/g, '/');
  const path = filled.length > 1 && filled.endsWith('/') ? filled.slice(0, -1) : filled;
  // Date tokens have no value before publication, and EmDash's own routes never show a page.
  return isSitePath(path) ? path : null;
}

export function createPlugin(input: BuilderOptions = {}, components: ComponentExtensions = {}) {
  const options = resolveOptions(input);
  const contract = componentContract(components);
  const validate = (document: unknown) => validateDocument(document, components);
  const guide = createPageGuide(options);
  const fields = new Map(options.collections.map(item => [item.name, item.field]));
  const schemas = Object.fromEntries(Object.entries(contract.props).map(([name, props]) => [name, { props: z.toJSONSchema(props), ...(components[name] ? { description: components[name].description, container: !!components[name].container, motion: !!components[name].motion } : {}) }]));
  const motion = {
    enabled: options.motion,
    effect: Object.keys(motionTokens.effect), delay: Object.keys(motionTokens.delay), duration: Object.keys(motionTokens.duration), stagger: Object.keys(motionTokens.stagger),
    components: [...contract.motion], staggerComponents: [...staggerComponentNames], limit: maxMotionElements,
  };
  return definePlugin({
    id: pluginId, version: pluginVersion,
    capabilities: ['content:read', 'content:write', 'schema:read', 'hooks.content-policy:register'],
    admin: {
      entry: '@interactive-inc/emdash-plugins/builder/admin',
      fieldWidgets: [
        { name: 'page-preview', label: 'ページプレビュー', fieldTypes: ['json'] },
        { name: 'managed', label: 'チャットで管理', fieldTypes: ['string', 'text'] },
      ],
    },
    hooks: {
      'content:beforeSave': {
        errorPolicy: 'abort',
        handler: async event => {
          const field = fields.get(event.collection);
          if (field === undefined) return;
          if (!event.isNew && !Object.hasOwn(event.content, field)) return;
          // An added collection's entry may have no page body yet; the default collection is nothing without one.
          if (event.content[field] == null && event.collection !== options.collection) return;
          const result = validate(event.content[field]);
          if (!result.success) throw new ContentSaveRejectedError(`Page JSON is invalid: ${result.errors.join('; ')}`);
          return { ...event.content, [field]: result.document };
        },
      },
      'content:beforePublish': {
        errorPolicy: 'abort',
        handler: async event => {
          const field = fields.get(event.collection);
          if (field === undefined) return;
          const { content } = event;
          const data = content.data && typeof content.data === 'object' && !Array.isArray(content.data) ? content.data as Record<string, unknown> : null;
          // EmDash passes the stored entry: its fields sit in data, empty ones left out, next to id, type and status.
          const isEntry = data !== null && typeof content.id === 'string';
          const document = data && Object.hasOwn(data, field) ? data[field] : isEntry ? undefined : content[field];
          if (document == null && event.collection !== options.collection) return;
          const result = validate(document);
          if (!result.success) return { cancel: true, reason: `Invalid page JSON: ${result.errors.join('; ')}` };
        },
      },
    },
    routes: {
      configuration: { permission: 'content:read', handler: async () => ({ collection: options.collection, previewPath: options.previewPath, collections: options.collections }) },
      catalog: {
        permission: 'content:read',
        handler: async () => ({ version: 1, components: { ...componentSchemas, ...Object.fromEntries(Object.entries(components).map(([name]) => [name, schemas[name].props])) }, descriptions: schemas, motion, guide, configuration: { collection: options.collection, collections: options.collections, basePath: options.basePath, previewPath: options.previewPath, homeSlug: options.homeSlug } }),
      },
      validate: {
        permission: 'content:read',
        input: documentInput,
        handler: async ctx => validate(documentInput.parse(ctx.input).document),
      },
      preview: {
        permission: 'content:read_drafts',
        input: pageInput,
        handler: async ctx => {
          // Defense in depth: plugin capabilities must not widen a caller's draft access.
          if (!ctx.user || ctx.user.role < contributorRole) throw new Error('Draft access is required');
          const input = pageInput.parse(ctx.input);
          const collection = input.collection ?? options.collection;
          // Only configured collections: this route must not sign draft links for the rest of the site.
          if (!fields.has(collection)) throw new Error(`Collection ${collection} is not configured for builder documents`);
          const page = await ctx.content?.get(collection, input.id);
          if (!page) throw new Error('Page not found');
          const previewSecret = process.env.EMDASH_PREVIEW_SECRET;
          if (!previewSecret) throw new Error('Configure EMDASH_PREVIEW_SECRET before creating preview links');
          let pathPattern = `${options.previewPath}/{id}`;
          if (collection !== options.collection) {
            // Other collections are drawn by the host's own route, at the entry's site URL.
            const pattern = (await ctx.schema?.getCollection(collection))?.urlPattern;
            if (!pattern) throw new Error(`Set a URL pattern on collection ${collection} before creating preview links`);
            const path = entryPath(pattern, page);
            if (!path) throw new Error(`The URL pattern of collection ${collection} must be a site path made of {slug} or {id}`);
            pathPattern = path;
          }
          const url = await getPreviewUrl({ collection, id: page.id, secret: previewSecret, expiresIn: '15m', pathPattern });
          // The signer parses the path as a URL; the link must still be the path that was checked.
          if (collection !== options.collection && !url.startsWith(`${pathPattern}?_preview=`)) throw new Error(`The URL pattern of collection ${collection} must be a site path made of {slug} or {id}`);
          return { url, expiresIn: 900 };
        },
      },
    },
    mcp: { tools: {
      catalog: { description: 'Read the supported site components, JSON property schemas, data bindings, theme tokens, and the page creation workflow.', route: 'catalog', input: z.object({}) },
      validate: { description: 'Validate a complete page document before saving it with EmDash content_create or content_update. Does not save or publish.', route: 'validate', input: documentInput },
      preview: { description: `Create a 15-minute signed preview URL for one saved entry. Use after saving a draft, before content_publish. collection is one of ${options.collections.map(item => item.name).join(', ')}; omit it for ${options.collection}.`, route: 'preview', input: pageInput },
    } },
  });
}
