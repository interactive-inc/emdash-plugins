import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { hostComponents } from './helpers/host-components.tsx';

type Entry = { id: string; data: Record<string, unknown> };
type EntryResult = { entry: Entry | null; error: unknown; isPreview: boolean };
const heading = { version: 1, spec: { root: 'title', elements: { title: { type: 'Heading', props: { text: 'Title' } } } } };
const richText = { version: 1, spec: { root: 'body', elements: { body: { type: 'PortableText', props: { value: [] } } } } };
const getEntry = mock.fn(async (_collection: string, _identifier: string): Promise<EntryResult> => ({ entry: { id: 'e1', data: { title: 'Title', slug: 'home', document: heading } }, error: null, isPreview: false }));
mock.module('emdash', { exports: {
  definePlugin: <T,>(descriptor: T) => descriptor,
  ContentSaveRejectedError: class extends Error {},
  getPreviewUrl: async () => '/signed-preview',
  getEmDashEntry: getEntry,
  getEmDashCollection: async () => ({ entries: [], error: null }),
} });
// node:test must install the module mock before importing the plugin.
const { createPlugin } = await import('../../src/builder/runtime.ts');
const { pageResponse } = await import('../../src/builder/server/page-response.ts');
const { validateDocument } = await import('../../src/builder/document.ts');
const { resolvePage } = await import('../../src/builder/resolve-page.ts');
const { SiteRenderer } = await import('../../src/builder/renderer.tsx');
const { componentContract, defineComponent } = await import('../../src/builder/extensions.ts');
const { resolveOptions } = await import('../../src/builder/options.ts');
type BuilderOptions = import('../../src/builder/options.ts').BuilderOptions;

/** Captured from 0.4.0 before these options existed. */
const fixture = JSON.parse(readFileSync(new URL('./fixtures/default-catalog-0.4.0.json', import.meta.url), 'utf8')) as {
  catalog: { guide: string };
  validate: Record<string, { document: unknown; result: { success: true } | { success: false; errors: string[] } }>;
};
const builtins = ['Section', 'Container', 'Stack', 'Grid', 'Heading', 'Text', 'Link', 'Image', 'Card', 'Badge', 'Divider', 'PortableText'];
type Plugin = ReturnType<typeof createPlugin>;
type Context = Parameters<Plugin['routes']['validate']['handler']>[0];
type Catalog = { components: Record<string, unknown>; descriptions: Record<string, unknown>; motion: { components: string[]; staggerComponents: string[] }; guide: string };
const catalogOf = async (plugin: Plugin) => await plugin.routes!.catalog.handler({} as Context) as Catalog;
const validateWith = async (plugin: Plugin, document: unknown) => await plugin.routes!.validate.handler({ input: { document } } as Context) as { success: boolean; errors?: string[] };
const state = { page: { title: 'Title', description: '', slug: 'home' }, data: {} };

test('without the new options the catalog and validation answer exactly as 0.4.0 did', async () => {
  const plugin = createPlugin();
  assert.equal(JSON.stringify(await catalogOf(plugin)), JSON.stringify(fixture.catalog));
  for (const [name, { document, result }] of Object.entries(fixture.validate)) {
    const actual = await validateWith(plugin, document);
    assert.equal(actual.success, result.success, name);
    if (!result.success) assert.deepEqual(actual.errors, result.errors, name);
  }
});

test('listing every built-in, in any order and repeated, is the same as omitting the list', async () => {
  const listed = [...builtins].reverse().concat('Text', 'Section');
  assert.equal(JSON.stringify(await catalogOf(createPlugin({ builtinComponents: listed }))), JSON.stringify(fixture.catalog));
});

