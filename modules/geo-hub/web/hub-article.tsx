import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLoaderData, type LoaderFunctionArgs, type MetaDescriptor } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Calculator,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Quote,
  ShieldCheck,
} from 'lucide-react';
import { cachedPage, loadOr404, pageHeaders } from '@aihot/web/lib/api.server';
import { copyText } from '@aihot/web/lib/clipboard';
import { pageMeta, siteUrl } from '@aihot/web/lib/seo';
import type { Screen } from '@aihot/web/components/shell/screens';
import { CSM_LOCALES, type HubLocaleConfig, type HubTranslationRecord } from '@aihot/contracts/geo-hub-i18n';
import {
  pillarMeta,
  sanitizeInlineSvg,
  type HubArticleSummary,
  type MatchScenario,
} from './hub-matcher.tsx';
import './geo-hub.css';
import { renderBdiText, stripBdiMarkup, stripBdiTags } from './bdi-text.ts';

export const handle: Screen = { tab: 'hub', name: 'Engineering Guide' };
export { pageHeaders as headers };

export interface HubEvidenceItem {
  claim: string;
  quote: string;
}

export interface HubMediaLink {
  title: string;
  url: string;
  media_type: string;
  organization: string;
  why_relevant: string;
}

export interface HubFigure {
  template: string;
  alt_en: string;
  caption_en: string;
  svg: string;
}

export interface HubFaqItem {
  q: string;
  a: string;
}

export interface HubArticleDetail extends HubArticleSummary {
  bodyEn: string;
  bodyHtml: string;
  reviewZh: string;
  questionsZh: string[];
  evidence: HubEvidenceItem[];
  mediaLinks: HubMediaLink[];
  figures: HubFigure[];
  faqs: HubFaqItem[];
  chipshowFitNote: string;
  jsonLd: {
    article: Record<string, unknown>;
    faq: Record<string, unknown>;
    breadcrumb: Record<string, unknown>;
  };
  relatedArticles: HubArticleSummary[];
  relatedKbIds: string[];
  locale?: string;
  localeConfig?: HubLocaleConfig;
  localizedCopy?: HubTranslationRecord;
  bodySummary?: string;
  specNotes?: string[];
  ctaLabel?: string;
  alternates?: Array<{ hreflang: string; href: string }>;
  inLanguage?: string;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const slug = params.slug ?? '';
  const locale = params.locale && params.locale !== 'en' ? params.locale : undefined;
  const upstream = new Headers();
  const article = await loadOr404<HubArticleDetail>(
    locale ? `/api/v1/hub/l10n/${encodeURIComponent(locale)}/articles/${encodeURIComponent(slug)}` : `/api/v1/hub/articles/${encodeURIComponent(slug)}`,
    { responseHeaders: upstream, signal: request.signal },
  );
  return cachedPage(120, { article, locale: locale ?? 'en' }, upstream);
}

const OG_LOCALES: Record<string, string> = {
  en: 'en_US', ar: 'ar_AE', de: 'de_DE', es: 'es_ES', fr: 'fr_FR', ja: 'ja_JP', ko: 'ko_KR', 'pt-br': 'pt_BR', vi: 'vi_VN', 'zh-cn': 'zh_CN', 'zh-tw': 'zh_TW',
};

function withHubLocale(descriptors: MetaDescriptor[], locale: string, canonicalPath: string): MetaDescriptor[] {
  let canonicalFound = false;
  let localeFound = false;
  const next = descriptors.flatMap((descriptor) => {
    if ('tagName' in descriptor && descriptor.tagName === 'link' && descriptor.rel === 'canonical') {
      if (canonicalFound) return [];
      canonicalFound = true;
      return [{ ...descriptor, href: `${siteUrl()}${canonicalPath}` }];
    }
    if ('property' in descriptor && descriptor.property === 'og:locale') {
      if (localeFound) return [];
      localeFound = true;
      return [{ property: 'og:locale', content: OG_LOCALES[locale] ?? 'en_US' }];
    }
    return [descriptor];
  });
  if (!canonicalFound) next.push({ tagName: 'link', rel: 'canonical', href: `${siteUrl()}${canonicalPath}` });
  if (!localeFound) next.push({ property: 'og:locale', content: OG_LOCALES[locale] ?? 'en_US' });
  return next;
}

