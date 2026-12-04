export type EditorEntry = { collection: string; id: string };

/** Resolve only saved entries of the given collections; new-entry and unrelated editors have no preview. */
export const getEditorEntry = (pathname: string, collections: readonly string[]): EditorEntry | null => {
  const match = /^(?:\/_emdash\/admin)?\/content\/([^/]+)\/([^/]+)\/?$/.exec(pathname);

  if (!match || !collections.includes(match[1]!) || match[2] === 'new') return null;

  return { collection: match[1]!, id: match[2]! };
};

export const getEditorPageId = (pathname: string, collection = 'pages'): string | null => getEditorEntry(pathname, [collection])?.id ?? null;
