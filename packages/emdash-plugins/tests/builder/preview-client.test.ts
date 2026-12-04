import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPagePreview, getPreviewConfiguration } from '../../src/builder/admin/get-page-preview.ts';

test('preview client sends the native request header and accepts only the configured local preview route', async () => {
  const original = globalThis.fetch;
  let url = '/draft/view/page?_preview=signed';
  globalThis.fetch = async (input, init) => {
    assert.equal(init?.credentials, 'same-origin');
    assert.equal(new Headers(init?.headers).get('X-EmDash-Request'), '1');
    return Response.json({ success: true, data: String(input).endsWith('/configuration') ? { collection: 'landing', previewPath: '/draft/view' } : { url } });
  };
  try {
    const signal = new AbortController().signal;
    // A host on 0.3 or earlier sends no widths; the frame gets the defaults.
    assert.deepEqual(await getPreviewConfiguration(signal), { collection: 'landing', previewPath: '/draft/view', previewWidths: { desktop: 1280, mobile: 390 } });
    assert.equal(await getPagePreview('page', signal, '/draft/view'), url);
    for (const invalid of ['https://evil.test/draft/view/page?_preview=x', '//evil.test/draft/view/page?_preview=x', '/draft/view/../../outside?_preview=x', '/preview/page?_preview=x', '/draft/view/page']) {
      url = invalid;
      await assert.rejects(() => getPagePreview('page', signal, '/draft/view'));
    }
  } finally { globalThis.fetch = original; }
});

test('a preview of another collection sends the collection and accepts only a signed page of this site', async () => {
  const original = globalThis.fetch;
  let url = '/shops/corner?_preview=signed';
  let sent: unknown;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/configuration')) return Response.json({ success: true, data: { collection: 'pages', previewPath: '/preview', collections: [{ name: 'pages', field: 'document' }, { name: 'shops', field: 'document' }] } });
    sent = JSON.parse(String(init?.body));
    return Response.json({ success: true, data: { url } });
  };
  try {
    const signal = new AbortController().signal;
    assert.deepEqual((await getPreviewConfiguration(signal)).collections, [{ name: 'pages', field: 'document' }, { name: 'shops', field: 'document' }]);
    assert.equal(await getPagePreview({ id: 'entry', collection: 'shops', previewPath: '/preview' }, signal), url);
    assert.deepEqual(sent, { collection: 'shops', id: 'entry' });
    for (const invalid of ['https://evil.test/shops/corner?_preview=x', '//evil.test/shops/corner?_preview=x', '/\\evil.test/corner?_preview=x', '/shops/../_emdash/admin?_preview=x', '/_emdash/admin?_preview=x', '/_emdash?_preview=x', '/_emdash-preview/corner?_preview=x', '/%5Femdash/admin?_preview=x', '/%255Femdash/admin?_preview=x', '/site/_emdash/admin?_preview=x', '/%2563orner/market?_preview=x', '/shops/a%C2%85b?_preview=x', '/_EMDASH/admin?_preview=x', '/shops/./corner?_preview=x', '/shops/corner', '/shops/corner?_preview=', 'shops/corner?_preview=x', '/shops/corner?_preview=x#fragment']) {
      url = invalid;
      await assert.rejects(() => getPagePreview({ id: 'entry', collection: 'shops' }, signal), invalid);
    }
    // The default collection sends no collection and stays on the builder preview path.
    url = '/shops/corner?_preview=signed';
    await assert.rejects(() => getPagePreview({ id: 'entry', previewPath: '/preview' }, signal));
    url = '/preview/entry?_preview=signed';
    assert.equal(await getPagePreview({ id: 'entry', previewPath: '/preview' }, signal), url);
    assert.deepEqual(sent, { id: 'entry' });
  } finally { globalThis.fetch = original; }
});

test('preview configuration carries the widths the host configured', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ success: true, data: { collection: 'pages', previewPath: '/preview', previewWidths: { desktop: 1440, mobile: 375 } } });
  try {
    assert.deepEqual((await getPreviewConfiguration(new AbortController().signal)).previewWidths, { desktop: 1440, mobile: 375 });
  } finally { globalThis.fetch = original; }
});
