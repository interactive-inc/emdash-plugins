import { useEffect, useState } from 'react';
import { getEditorEntry } from './get-editor-page-id.ts';
import { getPagePreview, getPreviewConfiguration } from './get-page-preview.ts';
import { PagePreviewFrame } from './page-preview-frame.tsx';

type Props = { value: unknown };
type Configuration = Awaited<ReturnType<typeof getPreviewConfiguration>>;

const collectionNames = (configuration: Configuration) => configuration.collections?.map(item => item.name) ?? [configuration.collection];
type Load<T> = { status: 'pending' } | { status: 'success'; data: T } | { status: 'error'; message: string };

const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'プレビューを読み込めませんでした。';

/**
 * Replace the internal document field with a saved-draft preview.
 * Uses only React and the browser so the plugin does not share EmDash's internal TanStack instances.
 */
export function PagePreviewField(props: Props) {
  const [configuration, setConfiguration] = useState<Load<Configuration>>({ status: 'pending' });
  const [preview, setPreview] = useState<Load<string>>({ status: 'pending' });
  const pathname = typeof window === 'undefined' ? '' : window.location.pathname;
  const settings = configuration.status === 'success' ? configuration.data : null;
  const entry = settings ? getEditorEntry(pathname, collectionNames(settings)) : null;
  const pageId = entry?.id ?? null;
  // The default collection keeps the request and the strict path check it always had.
  const collection = entry && entry.collection !== settings?.collection ? entry.collection : undefined;
  const previewPath = settings?.previewPath;
  const valueKey = JSON.stringify(props.value ?? null);
  // A document-only preview of an entry without a document would only be a 404 page.
  const nothingToShow = props.value == null && settings?.collections?.some(item => item.name === collection && item.documentPreviewPath);

  useEffect(() => {
    const controller = new AbortController();
    getPreviewConfiguration(controller.signal).then(
      data => setConfiguration({ status: 'success', data }),
      error => { if (!controller.signal.aborted) setConfiguration({ status: 'error', message: errorMessage(error) }); },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (pageId === null || nothingToShow) return;
    const controller = new AbortController();
    setPreview({ status: 'pending' });
    getPagePreview({ id: pageId, collection, previewPath }, controller.signal).then(
      data => setPreview({ status: 'success', data }),
      error => { if (!controller.signal.aborted) setPreview({ status: 'error', message: errorMessage(error) }); },
    );
    return () => controller.abort();
  }, [pageId, collection, previewPath, valueKey, nothingToShow]);

  if (configuration.status === 'error') return <p role="alert">{configuration.message}</p>;
  if (configuration.status === 'pending') return <p role="status">プレビューを読み込んでいます…</p>;
  if (pageId === null) return <p>ページの作成・変更はチャットで行ってください。保存したページを開くと、ここで確認して公開できます。</p>;
  if (nothingToShow) return <p>このエントリにはまだページがありません。チャットで作成して保存すると、ここで確認できます。</p>;

  return <section aria-label="ページプレビュー">
    {preview.status === 'pending' && <p role="status">プレビューを読み込んでいます…</p>}
    {preview.status === 'error' && <p role="alert">{preview.message}</p>}
    {preview.status === 'success' && <PagePreviewFrame url={preview.data} widths={configuration.data.previewWidths} />}
  </section>;
}
