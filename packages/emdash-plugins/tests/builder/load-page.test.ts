import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AstroGlobal } from 'astro';

const document = { version: 1, data: { posts: { collection: 'posts' } }, spec: { root: 'page', elements: {
  page: { type: 'Section', props: {}, children: ['title', 'grid'] },
  title: { type: 'Heading', props: { text: { $state: '/page/title' }, level: 'h1', motion: { effect: 'fade' } } },
  grid: { type: 'Grid', props: { motion: { effect: 'fade-up', stagger: 'short' } }, repeat: { statePath: '/data/posts', key: 'id' }, children: ['name'] },
  name: { type: 'Heading', props: { text: { $item: 'title' }, level: 'h3' } },
} } };
type Entry = { id: string; data: Record<string, unknown> };
type EntryResult = { entry: Entry | null; error: unknown; isPreview: boolean };
type CollectionResult = { entries: Entry[]; error: unknown };
const entry = { id: 'e1', data: { title: 'Title', slug: 'home', document } };
const posts = [{ id: 'p0', data: { title: 'Post 0', secret: 'UNRENDERED' } }, { id: 'p1', data: { title: 'Post 1' } }];
const getEntry = mock.fn(async (_collection: string, _identifier: string): Promise<EntryResult> => ({ entry, error: null, isPreview: false }));
const getCollection = mock.fn(async (_collection: string, _options: { limit: number }): Promise<CollectionResult> => ({ entries: posts, error: null }));
mock.module('emdash', { exports: { getEmDashEntry: getEntry, getEmDashCollection: getCollection } });
// The mock must be in place before load-page imports emdash.
const { loadPage } = await import('../../src/builder/server/load-page.ts');
const { documentPreview, pageResponse } = await import('../../src/builder/server/page-response.ts');

beforeEach(() => {
  getEntry.mock.resetCalls();
  getCollection.mock.resetCalls();
  getEntry.mock.mockImplementation(async () => ({ entry, error: null, isPreview: false }));
  getCollection.mock.mockImplementation(async () => ({ entries: posts, error: null }));
});

test('loadPage passes the motion option through to the resolved view', async () => {
  const off = await loadPage('home', { motion: false });
  assert.ok(off);
  assert.equal(off.view.motion, false);
  assert.deepEqual(off.view.spec.elements.grid!.children, ['name~0', 'name~1']);
  for (const element of Object.values(off.view.spec.elements)) assert.equal('motion' in element.props, false);
  const on = await loadPage('home', {});
  assert.ok(on);
  assert.equal(on.view.motion, true);
  assert.deepEqual(on.view.spec.elements.title!.props.motion, { effect: 'fade', delay: 'none', duration: 'normal' });
});

test('page reads use the configured collection and list reads use the bounded default', async () => {
  const response = await pageResponse('home', { collection: 'landing' });
  assert.equal(response.status, 200);
  assert.equal(response.page?.id, 'e1');
  assert.deepEqual(getEntry.mock.calls[0]!.arguments, ['landing', 'home']);
  assert.deepEqual(getCollection.mock.calls[0]!.arguments, ['posts', { limit: 6 }]);
  assert.doesNotMatch(JSON.stringify(response.page?.view), /UNRENDERED|secret|\$state|\$item/);
});

test('a missing page returns 404 without reading any bound content', async () => {
  getEntry.mock.mockImplementation(async () => ({ entry: null, error: null, isPreview: false }));
  assert.deepEqual(await pageResponse('missing'), { page: null, status: 404 });
  assert.equal(getCollection.mock.callCount(), 0);
});

test('an upstream page error returns 503, even when an entry was also returned', async context => {
  const logged = context.mock.method(console, 'error', () => {});
  getEntry.mock.mockImplementation(async () => ({ entry, error: new Error('Unavailable'), isPreview: false }));
  assert.deepEqual(await pageResponse('home'), { page: null, status: 503 });
  assert.equal(getCollection.mock.callCount(), 0);
  assert.equal(logged.mock.callCount(), 1);
});

test('a rejected upstream read is a 503, not a missing page or a partial success', async context => {
  context.mock.method(console, 'error', () => {});
  getEntry.mock.mockImplementation(async () => { throw new Error('Connection lost'); });
  assert.deepEqual(await pageResponse('home'), { page: null, status: 503 });
  assert.equal(getCollection.mock.callCount(), 0);
});

test('invalid stored documents are rejected before following their data queries', async context => {
  context.mock.method(console, 'error', () => {});
  getEntry.mock.mockImplementation(async () => ({ entry: { id: 'e1', data: { document: { ...document, version: 999 } } }, error: null, isPreview: false }));
  assert.deepEqual(await pageResponse('home'), { page: null, status: 503 });
  assert.equal(getCollection.mock.callCount(), 0);
});

