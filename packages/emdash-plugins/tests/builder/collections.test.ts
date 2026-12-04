import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

/** Only the EmDash boundary is replaced; options, validation, routes and policies remain the real plugin. */
const sign = mock.fn(async (options: { collection: string; id: string; secret: string; expiresIn: string; pathPattern: string }) => `${options.pathPattern}?_preview=signed`);
mock.module('emdash', { exports: {
  definePlugin: <T>(descriptor: T) => descriptor,
  ContentSaveRejectedError: class extends Error {},
  getPreviewUrl: sign,
} });
// node:test must install the module mock before importing the plugin.
const { createPlugin } = await import('../../src/builder/runtime.ts');
const { resolveOptions } = await import('../../src/builder/options.ts');
const { createPageGuide } = await import('../../src/builder/catalog.ts');

const options = { collections: [{ name: 'shops', field: 'document' }, { name: 'recipe', field: 'body_document' }] };
const plugin = createPlugin(options);
const preview = plugin.routes!.preview.handler;
type Context = Parameters<typeof preview>[0];
const document = { version: 1, spec: { root: 'title', elements: { title: { type: 'Heading', props: { text: 'Title' } } } } };
const invalidDocuments = {
  'unknown prop': { version: 1, spec: { root: 'title', elements: { title: { type: 'Heading', props: { text: 'Title', style: 'color:red' } } } } },
  'unregistered component': { version: 1, spec: { root: 'title', elements: { title: { type: 'Marquee', props: {} } } } },
  'missing root': { version: 1, spec: { elements: { title: { type: 'Heading', props: { text: 'Title' } } } } },
};
const patterns: Record<string, string | null> = { shops: '/shops/{slug}', recipe: '/recipes/{id}/' };
const schema = { getCollection: mock.fn(async (name: string) => ({ urlPattern: patterns[name] ?? null })) };
const entry = { id: 'entry-id', slug: 'corner shop' };
/** A null role is a visitor who is not signed in. */
const context = (input: object, role: number | null = 50, read = async (_collection: string, _id: string): Promise<object | null> => entry) =>
  ({ input, user: role === null ? undefined : { role }, content: { get: read }, schema }) as unknown as Context;

function useSecret(test: { after(fn: () => void): void }) {
  const previous = process.env.EMDASH_PREVIEW_SECRET;
  process.env.EMDASH_PREVIEW_SECRET = 'unit-test-only';
  test.after(() => {
    if (previous === undefined) delete process.env.EMDASH_PREVIEW_SECRET;
    else process.env.EMDASH_PREVIEW_SECRET = previous;
  });
}

beforeEach(() => { sign.mock.resetCalls(); schema.getCollection.mock.resetCalls(); });

test('options list the default collection first and resolve to the same value again', () => {
  const resolved = resolveOptions(options);
  assert.deepEqual(resolved.collections, [{ name: 'pages', field: 'document' }, { name: 'shops', field: 'document' }, { name: 'recipe', field: 'body_document' }]);
  assert.deepEqual(resolveOptions(resolved), resolved);
  assert.equal(JSON.stringify(resolveOptions(resolved)), JSON.stringify(resolved));
  assert.deepEqual(resolveOptions({}).collections, [{ name: 'pages', field: 'document' }]);
  assert.deepEqual(resolveOptions({ collection: 'landing' }).collections, [{ name: 'landing', field: 'document' }]);
  // A name alone uses the field "document"; listing the default collection may rename its field.
  assert.deepEqual(resolveOptions({ collections: ['shops', { name: 'pages', field: 'layout' }] }).collections, [{ name: 'pages', field: 'layout' }, { name: 'shops', field: 'document' }]);
  assert.throws(() => resolveOptions({ collections: ['shops', { name: 'shops', field: 'other' }] }), /only once/);
  assert.throws(() => resolveOptions({ collections: [{ name: 'shops', field: 'data' }] }), /named data/);
  // Any number of collections resolves, and resolves again, as builderPlugin() hands the result to the runtime.
  const many = resolveOptions({ collections: Array.from({ length: 60 }, (_, index) => `collection_${index}`) });
  assert.equal(many.collections.length, 61);
  assert.deepEqual(resolveOptions(many), many);
  for (const invalid of [{ name: 'Shop' }, { name: 'shops', field: 'my-field' }, { name: 'shops', path: '/x' }, 'bad name']) {
    assert.throws(() => resolveOptions({ collections: [invalid as never] }));
  }
});