export function meta(args: {
  data?: { article?: HubArticleDetail };
  loaderData?: { article?: HubArticleDetail; locale?: string };
}) {
  const article = args.loaderData?.article ?? args.data?.article;
  const locale = args.loaderData?.locale ?? article?.locale ?? 'en';
  const localizedPath = locale === 'en' ? `/hub/${article?.slug ?? ''}` : `/hub/${locale}/${article?.slug ?? ''}`;
  if (!article) {
    return withHubLocale(
      pageMeta({
        title: 'Engineering Guide Not Found',
        path: '/hub',
        noindex: true,
      }),
      'en',
      '/hub',
    );
  }
  const baseTags = withHubLocale(
    pageMeta({
      title: stripBdiTags(article.titleEn),
      description: stripBdiTags(article.metaDescriptionEn || article.tldrEn),
      path: localizedPath,
      type: 'article',
    }),
    locale,
    localizedPath,
  );
  const extra: MetaDescriptor[] = [
    {
      tagName: 'link',
      rel: 'alternate',
      type: 'text/markdown',
      href: locale === 'en' ? `/api/v1/agent/hub/${encodeURIComponent(article.slug)}` : `/api/v1/hub/l10n/${encodeURIComponent(locale)}/articles/${encodeURIComponent(article.slug)}`,
    },
  ];
  if (article.publishedAt) {
    extra.push(
      { property: 'article:published_time', content: article.publishedAt },
      { property: 'article:modified_time', content: article.publishedAt },
    );
  }
  return [
    ...baseTags,
    ...extra,
    { tagName: 'link', rel: 'alternate', href: `${siteUrl()}/hub/${article.slug}`, hrefLang: 'x-default' },
    { tagName: 'link', rel: 'alternate', href: `${siteUrl()}/hub/${article.slug}`, hrefLang: 'en' },
    ...CSM_LOCALES.filter((item) => item.locale !== 'en').map((item) => ({ tagName: 'link' as const, rel: 'alternate' as const, href: `${siteUrl()}/hub/${item.locale}/${article.slug}`, hrefLang: item.hreflang })),
  ];
}

interface TocEntry {
  id: string;
  text: string;
  level: 2 | 3;
}

function slugifyHeading(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/<[^>]+>/g, '')
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section';
  let id = base;
  let i = 2;
  while (used.has(id)) {
    id = `${base}-${i++}`;
  }
  used.add(id);
  return id;
}

function prepareBodyHtmlAndToc(rawHtml: string): { html: string; toc: TocEntry[] } {
  const used = new Set<string>(['tldr', 'figures', 'evidence', 'media-references', 'faq', 'related']);
  const toc: TocEntry[] = [];
  const html = rawHtml.replace(/<h([23])([^>]*)>([\s\S]*?)<\/h\1>/gi, (_full, lvl, attrs, inner) => {
    const level = (lvl === '3' ? 3 : 2) as 2 | 3;
    const text = String(inner)
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .trim();
    const existingIdMatch = String(attrs).match(/\bid\s*=\s*["']([^"']+)["']/i);
    const id = existingIdMatch?.[1] || slugifyHeading(text, used);
    used.add(id);
    if (text) toc.push({ id, text, level });
    if (existingIdMatch) return `<h${level}${attrs}>${inner}</h${level}>`;
    return `<h${level}${attrs} id="${id}">${inner}</h${level}>`;
  });
  return { html, toc };
}

/** Splits rendered HTML near the structural midpoint so the primary SVG figure anchors the middle U-curve zone. */
function splitBodyHtmlAtMidpoint(html: string): [string, string] {
  const h2Indices: number[] = [];
  const h2Regex = /<h2\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = h2Regex.exec(html)) !== null) {
    h2Indices.push(m.index);
  }
  if (h2Indices.length >= 2) {
    const splitIdx = h2Indices[Math.max(1, Math.floor(h2Indices.length / 2))]!;
    return [html.slice(0, splitIdx), html.slice(splitIdx)];
  }
  const pCloseRegex = /<\/p>/gi;
  const pEnds: number[] = [];
  while ((m = pCloseRegex.exec(html)) !== null) {
    pEnds.push(m.index + m[0].length);
  }
  if (pEnds.length >= 2) {
    const splitIdx = pEnds[Math.floor(pEnds.length / 2)]!;
    return [html.slice(0, splitIdx), html.slice(splitIdx)];
  }
  return [html, ''];
}

function inferScenarioFromArticle(article: HubArticleDetail): MatchScenario {
  const haystack = `${article.slug} ${article.titleEn} ${article.buyerPersona}`.toLowerCase();
  if (haystack.includes('virtual-production') || haystack.includes('virtual production') || haystack.includes('icvfx') || haystack.includes('xr')) {
    return 'virtual_production';
  }
  if (haystack.includes('stadium') || haystack.includes('perimeter') || haystack.includes('scoreboard')) {
    return 'stadium_perimeter';
  }
  if (haystack.includes('transparent') || haystack.includes('glass facade') || haystack.includes('mesh')) {
    return 'transparent_facade';
  }
  if (haystack.includes('rental') || haystack.includes('touring') || haystack.includes('staging')) {
    return 'touring_rental';
  }
  if (haystack.includes('boardroom') || haystack.includes('meeting')) {
    return 'meeting_room';
  }
  if (haystack.includes('control room') || haystack.includes('noc') || haystack.includes('command')) {
    return 'control_room';
  }
  if (haystack.includes('retail') || haystack.includes('storefront') || haystack.includes('window') || haystack.includes('3d')) {
    return 'retail_flagship';
  }
  if (haystack.includes('outdoor') || haystack.includes('billboard') || haystack.includes('dooh') || haystack.includes('oaaa')) {
    return 'outdoor_dooh';
  }
  switch (article.pillarId) {
    case 'P05':
      return 'outdoor_dooh';
    case 'P06':
      return 'virtual_production';
    case 'P07':
      return 'retail_flagship';
    case 'P08':
      return 'control_room';
    default:
      return 'outdoor_dooh';
  }
}