test('a failed list binding does not return a page with missing or partial content', async context => {
  context.mock.method(console, 'error', () => {});
  getCollection.mock.mockImplementation(async () => ({ entries: posts, error: new Error('Unavailable') }));
  assert.deepEqual(await pageResponse('home'), { page: null, status: 503 });
});

test('a thrown list read fails closed instead of rendering an incomplete page', async context => {
  context.mock.method(console, 'error', () => {});
  getCollection.mock.mockImplementation(async () => { throw new Error('Connection lost'); });
  assert.deepEqual(await pageResponse('home'), { page: null, status: 503 });
});

test('an explicit list limit is forwarded and an empty list renders no repeated items', async () => {
  const limited = { ...document, data: { posts: { collection: 'posts', limit: 2 } } };
  getEntry.mock.mockImplementation(async () => ({ entry: { ...entry, data: { ...entry.data, document: limited } }, error: null, isPreview: false }));
  getCollection.mock.mockImplementation(async () => ({ entries: [], error: null }));
  const loaded = await loadPage('home');
  assert.ok(loaded);
  assert.deepEqual(getCollection.mock.calls[0]!.arguments, ['posts', { limit: 2 }]);
  assert.deepEqual(loaded.view.spec.elements.grid!.children, []);
  assert.equal(loaded.view.spec.elements['name~0'], undefined);
});

const singleDocument = { version: 1, data: { article: { collection: 'posts', id: 'post-id' } }, spec: { root: 'name', elements: {
  name: { type: 'Heading', props: { text: { $state: '/data/article/title' } } },
} } };

test('single-entry bindings preserve the canonical ID and project only the displayed fields', async () => {
  getEntry.mock.mockImplementation(async (collection, identifier) => {
    if (collection === 'posts') return { entry: { id: identifier, data: { id: 'spoofed', title: 'Bound title', secret: 'UNRENDERED' } }, error: null, isPreview: false };
    return { entry: { ...entry, data: { id: 'entry-id', document: singleDocument, title: 123, description: false } }, error: null, isPreview: true };
  });
  const loaded = await loadPage('entry-id');
  assert.ok(loaded);
  assert.equal(loaded.isPreview, true);
  assert.deepEqual(getEntry.mock.calls.map(call => call.arguments), [['pages', 'entry-id'], ['posts', 'post-id']]);
  assert.equal(getCollection.mock.callCount(), 0);
  assert.equal(loaded.title, '');
  assert.equal(loaded.description, '');
  assert.equal(loaded.slug, 'entry-id');
  assert.deepEqual(loaded.state.data.article, { id: 'post-id', title: 'Bound title', secret: 'UNRENDERED' });
  assert.equal(loaded.view.spec.elements.name!.props.text, 'Bound title');
  assert.doesNotMatch(JSON.stringify(loaded.view), /UNRENDERED|spoofed/);
});

test('an error in a single-entry binding returns 503 even if upstream supplied data', async context => {
  context.mock.method(console, 'error', () => {});
  getEntry.mock.mockImplementation(async collection => {
    if (collection === 'posts') return { entry: posts[0]!, error: new Error('Unavailable'), isPreview: false };
    return { entry: { ...entry, data: { document: singleDocument } }, error: null, isPreview: false };
  });
  assert.deepEqual(await pageResponse('home'), { page: null, status: 503 });
});

test('missing optional single-entry content is null without turning a valid page into 404', async () => {
  const optional = { ...singleDocument, spec: { root: 'name', elements: { name: { type: 'Heading', props: { text: 'Still here' } } } } };
  getEntry.mock.mockImplementation(async collection => ({ entry: collection === 'posts' ? null : { ...entry, data: { document: optional } }, error: null, isPreview: false }));
  const response = await pageResponse('home');
  assert.equal(response.status, 200);
  assert.equal(response.page?.state.data.article, null);
});

test('the default collection reads its document from the configured field', async () => {
  getEntry.mock.mockImplementation(async () => ({ entry: { id: 'e1', data: { title: 'Title', slug: 'home', layout: document } }, error: null, isPreview: false }));
  const response = await pageResponse('home', { collections: [{ name: 'pages', field: 'layout' }, 'shops'] });
  assert.equal(response.status, 200);
  assert.equal(response.page?.view.spec.root, 'page');
  assert.deepEqual(getEntry.mock.calls[0]!.arguments, ['pages', 'home']);
});