test('preview widths default per mode, keep the one a host leaves out, and refuse sizes no screen has', () => {
  assert.deepEqual(resolveOptions({}).previewWidths, { desktop: 1280, mobile: 390 });
  assert.deepEqual(resolveOptions({ previewWidths: {} }).previewWidths, { desktop: 1280, mobile: 390 });
  assert.deepEqual(resolveOptions({ previewWidths: { desktop: 1440 } }).previewWidths, { desktop: 1440, mobile: 390 });
  for (const input of [{}, { previewWidths: { mobile: 400 } }, { previewWidths: { mobile: 360, desktop: 1024 } }]) {
    const resolved = resolveOptions(input);
    assert.equal(JSON.stringify(resolveOptions(resolved)), JSON.stringify(resolved));
  }
  for (const previewWidths of [{ desktop: 239 }, { mobile: 3841 }, { desktop: 1280.5 }, { mobile: '390' }, { tablet: 768 }]) {
    assert.throws(() => resolveOptions({ previewWidths: previewWidths as never }));
  }
});

test('every configured collection rejects an invalid document on save, in its own field', async () => {
  const save = plugin.hooks!['content:beforeSave']!.handler;
  for (const [collection, field] of [['pages', 'document'], ['shops', 'document'], ['recipe', 'body_document']] as const) {
    const saved = await save({ collection, isNew: true, content: { name: 'Corner', [field]: document } } as never, {} as never);
    assert.deepEqual(saved, { name: 'Corner', [field]: document });
    for (const [reason, invalid] of Object.entries(invalidDocuments)) {
      await assert.rejects(() => save({ collection, isNew: true, content: { [field]: invalid } } as never, {} as never), /Page JSON is invalid/, `${collection}: ${reason}`);
      await assert.rejects(() => save({ collection, isNew: false, content: { [field]: invalid } } as never, {} as never), /Page JSON is invalid/, `${collection}: ${reason}`);
    }
    // An edit of the other fields leaves the stored document alone.
    assert.equal(await save({ collection, isNew: false, content: { name: 'Renamed' } } as never, {} as never), undefined);
  }
  // Only the configured field is a document; the same name elsewhere is ordinary content.
  assert.equal(await save({ collection: 'recipe', isNew: false, content: { document: {} } } as never, {} as never), undefined);
  assert.equal(await save({ collection: 'posts', isNew: true, content: { document: {} } } as never, {} as never), undefined);
});

test('every configured collection cancels publication of an invalid document, in both event shapes', async () => {
  const publish = plugin.hooks!['content:beforePublish']!.handler;
  for (const [collection, field] of [['pages', 'document'], ['shops', 'document'], ['recipe', 'body_document']] as const) {
    for (const content of [{ [field]: document }, { data: { [field]: document } }]) {
      assert.equal(await publish({ collection, content } as never, {} as never), undefined);
    }
    for (const invalid of Object.values(invalidDocuments)) {
      for (const content of [{ [field]: invalid }, { data: { [field]: invalid } }]) {
        const rejected = await publish({ collection, content } as never, {} as never);
        assert.equal(rejected?.cancel, true, collection);
      }
    }
  }
  assert.equal(await publish({ collection: 'posts', content: { document: {} } } as never, {} as never), undefined);
});