test('a narrowed catalog offers only the listed built-ins, then the host components', async () => {
  for (const [components, names] of [[{}, ['PortableText']], [hostComponents, ['PortableText', 'Photo', 'Article']]] as const) {
    const catalog = await catalogOf(createPlugin({ builtinComponents: ['PortableText'] }, components));
    assert.deepEqual(Object.keys(catalog.components), names);
    assert.deepEqual(Object.keys(catalog.descriptions), names);
    assert.deepEqual(catalog.motion.components, names);
    assert.deepEqual(catalog.motion.staggerComponents, []);
    const motionText = catalog.guide.slice(catalog.guide.indexOf('Motion (optional)'));
    assert.match(motionText, /^Motion \(optional\): add props\.motion = \{effect, delay\?, duration\?\} to PortableText, or to a custom component whose schema lists motion\.$/m);
    assert.doesNotMatch(motionText, /stagger:/);
    for (const name of builtins.filter(name => name !== 'PortableText')) assert.doesNotMatch(motionText, new RegExp(`\\b${name}\\b`), name);
  }
  const none = await catalogOf(createPlugin({ builtinComponents: [] }));
  assert.deepEqual(Object.keys(none.components), []);
  assert.match(none.guide, /^Motion \(optional\): add props\.motion = \{effect, delay\?, duration\?\} to a custom component whose schema lists motion\.$/m);
  const groups = await catalogOf(createPlugin({ builtinComponents: ['Grid'] }));
  assert.deepEqual(groups.motion.staggerComponents, ['Grid']);
  assert.match(groups.guide, / on a Grid\. The container stays still/);
});

test('validation, saving and publishing reject an excluded built-in and accept a listed one', async () => {
  const plugin = createPlugin({ builtinComponents: ['PortableText'] }, hostComponents);
  assert.deepEqual(await validateWith(plugin, heading), { success: false, errors: ['title: unregistered component'] });
  assert.equal((await validateWith(plugin, richText)).success, true);
  const save = plugin.hooks!['content:beforeSave']!.handler;
  await assert.rejects(() => save({ collection: 'pages', isNew: true, content: { title: 'Title', document: heading } } as never, {} as never), /title: unregistered component/);
  assert.equal((await save({ collection: 'pages', isNew: true, content: { title: 'Title', document: richText } } as never, {} as never))?.title, 'Title');
  // A partial update without the document field is not revalidated, as before.
  assert.equal(await save({ collection: 'pages', isNew: false, content: { title: 'Renamed' } } as never, {} as never), undefined);
  const publish = plugin.hooks!['content:beforePublish']!.handler;
  const cancelled = await publish({ collection: 'pages', content: { id: 'e1', data: { document: heading } } } as never, {} as never);
  assert.equal(cancelled?.cancel, true);
  assert.match(String(cancelled?.reason), /title: unregistered component/);
  assert.equal(await publish({ collection: 'pages', content: { id: 'e1', data: { document: richText } } } as never, {} as never), undefined);
});

test('the site guide is appended at the end of the MCP guide', async () => {
  const { guide } = await catalogOf(createPlugin({ guide: '新規ページは PageHeader と Panel で組む。' }));
  assert.equal(guide, `${fixture.catalog.guide}\nRules of this site:\n新規ページは PageHeader と Panel で組む。`);
  assert.throws(() => resolveOptions({ guide: '' }));
  assert.throws(() => resolveOptions({ guide: 'x'.repeat(4001) }));
});

test('direct validation, resolution and rendering refuse an excluded built-in', () => {
  const validated = validateDocument(heading);
  assert.equal(validated.success, true);
  if (!validated.success) return;
  const narrowed = { builtinComponents: ['PortableText'] };
  assert.deepEqual(validateDocument(heading, {}, narrowed), { success: false, errors: ['title: unregistered component'] });
  assert.throws(() => resolvePage(validated.document, state, {}, narrowed), /title: unregistered component/);
  assert.throws(() => renderToStaticMarkup(<SiteRenderer document={validated.document} state={state} {...narrowed} />), /title: unregistered component/);
  assert.match(renderToStaticMarkup(<SiteRenderer document={validated.document} state={state} />), />Title<\/h2>/);
});

