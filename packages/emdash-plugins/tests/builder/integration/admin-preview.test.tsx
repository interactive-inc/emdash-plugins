import { window } from '../helpers/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PagePreviewField } from '../../../src/builder/admin/page-preview-field.tsx';

const configuration = { collection: 'pages', previewPath: '/preview', collections: [{ name: 'pages', field: 'document' }, { name: 'shops', field: 'document' }, { name: 'producers', field: 'body', documentPreviewPath: '/preview/producers/{id}' }] };
const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));

/** The EmDash editor at one URL, with the plugin API answered as the real routes answer. */
async function editor(pathname: string, preview: (body: { collection?: string; id: string }) => string) {
  const requests: { collection?: string; id: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/configuration')) return Response.json({ success: true, data: configuration });
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    return Response.json({ success: true, data: { url: preview(body) } });
  };
  window.history.replaceState(null, '', pathname);
  const container = window.document.body.appendChild(window.document.createElement('div'));
  const root = createRoot(container);
  const render = async (value: unknown) => { await act(async () => root.render(<PagePreviewField value={value} />)); await settle(); };
  const close = async () => { await act(async () => root.unmount()); container.remove(); globalThis.fetch = original; };
  return { container, requests, render, close };
}

test('the document field of a second collection shows its saved draft, and reloads it when the saved document changes', async () => {
  let version = 0;
  const page = await editor('/_emdash/admin/content/shops/entry-1', () => `/shops/corner-shop?_preview=token-${++version}`);
  try {
    await page.render({ version: 1, spec: { root: 'a', elements: {} } });
    const frame = page.container.querySelector('iframe');
    assert.equal(frame?.getAttribute('src'), '/shops/corner-shop?_preview=token-1');
    assert.equal(frame?.getAttribute('sandbox'), 'allow-same-origin');
    assert.equal(page.container.querySelector('textarea, input, [contenteditable]'), null);
    assert.deepEqual(page.requests, [{ collection: 'shops', id: 'entry-1' }]);
    // Rendering the same saved value again asks for nothing; a changed one issues a fresh link.
    await page.render({ version: 1, spec: { root: 'a', elements: {} } });
    assert.equal(page.requests.length, 1);
    await page.render({ version: 1, spec: { root: 'b', elements: {} } });
    assert.equal(page.requests.length, 2);
    assert.equal(page.container.querySelector('iframe')?.getAttribute('src'), '/shops/corner-shop?_preview=token-2');
  } finally { await page.close(); }
});

test('the default collection asks as before, and a link outside its preview path is refused', async () => {
  const page = await editor('/_emdash/admin/content/pages/page-1', () => '/preview/page-1?_preview=token');
  try {
    await page.render({});
    assert.deepEqual(page.requests, [{ id: 'page-1' }]);
    assert.equal(page.container.querySelector('iframe')?.getAttribute('src'), '/preview/page-1?_preview=token');
  } finally { await page.close(); }
  const refused = await editor('/_emdash/admin/content/pages/page-1', () => '/shops/corner-shop?_preview=token');
  try {
    await refused.render({});
    assert.equal(refused.container.querySelector('iframe'), null);
    assert.match(refused.container.querySelector('[role="alert"]')?.textContent ?? '', /不正/);
  } finally { await refused.close(); }
});

test('new entries and collections without a document show the note and ask for no link', async () => {
  for (const pathname of ['/_emdash/admin/content/shops/new', '/_emdash/admin/content/posts/post-1']) {
    const page = await editor(pathname, () => '/x?_preview=token');
    try {
      await page.render(undefined);
      assert.equal(page.container.querySelector('iframe'), null);
      assert.match(page.container.textContent ?? '', /チャットで行ってください/);
      assert.deepEqual(page.requests, []);
    } finally { await page.close(); }
  }
});

test('a document-only collection frames its own route, and an entry without a document says so instead of framing a 404', async () => {
  const page = await editor('/_emdash/admin/content/producers/entry-1', body => `/preview/producers/${body.id}?_preview=token`);
  try {
    await page.render(null);
    assert.equal(page.container.querySelector('iframe'), null);
    assert.match(page.container.textContent ?? '', /まだページがありません/);
    assert.deepEqual(page.requests, []);
    await page.render({ version: 1, spec: { root: 'a', elements: {} } });
    assert.equal(page.container.querySelector('iframe')?.getAttribute('src'), '/preview/producers/entry-1?_preview=token');
    assert.deepEqual(page.requests, [{ collection: 'producers', id: 'entry-1' }]);
  } finally { await page.close(); }
  // Another collection without a document still frames its site page, which draws the rest of the entry.
  const shop = await editor('/_emdash/admin/content/shops/entry-2', () => '/shops/bare?_preview=token');
  try {
    await shop.render(null);
    assert.equal(shop.container.querySelector('iframe')?.getAttribute('src'), '/shops/bare?_preview=token');
  } finally { await shop.close(); }
});