test('a preview of another collection is signed for that entry at its own site URL', async test => {
  useSecret(test);
  const reads: string[][] = [];
  const read = async (collection: string, id: string) => { reads.push([collection, id]); return entry; };
  assert.deepEqual(await preview(context({ collection: 'shops', id: 'requested' }, 20, read)), { url: '/shops/corner%20shop?_preview=signed', expiresIn: 900 });
  assert.deepEqual(sign.mock.calls[0]!.arguments, [{ collection: 'shops', id: 'entry-id', secret: 'unit-test-only', expiresIn: '15m', pathPattern: '/shops/corner%20shop' }]);
  assert.deepEqual(await preview(context({ collection: 'recipe', id: 'requested' }, 50, read)), { url: '/recipes/entry-id?_preview=signed', expiresIn: 900 });
  assert.deepEqual(reads, [['shops', 'requested'], ['recipe', 'requested']]);
  // An entry without a slug is addressed by its ID, as EmDash's own preview links are.
  assert.deepEqual(await preview(context({ collection: 'shops', id: 'x' }, 50, async () => ({ id: 'entry-id', slug: null }))), { url: '/shops/entry-id?_preview=signed', expiresIn: 900 });
});

test('the default collection keeps the builder preview route, named or not', async test => {
  useSecret(test);
  for (const input of [{ id: 'requested' }, { collection: 'pages', id: 'requested' }]) {
    assert.deepEqual(await preview(context(input)), { url: '/preview/{id}?_preview=signed', expiresIn: 900 });
    assert.deepEqual(sign.mock.calls.at(-1)!.arguments, [{ collection: 'pages', id: 'entry-id', secret: 'unit-test-only', expiresIn: '15m', pathPattern: '/preview/{id}' }]);
  }
  assert.equal(schema.getCollection.mock.callCount(), 0);
});

test('roles below Contributor get no preview link for any collection, before any read', async test => {
  useSecret(test);
  for (const role of [null, 0, 10]) {
    const read = mock.fn(async () => entry);
    await assert.rejects(() => preview(context({ collection: 'shops', id: 'entry-id' }, role, read)), /Draft access/);
    assert.equal(read.mock.callCount(), 0);
  }
  assert.equal(schema.getCollection.mock.callCount(), 0);
  assert.equal(sign.mock.callCount(), 0);
  assert.equal(plugin.routes!.preview.permission, 'content:read_drafts');
});

test('a collection that is not configured is refused before any read, so the tool cannot sign other drafts', async test => {
  useSecret(test);
  for (const collection of ['posts', 'users', 'Shop', '../shops', '']) {
    const read = mock.fn(async () => entry);
    await assert.rejects(() => preview(context({ collection, id: 'entry-id' }, 50, read)));
    assert.equal(read.mock.callCount(), 0);
  }
  await assert.rejects(() => preview(context({ collection: 'posts', id: 'entry-id' })), /not configured/);
  assert.equal(schema.getCollection.mock.callCount(), 0);
  assert.equal(sign.mock.callCount(), 0);
});

