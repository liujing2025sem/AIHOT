import { load, type CheerioAPI } from 'cheerio';
import sanitizeHtml from 'sanitize-html';
import { Marked } from 'marked';

const reviewedMarkdown = new Marked({ tokenizer: { code() { return undefined; } } });

// Marked recognizes block HTML at the left margin. Leave fenced examples verbatim.
const unindentHtml = (source: string) => source.replace(
  /(^|\n)[ \t]*(?=([`~]))(`{3,}|~{3,})[^\n]*[\s\S]*?(?:\n[ \t]*\3\2*[ \t]*\r?(?=\n|(?![\s\S]))|(?![\s\S]))|^[ \t]+(?=<\/?[a-zA-Z!])/gm,
  (match, fenceLead) => fenceLead !== undefined ? match : '',
);

/** Preserve approved article markup and omit scripts, event handlers and site-wide styles. */
export function sanitizeReviewedHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [...new Set([...sanitizeHtml.defaults.allowedTags, 'section', 'aside', 'article', 'figure', 'figcaption', 'img'])],
    allowedAttributes: { ...sanitizeHtml.defaults.allowedAttributes, '*': ['id'],
      a: ['href', 'title', 'name', 'rel', 'target'],
      section: ['class', 'id'], div: ['class', 'id'], article: ['class', 'id'], aside: ['class', 'id'], p: ['class', 'id'],
      figure: ['class'], img: ['src', 'alt', 'width', 'height', 'loading'],
      th: ['scope', 'colspan', 'rowspan'], td: ['colspan', 'rowspan'], ol: ['start', 'type'], li: ['value'] },
    allowedClasses: { section: ['cs-brief', 'cs-brief-*'], div: ['cs-brief', 'cs-brief-*'],
      article: ['cs-brief-*'], aside: ['cs-brief-*'], p: ['cs-brief-*'], figure: ['cs-figure'] },
    allowedSchemes: ['https', 'http'],
  });
}

export function renderReviewedBody(source: string) {
  return sanitizeReviewedHtml(reviewedMarkdown.parse(unindentHtml(source), { async: false }));
}

// Inspect what readers see, including link destinations and accessible labels. A legacy
// image filename is a storage key. It is never a caption or the displayed source.
export function publicHtmlText($: CheerioAPI) {
  const root = $.root().clone();
  root.find('p,br,li,div,section,footer,h1,h2,h3,h4,h5,h6,tr,td,th,figcaption').before('\n').after('\n');
  const labels = root.find('[alt],[title],[aria-label],a[href]').toArray().flatMap(el =>
    ['alt','title','aria-label','href'].map(attr => $(el).attr(attr)).filter(Boolean));
  return [root.text(), ...labels].join('\n');
}

// Resolve reference-style Markdown, HTML entities and separate source lists before
// applying the same URL policy as for a citation written on a single line.
export function renderedCitations($: CheerioAPI) {
  const links = new Set<string>();
  const name = String.raw`(?:(?:(?:original|additional|primary)\s+)?(?:sources?|references?|citations?)\b|原文|来源|信源|出处|参考(?:资料|文献)?)`;
  const linkLabel = new RegExp('^' + name, 'i');
  const caption = new RegExp('(?:^|\\s)' + name + '\\s*[:：]', 'i');
  const heading = new RegExp('(?:^|\\s)' + name + '\\s*[:：]?$', 'i');
  const sections = 'h1,h2,h3,h4,h5,h6';
  $('a').each((_, el) => {
    const a = $(el);
    const block = a.closest('p,li,td,figcaption,div');
    const list = a.closest('ul,ol,table');
    const section = list.length ? list : block;
    const previous = section.prev();
    const title = section.prevAll(sections).first();
    const prefix = block.text().trim();
    if (linkLabel.test(a.text().trim()) || caption.test(prefix)
        || heading.test(previous.text().trim()) || heading.test(title.text().trim())) {
      links.add(a.attr('href') ?? '');
    }
  });
  return [...links];
}

export function renderedCopyText(markdown: string) {
  if (!/[<*&_~\x60\[\\]/.test(markdown)) return;
  return publicHtmlText(load(renderReviewedBody(markdown), {}, false));
}
