import { createElement, type ReactNode } from 'react';

const BDI_TAG = /<bdi\b[^>]*>([\s\S]*?)<\/bdi>/gi;

/** Removes bidi markup for plain metadata and structured-data strings. */
export function stripBdiTags(text: string): string {
  return text.replace(BDI_TAG, '$1').replace(/<\/?bdi\b[^>]*>/gi, '');
}

/** Renders localized bidi markup as real React elements without HTML injection. */
export function renderBdiText(text: string): ReactNode {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let index = 0;
  for (const match of text.matchAll(BDI_TAG)) {
    const start = match.index ?? 0;
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(createElement('bdi', { key: `bdi-${index++}`, dir: 'ltr' }, match[1]));
    cursor = start + match[0].length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes.length === 0 ? text : nodes;
}

export function stripBdiMarkup<T>(value: T): T {
  if (typeof value === 'string') return stripBdiTags(value) as T;
  if (Array.isArray(value)) return value.map((item) => stripBdiMarkup(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, stripBdiMarkup(item)])) as T;
  }
  return value;
}