test('a URL pattern that cannot address a draft on the site signs nothing', async test => {
  useSecret(test);
  test.after(() => { patterns.shops = '/shops/{slug}'; });
  for (const pattern of [null, '', '/', '/{year}/{month}/{slug}', 'shops/{slug}', '/_emdash/admin/{slug}', '/_emdash', '/_EmDash/{slug}', '/%5Femdash/{slug}', '/shops/../_emdash/{slug}', '/shops/./{slug}', '/\\evil.test/{slug}', '/shops\\{slug}', '/shops/{slug}?draft=1', '/shops/{slug}#top', '/shops/{slug} x', '/shops/%zz/{slug}']) {
    patterns.shops = pattern;
    await assert.rejects(() => preview(context({ collection: 'shops', id: 'entry-id' })), /URL pattern/, String(pattern));
  }
  // A slug cannot leave the pattern's path, add a query, or hide a path behind another round of decoding.
  patterns.shops = '/shops/{slug}';
  for (const slug of ['..', '.', '../../_emdash/admin?x=1#y', 'a/b', 'a\\b', '%2e%2e', '%255femdash', '_emdash', '_EmDash', 'a\nb', 'a\u0085b']) await assert.rejects(() => preview(context({ collection: 'shops', id: 'x' }, 50, async () => ({ id: 'entry-id', slug }))), /URL pattern/);
  assert.equal(sign.mock.callCount(), 0);
  // A signer that returns anything but the checked path is not trusted.
  sign.mock.mockImplementationOnce(async () => '//evil.test/?_preview=signed');
  await assert.rejects(() => preview(context({ collection: 'shops', id: 'entry-id' })), /URL pattern/);
  sign.mock.resetCalls();
  // Ordinary slugs pass, including ones that need encoding.
  await preview(context({ collection: 'shops', id: 'x' }, 50, async () => ({ id: 'entry-id', slug: '角の店 (本店)' })));
  assert.equal(sign.mock.calls.at(-1)!.arguments[0].pathPattern, `/shops/${encodeURIComponent('角の店 (本店)')}`);
  // Without schema access the pattern is unknown, so nothing is signed either.
  const withoutSchema = { ...context({ collection: 'shops', id: 'entry-id' }), schema: undefined } as unknown as Context;
  await assert.rejects(() => preview(withoutSchema), /URL pattern/);
  await assert.rejects(() => preview(context({ collection: 'shops', id: 'missing' }, 50, async () => null)), /not found/);
  assert.equal(sign.mock.callCount(), 1);
});

test('configuration, catalog, guide and the MCP tool name every collection that holds a document', async () => {
  const configuration = await plugin.routes!.configuration.handler({} as Context);
  assert.deepEqual(configuration, { collection: 'pages', previewPath: '/preview', collections: resolveOptions(options).collections, previewWidths: { desktop: 1280, mobile: 390 } });
  const custom = await createPlugin({ previewWidths: { mobile: 375 } }).routes!.configuration.handler({} as Context) as { previewWidths: object };
  assert.deepEqual(custom.previewWidths, { desktop: 1280, mobile: 375 });
  const catalog = await plugin.routes!.catalog.handler({} as Context) as { guide: string; configuration: { collection: string; collections: object[] } };
  assert.equal(catalog.configuration.collection, 'pages');
  assert.deepEqual(catalog.configuration.collections, resolveOptions(options).collections);
  assert.match(catalog.guide, /on collection pages, with data:\{title,description\?,document\}/);
  assert.match(catalog.guide, /shops \(data\.document\), recipe \(data\.body_document\)/);
  const tool = plugin.mcp!.tools!.preview;
  assert.match(tool.description, /pages, shops, recipe; omit it for pages/);
  assert.equal(tool.input.safeParse({ collection: 'shops', id: 'entry-id' }).success, true);
  assert.equal(tool.input.safeParse({ id: 'entry-id' }).success, true);
  // One collection: the guide reads as it did before other collections existed.
  assert.doesNotMatch(createPageGuide(resolveOptions({ collection: 'landing' })), /These collections also hold/);
  // Callers of the exported guide pass plain options, as they did before collections existed.
  assert.match(createPageGuide({ collection: 'landing', basePath: '/site', previewPath: '/draft', homeSlug: 'index', motion: true }), /on collection landing, with data:\{title,description\?,document\}/);
  assert.match(createPageGuide(), /on collection pages/);
  assert.ok(plugin.capabilities!.includes('schema:read'));
});

