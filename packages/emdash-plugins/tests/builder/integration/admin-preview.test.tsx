import { place, window } from '../helpers/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { PagePreviewField } from '../../../src/builder/admin/page-preview-field.tsx';

const configuration = { collection: 'pages', previewPath: '/preview', collections: [{ name: 'pages', field: 'document' }, { name: 'shops', field: 'document' }, { name: 'producers', field: 'body', documentPreviewPath: '/preview/producers/{id}' }] };
const settle = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 20)));

/** jsdom lays nothing out; a test reports sizes by calling every observer, as the browser does after a resize. */
const resizeObservers = new Set<FakeResizeObserver>();
class FakeResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe() { resizeObservers.add(this); }
  unobserve() {}
  disconnect() { resizeObservers.delete(this); }
  notify() { this.callback([], this as unknown as ResizeObserver); }
}
Object.defineProperty(globalThis, 'ResizeObserver', { value: FakeResizeObserver, configurable: true, writable: true });
const resize = () => act(async () => { for (const observer of [...resizeObservers]) observer.notify(); });

/** The EmDash editor at one URL, with the plugin API answered as the real routes answer. */
async function editor(pathname: string, preview: (body: { collection?: string; id: string }) => string, settings: object = configuration) {
  const requests: { collection?: string; id: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/configuration')) return Response.json({ success: true, data: settings });
    const body = JSON.parse(String(init?.body));
    requests.push(body);
    return Response.json({ success: true, data: { url: preview(body) } });
  };
  window.history.replaceState(null, '', pathname);
  // The editor's own form surrounds every field widget.
  const container = window.document.body.appendChild(window.document.createElement('form'));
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

/**
 * Stands in for the framed page, which jsdom never loads: like a browser's, its scrollHeight is never less than
 * the frame's own height, and its content is as tall as the layout at the frame's width.
 */
function loadDocument(frame: HTMLIFrameElement, contentHeight: (width: number) => number) {
  const documentElement = { get scrollHeight() { return Math.max(parseFloat(frame.style.height), contentHeight(parseFloat(frame.style.width))); } };
  Object.defineProperty(frame, 'contentDocument', { configurable: true, value: { readyState: 'complete', body: {}, documentElement } });
  return act(async () => { frame.dispatchEvent(new window.Event('load')); });
}
const press = (container: Element, name: string) => act(async () => {
  [...container.querySelectorAll('button')].find(button => button.textContent === name)!.click();
});
const pressed = (container: Element) => [...container.querySelectorAll('button[aria-pressed="true"]')].map(button => button.textContent);

test('the frame lays the page out at the PC width, switches to the phone width and back without reloading, and opens the same link in a new tab', async () => {
  const page = await editor('/_emdash/admin/content/pages/page-1', () => '/preview/page-1?_preview=token');
  let submitted = 0;
  page.container.addEventListener('submit', event => { submitted++; event.preventDefault(); });
  try {
    await page.render({});
    const frame = page.container.querySelector('iframe')!;
    assert.deepEqual(pressed(page.container), ['PC']);
    assert.equal(frame.style.width, '1280px');
    assert.equal(frame.getAttribute('sandbox'), 'allow-same-origin');
    const link = page.container.querySelector('a')!;
    assert.equal(link.textContent, '新しいタブで開く');
    assert.equal(link.getAttribute('href'), '/preview/page-1?_preview=token');
    assert.equal(link.getAttribute('target'), '_blank');
    assert.match(link.getAttribute('rel') ?? '', /\bnoopener\b/);
    assert.equal(page.container.querySelector('textarea, input, [contenteditable]'), null);

    await press(page.container, 'スマホ');
    assert.deepEqual(pressed(page.container), ['スマホ']);
    assert.equal(page.container.querySelector('iframe'), frame);
    assert.equal(frame.style.width, '390px');
    await press(page.container, 'PC');
    assert.equal(page.container.querySelector('iframe'), frame);
    assert.equal(frame.style.width, '1280px');
    assert.equal(frame.getAttribute('src'), '/preview/page-1?_preview=token');
    assert.equal(page.requests.length, 1);
    assert.equal(submitted, 0);
  } finally { await page.close(); }
});

test('the frame box follows the page at each width, shrinking when the phone layout is shorter than the last one', async () => {
  const page = await editor('/_emdash/admin/content/pages/page-1', () => '/preview/page-1?_preview=token');
  try {
    await page.render({});
    const frame = page.container.querySelector('iframe')!;
    const box = frame.parentElement!;
    // The editor column on a 1440px screen.
    place(box, { top: 0, bottom: 480, width: 708 });
    await resize();
    // The desktop layout is 2400px tall and the phone layout 600px.
    await loadDocument(frame, width => width >= 1280 ? 2400 : 600);
    await resize();
    const first = box.style.height;
    assert.equal(first, `${Math.ceil(2400 * 708 / 1280)}px`);
    assert.equal(frame.style.transform, `scale(${708 / 1280})`);

    await press(page.container, 'スマホ');
    await resize();
    assert.equal(frame.style.height, '600px');
    assert.equal(box.style.height, '600px');
    assert.equal(frame.style.transform, 'scale(1)');

    await press(page.container, 'PC');
    await resize();
    assert.equal(box.style.height, first);
    assert.equal(frame.style.height, '2400px');
  } finally { await page.close(); }
});

test('the frame uses the widths the host configured', async () => {
  const page = await editor('/_emdash/admin/content/shops/entry-1', () => '/shops/corner-shop?_preview=token', { ...configuration, previewWidths: { desktop: 1440, mobile: 375 } });
  try {
    await page.render({ version: 1, spec: { root: 'a', elements: {} } });
    const frame = page.container.querySelector('iframe')!;
    assert.equal(frame.style.width, '1440px');
    await press(page.container, 'スマホ');
    assert.equal(frame.style.width, '375px');
  } finally { await page.close(); }
});