function safeJsonLd(value: unknown): string {
  return JSON.stringify(stripBdiMarkup(value)).replace(/</g, '\\u003c');
}

function buildUnifiedJsonLd(article: HubArticleDetail) {
  const base = siteUrl();
  const locale = article.locale && article.locale !== 'en' ? article.locale : undefined;
  const pageUrl = `${base}${locale ? `/hub/${locale}/${article.slug}` : `/hub/${article.slug}`}`;
  const pillar = pillarMeta(article.pillarId);

  const rawArticle = (article.jsonLd?.article ?? {}) as Record<string, unknown>;
  const { '@context': _ac, ...articleRest } = rawArticle;
  const techArticle: Record<string, unknown> = {
    '@type': 'TechArticle',
    '@id': `${pageUrl}#tech-article`,
    proficiencyLevel: 'Expert',
    headline: stripBdiTags(article.titleEn),
    inLanguage: article.inLanguage ?? 'en',
    description: stripBdiTags(article.metaDescriptionEn || article.tldrEn),
    mainEntityOfPage: pageUrl,
    url: pageUrl,
    ...(article.publishedAt ? { datePublished: article.publishedAt, dateModified: article.publishedAt } : {}),
    ...(article.mediaLinks.length ? { citation: article.mediaLinks.map((m) => m.url) } : {}),
    ...(pillar ? { about: { '@type': 'Thing', name: pillar.label } } : {}),
    ...articleRest,
  };

  const graph: Array<Record<string, unknown>> = [techArticle];

  if (article.faqs.length > 0) {
    const rawFaq = (article.jsonLd?.faq ?? {}) as Record<string, unknown>;
    const { '@context': _fc, ...faqRest } = rawFaq;
    graph.push({
      '@type': 'FAQPage',
      '@id': `${pageUrl}#faq`,
      mainEntity: article.faqs.map((f) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: { '@type': 'Answer', text: f.a },
      })),
      ...faqRest,
    });
  }

  const rawBreadcrumb = (article.jsonLd?.breadcrumb ?? {}) as Record<string, unknown>;
  const { '@context': _bc, ...breadcrumbRest } = rawBreadcrumb;
  graph.push({
    '@type': 'BreadcrumbList',
    '@id': `${pageUrl}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'LED Engineering Hub', item: `${base}${locale ? `/hub/${locale}` : '/hub'}` },
      ...(pillar
        ? [
            {
              '@type': 'ListItem',
              position: 2,
              name: `${pillar.id} ${pillar.label}`,
              item: `${base}${locale ? `/hub/${locale}` : '/hub'}?pillar=${encodeURIComponent(pillar.id)}`,
            },
          ]
        : []),
      {
        '@type': 'ListItem',
        position: pillar ? 3 : 2,
        name: stripBdiTags(article.titleEn),
        item: pageUrl,
      },
    ],
    ...breadcrumbRest,
  });

  return stripBdiMarkup({ '@context': 'https://schema.org', '@graph': graph });
}

function tableToCsv(table: HTMLTableElement): string {
  const rows = Array.from(table.querySelectorAll('tr'));
  return rows
    .map((tr) =>
      Array.from(tr.querySelectorAll('th, td'))
        .map((cell) => {
          const text = (cell.textContent ?? '').replace(/\s+/g, ' ').trim();
          return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(','),
    )
    .join('\n');
}

function buildAiMarkdown(article: HubArticleDetail): string {
  const lines: string[] = [
    `# ${article.titleEn}`,
    '',
    `- Pillar: ${article.pillarId}`,
    `- Buyer Persona: ${article.buyerPersona}`,
    `- Canonical: ${article.locale && article.locale !== 'en' ? `/hub/${article.locale}/${article.slug}` : `/hub/${article.slug}`}`,
    `- Agent Endpoint: /api/v1/agent/hub/${article.slug}`,
    '',
    '## Answer-First Summary (TL;DR)',
    article.tldrEn,
    '',
  ];
  if (article.chipshowFitNote) {
    lines.push('## Chipshow Manufacturing Fit', article.chipshowFitNote, '');
  }
  lines.push(article.bodyEn || '', '');
  if (article.figures.length) {
    lines.push('## Parametric Engineering Figures', '');
    for (const [idx, fig] of article.figures.entries()) {
      lines.push(`- Figure ${idx + 1} (${fig.template}): ${fig.caption_en || fig.alt_en}`);
    }
    lines.push('');
  }
  if (article.evidence.length) {
    lines.push('## Primary Evidence & Verbatim Citations', '');
    for (const ev of article.evidence) {
      lines.push(`- **${ev.claim}**: "${ev.quote}"`);
    }
    lines.push('');
  }
  if (article.mediaLinks.length) {
    lines.push('## Source-linked Technical Media & Primary References', '');
    for (const m of article.mediaLinks) {
      lines.push(`- [${m.title}](${m.url}) (${m.organization} · ${m.media_type}) — ${m.why_relevant}`);
    }
    lines.push('');
  }
  if (article.faqs.length) {
    lines.push('## Buyer Engineering FAQs', '');
    for (const faq of article.faqs) {
      lines.push(`### ${faq.q}`, faq.a, '');
    }
  }
  return lines.join('\n').trim() + '\n';
}