test('an added collection may leave its document empty, while the default collection must have one', async () => {
  const save = plugin.hooks!['content:beforeSave']!.handler;
  const publish = plugin.hooks!['content:beforePublish']!.handler;
  for (const [collection, field] of [['shops', 'document'], ['recipe', 'body_document']] as const) {
    for (const content of [{ name: 'Corner' }, { name: 'Corner', [field]: null }, { name: 'Corner', [field]: undefined }]) {
      assert.equal(await save({ collection, isNew: true, content } as never, {} as never), undefined);
      assert.equal(await save({ collection, isNew: false, content } as never, {} as never), undefined);
      assert.equal(await publish({ collection, content } as never, {} as never), undefined);
      assert.equal(await publish({ collection, content: { data: content } } as never, {} as never), undefined);
    }
    // Only nothing is empty: any other value must be a valid document.
    for (const invalid of [{}, '', 0, false, []]) {
      await assert.rejects(() => save({ collection, isNew: true, content: { [field]: invalid } } as never, {} as never), /Page JSON is invalid/);
      assert.equal((await publish({ collection, content: { [field]: invalid } } as never, {} as never))?.cancel, true);
    }
  }
  for (const content of [{ title: 'Page' }, { title: 'Page', document: null }]) {
    await assert.rejects(() => save({ collection: 'pages', isNew: true, content } as never, {} as never), /Page JSON is invalid/);
    assert.equal((await publish({ collection: 'pages', content } as never, {} as never))?.cancel, true);
  }
  await assert.rejects(() => save({ collection: 'pages', isNew: false, content: { document: null } } as never, {} as never), /Page JSON is invalid/);
  // EmDash publishes the stored entry: empty fields are left out of data, and id, type and status sit beside it.
  const typed = createPlugin({ collections: [{ name: 'shops', field: 'type' }] }).hooks!['content:beforePublish']!.handler;
  const stored = { id: 'entry-id', type: 'shops', slug: 'corner-shop', status: 'draft' };
  assert.equal(await typed({ collection: 'shops', content: { ...stored, data: { title: 'Corner' } } } as never, {} as never), undefined);
  assert.equal((await typed({ collection: 'shops', content: { ...stored, data: { title: 'Corner', type: {} } } } as never, {} as never))?.cancel, true);
  assert.equal((await publish({ collection: 'pages', content: { ...stored, type: 'pages', data: { title: 'Page' } } } as never, {} as never))?.cancel, true);
});

test('a collection with documentPreviewPath is signed at that path, without reading its URL pattern', async test => {
  useSecret(test);
  const documentOnly = createPlugin({ collections: [{ name: 'shops', documentPreviewPath: '/preview/shops/{id}' }, { name: 'producers', documentPreviewPath: '/drafts/{slug}/body' }, 'recipe'] }).routes!.preview.handler;
  const reads: string[][] = [];
  const read = async (collection: string, id: string) => { reads.push([collection, id]); return entry; };
  assert.deepEqual(await documentOnly(context({ collection: 'shops', id: 'requested' }, 20, read)), { url: '/preview/shops/entry-id?_preview=signed', expiresIn: 900 });
  assert.deepEqual(sign.mock.calls.at(-1)!.arguments, [{ collection: 'shops', id: 'entry-id', secret: 'unit-test-only', expiresIn: '15m', pathPattern: '/preview/shops/entry-id' }]);
  assert.deepEqual(await documentOnly(context({ collection: 'producers', id: 'requested' }, 50, read)), { url: '/drafts/corner%20shop/body?_preview=signed', expiresIn: 900 });
  assert.deepEqual(reads, [['shops', 'requested'], ['producers', 'requested']]);
  assert.equal(schema.getCollection.mock.callCount(), 0);
  // A collection without documentPreviewPath keeps its site URL.
  assert.deepEqual(await documentOnly(context({ collection: 'recipe', id: 'requested' })), { url: '/recipes/entry-id?_preview=signed', expiresIn: 900 });
  // The same checks as before: roles, entries, slugs that leave the path, and a signer that changes it.
  sign.mock.resetCalls();
  for (const role of [null, 0, 10]) await assert.rejects(() => documentOnly(context({ collection: 'shops', id: 'entry-id' }, role)), /Draft access/);
  await assert.rejects(() => documentOnly(context({ collection: 'shops', id: 'missing' }, 50, async () => null)), /not found/);
  for (const slug of ['..', '_emdash', 'a/b', '%2e%2e']) await assert.rejects(() => documentOnly(context({ collection: 'producers', id: 'x' }, 50, async () => ({ id: 'entry-id', slug }))), /documentPreviewPath of collection producers/);
  assert.equal(sign.mock.callCount(), 0);
  sign.mock.mockImplementationOnce(async () => '//evil.test/?_preview=signed');
  await assert.rejects(() => documentOnly(context({ collection: 'shops', id: 'entry-id' })), /documentPreviewPath of collection shops/);
});

