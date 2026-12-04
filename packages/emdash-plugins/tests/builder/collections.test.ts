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

const options = { collections: [{ name: 'producer', field: 'document' }, { name: 'recipe', field: 'body_document' }] };
const plugin = createPlugin(options);
const preview = plugin.routes!.preview.handler;
type Context = Parameters<typeof preview>[0];
const document = { version: 1, spec: { root: 'title', elements: { title: { type: 'Heading', props: { text: 'Title' } } } } };
const invalidDocuments = {
  'unknown prop': { version: 1, spec: { root: 'title', elements: { title: { type: 'Heading', props: { text: 'Title', style: 'color:red' } } } } },
  'unregistered component': { version: 1, spec: { root: 'title', elements: { title: { type: 'Marquee', props: {} } } } },
  'missing root': { version: 1, spec: { elements: { title: { type: 'Heading', props: { text: 'Title' } } } } },
};
const patterns: Record<string, string | null> = { producer: '/producers/{slug}', recipe: '/recipes/{id}/' };
const schema = { getCollection: mock.fn(async (name: string) => ({ urlPattern: patterns[name] ?? null })) };
const entry = { id: 'entry-id', slug: 'ama farm' };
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
  assert.deepEqual(resolved.collections, [{ name: 'pages', field: 'document' }, { name: 'producer', field: 'document' }, { name: 'recipe', field: 'body_document' }]);
  assert.deepEqual(resolveOptions(resolved), resolved);
  assert.equal(JSON.stringify(resolveOptions(resolved)), JSON.stringify(resolved));
  assert.deepEqual(resolveOptions({}).collections, [{ name: 'pages', field: 'document' }]);
  assert.deepEqual(resolveOptions({ collection: 'landing' }).collections, [{ name: 'landing', field: 'document' }]);
  // A name alone uses the field "document"; listing the default collection may rename its field.
  assert.deepEqual(resolveOptions({ collections: ['producer', { name: 'pages', field: 'layout' }] }).collections, [{ name: 'pages', field: 'layout' }, { name: 'producer', field: 'document' }]);
  assert.throws(() => resolveOptions({ collections: ['producer', { name: 'producer', field: 'other' }] }), /only once/);
  for (const invalid of [{ name: 'Producer' }, { name: 'producer', field: 'my-field' }, { name: 'producer', path: '/x' }, 'bad name']) {
    assert.throws(() => resolveOptions({ collections: [invalid as never] }));
  }
});

