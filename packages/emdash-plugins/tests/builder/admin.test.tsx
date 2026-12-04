import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { getEditorEntry, getEditorPageId } from '../../src/builder/admin/get-editor-page-id.ts';
import { PagePreviewFrame, previewLayout } from '../../src/builder/admin/page-preview-frame.tsx';
import { ManagedPageField } from '../../src/builder/admin/managed-page-field.tsx';

test('page preview targets only the saved Pages entry in the native editor', () => {
  assert.equal(getEditorPageId('/_emdash/admin/content/pages/page-id'), 'page-id');
  assert.equal(getEditorPageId('/_emdash/admin/content/pages/another-id/'), 'another-id');
  assert.equal(getEditorPageId('/content/pages/page-id'), 'page-id');
  for (const path of ['/_emdash/admin/content/pages', '/_emdash/admin/content/pages/new', '/_emdash/admin/content/posts/post-id', '/outside/pages/page-id']) {
    assert.equal(getEditorPageId(path), null);
  }
});

test('internal metadata has no manual input and preview does not enable scripts', () => {
  assert.equal(renderToStaticMarkup(<ManagedPageField />), '');
  const markup = renderToStaticMarkup(<PagePreviewFrame url="/preview/page?_preview=token" />);
  assert.match(markup, /sandbox="allow-same-origin"/);
  assert.doesNotMatch(markup, /allow-scripts|allow-forms|textarea|contenteditable/);
  assert.match(markup, /title="ページの下書きプレビュー"/);
  assert.match(markup, /<button type="button" aria-pressed="true"[^>]*>PC<\/button>/);
  assert.match(markup, /<a href="\/preview\/page\?_preview=token" target="_blank" rel="noopener noreferrer"[^>]*>新しいタブで開く<\/a>/);
});

test('the desktop layout fills the column and the phone layout only ever shrinks', () => {
  // The editor column on a 1440px screen draws 1280px pages at a little over half size.
  assert.deepEqual(previewLayout('desktop', 708, 1280, 2000), { width: 1280, scale: 708 / 1280, height: 1107 });
  // A column wider than the desktop width lays the page out at the column, unscaled.
  assert.deepEqual(previewLayout('desktop', 1600, 1280, 2000), { width: 1600, scale: 1, height: 2000 });
  // A phone in a wide column keeps its width, never upscaled; the frame centres it.
  assert.deepEqual(previewLayout('mobile', 708, 390, 3000), { width: 390, scale: 1, height: 3000 });
  // A column narrower than the phone shrinks it to fit.
  assert.deepEqual(previewLayout('mobile', 312, 390, 3000), { width: 390, scale: 0.8, height: 2400 });
});

test('page preview targets saved entries of every configured collection, and no others', () => {
  const collections = ['pages', 'shops'];
  assert.deepEqual(getEditorEntry('/_emdash/admin/content/shops/entry-id', collections), { collection: 'shops', id: 'entry-id' });
  assert.deepEqual(getEditorEntry('/_emdash/admin/content/pages/page-id/', collections), { collection: 'pages', id: 'page-id' });
  for (const path of ['/_emdash/admin/content/shops', '/_emdash/admin/content/shops/new', '/_emdash/admin/content/posts/post-id', '/outside/shops/entry-id']) {
    assert.equal(getEditorEntry(path, collections), null);
  }
});