test('resolution refuses an excluded built-in even where nothing of it would be drawn yet', () => {
  const page = { version: 1, data: { posts: { collection: 'posts', limit: 2 } }, spec: { root: 'body', elements: {
    body: { type: 'Stack', props: {}, children: ['list', 'later'] },
    list: { type: 'Grid', props: {}, repeat: { statePath: '/data/posts', key: 'id' }, children: ['title'] },
    title: { type: 'Heading', props: { text: { $item: 'title' } } },
    later: { type: 'Stack', props: {}, visible: false, children: ['note'] },
    note: { type: 'Text', props: { text: 'Soon' } },
  } } };
  const validated = validateDocument(page);
  assert.equal(validated.success, true);
  if (!validated.success) return;
  const empty = { ...state, data: { posts: [] } };
  assert.throws(() => resolvePage(validated.document, empty, {}, { builtinComponents: ['Stack', 'Grid'] }), /title: unregistered component; note: unregistered component/);
  assert.throws(() => renderToStaticMarkup(<SiteRenderer document={validated.document} state={empty} builtinComponents={['Stack', 'Grid']} />), /title: unregistered component/);
  assert.doesNotThrow(() => resolvePage(validated.document, empty, {}, { builtinComponents: ['Stack', 'Grid', 'Heading', 'Text'] }));
});

test('the shared builder configuration passes to validateDocument and SiteRenderer as it is', () => {
  // Typechecked: a configuration that sets other options but omits the list is accepted whole.
  const builder = { componentsModule: './src/site-components.tsx', guide: 'Build pages from PageHeader and Panel.' } satisfies BuilderOptions;
  assert.equal(validateDocument(heading, {}, builder).success, true);
  interface SiteOptions extends BuilderOptions { builtinComponents: string[] }
  const site: SiteOptions = { builtinComponents: ['PortableText'] };
  assert.equal(validateDocument(heading, {}, site).success, false);
  // @ts-expect-error A misspelled option is a type error, not a silent full catalog.
  validateDocument(heading, {}, { builtinComponent: ['PortableText'] });
  const validated = validateDocument(heading, {}, { ...builder, builtinComponents: undefined });
  assert.equal(validated.success, true);
  if (validated.success) assert.match(renderToStaticMarkup(<SiteRenderer document={validated.document} state={state} builtinComponents={(builder as BuilderOptions).builtinComponents} />), />Title<\/h2>/);
});

test('a stored page that uses an excluded built-in is a 503, like any invalid stored page', async context => {
  context.mock.method(console, 'error', () => {});
  assert.deepEqual(await pageResponse('home', { builtinComponents: ['PortableText'] }), { page: null, status: 503 });
  assert.equal((await pageResponse('home')).status, 200);
});

test('the list accepts only built-in names, normalizes to catalog order, and keeps every built-in name reserved', () => {
  assert.throws(() => resolveOptions({ builtinComponents: ['Hero'] }), /Hero is not a built-in component; use Section, Container, Stack, Grid, Heading, Text, Link, Image, Card, Badge, Divider, PortableText/);
  assert.throws(() => componentContract({}, ['heading']), /not a built-in component/);
  const resolved = resolveOptions({ builtinComponents: ['PortableText', 'Heading', 'Section', 'Heading'] });
  assert.deepEqual(resolved.builtinComponents, ['Section', 'Heading', 'PortableText']);
  assert.equal(JSON.stringify(resolveOptions(resolved)), JSON.stringify(resolved));
  assert.equal('builtinComponents' in resolveOptions({}), false);
  const replacement = defineComponent({ props: z.object({ text: z.string() }), description: 'A heading', component: ({ props }) => <h2>{props.text}</h2> });
  assert.throws(() => createPlugin({ builtinComponents: ['PortableText'] }, { Heading: replacement }), /reserved/);
});