test('documentPreviewPath is refused at startup, with its reason, unless it is a site path of {id} or {slug}', () => {
  const resolved = resolveOptions({ collections: [{ name: 'shops', documentPreviewPath: '/preview/shops/{id}' }, 'recipe'] });
  assert.deepEqual(resolved.collections, [{ name: 'pages', field: 'document' }, { name: 'shops', field: 'document', documentPreviewPath: '/preview/shops/{id}' }, { name: 'recipe', field: 'document' }]);
  assert.equal(JSON.stringify(resolveOptions(resolved)), JSON.stringify(resolved));
  for (const documentPreviewPath of ['/_emdash/{id}', '/_emdash-preview/{id}', '/_EmDash/shops/{id}', '/%5Femdash/{id}', '/shops/../{id}', '/shops/./{id}', '/shops/{id}?draft=1', '/shops/{id}#top', '/shops\\{id}', 'shops/{id}', '//evil.test/{id}', '/shops/{id}/', '/{year}/{id}', '/shops/preview', '', '/shops/{ID}']) {
    assert.throws(() => resolveOptions({ collections: [{ name: 'shops', documentPreviewPath }] }), /documentPreviewPath must be a site path outside \/_emdash/, documentPreviewPath);
  }
  // An item takes no previewPath: that name is the builder route's prefix, not a pattern.
  assert.throws(() => resolveOptions({ collections: [{ name: 'shops', previewPath: '/preview/shops/{id}' } as never] }), /previewPath/);
  // The builder's own preview route reads only the default collection.
  assert.throws(() => resolveOptions({ collections: [{ name: 'shops', documentPreviewPath: '/preview/{id}' }] }), /documentPreviewPath of collection shops overlaps the builder preview route \/preview\/\{id\}/);
  for (const documentPreviewPath of ['/draft/shop-{slug}', '/dr%61ft/{id}']) assert.throws(() => resolveOptions({ previewPath: '/draft', collections: [{ name: 'shops', documentPreviewPath }] }), /overlaps/, documentPreviewPath);
  // Routes are case-sensitive, so another case is another route.
  for (const documentPreviewPath of ['/draft/shops/{slug}', '/Draft/{id}']) assert.doesNotThrow(() => resolveOptions({ previewPath: '/draft', collections: [{ name: 'shops', documentPreviewPath }] }), documentPreviewPath);
  // The default collection is previewed by the builder's route; a host route may still read it as its own default.
  assert.throws(() => createPlugin({ collections: [{ name: 'pages', documentPreviewPath: '/pages-preview/{id}' }] }), /documentPreviewPath applies only to added collections/);
  assert.doesNotThrow(() => resolveOptions({ collection: 'shops', collections: [{ name: 'shops', documentPreviewPath: '/preview/shops/{id}' }] }));
});

test('the guide names the collections whose preview shows the document alone', () => {
  assert.doesNotMatch(createPageGuide(resolveOptions(options)), /document alone/);
  assert.match(createPageGuide({ collections: [{ name: 'shops', documentPreviewPath: '/preview/shops/{id}' }, 'recipe'] }), /For shops the link shows the document alone/);
});
