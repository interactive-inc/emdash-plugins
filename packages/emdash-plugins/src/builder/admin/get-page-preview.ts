import { z } from 'zod';
import { pluginId } from '../constants.ts';
import { previewWidthsSchema } from '../options.ts';
import { isSitePath } from '../site-path.ts';

const previewResponse = z.object({ success: z.literal(true), data: z.object({ url: z.string() }) });
const collectionName = z.string().regex(/^[a-z][a-z0-9_]*$/);
const configurationResponse = z.object({ success: z.literal(true), data: z.object({
  collection: collectionName,
  previewPath: z.string().regex(/^(?:\/[a-zA-Z0-9_-]+)+$/),
  collections: z.array(z.object({ name: collectionName, field: z.string(), documentPreviewPath: z.string().optional() })).optional(),
  // The defaults apply when the response has no widths.
  previewWidths: previewWidthsSchema,
}) });
export type PreviewConfiguration = z.infer<typeof configurationResponse>['data'];
export type PreviewTarget = { id: string; collection?: string; previewPath?: string };

/**
 * Only the authenticated EmDash route can issue the entry-scoped preview token.
 * Without a collection the URL must sit under the builder preview path; with one it is the entry's own site page.
 */
export const getPagePreview = async (target: string | PreviewTarget, signal: AbortSignal, previewPath = '/preview'): Promise<string> => {
  const { id, collection, previewPath: path = previewPath } = typeof target === 'string' ? { id: target } : target;
  const response = await fetch(`/_emdash/api/plugins/${pluginId}/preview`, {
    method: 'POST', credentials: 'same-origin', signal,
    headers: { 'Content-Type': 'application/json', 'X-EmDash-Request': '1' },
    body: JSON.stringify(collection === undefined ? { id } : { collection, id }),
  });
  const parsed = previewResponse.safeParse(await response.json());

  if (!response.ok || !parsed.success) throw new Error('プレビューを読み込めませんでした。もう一度お試しください。');

  const value = parsed.data.data.url;
  const url = new URL(value, 'https://builder.invalid');
  // The frame may show only a signed page of this site, written exactly as the browser will request it.
  const local = url.origin === 'https://builder.invalid' && value === `${url.pathname}${url.search}` && !value.startsWith('//') && !!url.searchParams.get('_preview');
  const expected = collection === undefined ? value.startsWith(`${path}/`) : isSitePath(url.pathname);
  if (!local || !expected) throw new Error('プレビューURLが不正です。');
  return value;
};

export async function getPreviewConfiguration(signal: AbortSignal): Promise<PreviewConfiguration> {
  const response = await fetch(`/_emdash/api/plugins/${pluginId}/configuration`, { credentials: 'same-origin', signal, headers: { 'X-EmDash-Request': '1' } });
  const result = configurationResponse.safeParse(await response.json());
  if (!response.ok || !result.success) throw new Error('プレビュー設定を読み込めませんでした。');
  return result.data.data;
}
