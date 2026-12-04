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
    assert.deepEqual(await getPreviewConfiguration(signal), { collection: 'landing', previewPath: '/draft/view' });
    assert.equal(await getPagePreview('page', signal, '/draft/view'), url);
    for (const invalid of ['https://evil.test/draft/view/page?_preview=x', '//evil.test/draft/view/page?_preview=x', '/draft/view/../../outside?_preview=x', '/preview/page?_preview=x', '/draft/view/page']) {
      url = invalid;
      await assert.rejects(() => getPagePreview('page', signal, '/draft/view'));
    }
  } finally { globalThis.fetch = original; }
});

test('a preview of another collection sends the collection and accepts only a signed page of this site', async () => {
  const original = globalThis.fetch;
  let url = '/producers/ama?_preview=signed';
  let sent: unknown;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith('/configuration')) return Response.json({ success: true, data: { collection: 'pages', previewPath: '/preview', collections: [{ name: 'pages', field: 'document' }, { name: 'producer', field: 'document' }] } });
    sent = JSON.parse(String(init?.body));
    return Response.json({ success: true, data: { url } });
  };
  try {
    const signal = new AbortController().signal;
    assert.deepEqual((await getPreviewConfiguration(signal)).collections, [{ name: 'pages', field: 'document' }, { name: 'producer', field: 'document' }]);
    assert.equal(await getPagePreview({ id: 'entry', collection: 'producer', previewPath: '/preview' }, signal), url);
    assert.deepEqual(sent, { collection: 'producer', id: 'entry' });
    for (const invalid of ['https://evil.test/producers/ama?_preview=x', '//evil.test/producers/ama?_preview=x', '/\\evil.test/ama?_preview=x', '/producers/../_emdash/admin?_preview=x', '/_emdash/admin?_preview=x', '/_emdash?_preview=x', '/producers/ama', '/producers/ama?_preview=', 'producers/ama?_preview=x', '/producers/ama?_preview=x#fragment']) {
      url = invalid;
      await assert.rejects(() => getPagePreview({ id: 'entry', collection: 'producer' }, signal), invalid);
    }
    // The default collection sends no collection and stays on the builder preview path.
    url = '/producers/ama?_preview=signed';
    await assert.rejects(() => getPagePreview({ id: 'entry', previewPath: '/preview' }, signal));
    url = '/preview/entry?_preview=signed';
    assert.equal(await getPagePreview({ id: 'entry', previewPath: '/preview' }, signal), url);
    assert.deepEqual(sent, { id: 'entry' });
  } finally { globalThis.fetch = original; }
});