export default function HubArticle() {
  const { article } = useLoaderData<typeof loader>();
  const proseRef = useRef<HTMLDivElement>(null);
  const [copiedMd, setCopiedMd] = useState(false);
  const [activeHeading, setActiveHeading] = useState<string>('tldr');

  const pillar = pillarMeta(article.pillarId);
  const locale = article.locale ?? 'en';
  const articlePath = locale === 'en' ? `/hub/${article.slug}` : `/hub/${locale}/${article.slug}`;
  const hubPath = locale === 'en' ? '/hub' : `/hub/${locale}`;
  const readMinutes = Math.max(2, Math.round((article.wordCount || 600) / 210));
  const inferredScenario = useMemo(() => inferScenarioFromArticle(article), [article]);
  const matcherDeepLink = `${hubPath}?scenario=${encodeURIComponent(inferredScenario)}&from=${encodeURIComponent(article.slug)}#spec-matcher`;
  const factoryInquiryUrl = `https://www.chipshow.com/contact-us/?source=chipshow-hub&article=${encodeURIComponent(article.slug)}&pillar=${encodeURIComponent(article.pillarId)}&scenario=${encodeURIComponent(inferredScenario)}&locale=${encodeURIComponent(locale)}`;

  const { html: anchoredBodyHtml, toc } = useMemo(
    () => prepareBodyHtmlAndToc(article.bodyHtml || ''),
    [article.bodyHtml],
  );

  const validFigures = useMemo(
    () =>
      article.figures
        .map((fig) => ({ ...fig, safeSvg: sanitizeInlineSvg(fig.svg) }))
        .filter((fig) => Boolean(fig.safeSvg)),
    [article.figures],
  );

  const [firstHalfHtml, secondHalfHtml] = useMemo(
    () => (validFigures.length > 0 ? splitBodyHtmlAtMidpoint(anchoredBodyHtml) : [anchoredBodyHtml, '']),
    [anchoredBodyHtml, validFigures.length],
  );

  const primaryFigure = validFigures[0] ?? null;
  const secondaryFigures = validFigures.slice(1);

  const unifiedJsonLd = useMemo(() => buildUnifiedJsonLd(article), [article]);

  // Enhance every rendered HTML specification table with a horizontal scroll frame + data-nosnippet "Copy CSV" toolbar.
  useEffect(() => {
    const root = proseRef.current;
    if (!root) return;
    const tables = Array.from(root.querySelectorAll('table'));
    const cleanups: Array<() => void> = [];

    tables.forEach((table, idx) => {
      const existingShell = table.closest('.gh-table-shell');
      if (existingShell && existingShell.querySelector('.gh-table-toolbar')) return;

      const shell = existingShell instanceof HTMLElement ? existingShell : document.createElement('div');
      if (!existingShell) {
        shell.className = 'gh-table-shell';
      }

      const toolbar = document.createElement('div');
      toolbar.className = 'gh-table-toolbar';
      toolbar.setAttribute('data-nosnippet', '');

      const label = document.createElement('span');
      label.textContent = `SPEC TABLE ${String(idx + 1).padStart(2, '0')}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gh-copy-csv-btn';
      btn.setAttribute('data-nosnippet', '');
      btn.textContent = 'Copy CSV';

      const onClick = async () => {
        try {
          await copyText(tableToCsv(table));
          btn.dataset.copied = 'true';
          btn.textContent = 'Copied CSV ✓';
          window.setTimeout(() => {
            btn.dataset.copied = 'false';
            btn.textContent = 'Copy CSV';
          }, 1600);
        } catch {
          btn.textContent = 'Copy Failed';
        }
      };
      btn.addEventListener('click', onClick);
      cleanups.push(() => btn.removeEventListener('click', onClick));

      toolbar.append(label, btn);

      if (existingShell) {
        shell.insertBefore(toolbar, shell.firstChild);
      } else {
        const scroll = document.createElement('div');
        scroll.className = 'gh-table-scroll';
        table.parentNode?.insertBefore(shell, table);
        scroll.appendChild(table);
        shell.append(toolbar, scroll);
      }
    });

    return () => cleanups.forEach((fn) => fn());
  }, [article.slug, anchoredBodyHtml]);

  // Scroll-spy for left TOC rail
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const sectionIds = [
      'tldr',
      ...(validFigures.length > 0 ? ['figures'] : []),
      ...toc.map((t) => t.id),
      ...(article.evidence.length > 0 ? ['evidence'] : []),
      ...(article.mediaLinks.length > 0 ? ['media-references'] : []),
      ...(article.faqs.length > 0 ? ['faq'] : []),
    ];
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (!elements.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible?.target.id) {
          setActiveHeading(visible.target.id);
        }
      },
      { rootMargin: '-12% 0px -70% 0px', threshold: 0 },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [article.slug, toc, validFigures.length, article.evidence.length, article.mediaLinks.length, article.faqs.length]);

  const aiMarkdown = useMemo(() => buildAiMarkdown(article), [article]);

  async function handleCopyMarkdown() {
    try {
      await copyText(aiMarkdown);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  function handleDownloadSpecSummary() {
    const blob = new Blob([aiMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${article.slug}-spec-summary.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const publishedLabel = article.publishedAt ? article.publishedAt.slice(0, 10) : '';
  const tableTotal = article.tableCount || 0;
  const sourceTotal = Math.max(article.mediaLinks.length, article.mediaLinkCount || 0);
  const faqTotal = article.faqs.length;
  const bodySummary = article.bodySummary?.trim() ?? '';
  const specNotes = article.specNotes ?? [];

  return (
    <div className="gh-root">
      {/* Unified JSON-LD Graph: TechArticle + FAQPage + BreadcrumbList */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(unifiedJsonLd) }}
      />

      <div className="gh-article-shell">
        {/* Top Breadcrumb & Client Export Chrome (excluded from generative snippets) */}
        <div className="gh-breadcrumb" data-nosnippet="">
          <nav className="gh-breadcrumb-nav" aria-label="Breadcrumb">
            <Link to={hubPath}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ArrowLeft size={13} aria-hidden="true" />
                Hub
              </span>
            </Link>
            <ChevronRight size={13} aria-hidden="true" />
            <Link to={`${hubPath}?pillar=${encodeURIComponent(article.pillarId)}`}>
              {article.pillarId}
              {pillar ? ` · ${pillar.label}` : ''}
            </Link>
            <ChevronRight size={13} aria-hidden="true" />
            <span className="gh-breadcrumb-current" title={stripBdiTags(article.titleEn)}>
              {renderBdiText(article.titleEn)}
            </span>
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="gh-verified-badge">
              <ShieldCheck size={12} aria-hidden="true" />
              Source-linked engineering record
            </span>
            <button
              type="button"
              className={`gh-btn gh-btn-sm ${copiedMd ? 'gh-btn-copied' : ''}`}
              onClick={() => void handleCopyMarkdown()}
            >
              {copiedMd ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copiedMd ? 'Copied MD ✓' : 'Copy Markdown for AI'}
            </button>
          </div>
        </div>

        {/* 3-Zone Split Verification Layout:
            DOM order puts <main> FIRST (Attention Sink + AI Crawler survival),
            while CSS Grid grid-template-areas ("toc main rail") preserves crisp 3-column desktop layout! */}
        <div className="gh-article-grid-3">
          {/* ZONE 1 IN DOM (CENTER VISUALLY): Main Reading Column */}
          <main className="gh-article-main">
            {/* Single comprehensive <article> wrapping ALL high-PAWC content for Readability/Firecrawl/Jina survival */}
            <article className="gh-article-body">
              {/* 1. H1 Title + Buyer Verification Trust Bar */}
              <header className="gh-article-header">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <span className="gh-pillar-tag">
                    {article.pillarId}
                    {pillar ? ` · ${pillar.label}` : ''}
                  </span>
                  {article.geoIntent && (
                    <span className="gh-intent-tag">{article.geoIntent.replace('_', ' ')}</span>
                  )}
                </div>
                <h1>{renderBdiText(article.titleEn)}</h1>

                <div className="gh-trust-bar" aria-label="Engineering verification summary">
                  <span className="gh-trust-pill gh-trust-pill-ok">
                    <ShieldCheck size={12} aria-hidden="true" />
                    Source-linked engineering record
                  </span>
                  <span className="gh-trust-pill gh-mono">{tableTotal} Tables</span>
                  <span className="gh-trust-pill gh-mono">{sourceTotal} Primary Sources</span>
                  <span className="gh-trust-pill gh-mono">{faqTotal} FAQs</span>
                </div>

                <div className="gh-article-meta">
                  <span>Buyer Role: {article.buyerPersona || 'AV & LED Engineering Buyer'}</span>
                  <span className="gh-mono">{article.wordCount.toLocaleString()} words</span>
                  <span className="gh-mono">{readMinutes} min read</span>
                  {publishedLabel && <span className="gh-mono">Updated {publishedLabel}</span>}
                </div>
              </header>

              {/* 2. Answer-First Engineering Summary Box (First 120 Tokens) */}
              <section id="tldr" className="gh-tldr-box" aria-label="Answer-first engineering summary">
                <div className="gh-tldr-label">Answer-First Engineering Summary</div>
                <p>{renderBdiText(article.tldrEn)}</p>
                {article.chipshowFitNote && (
                  <div className="gh-fit-note">
                      <strong>Chipshow Manufacturing Fit:</strong> {renderBdiText(article.chipshowFitNote)}
                  </div>
                )}
                {article.localeConfig && (
                  <div className="gh-country-strip gh-article-country-strip">
                    <strong>{renderBdiText(`${article.localeConfig.regionCode} target-country basis`)}</strong>
                    <span>{renderBdiText(article.localeConfig.voltageLabel)}</span>
                    <span>{renderBdiText(article.localeConfig.certStandards.join(' · '))}</span>
                    <span>{renderBdiText(article.localeConfig.climateProfile)}</span>
                    <small>{renderBdiText(article.localeConfig.logisticsBoundary)}</small>
                  </div>
                )}
              </section>

              {bodySummary && (
                <section className="gh-localized-synthesis" aria-labelledby="gh-localized-synthesis-title">
                  <h2 id="gh-localized-synthesis-title">{article.localeConfig ? `${article.localeConfig.regionCode} engineering synthesis` : 'Engineering synthesis'}</h2>
                  <p>{renderBdiText(bodySummary)}</p>
                  {specNotes.length > 0 && (
                    <div className="gh-table-scroll"><table><thead><tr><th scope="col">Specification note</th></tr></thead><tbody>{specNotes.map((note, index) => <tr key={index}><td>{renderBdiText(note)}</td></tr>)}</tbody></table></div>
                  )}
                </section>
              )}

              {/* 3. First Half of Prose + Mid-Article Primary SVG Figure (#figures) + Remaining Prose */}
              <div ref={proseRef} key={article.slug} className="gh-article-prose-card">
                <div
                  className="gh-prose"
                  dangerouslySetInnerHTML={{ __html: firstHalfHtml }}
                />

                {primaryFigure && (
                  <section
                    id="figures"
                    className="gh-mid-figure"
                    aria-label="Primary parametric engineering figure"
                  >
                    <figure className="gh-figure-card">
                      <div className="gh-svg-stage-bar">
                        <span>FIG 01 · {primaryFigure.template.toUpperCase()}</span>
                        <span>PARAMETRIC SCHEMATIC</span>
                      </div>
                      <div
                        className="gh-svg-canvas"
                        role="img"
                        aria-label={primaryFigure.alt_en}
                        dangerouslySetInnerHTML={{ __html: primaryFigure.safeSvg }}
                      />
                      <figcaption className="gh-figure-caption">
                        {primaryFigure.caption_en || primaryFigure.alt_en}
                      </figcaption>
                    </figure>
                  </section>
                )}

                {secondHalfHtml && (
                  <div
                    className="gh-prose"
                    dangerouslySetInnerHTML={{ __html: secondHalfHtml }}
                  />
                )}

                {secondaryFigures.length > 0 && (
                  <section className="gh-figures-section" aria-label="Additional engineering figures">
                    {secondaryFigures.map((fig, idx) => (
                      <figure key={`${fig.template}-${idx + 1}`} className="gh-figure-card">
                        <div className="gh-svg-stage-bar">
                          <span>FIG {String(idx + 2).padStart(2, '0')} · {fig.template.toUpperCase()}</span>
                          <span>PARAMETRIC SCHEMATIC</span>
                        </div>
                        <div
                          className="gh-svg-canvas"
                          role="img"
                          aria-label={fig.alt_en}
                          dangerouslySetInnerHTML={{ __html: fig.safeSvg }}
                        />
                        <figcaption className="gh-figure-caption">{fig.caption_en || fig.alt_en}</figcaption>
                      </figure>
                    ))}
                  </section>
                )}
              </div>

              {/* 4. Primary Evidence & Verbatim Citations (Inside <article> for +40.9% GEO PAWC survival) */}
              {article.evidence.length > 0 && (
                <section
                  id="evidence"
                  className="gh-article-card-section"
                  aria-labelledby="gh-evidence-heading"
                >
                  <div className="gh-section-head">
                    <h2 id="gh-evidence-heading">
                      <Quote size={16} aria-hidden="true" />
                      Primary Evidence &amp; Verbatim Citations
                    </h2>
                    <span className="gh-mono gh-section-count">{article.evidence.length} source-linked records</span>
                  </div>
                  <div className="gh-evidence-grid">
                    {article.evidence.map((ev, idx) => (
                      <div key={idx} className="gh-evidence-item">
                        <p className="gh-evidence-claim">{ev.claim}</p>
                        <blockquote className="gh-evidence-quote">{ev.quote}</blockquote>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 5. Source-linked Technical Media & Primary References (Inside <article>) */}
              {article.mediaLinks.length > 0 && (
                <section
                  id="media-references"
                  className="gh-article-card-section"
                  aria-labelledby="gh-media-heading"
                >
                  <div className="gh-section-head">
                    <h2 id="gh-media-heading">Source-linked technical media &amp; primary references</h2>
                    <span className="gh-mono gh-section-count">{article.mediaLinks.length} standards &amp; sources</span>
                  </div>
                  <div className="gh-media-grid">
                    {article.mediaLinks.map((m, idx) => (
                      <a
                        key={idx}
                        href={m.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gh-media-card"
                      >
                        <div className="gh-media-card-head">
                          <span className="gh-media-type-badge">{m.media_type}</span>
                          <span>{m.organization}</span>
                          <ExternalLink size={11} aria-hidden="true" style={{ marginLeft: 'auto' }} />
                        </div>
                        <strong>{m.title}</strong>
                        {m.why_relevant && <p>{m.why_relevant}</p>}
                      </a>
                    ))}
                  </div>
                </section>
              )}

              {/* 6. Buyer Engineering FAQs (Visible <details open> for immediate human & crawler readability) */}
              {article.faqs.length > 0 && (
                <section id="faq" className="gh-faq-section" aria-labelledby="gh-faq-heading">
                  <h2 id="gh-faq-heading">Buyer Engineering FAQs</h2>
                  <div className="gh-faq-list">
                    {article.faqs.map((faq, idx) => (
                      <details key={idx} className="gh-faq-item" open>
                        <summary>
                          <span className="gh-faq-idx">Q{String(idx + 1).padStart(2, '0')}</span>
                          <span>{renderBdiText(faq.q)}</span>
                        </summary>
                        <div className="gh-faq-answer">{renderBdiText(faq.a)}</div>
                      </details>
                    ))}
                  </div>
                </section>
              )}

              {/* 7. Contextual Conversion Bridge CTA */}
              <section className="gh-conversion-bridge" aria-label="Next engineering specification step">
                <div className="gh-conversion-bridge-copy">
                  <p className="gh-section-kicker">NEXT ENGINEERING STEP</p>
                  <h2>Verify Cabinet Grid, Power Load &amp; Compliance for Your Opening</h2>
                  <p>
                    Launch the interactive LED Spec Matcher pre-configured for this application, or submit your
                    requirements to Chipshow engineering for a stamped CAD layout and feeder schedule within 24
                    business hours.
                  </p>
                </div>
                <div className="gh-conversion-bridge-actions" data-nosnippet="">
                  <Link to={matcherDeepLink} className="gh-btn gh-btn-primary">
                    <Calculator size={14} aria-hidden="true" />
                    {renderBdiText(article.ctaLabel || 'Size This System in the Interactive Spec Matcher')}
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                  <a
                    href={factoryInquiryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gh-btn"
                  >
                    Request Factory CAD &amp; Submittal
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                </div>
              </section>
            </article>

            {/* Client Export Toolbar (excluded from search snippets) */}
            <section className="gh-action-bar" data-nosnippet="" aria-label="Client export and specification actions">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className={`gh-btn ${copiedMd ? 'gh-btn-copied' : ''}`}
                  onClick={() => void handleCopyMarkdown()}
                >
                  {copiedMd ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copiedMd ? 'Copied Markdown ✓' : 'Copy Markdown for AI'}
                </button>
                <button type="button" className="gh-btn" onClick={handleDownloadSpecSummary}>
                  <Download size={14} aria-hidden="true" />
                  Download Spec Summary (.md)
                </button>
              </div>
              <a
                href={locale === 'en' ? `/api/v1/agent/hub/${encodeURIComponent(article.slug)}` : `/api/v1/hub/l10n/${encodeURIComponent(locale)}/articles/${encodeURIComponent(article.slug)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="gh-agent-chip"
              >
                <FileCode2 size={12} aria-hidden="true" />
                Markdown Source
              </a>
              <a href="/llms.txt" className="gh-agent-chip">/llms.txt</a>
            </section>

            {/* Related Engineering Guides */}
            {article.relatedArticles.length > 0 && (
              <section id="related" className="gh-matcher-guides" aria-label="Related engineering guides">
                <h3>Related Engineering Guides</h3>
                <div className="gh-matcher-guides-grid">
                  {article.relatedArticles.map((rel) => (
                    <Link key={rel.slug} to={locale === 'en' ? `/hub/${rel.slug}` : `/hub/${locale}/${rel.slug}`} className="gh-mini-guide">
                      <div className="gh-mini-guide-top">
                        <span className="gh-pillar-tag">{rel.pillarId}</span>
                        <span className="gh-verified-pill">
                          {rel.tableCount}T · {rel.mediaLinkCount} Sources
                        </span>
                      </div>
                      <strong>{renderBdiText(rel.titleEn)}</strong>
                      <p>{renderBdiText(rel.tldrEn)}</p>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </main>

          {/* ZONE 2 IN DOM (LEFT VISUALLY): Sticky TOC Rail */}
          <aside className="gh-toc-rail" data-nosnippet="" aria-label="Table of contents">
            <details className="gh-rail-card gh-toc-details" open>
              <summary className="gh-rail-title gh-toc-summary">On This Engineering Guide</summary>
              <ul className="gh-toc-list">
                <li>
                  <a href="#tldr" aria-current={activeHeading === 'tldr' ? 'location' : undefined}>
                    Answer-First Summary
                  </a>
                </li>
                {validFigures.length > 0 && (
                  <li>
                    <a href="#figures" aria-current={activeHeading === 'figures' ? 'location' : undefined}>
                      Parametric Figures ({validFigures.length})
                    </a>
                  </li>
                )}
                {toc.map((entry) => (
                  <li key={entry.id} data-level={entry.level}>
                    <a
                      href={`#${entry.id}`}
                      aria-current={activeHeading === entry.id ? 'location' : undefined}
                    >
                      {entry.text}
                    </a>
                  </li>
                ))}
                {article.evidence.length > 0 && (
                  <li>
                    <a href="#evidence" aria-current={activeHeading === 'evidence' ? 'location' : undefined}>
                      Primary Evidence ({article.evidence.length})
                    </a>
                  </li>
                )}
                {article.mediaLinks.length > 0 && (
                  <li>
                    <a
                      href="#media-references"
                      aria-current={activeHeading === 'media-references' ? 'location' : undefined}
                    >
                      References ({article.mediaLinks.length})
                    </a>
                  </li>
                )}
                {article.faqs.length > 0 && (
                  <li>
                    <a href="#faq" aria-current={activeHeading === 'faq' ? 'location' : undefined}>
                      Buyer FAQs ({article.faqs.length})
                    </a>
                  </li>
                )}
                {article.relatedArticles.length > 0 && (
                  <li>
                    <a href="#related">Related Guides</a>
                  </li>
                )}
              </ul>
            </details>
          </aside>

          {/* ZONE 3 IN DOM (RIGHT VISUALLY): Quick Actions & Verification Snapshot Rail */}
          <aside className="gh-verify-rail" data-nosnippet="" aria-label="Engineering tools and verification summary">
            <div className="gh-rail-card">
              <h2 className="gh-rail-title">Engineering Actions</h2>
              <div className="gh-quick-stack">
                <Link to={matcherDeepLink} className="gh-btn gh-btn-sm gh-btn-primary">
                  <span>Open Spec Matcher</span>
                  <Calculator size={13} aria-hidden="true" />
                </Link>
                <a
                  href={factoryInquiryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gh-btn gh-btn-sm"
                >
                  <span>Request Factory CAD</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  className={`gh-btn gh-btn-sm ${copiedMd ? 'gh-btn-copied' : ''}`}
                  onClick={() => void handleCopyMarkdown()}
                >
                  <span>{copiedMd ? 'Copied for AI ✓' : 'Copy Markdown for AI'}</span>
                  {copiedMd ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                </button>
                <button type="button" className="gh-btn gh-btn-sm" onClick={handleDownloadSpecSummary}>
                  <span>Download Spec Summary</span>
                  <Download size={13} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="gh-rail-card">
              <h2 className="gh-rail-title">Verification Snapshot</h2>
              <dl className="gh-verify-dl">
                <div>
                  <dt>Pillar</dt>
                  <dd className="gh-mono">{article.pillarId}</dd>
                </div>
                <div>
                  <dt>Spec Tables</dt>
                  <dd className="gh-mono">{tableTotal}</dd>
                </div>
                <div>
                  <dt>Parametric SVGs</dt>
                  <dd className="gh-mono">{validFigures.length}</dd>
                </div>
                <div>
                  <dt>Verbatim Citations</dt>
                  <dd className="gh-mono">{article.evidence.length}</dd>
                </div>
                <div>
                  <dt>Primary Sources</dt>
                  <dd className="gh-mono">{sourceTotal}</dd>
                </div>
                <div>
                  <dt>Buyer FAQs</dt>
                  <dd className="gh-mono">{faqTotal}</dd>
                </div>
              </dl>
              {(article.evidence.length > 0 || article.mediaLinks.length > 0) && (
                <div className="gh-verify-jumps">
                  {article.evidence.length > 0 && (
                    <a href="#evidence">Jump to Verbatim Citations →</a>
                  )}
                  {article.mediaLinks.length > 0 && (
                    <a href="#media-references">Jump to Standards &amp; Media →</a>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