test('every configured collection rejects an invalid document on save, in its own field', async () => {
  const save = plugin.hooks!['content:beforeSave']!.handler;
  for (const [collection, field] of [['pages', 'document'], ['producer', 'document'], ['recipe', 'body_document']] as const) {
    const saved = await save({ collection, isNew: true, content: { name: 'Ama', [field]: document } } as never, {} as never);
    assert.deepEqual(saved, { name: 'Ama', [field]: document });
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
  for (const [collection, field] of [['pages', 'document'], ['producer', 'document'], ['recipe', 'body_document']] as const) {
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
  assert.deepEqual(await preview(context({ collection: 'producer', id: 'requested' }, 20, read)), { url: '/producers/ama%20farm?_preview=signed', expiresIn: 900 });
  assert.deepEqual(sign.mock.calls[0]!.arguments, [{ collection: 'producer', id: 'entry-id', secret: 'unit-test-only', expiresIn: '15m', pathPattern: '/producers/ama%20farm' }]);
  assert.deepEqual(await preview(context({ collection: 'recipe', id: 'requested' }, 50, read)), { url: '/recipes/entry-id?_preview=signed', expiresIn: 900 });
  assert.deepEqual(reads, [['producer', 'requested'], ['recipe', 'requested']]);
  // An entry without a slug is addressed by its ID, as EmDash's own preview links are.
  assert.deepEqual(await preview(context({ collection: 'producer', id: 'x' }, 50, async () => ({ id: 'entry-id', slug: null }))), { url: '/producers/entry-id?_preview=signed', expiresIn: 900 });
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
    await assert.rejects(() => preview(context({ collection: 'producer', id: 'entry-id' }, role, read)), /Draft access/);
    assert.equal(read.mock.callCount(), 0);
  }
  assert.equal(schema.getCollection.mock.callCount(), 0);
  assert.equal(sign.mock.callCount(), 0);
  assert.equal(plugin.routes!.preview.permission, 'content:read_drafts');
});

test('a collection that is not configured is refused before any read, so the tool cannot sign other drafts', async test => {
  useSecret(test);
  for (const collection of ['posts', 'users', 'Producer', '../producer', '']) {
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
  test.after(() => { patterns.producer = '/producers/{slug}'; });
  for (const pattern of [null, '', '/{year}/{month}/{slug}', 'producers/{slug}', '/_emdash/admin/{slug}', '/_emdash', '/producers/{slug}?draft=1', '/producers/{slug}#top']) {
    patterns.producer = pattern;
    await assert.rejects(() => preview(context({ collection: 'producer', id: 'entry-id' })), /URL pattern/, String(pattern));
  }
  // A slug cannot leave the pattern's path or add a query.
  patterns.producer = '/producers/{slug}';
  await preview(context({ collection: 'producer', id: 'x' }, 50, async () => ({ id: 'entry-id', slug: '../../_emdash/admin?x=1#y' })));
  assert.equal(sign.mock.calls.at(-1)!.arguments[0].pathPattern, '/producers/..%2F..%2F_emdash%2Fadmin%3Fx%3D1%23y');
  assert.equal(sign.mock.callCount(), 1);
  // Without schema access the pattern is unknown, so nothing is signed either.
  const withoutSchema = { ...context({ collection: 'producer', id: 'entry-id' }), schema: undefined } as unknown as Context;
  await assert.rejects(() => preview(withoutSchema), /URL pattern/);
  await assert.rejects(() => preview(context({ collection: 'producer', id: 'missing' }, 50, async () => null)), /not found/);
  assert.equal(sign.mock.callCount(), 1);
});

test('configuration, catalog, guide and the MCP tool name every collection that holds a document', async () => {
  const configuration = await plugin.routes!.configuration.handler({} as Context);
  assert.deepEqual(configuration, { collection: 'pages', previewPath: '/preview', collections: resolveOptions(options).collections });
  const catalog = await plugin.routes!.catalog.handler({} as Context) as { guide: string; configuration: { collection: string; collections: object[] } };
  assert.equal(catalog.configuration.collection, 'pages');
  assert.deepEqual(catalog.configuration.collections, resolveOptions(options).collections);
  assert.match(catalog.guide, /on collection pages, with data:\{title,description\?,document\}/);
  assert.match(catalog.guide, /producer \(data\.document\), recipe \(data\.body_document\)/);
  const tool = plugin.mcp!.tools!.preview;
  assert.match(tool.description, /pages, producer, recipe; omit it for pages/);
  assert.equal(tool.input.safeParse({ collection: 'producer', id: 'entry-id' }).success, true);
  assert.equal(tool.input.safeParse({ id: 'entry-id' }).success, true);
  // One collection: the guide reads as it did before other collections existed.
  assert.doesNotMatch(createPageGuide(resolveOptions({ collection: 'landing' })), /These collections also hold/);
  assert.ok(plugin.capabilities!.includes('schema:read'));
});

test('an added collection may leave its document empty, while the default collection must have one', async () => {
  const save = plugin.hooks!['content:beforeSave']!.handler;
  const publish = plugin.hooks!['content:beforePublish']!.handler;
  for (const [collection, field] of [['producer', 'document'], ['recipe', 'body_document']] as const) {
    for (const content of [{ name: 'Ama' }, { name: 'Ama', [field]: null }, { name: 'Ama', [field]: undefined }]) {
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
});