test('a visible entry without a document is a 200 with no page, and still an error for loadPage', async () => {
  for (const data of [{ title: 'Corner Shop' }, { title: 'Corner Shop', document: null }]) {
    getEntry.mock.mockImplementation(async () => ({ entry: { id: 'e1', data }, error: null, isPreview: false }));
    assert.deepEqual(await pageResponse('corner-shop', { collection: 'shops' }), { page: null, status: 200 });
    await assert.rejects(() => loadPage('corner-shop', { collection: 'shops' }), /invalid/);
  }
  assert.equal(getCollection.mock.callCount(), 0);
});

test('documentPreview draws only a signed entry of its collection, and always answers privately', async context => {
  context.mock.method(console, 'error', () => {});
  const options = { collection: 'shops', collections: [{ name: 'shops', field: 'body' }] };
  const shop = { id: 's1', data: { title: 'Shop', body: document } };
  const answer = async (result: EntryResult, ...identifier: [string | undefined] | []) => {
    getEntry.mock.mockImplementation(async () => result);
    // Typed as Astro gives it, status unset, so the README route type-checks as written.
    const response: AstroGlobal['response'] = { headers: new Headers({ 'Cache-Control': 'public, max-age=600' }) };
    const page = await documentPreview(response, identifier.length ? identifier[0] : 's1', options);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
    return { page, status: response.status };
  };
  const signed = await answer({ entry: shop, error: null, isPreview: true });
  assert.equal(signed.status, 200);
  assert.equal(signed.page?.id, 's1');
  assert.deepEqual(getEntry.mock.calls.at(-1)!.arguments, ['shops', 's1']);
  // Published without a token for it (a guessed ID, or another entry's token): nothing to preview.
  assert.deepEqual(await answer({ entry: shop, error: null, isPreview: false }), { page: null, status: 404 });
  assert.deepEqual(await answer({ entry: null, error: null, isPreview: false }), { page: null, status: 404 });
  // Even a signed entry without a document has nothing to draw.
  assert.deepEqual(await answer({ entry: { id: 's1', data: { title: 'Shop' } }, error: null, isPreview: true }), { page: null, status: 404 });
  assert.deepEqual(await answer({ entry: null, error: new Error('down'), isPreview: false }), { page: null, status: 503 });
  assert.deepEqual(await answer({ entry: null, error: null, isPreview: false }, undefined), { page: null, status: 404 });
  assert.deepEqual(getEntry.mock.calls.at(-1)!.arguments, ['shops', '']);
});

test('a preview read that found another row by slug counts only if the token was issued for that row', async () => {
  // EmDash may answer a read by A's ID with B, whose slug is A's ID, and still call it A's preview.
  const row = (id: string, slug: string, text: string) => ({ id: slug, data: { id, slug, title: text, document: { version: 1, spec: { root: 't', elements: { t: { type: 'Heading', props: { text } } } } } } });
  const b = row('B', 'A', 'B DRAFT');
  getEntry.mock.mockImplementation(async (_collection, identifier) => identifier === 'A'
    ? { entry: b, error: null, isPreview: true }
    // Read by B's own ID, A's token no longer counts, so B's draft is not served.
    : { entry: null, error: null, isPreview: true });
  assert.equal(await loadPage('A'), null);
  assert.deepEqual(getEntry.mock.calls.map(call => call.arguments), [['pages', 'A'], ['pages', 'B']]);
  // B's own token at B's slug URL still previews B, after the same second read.
  getEntry.mock.resetCalls();
  getEntry.mock.mockImplementation(async () => ({ entry: b, error: null, isPreview: true }));
  const own = await loadPage('A');
  assert.equal(own?.isPreview, true);
  assert.equal(own?.title, 'B DRAFT');
  assert.deepEqual(getEntry.mock.calls.map(call => call.arguments), [['pages', 'A'], ['pages', 'B']]);
  // If a third row answers to B's ID as its slug, nothing is shown rather than the wrong draft.
  getEntry.mock.mockImplementation(async (_collection, identifier) => ({ entry: identifier === 'A' ? b : row('C', 'B', 'C DRAFT'), error: null, isPreview: true }));
  assert.equal(await loadPage('A'), null);
  // Reads by the row's own ID, and reads that are not previews, take one read as before.
  getEntry.mock.resetCalls();
  getEntry.mock.mockImplementation(async () => ({ entry: b, error: null, isPreview: false }));
  assert.equal((await loadPage('A'))?.isPreview, false);
  getEntry.mock.mockImplementation(async () => ({ entry: b, error: null, isPreview: true }));
  assert.equal((await loadPage('B'))?.isPreview, true);
  assert.equal(getEntry.mock.callCount(), 2);
});
