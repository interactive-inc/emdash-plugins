import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { previewWidthsSchema, type PreviewWidths } from '../options.ts';

export type PreviewMode = keyof PreviewWidths;
type Props = { url: string; widths?: PreviewWidths };

const defaultWidths = previewWidthsSchema.parse(undefined);
const modes: [PreviewMode, string][] = [['desktop', 'PC'], ['mobile', 'スマホ']];
// Box height while the page is not measured, in admin pixels.
const initialHeight = 480;
// Upper bound guards against content that grows with the frame (for example 100vh sections).
const maxHeight = 20000;

/**
 * Fits a page laid out `width` CSS pixels wide into a column. The desktop layout always fills the column,
 * shrunk when the column is narrower; the mobile layout keeps its width and only ever shrinks.
 */
export function previewLayout(mode: PreviewMode, column: number, width: number, documentHeight: number) {
  const frameWidth = mode === 'desktop' ? Math.max(width, column) : width;
  const scale = Math.min(1, column / frameWidth);
  return { width: frameWidth, scale, height: Math.ceil(documentHeight * scale) };
}

/**
 * Allow same-origin styles while leaving scripts and forms disabled.
 * The page is laid out at the chosen width, shrunk to the column, and the box follows the measured document.
 */
export function PagePreviewFrame({ url, widths = defaultWidths }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [mode, setMode] = useState<PreviewMode>('desktop');
  const [column, setColumn] = useState<number | null>(null);
  const [loads, setLoads] = useState(0);
  const [measured, setMeasured] = useState<{ key: string; height: number } | null>(null);

  const layout = previewLayout(mode, column ?? widths[mode], widths[mode], measured?.height ?? 0);
  // The document is measured again after each load and at each new width, from the fallback height:
  // its scrollHeight never drops below the frame's own height, so a measurement at a taller frame cannot shrink.
  const key = `${loads} ${layout.width}`;
  const documentHeight = measured?.key === key ? measured.height : null;

  useLayoutEffect(() => {
    const element = box.current!;
    const read = () => setColumn(element.clientWidth || null);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = frame.current!;
    const loaded = () => setLoads(count => count + 1);
    element.addEventListener('load', loaded);
    return () => element.removeEventListener('load', loaded);
  }, []);

  useLayoutEffect(() => {
    let observer: ResizeObserver | null = null;
    let current = 0;
    let lastGrowth = 0;
    let repeatedGrowth = 0;
    try {
      const document = frame.current?.contentDocument;
      if (document?.readyState !== 'complete' || !document.body) return;
      const measure = () => {
        const next = Math.min(maxHeight, Math.ceil(document.documentElement.scrollHeight));
        // Nothing laid out yet; keep the fallback height.
        if (next === 0) return;
        const growth = next - current;
        // Content tied to the viewport (vh units) grows by the same amount after every resize; stop following it.
        repeatedGrowth = growth > 0 && growth === lastGrowth ? repeatedGrowth + 1 : 0;
        lastGrowth = growth;
        if (repeatedGrowth >= 3) { observer?.disconnect(); return; }
        if (next === current) return;
        current = next;
        setMeasured({ key, height: next });
      };
      measure();
      observer = new ResizeObserver(measure);
      observer.observe(document.body);
    } catch {
      // A cross-origin preview cannot be measured; keep the fixed fallback height.
    }
    return () => observer?.disconnect();
  }, [key]);

  return <div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
      <div role="group" aria-label="プレビューの幅" style={{ display: 'flex', gap: 4 }}>
        {modes.map(([value, label]) => <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          onClick={() => setMode(value)}
          style={{ padding: '4px 12px', border: '1px solid', borderColor: mode === value ? 'currentColor' : 'var(--color-kumo-line, #d1d5db)', borderRadius: 6, cursor: 'pointer', font: 'inherit', fontWeight: mode === value ? 600 : 400, background: 'transparent', color: 'inherit', opacity: mode === value ? 1 : 0.7 }}
        >{label}</button>)}
      </div>
      <a href={url} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 'auto', fontSize: '0.875em', textDecoration: 'underline' }}>新しいタブで開く</a>
    </div>
    <div ref={box} style={{ boxSizing: 'content-box', overflow: 'hidden', height: documentHeight === null ? initialHeight : layout.height, border: '1px solid var(--color-kumo-line, #d1d5db)', borderRadius: 8, background: '#f3f4f6' }}>
      <iframe
        ref={frame}
        title="ページの下書きプレビュー"
        src={url}
        sandbox="allow-same-origin"
        referrerPolicy="no-referrer"
        scrolling={documentHeight === null ? 'auto' : 'no'}
        style={{ display: 'block', width: layout.width, height: documentHeight ?? Math.ceil(initialHeight / layout.scale), margin: '0 auto', border: 0, background: '#fff', transform: `scale(${layout.scale})`, transformOrigin: 'top left' }}
      />
    </div>
  </div>;
}
