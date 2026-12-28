/**
 * Deterministic 100-point content benchmark for GEO Hub articles and HTML pages.
 *
 * The implementation deliberately uses lexical signals only. It performs no
 * network requests, model calls, or DOM execution, so the same input produces
 * the same report in tests, workers, and the scoreboard runner.
 */

import { evaluateGeoGame, type GeoGameReport } from './geo-game-engine.ts';

export type BenchmarkGrade = 'S' | 'A+' | 'A' | 'B' | 'C' | 'D';

export interface BenchmarkArticleInput {
  subject?: string;
  slug?: string;
  url?: string;
  label?: string;
  title?: string;
  titleEn?: string;
  title_en?: string;
  h1?: string;
  tldr?: string;
  tldrEn?: string;
  tldr_en?: string;
  lead?: string;
  body?: string;
  bodyMarkdown?: string;
  bodyEn?: string;
  body_en?: string;
  bodyHtml?: string;
  body_html?: string;
  buyerPersona?: string;
  buyer_persona?: string;
  geoIntent?: string;
  geo_intent?: string;
  keywordHypothesis?: string;
  keyword_hypothesis?: string;
  region?: string;
  category?: string;
  categoryKey?: string;
  category_key?: string;
  pillarId?: string;
  pillar_id?: string;
  citations?: readonly string[];
  evidence?: readonly { claim?: string; quote?: string }[];
  mediaLinks?: readonly { url?: string; title?: string; organization?: string }[];
  media_links?: readonly { url?: string; title?: string; organization?: string }[];
  figures?: readonly unknown[];
  faqs?: readonly { q?: string; a?: string; question?: string; answer?: string }[];
  tableCount?: number;
  table_count?: number;
  figureCount?: number;
  figure_count?: number;
  mediaLinkCount?: number;
  media_link_count?: number;
  faqCount?: number;
  faq_count?: number;
  sectionCount?: number;
  section_count?: number;
  jsonLd?: unknown;
  json_ld?: unknown;
  hasLlmsTxt?: boolean;
  has_llms_txt?: boolean;
  hasAgentMarkdown?: boolean;
  has_agent_markdown?: boolean;
}

export interface BenchmarkSubMetric {
  id: string;
  label: string;
  score: number;
  max: number;
  pct: number;
  evidence: string;
  fixHint?: string;
}

export interface BenchmarkReport {
  subject: string;
  mode: 'article' | 'html';
  totalScore: number;
  grade: BenchmarkGrade;
  dimensions: {
    lift: { score: number; max: 35; pct: number; metrics: BenchmarkSubMetric[] };
    aioGeo: { score: number; max: 35; pct: number; metrics: BenchmarkSubMetric[] };
    attentionRag: { score: number; max: 30; pct: number; metrics: BenchmarkSubMetric[] };
  };
  personaReadiness: {
    endClient: number;
    integrator: number;
    procurement: number;
  };
  telemetry: {
    wordCount: number;
    first120TokenFacts: number;
    tableCount: number;
    figureCount: number;
    mediaLinkCount: number;
    faqCount: number;
    sectionCount: number;
    optimalChunkRatio: number;
    orphanPronounRatio: number;
    signalToNoiseRatio: number;
  };
  humanAttention: {
    score: number;
    max: 100;
    checks: BenchmarkSubMetric[];
    subChecks: BenchmarkSubMetric[];
  };
  innflowsNcbc: {
    classification: 'NC' | 'BC';
    score: number;
    max: 100;
    checks: BenchmarkSubMetric[];
    rationale: string;
  };
  hallucinationGuard: {
    status: 'PASS' | 'REVIEW' | 'BLOCKED';
    hardRedlines: string[];
    softWarnings: string[];
    checks: BenchmarkSubMetric[];
    p0Fix: string | null;
  };
  /** Optional v3 white-box game telemetry. Existing benchmark fields remain unchanged. */
  geoGameTheory?: GeoGameReport;
  topFixes: Array<{
    priority: 'P0' | 'P1' | 'P2';
    metricId: string;
    dimension: string;
    message: string;
    potentialGain: number;
  }>;
}

export interface CorpusBenchmarkSummary {
  articleCount: number;
  totalArticles: number;
  averageScore: number;
  medianScore: number;
  gradeCounts: Record<BenchmarkGrade, number>;
  pillarLeaderboard: Array<{ pillarId: string; count: number; averageScore: number; averagePct: number }>;
  scoreDistribution: Array<{ range: string; count: number }>;
  weakestSubMetrics: Array<{ metricId: string; label: string; averageScore: number; averagePct: number }>;
  topFailingChecks: Array<{ metricId: string; count: number; message: string }>;
  recommendations: string[];
  reports: BenchmarkReport[];
}

type Mode = 'article' | 'html';

interface TableSummary {
  total: number;
  quality: number;
}

interface SectionSummary {
  heading: string;
  words: number;
  factual: boolean;
}

interface NormalizedInput {
  subject: string;
  title: string;
  tldr: string;
  lead: string;
  body: string;
  html: string;
  buyerPersona: string;
  geoIntent: string;
  keywordHypothesis: string;
  region: string;
  category: string;
  pillarId: string;
  citations: string[];
  figuresReported: number;
  mediaReported: number;
  faqsReported: number;
  tablesReported: number;
  sectionsReported: number;
  jsonLd: unknown;
  hasLlmsTxt: boolean;
  hasAgentMarkdown: boolean;
}

interface DocumentAnalysis {
  mode: Mode;
  subject: string;
  title: string;
  tldr: string;
  lead: string;
  source: string;
  visibleText: string;
  rawText: string;
  wordCount: number;
  tokens: string[];
  headings: string[];
  h1Count: number;
  paragraphs: string[];
  paragraphAverage: number;
  tables: TableSummary;
  figures: number;
  mediaLinkCount: number;
  links: string[];
  schemaTypes: Set<string>;
  hasSsrContent: boolean;
  faqCount: number;
  sections: SectionSummary[];
  metricEntityFacts: number;
  first120TechnicalFacts: number;
  first120TokenFacts: number;
  orphanPronounRatio: number;
  optimalChunkRatio: number;
  signalToNoiseRatio: number;
  noiseWords: number;
  hypeHits: string[];
  pmf01Violation: boolean;
  hasFormula: boolean;
  hasCaveat: boolean;
  hasBuyerTakeaway: boolean;
  hasConversionTrigger: boolean;
  hasSpamScarcity: boolean;
  explicitPersona: boolean;
  explicitRegionOrStandard: boolean;
  explicitBounds: boolean;
  hasDirectAnswer: boolean;
  hasEntityAnchor: boolean;
  middleAnchorCount: number;
  authorityLinkCount: number;
  hasLlmsTxt: boolean;
  hasAgentMarkdown: boolean;
}

const HYPE_WORDS = ['revolutionary', 'best in the world', 'game-changer', 'game changer', 'synergy'];
const SCARCITY_WORDS = ['act now', 'limited time', 'only today', 'last chance', 'hurry', 'limited stock', 'guaranteed result'];
const TAKEAWAY_WORDS = ['recommend', 'choose', 'buyer should', 'next step', 'approve', 'request', 'verify', 'decision', 'specification', 'calculate'];
const CONVERSION_WORDS = ['calculator', 'matcher', 'download', 'copyable', 'spec brief', 'drawing', 'factory', 'compare', 'comparison', 'request a quote', 'rfp', 'submittal'];
const CAVEAT_WORDS = ['verify', 'assumption', 'scenario factor', 'estimate', 'estimated', 'planning model', 'subject to', 'confirm', 'limit', 'exclusion', 'not a guarantee', 'fat', 'sat'];
const REGION_STANDARD_WORDS = ['nec', 'ul', 'ce', 'fcc', 'iec', 'ansi', 'vde', 'en 55032', 'ashrae', 'asce', 'us ', 'eu ', 'apac', 'gcc', 'region', 'voltage', '50 hz', '60 hz'];
const TECHNICAL_TERMS = ['led', 'cabinet', 'pixel', 'pitch', 'brightness', 'luminance', 'thermal', 'power', 'refresh', 'processor', 'calibration', 'signal', 'voltage', 'ip65', 'ip66', 'nec', 'iec', 'ul', 'ce', 'fcc', 'ansi', 'fat', 'sat', 'smd', 'cob', 'mip', 'avixa', 'nist', 'chipshow'];
const AUTHORITY_DOMAINS = new Set([
  'nist.gov', 'avixa.org', 'ul.com', 'iec.ch', 'iso.org', 'fcc.gov', 'energy.gov', 'osha.gov', 'ashrae.org',
  'asce.org', 'smpte.org', 'oaaa.org', 'commercialintegrator.com', 'ledinside.com', 'novastar.tech',
  'bromptontech.com', 'chipshow.com', 'chipshow.eu', 'chipshowledusa.com',
]);
const ORPHAN_VERBS = new Set(['is', 'are', 'was', 'were', 'has', 'have', 'had', 'causes', 'cause', 'creates', 'create', 'means', 'shows', 'show', 'uses', 'use', 'makes', 'make', 'requires', 'require', 'allows', 'allow', 'depends', 'depend', 'helps', 'help', 'leads', 'lead', 'can', 'will', 'may', 'should', 'must', 'does', 'do', 'did']);

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const round = (value: number): number => Math.round(value * 100) / 100;
const scorePct = (score: number, max: number): number => round((score / max) * 100);
const nonNegativeInteger = (value: number | undefined): number => Number.isFinite(value) && (value ?? 0) > 0 ? Math.floor(value!) : 0;

function firstText(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function arrayLength(...values: unknown[]): number {
  for (const value of values) {
    if (Array.isArray(value)) return value.length;
  }
  return 0;
}

function decodeEntities(value: string): string {
  const named: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
  return value.replace(/&(?:amp|lt|gt|quot|#39|nbsp);|&#x?[0-9a-f]+;/gi, (entity) => {
    const known = named[entity.toLowerCase()];
    if (known) return known;
    const raw = entity.slice(2, -1);
    const code = raw.toLowerCase().startsWith('x') ? Number.parseInt(raw.slice(1), 16) : Number.parseInt(raw, 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
  });
}

function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(?:p|div|section|article|main|header|footer|aside|h[1-6]|li|tr|br|dt|dd|figcaption|blockquote)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

function words(value: string): string[] {
  return value.match(/[\p{L}\p{N}]+(?:[.'’-][\p{L}\p{N}]+)*/gu) ?? [];
}

function wordCount(value: string): number {
  return words(value).length;
}

function sentences(value: string): string[] {
  return value.split(/(?<=[.!?。！？])\s+/u).map((sentence) => sentence.trim()).filter(Boolean);
}

function markdownTables(markdown: string): TableSummary {
  const lines = markdown.split(/\r?\n/u);
  let total = 0;
  let quality = 0;
  for (let index = 0; index < lines.length - 2; index += 1) {
    const header = lines[index]!.trim();
    const separator = lines[index + 1]!.trim();
    if (!header.includes('|') || !/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/u.test(separator)) continue;
    total += 1;
    let dataRows = 0;
    let cursor = index + 2;
    while (cursor < lines.length && lines[cursor]!.trim().includes('|') && lines[cursor]!.trim()) {
      dataRows += 1;
      cursor += 1;
    }
    if (header.split('|').filter(Boolean).length >= 2 && dataRows >= 4) quality += 1;
    index = cursor - 1;
  }
  return { total, quality };
}

function htmlTables(html: string): TableSummary {
  let total = 0;
  let quality = 0;
  for (const match of html.matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    total += 1;
    const table = match[0];
    const rows = [...table.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)].map((row) => row[0]);
    const headerRows = rows.filter((row) => /<th\b/i.test(row));
    const dataRows = rows.length - (headerRows.length > 0 ? headerRows.length : 1);
    const headerCells = headerRows[0]?.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi)?.length ?? 0;
    if (headerCells >= 2 && dataRows >= 4) quality += 1;
  }
  return { total, quality };
}

function extractLinks(html: string, markdown: string): string[] {
  const links = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const url = match[1]!.trim();
    if (/^https?:\/\//i.test(url)) links.add(url);
  }
  for (const match of markdown.matchAll(/\[[^\]]+\]\((https?:\/\/[^\s)]+)\)/gi)) links.add(match[1]!);
  return [...links];
}

function extractSchemas(html: string, jsonLd: unknown): Set<string> {
  const types = new Set<string>();
  for (const match of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const payload = match[1]!.trim();
    try {
      const parsed: unknown = JSON.parse(payload);
      collectSchemaTypes(parsed, types);
    } catch {
      for (const type of payload.matchAll(/"@type"\s*:\s*"([^"]+)"/gi)) types.add(type[1]!);
    }
  }
  collectSchemaTypes(jsonLd, types);
  return types;
}

function collectSchemaTypes(value: unknown, types: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectSchemaTypes(item, types);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  const record = value as Record<string, unknown>;
  const type = record['@type'];
  if (typeof type === 'string') types.add(type);
  if (Array.isArray(type)) for (const item of type) if (typeof item === 'string') types.add(item);
  for (const item of Object.values(record)) collectSchemaTypes(item, types);
}

function extractFaqCount(html: string, faqs: number): number {
  const details = [...html.matchAll(/<details\b[^>]*>[\s\S]*?<\/details>/gi)].length;
  const questionHeadings = [...html.matchAll(/<(?:h[2-6]|dt)\b[^>]*>[^<]*\?[^<]*<\/(?:h[2-6]|dt)>/gi)].length;
  const jsonLdQuestions = [...html.matchAll(/"@type"\s*:\s*"Question"/gi)].length;
  return Math.max(faqs, details, questionHeadings, jsonLdQuestions);
}

function extractFigures(html: string, markdown: string, reported: number): number {
  const figureTags = [...html.matchAll(/<figure\b/gi)].length;
  const diagramSvgs = [...html.matchAll(/<svg\b[^>]*>/gi)].filter((match) => /role\s*=\s*["']img["']|viewBox\s*=\s*["']0\s+0\s+(?:[1-9]\d{2,})\b/i.test(match[0])).length;
  const markdownImages = [...markdown.matchAll(/!\[[^\]]*\]\([^)]*\)/gu)].length;
  return Math.max(reported, figureTags, diagramSvgs, markdownImages);
}

function extractPrimaryHtml(html: string): string {
  const articles = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)];
  if (articles.length === 1 && wordCount(stripHtml(articles[0]![1]!)) >= 100) return articles[0]![1]!;
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch && wordCount(stripHtml(mainMatch[1]!)) >= 60) return mainMatch[1]!;
  return html;
}

const PMF01_CLARIFY_RE = /4\s*:\s*3|4\s*[x\u00d7*]\s*3|8\s*[x\u00d7*]\s*6|12\s*[x\u00d7*]\s*9|not\s+(?:a\s+)?(?:native\s+)?16\s*:\s*9|array|grid|matrix|assembled|combining|columns|mislabel|false|flag|inflation|incorrect|never|trap|error|reject|fail|audit|\b(?:kein(?:e|en|er|es)?|nicht|f\u00e4lschlich|falsch(?:e|en|er|es)?|vermeiden|mythos|myth|entgegen|weder|irrt\u00fcmlich|ablehnen|zur\u00fcckweisen|debunk(?:ed|ing)?|no\s+es|no\s+debe\s+confundirse|n['\u2019]est\s+pas|ne\s+constitue(?:-t-il)?\s+pas|n\u00e3o\s+(?:\u00e9|forma)|kh\u00f4ng\s+ph\u1ea3i|\u0644\u064a\u0633|\u3067\u306f\u306a\u3044|\uc544\ub2c8\ub2e4|\u4e0d\u662f|\u4e26\u975e)\b/iu;
const PMF01_NEGATIVE_ANSWER_START_RE = /^(?:No|Nein|Non|N\u00e3o|Kh\u00f4ng|\u0644\u064a\u0633|\u3067\u306f\u306a\u3044|\uc544\ub2c8\ub2e4|\u4e0d\u662f|\u4e26\u975e)(?:[\s,.:;!?\uff1f\u2014-]|$)/iu;

function hasPmf01Violation(text: string): boolean {
  const list = sentences(text);
  for (let index = 0; index < list.length; index += 1) {
    const sentence = list[index]!;
    if (!/640\s*[x\u00d7*]\s*480/i.test(sentence) || !/16\s*:\s*9/i.test(sentence)) continue;
    if (PMF01_CLARIFY_RE.test(sentence)) continue;
    if (/[?\uff1f]\s*$/u.test(sentence)) {
      const followUp = [list[index + 1] ?? '', list[index + 2] ?? ''].join(' ').trim();
      if (PMF01_CLARIFY_RE.test(followUp) || PMF01_NEGATIVE_ANSWER_START_RE.test(followUp)) continue;
    }
    return true;
  }
  return false;
}

function hasUnverifiedLocalStockClaim(text: string): boolean {
  const claimRe = /(?:local|German|Germany|Brazil|Brazilian|Rotterdam|Chipshow\s+(?:Germany|Brazil|Rotterdam))\s+(?:warehouse|stock)|warehouse\s+in\s+(?:Germany|Brazil|Rotterdam)|Brazil\s+stock/i;
  const disclaimerRe = /\b(?:never\s+claim|not\s+guaranteed|no\s+local|never\s+inferred|do\s+not\s+assume|without\s+written|subject\s+to\s+written|is\s+local\s+stock\s+guaranteed|no\s+unverified|zero\s+local|not\s+implied)\b|kein\s+deutsches|pas\s+d['’]entrep[oô]t|sem\s+estoque\s+local/i;
  for (const sentence of sentences(text)) {
    if (!claimRe.test(sentence)) continue;
    if (disclaimerRe.test(sentence)) continue;
    return true;
  }
  return false;
}

function extractSections(source: string, visibleText: string, mode: Mode, reported: number): SectionSummary[] {
  const sections: SectionSummary[] = [];
  if (mode === 'article') {
    const lines = source.split(/\r?\n/u);
    let current: SectionSummary | undefined;
    for (const line of lines) {
      const heading = line.match(/^#{2,3}\s+(.+?)\s*#*$/u);
      if (heading) {
        if (current) sections.push(current);
        current = { heading: heading[1]!.trim(), words: 0, factual: false };
      } else if (current) {
        const count = wordCount(line);
        current.words += count;
        current.factual ||= /\d|\b(?:mm|m²|nits?|hz|kw|kwh|ip\d\d|ul|ce|iec|nec)\b/i.test(line);
      }
    }
    if (current) sections.push(current);
  } else {
    const matches = [...source.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)];
    if (matches.length > 0) {
      for (let index = 0; index < matches.length; index += 1) {
        const match = matches[index]!;
        const start = (match.index ?? 0) + match[0].length;
        const end = index + 1 < matches.length ? matches[index + 1]!.index ?? source.length : source.length;
        const sectionText = stripHtml(source.slice(start, end));
        sections.push({ heading: stripHtml(match[1]!), words: wordCount(sectionText), factual: /\d|\b(?:mm|m²|nits?|hz|kw|kwh|ip\d\d|ul|ce|iec|nec)\b/i.test(sectionText) });
      }
    }
  }
  if (sections.length === 0 && reported > 0) return [{ heading: 'Reported section', words: wordCount(visibleText), factual: /\d/.test(visibleText) }];
  return sections;
}

function technicalFacts(text: string): number {
  const unit = /\b\d+(?:[.,]\d+)?(?:\s*[–-]\s*\d+(?:[.,]\d+)?)?\s*(?:mm|cm|m²|m2|m|nits?|cd\/m²|cd\/m2|hz|w\/m²|w\/m2|kw|kwh|ft|lb|db|°c|c|v|a|%|px|inch|in)\b/gi;
  let count = 0;
  for (const sentence of sentences(text)) {
    const matches = [...sentence.matchAll(unit)].length;
    if (matches === 0) continue;
    const lower = sentence.toLowerCase();
    const hasEntity = TECHNICAL_TERMS.some((term) => lower.includes(term)) || /\b[A-Z][A-Za-z]{2,}\b/u.test(sentence);
    if (hasEntity) count += matches;
  }
  return count;
}

function authorityCount(links: string[]): number {
  const domains = new Set<string>();
  for (const link of links) {
    try {
      const hostname = new URL(link).hostname.toLowerCase().replace(/^www\./u, '');
      if ([...AUTHORITY_DOMAINS].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) domains.add(hostname);
    } catch {
      // A malformed outbound link is simply unavailable as authority evidence.
    }
  }
  return domains.size;
}

function orphanRatio(text: string): number {
  const all = sentences(text);
  if (all.length === 0) return 0;
  let orphan = 0;
  for (const sentence of all) {
    const match = sentence.match(/^(It|This|They|These|That|Such)\b\s+([A-Za-z]+)/u);
    if (match && ORPHAN_VERBS.has(match[2]!.toLowerCase())) orphan += 1;
  }
  return round(orphan / all.length);
}

function normalizeArticle(article: BenchmarkArticleInput): NormalizedInput {
  const title = firstText(article.title, article.titleEn, article.title_en, article.h1);
  const tldr = firstText(article.tldr, article.tldrEn, article.tldr_en, article.lead);
  const bodyHtml = firstText(article.bodyHtml, article.body_html);
  const body = firstText(article.body, article.bodyMarkdown, article.bodyEn, article.body_en);
  const sourceBody = body || bodyHtml;
  const media = Array.isArray(article.mediaLinks) ? article.mediaLinks : Array.isArray(article.media_links) ? article.media_links : [];
  return {
    subject: firstText(article.subject, article.label, article.slug, title, 'Untitled article'),
    title,
    tldr,
    lead: firstText(article.lead, tldr),
    body: sourceBody,
    html: bodyHtml,
    buyerPersona: firstText(article.buyerPersona, article.buyer_persona),
    geoIntent: firstText(article.geoIntent, article.geo_intent),
    keywordHypothesis: firstText(article.keywordHypothesis, article.keyword_hypothesis),
    region: firstText(article.region),
    category: firstText(article.category, article.categoryKey, article.category_key),
    pillarId: firstText(article.pillarId, article.pillar_id),
    citations: (article.citations ?? []).filter((item): item is string => typeof item === 'string'),
    figuresReported: Math.max(nonNegativeInteger(article.figureCount), nonNegativeInteger(article.figure_count), arrayLength(article.figures)),
    mediaReported: Math.max(nonNegativeInteger(article.mediaLinkCount), nonNegativeInteger(article.media_link_count), media.length),
    faqsReported: Math.max(nonNegativeInteger(article.faqCount), nonNegativeInteger(article.faq_count), arrayLength(article.faqs)),
    tablesReported: Math.max(nonNegativeInteger(article.tableCount), nonNegativeInteger(article.table_count)),
    sectionsReported: Math.max(nonNegativeInteger(article.sectionCount), nonNegativeInteger(article.section_count)),
    jsonLd: article.jsonLd ?? article.json_ld,
    hasLlmsTxt: article.hasLlmsTxt === true || article.has_llms_txt === true,
    hasAgentMarkdown: article.hasAgentMarkdown === true || article.has_agent_markdown === true,
  };
}

function analyze(source: string, input: NormalizedInput, mode: Mode, meta: { hasLlmsTxt?: boolean; hasAgentMarkdown?: boolean } = {}): DocumentAnalysis {
  const html = mode === 'html' ? source : input.html;
  const primaryHtml = mode === 'html' ? extractPrimaryHtml(source) : input.html;
  const markdown = mode === 'article' ? source : '';
  const visibleText = mode === 'html' ? stripHtml(primaryHtml) : stripHtml(source.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1'));
  const fullVisibleWords = mode === 'html' ? wordCount(stripHtml(source)) : wordCount(visibleText);
  const title = input.title || (mode === 'html' ? firstText(...[...primaryHtml.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => stripHtml(match[1]!)), ...[...source.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => stripHtml(match[1]!))) : '');
  const tldrRaw = input.tldr || (mode === 'html'
    ? firstText(
        ...[...primaryHtml.matchAll(/<(section|div|p)\b[^>]*(?:class|id)\s*=\s*["'][^"']*(?:tldr|summary|lead|intro)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi)]
          .map((match) => stripHtml(match[2]!).replace(/^(?:Answer-First\s+(?:Engineering\s+)?Summary|TL;DR|Executive\s+Summary|Key\s+Takeaway)\s*[:\u2013\u2014-]?\s*/i, '')),
      )
    : '');
  const tldr = tldrRaw;
  const lead = input.lead || tldr || firstText(...[...primaryHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((match) => stripHtml(match[1]!)).filter((p) => wordCount(p) >= 12).slice(0, 1), ...visibleText.split(/\n|(?<=[.!?])\s+/u).slice(0, 2));
  const rawText = mode === 'html' ? visibleText : [title, tldr, source].filter(Boolean).join('\n');
  const tokens = words(rawText);
  const headings = mode === 'html'
    ? [...primaryHtml.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].map((match) => stripHtml(match[1]!))
    : [...source.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gmu)].map((match) => match[1]!.trim());
  const h1Count = mode === 'html' ? [...source.matchAll(/<h1\b/gi)].length : [...source.matchAll(/^#\s+/gmu)].length;
  const paragraphs = mode === 'html'
    ? [...primaryHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((match) => stripHtml(match[1]!)).filter(Boolean)
    : source.split(/\n\s*\n/u).map((item) => stripHtml(item)).filter((item) => item && !/^#{1,6}\s/u.test(item) && !/^\|/u.test(item));
  const tableParsed = mode === 'html' ? htmlTables(primaryHtml) : markdownTables(source);
  const tableCount = Math.max(tableParsed.total, input.tablesReported);
  const qualityTables = tableParsed.quality;
  const links = [...new Set([...extractLinks(primaryHtml, markdown), ...input.citations])];
  const schemaTypes = extractSchemas(html, input.jsonLd);
  const faqCount = extractFaqCount(primaryHtml, input.faqsReported);
  const figureCount = extractFigures(primaryHtml, markdown, input.figuresReported);
  const sections = extractSections(mode === 'html' ? primaryHtml : [input.title, input.tldr, source].filter(Boolean).join('\n'), visibleText, mode, input.sectionsReported);
  const visibleWords = wordCount(visibleText);
  const nonStructuredBloat = mode === 'html'
    ? (source.match(/<(?:script|style|noscript|template)\b[^>]*>[\s\S]*?<\/(?:script|style|noscript|template)>/gi) ?? [])
        .filter((block) => !/application\/ld\+json|__reactRouterContext|__NEXT_DATA__/i.test(block))
        .join(' ')
    : '';
  const chromeWords = mode === 'html' ? Math.max(0, fullVisibleWords - visibleWords) : 0;
  const noiseWords = mode === 'html'
    ? Math.max(1, chromeWords + Math.round(wordCount(nonStructuredBloat) / 5))
    : Math.max(1, links.length * 2 + headings.length);
  const signalToNoiseRatio = round(visibleWords / Math.max(1, noiseWords));
  const paragraphsWords = paragraphs.map(wordCount).filter((count) => count > 0);
  const paragraphAverage = paragraphsWords.length ? paragraphsWords.reduce((sum, count) => sum + count, 0) / paragraphsWords.length : 0;
  const lower = rawText.toLowerCase();
  const hypeHits = HYPE_WORDS.filter((word) => lower.includes(word));
  const allFacts = technicalFacts(rawText);
  const first120 = tokens.slice(0, 120).join(' ');
  const first120Facts = technicalFacts(first120);
  const hasEntityAnchor = TECHNICAL_TERMS.some((term) => first120.toLowerCase().includes(term)) || Boolean(title && first120.toLowerCase().includes(title.toLowerCase().split(/\s+/u)[0]!));
  const hasBuyerTakeaway = TAKEAWAY_WORDS.some((word) => first120.toLowerCase().includes(word));
  const first120TokenFacts = (hasEntityAnchor ? 1 : 0) + (first120Facts > 0 ? 1 : 0) + (hasBuyerTakeaway ? 1 : 0);
  const rawMiddle = tokens.slice(Math.floor(tokens.length * 0.3), Math.ceil(tokens.length * 0.7)).join(' ');
  const middleTarget = mode === 'html' ? primaryHtml : source;
  const middleSource = middleTarget.slice(Math.floor(middleTarget.length * 0.3), Math.ceil(middleTarget.length * 0.7));
  const middleStructuralAnchors = mode === 'html'
    ? [...middleSource.matchAll(/<h[2-6]\b|<table\b|<figure\b|<svg\b|<strong\b|<b\b/gi)].length
    : [...middleSource.matchAll(/^#{2,6}\s|^\||\*\*[^*]+\*\*|!\[/gmu)].length;
  const middleAnchorCount = Math.min(6, technicalFacts(rawMiddle) + middleStructuralAnchors);
  const authorityLinks = authorityCount(links);
  const signalText = `${rawText} ${headings.join(' ')} ${input.buyerPersona} ${input.geoIntent}`.toLowerCase();
  return {
    mode,
    subject: input.subject,
    title,
    tldr,
    lead,
    source,
    visibleText,
    rawText,
    wordCount: visibleWords,
    tokens,
    headings,
    h1Count,
    paragraphs,
    paragraphAverage,
    tables: { total: tableCount, quality: qualityTables },
    figures: figureCount,
    mediaLinkCount: Math.max(input.mediaReported, links.length),
    links,
    schemaTypes,
    hasSsrContent: mode === 'article' || visibleWords >= 40,
    faqCount,
    sections,
    metricEntityFacts: allFacts,
    first120TechnicalFacts: first120Facts,
    first120TokenFacts,
    orphanPronounRatio: orphanRatio(rawText),
    optimalChunkRatio: sections.length ? round(sections.filter((section) => section.words >= 100 && section.words <= 380 && section.factual).length / sections.length) : 0,
    signalToNoiseRatio,
    noiseWords,
    hypeHits,
    pmf01Violation: hasPmf01Violation(rawText),
    hasFormula: /(?:=|formula|calculate|calculation|scenario factor|per square metre|per m²|÷|\/)/i.test(rawText),
    hasCaveat: CAVEAT_WORDS.some((word) => lower.includes(word)),
    hasBuyerTakeaway,
    hasConversionTrigger: CONVERSION_WORDS.some((word) => signalText.includes(word)),
    hasSpamScarcity: SCARCITY_WORDS.some((word) => lower.includes(word)),
    explicitPersona: Boolean(input.buyerPersona) || /\b(?:buyer|integrator|designer|contractor|procurement|engineer|facility|installer|operator)\b/i.test(rawText),
    explicitRegionOrStandard: Boolean(input.region) || REGION_STANDARD_WORDS.some((word) => lower.includes(word)),
    explicitBounds: /\b\d+(?:\.\d+)?\s*(?:-|–|to)\s*\d+(?:\.\d+)?\s*(?:mm|m|m²|nits?|hz|kw|°?c|v|%|ft)\b/i.test(rawText) || /\b(?:range|between|from)\b[^.]{0,80}\d/i.test(rawText),
    hasDirectAnswer: wordCount(lead) >= 40 && wordCount(lead) <= 100 && technicalFacts(lead) > 0,
    hasEntityAnchor,
    middleAnchorCount,
    authorityLinkCount: authorityLinks,
    hasLlmsTxt: meta.hasLlmsTxt === true || input.hasLlmsTxt || /(?:href|src)\s*=\s*["'][^"']*llms\.txt(?:["'?#/])/i.test(source),
    hasAgentMarkdown: meta.hasAgentMarkdown === true || input.hasAgentMarkdown || /(?:href|src)\s*=\s*["'][^"']*(?:agent\/hub|\.md(?:["'?#/]))/i.test(source),
  };
}

function metric(id: string, label: string, score: number, max: number, evidence: string, fixHint?: string): BenchmarkSubMetric {
  const bounded = Math.round(clamp(score, 0, max));
  return { id, label, score: bounded, max, pct: scorePct(bounded, max), evidence, ...(fixHint ? { fixHint } : {}) };
}

function grade(score: number): BenchmarkGrade {
  if (score >= 92) return 'S';
  if (score >= 85) return 'A+';
  if (score >= 78) return 'A';
  if (score >= 68) return 'B';
  if (score >= 55) return 'C';
  return 'D';
}

function buildFixes(report: BenchmarkReport): BenchmarkReport['topFixes'] {
  const all = [
    ...report.dimensions.lift.metrics.map((item) => ({ item, dimension: 'LIFT' })),
    ...report.dimensions.aioGeo.metrics.map((item) => ({ item, dimension: 'AIO/GEO' })),
    ...report.dimensions.attentionRag.metrics.map((item) => ({ item, dimension: 'Attention/RAG' })),
  ];
  return all
    .filter(({ item }) => item.score < item.max)
    .map(({ item, dimension }) => {
      const gap = item.max - item.score;
      const priority: 'P0' | 'P1' | 'P2' = item.pct < 35 ? 'P0' : item.pct < 65 ? 'P1' : 'P2';
      return {
        priority,
        metricId: item.id,
        dimension,
        message: item.fixHint ?? `${item.label} is ${item.pct}% of its available points. ${item.evidence}`,
        potentialGain: gap,
      };
    })
    .sort((a, b) => ({ P0: 0, P1: 1, P2: 2 }[a.priority] - ({ P0: 0, P1: 1, P2: 2 }[b.priority]) || b.potentialGain - a.potentialGain))
    .slice(0, 6);
}

function humanAttention(analysis: DocumentAnalysis): BenchmarkReport['humanAttention'] {
  const htmlLower = analysis.source.toLowerCase();
  const h1Lead = analysis.title && analysis.lead && analysis.lead.length <= 800
    ? (analysis.hasDirectAnswer ? 20 : analysis.first120TechnicalFacts > 0 ? 14 : 8)
    : 0;
  const paragraphLoad = analysis.paragraphAverage > 0 && analysis.paragraphAverage <= 80 ? 15 : analysis.paragraphAverage <= 110 ? 9 : 3;
  const clutter = /(?:eyebrow|dark[-_ ]hero|pulsing[-_ ]dot|pulse[-_ ]dot|badge-pill|eyebrow-pill)/i.test(htmlLower) ? 0 : 15;
  const visual = analysis.figures > 0 || /(?:elevation|architectural|diagram|<svg\b|<figure\b)/i.test(analysis.source) ? 15 : 0;
  const decision = /\b(?:pass|review|blocked)\b/i.test(analysis.rawText) || analysis.tables.total > 0 ? 20 : /\b(?:compare|comparison|option|range)\b/i.test(analysis.rawText) ? 10 : 0;
  const ctaCount = (analysis.rawText.match(/\b(?:request|download|calculate|compare|matcher|calculator|quote)\b/gi) ?? []).length;
  const cta = ctaCount === 0 ? 7 : ctaCount <= 4 ? 15 : 5;
  const checks = [
    metric('humanH1LeadClarity', 'H1 and lead clarity in five seconds', h1Lead, 20, `${analysis.title ? 'H1 is present' : 'H1 is missing'} and the lead contains ${analysis.first120TechnicalFacts} technical fact anchor(s).`),
    metric('humanParagraphCognitiveLoad', 'Paragraph cognitive load', paragraphLoad, 15, `Average paragraph length is ${round(analysis.paragraphAverage)} words. Target is ≤80 words.`),
    metric('humanClutterControl', 'Eyebrow, hero and pulse clutter control', clutter, 15, clutter === 15 ? 'No eyebrow-pill, dark-hero or pulsing-dot clutter was detected.' : 'Clutter pattern detected in the extraction path.'),
    metric('humanScaleVisual', 'Scale-calibrated visual or elevation', visual, 15, visual ? `${analysis.figures} figure(s) or an elevation/diagram signal is present.` : 'No scale-calibrated visual or elevation was detected.'),
    metric('humanDecisionClarity', 'Pass, Review, Blocked or comparison clarity', decision, 20, decision ? 'A comparison table or explicit decision status is visible.' : 'No comparison table or explicit decision status is visible.'),
    metric('humanFocusedCta', 'Single focused CTA discipline', cta, 15, `${ctaCount} actionable CTA term(s) were detected.`),
  ];
  const score = checks.reduce((sum, check) => sum + check.score, 0);
  return { score, max: 100, checks, subChecks: checks };
}

function hallucinationGuard(analysis: DocumentAnalysis): BenchmarkReport['hallucinationGuard'] {
  const text = analysis.rawText;
  const hardRedlines: string[] = [];
  if (analysis.pmf01Violation) hardRedlines.push('PM-F01: a 640 × 480 cabinet was asserted as native 16:9 without a documented array geometry.');
  if (/(?:C-Lite|C-Rock\s+Pro|ISO\s*9001|Unishine|Hemao|AIHOT)/i.test(text)) hardRedlines.push('Banned product, certification or internal brand name leaked into public copy.');
  if (/EN\s*12966/i.test(text) && !/(?:road|VMS|variable\s+message\s+sign)/i.test(text)) hardRedlines.push('EN 12966 was used outside a road VMS context.');
  if (/\bFOB\b[^.\n]{0,80}(?:[$€£]|\b\d{3,}(?:\.\d+)?\b)/i.test(text) && !/(?:quoted|quote|attributed|source|supplier|invoice|contract)/i.test(text)) hardRedlines.push('FOB price appears without an attributable source or quotation record.');
  if (hasUnverifiedLocalStockClaim(text)) hardRedlines.push('Local warehouse or stock claim lacks a written verification boundary.');
  if (/0\.30\s*[x×*]\s*0\.70|0\.30\s*×\s*0\.70/i.test(text)) hardRedlines.push('0.30 × 0.70 double discount detected.');
  const softWarnings = [
    ...(analysis.hypeHits.length ? [`Hype language detected: ${analysis.hypeHits.join(', ')}.`] : []),
    ...(analysis.hasSpamScarcity ? ['Scarcity or guarantee language needs source grounding.'] : []),
  ];
  const checks = [
    metric('hallucinationPmf01', 'PM-F01 geometry redline', analysis.pmf01Violation ? 0 : 20, 20, analysis.pmf01Violation ? 'Contradictory 640 × 480 and 16:9 claim detected.' : 'No PM-F01 contradiction detected.'),
    metric('hallucinationBannedTerms', 'Banned product and brand leak redline', hardRedlines.some((item) => /Banned product/i.test(item)) ? 0 : 20, 20, hardRedlines.some((item) => /Banned product/i.test(item)) ? 'A banned public term is present.' : 'No banned public term detected.'),
    metric('hallucinationStandards', 'Standard scope redline', hardRedlines.some((item) => /EN 12966/i.test(item)) ? 0 : 15, 15, hardRedlines.some((item) => /EN 12966/i.test(item)) ? 'EN 12966 lacks road VMS scope.' : 'Standards scope has no detected redline.'),
    metric('hallucinationCommercialTruth', 'Commercial truth redlines', hardRedlines.some((item) => /FOB|warehouse|stock/i.test(item)) ? 0 : 15, 15, hardRedlines.some((item) => /FOB|warehouse|stock/i.test(item)) ? 'Price or stock claim lacks attribution.' : 'No unattributed FOB or warehouse claim detected.'),
    metric('hallucinationFormula', 'Discount formula redline', hardRedlines.some((item) => /double discount/i.test(item)) ? 0 : 10, 10, hardRedlines.some((item) => /double discount/i.test(item)) ? 'A double discount factor is present.' : 'No double discount factor detected.'),
    metric('hallucinationEvidence', 'Evidence and caveat discipline', analysis.hasCaveat && analysis.authorityLinkCount > 0 ? 20 : analysis.hasCaveat || analysis.authorityLinkCount > 0 ? 12 : 4, 20, `${analysis.authorityLinkCount} authority link(s) and ${analysis.hasCaveat ? 'explicit' : 'no explicit'} caveat language.`),
  ];
  return { status: hardRedlines.length ? 'BLOCKED' : softWarnings.length ? 'REVIEW' : 'PASS', hardRedlines, softWarnings, checks, p0Fix: hardRedlines.length ? 'Remove every hallucination redline, restore the source boundary, and rerun the benchmark before publication.' : null };
}

function innflowsNcbc(analysis: DocumentAnalysis, guard: BenchmarkReport['hallucinationGuard']): BenchmarkReport['innflowsNcbc'] {
  const classification: 'NC' | 'BC' = /\b(?:Chipshow|C-Lite|C-Rock\s+Pro|FOB|model\s+[A-Z0-9-]+|SKU|quotation|stock)\b/i.test(analysis.rawText) ? 'BC' : 'NC';
  const objectivity = (analysis.hypeHits.length === 0 ? 30 : 12) + (analysis.hasCaveat ? 20 : 5) + (analysis.authorityLinkCount > 0 ? 20 : 0) + (analysis.hasDirectAnswer ? 15 : 5) + (analysis.hasSpamScarcity ? 0 : 15);
  const grounding = (analysis.hasEntityAnchor ? 25 : 5) + (analysis.authorityLinkCount >= 2 ? 25 : analysis.authorityLinkCount ? 12 : 0) + (analysis.hasCaveat ? 20 : 5) + (guard.hardRedlines.length ? 0 : 30);
  const checks = classification === 'NC'
    ? [metric('innflowsNcObjectivity', 'NC objectivity', objectivity, 100, `${analysis.hypeHits.length} hype term(s), ${analysis.authorityLinkCount} authority link(s), and ${analysis.hasCaveat ? 'caveats' : 'no caveats'}.`)]
    : [metric('innflowsBcEntityTruth', 'BC entity-truth grounding', grounding, 100, `${analysis.hasEntityAnchor ? 'An entity anchor' : 'No clear entity anchor'} and ${analysis.authorityLinkCount} authority link(s), with ${guard.hardRedlines.length} hard redline(s).`)];
  const score = checks[0]!.score;
  return { classification, score, max: 100, checks, rationale: classification === 'NC' ? 'Classified as a neutral/client decision document because no specific commercial entity or price claim was detected.' : 'Classified as a branded/commercial document because entity, SKU, stock, model or quotation language was detected.' };
}

function benchmarkAnalysis(analysis: DocumentAnalysis): BenchmarkReport {
  const guard = hallucinationGuard(analysis);
  const attention = humanAttention(analysis);
  const innflows = innflowsNcbc(analysis, guard);
  const valueProp = analysis.title && technicalFacts(`${analysis.title} ${analysis.lead}`) > 0 && /\b(?:reduce|avoid|size|calculate|deliver|verify|improve|control|plan|select|match|compare|maintain|save)\b/i.test(`${analysis.title} ${analysis.lead}`)
    ? (analysis.hypeHits.length === 0 ? 8 : 5)
    : analysis.title && technicalFacts(analysis.lead) > 0 ? 5 : 2;
  const relevance = (analysis.explicitPersona ? 2 : 0) + (analysis.explicitRegionOrStandard ? 2 : 0) + (analysis.explicitBounds ? 2 : 0);
  const clarity = (analysis.headings.length >= 4 ? 2 : analysis.headings.length >= 2 ? 1 : 0)
    + (analysis.paragraphAverage >= 35 && analysis.paragraphAverage <= 95 ? 2 : analysis.paragraphAverage > 0 && analysis.paragraphAverage <= 140 ? 1 : 0)
    + (analysis.tables.quality >= 2 ? 2 : analysis.tables.quality === 1 ? 1 : 0)
    + (analysis.figures > 0 ? 1 : 0);
  const urgency = clamp((analysis.hasConversionTrigger ? 4 : 0) + (analysis.hasBuyerTakeaway ? 1 : 0) - (analysis.hasSpamScarcity ? 2 : 0), 0, 5);
  const anxiety = clamp((analysis.authorityLinkCount >= 3 ? 2 : analysis.authorityLinkCount > 0 ? 1 : 0) + (analysis.hasFormula ? 1 : 0) + (analysis.hasCaveat ? 1 : 0) + (!analysis.pmf01Violation ? 1 : 0) - guard.hardRedlines.length * 2, 0, 5);
  const distraction = analysis.mode === 'html'
    ? (analysis.signalToNoiseRatio >= 3 ? 4 : analysis.signalToNoiseRatio >= 1.5 ? 3 : analysis.signalToNoiseRatio >= 0.75 ? 2 : 1)
    : clamp((analysis.signalToNoiseRatio >= 2 ? 3 : 2) + (analysis.hypeHits.length === 0 ? 1 : 0), 0, 4);

  const answerFirst = clamp((analysis.hasDirectAnswer ? 5 : analysis.tldr ? 2 : 0) + (analysis.first120TokenFacts >= 3 ? 2 : analysis.first120TokenFacts === 2 ? 1 : 0) + (analysis.hypeHits.length === 0 ? 1 : 0), 0, 8);
  const statDensity = analysis.metricEntityFacts >= 14 ? 7 : analysis.metricEntityFacts >= 10 ? 6 : analysis.metricEntityFacts >= 7 ? 5 : analysis.metricEntityFacts >= 4 ? 3 : analysis.metricEntityFacts > 0 ? 1 : 0;
  const tables = analysis.tables.quality >= 2 ? 6 : analysis.tables.quality === 1 ? 4 : analysis.tables.total > 0 ? 2 : 0;
  const citation = analysis.authorityLinkCount >= 3 ? 5 : analysis.authorityLinkCount === 2 ? 3 : analysis.authorityLinkCount === 1 ? 2 : 0;
  const schema = clamp((['TechArticle', 'Article'].some((type) => analysis.schemaTypes.has(type)) ? 1 : 0) + (analysis.schemaTypes.has('FAQPage') ? 1 : 0) + (analysis.schemaTypes.has('BreadcrumbList') ? 1 : 0) + (analysis.hasSsrContent ? 1 : 0) + (analysis.hasLlmsTxt && analysis.hasAgentMarkdown ? 1 : 0) - guard.hardRedlines.length, 0, 5);
  const faq = analysis.faqCount >= 3 ? 4 : analysis.faqCount === 2 ? 3 : analysis.faqCount === 1 ? 1 : 0;

  const frontLoadBase = (analysis.hasEntityAnchor ? 2 : 0) + (analysis.first120TechnicalFacts > 0 ? 2 : 0) + (analysis.hasBuyerTakeaway ? 2 : 0) + (analysis.first120TokenFacts >= 3 ? 1 : 0);
  const frontLoad = clamp(analysis.first120TechnicalFacts === 0 ? Math.min(3, frontLoadBase) : frontLoadBase, 0, 7);
  const middle = clamp(analysis.middleAnchorCount >= 5 ? 6 : analysis.middleAnchorCount >= 3 ? 4 : analysis.middleAnchorCount >= 1 ? 2 : 0, 0, 6);
  const chunk = Math.round(clamp(analysis.optimalChunkRatio * 6, 0, 6));
  const coref = analysis.orphanPronounRatio <= 0.05 ? 6 : analysis.orphanPronounRatio <= 0.12 ? 5 : analysis.orphanPronounRatio <= 0.2 ? 4 : analysis.orphanPronounRatio <= 0.3 ? 2 : analysis.orphanPronounRatio <= 0.45 ? 1 : 0;
  const crawler = analysis.signalToNoiseRatio >= 8 ? 5 : analysis.signalToNoiseRatio >= 4 ? 4 : analysis.signalToNoiseRatio >= 2 ? 3 : analysis.signalToNoiseRatio >= 1 ? 2 : 1;

  const liftMetrics = [
    metric('valueProposition', 'Value proposition', valueProp, 8, `${technicalFacts(`${analysis.title} ${analysis.lead}`)} technical fact(s) appear in the title and lead; ${analysis.hypeHits.length} hype term(s).`, 'Put a measurable engineering outcome and a concrete range in the H1 and first paragraph.'),
    metric('relevance', 'Buyer relevance', relevance, 6, `${analysis.explicitPersona ? 'Persona is named' : 'Persona is not named'}, ${analysis.explicitRegionOrStandard ? 'regional or standards context is present' : 'no regional or standards context'}, and ${analysis.explicitBounds ? 'parameter bounds are present' : 'parameter bounds are missing'}.`, 'Name the buyer scenario, target region or standard, and a bounded engineering parameter.'),
    metric('clarity', 'Clarity and scanability', clarity, 7, `${analysis.headings.length} heading(s), ${analysis.paragraphs.length} paragraph(s) averaging ${round(analysis.paragraphAverage)} words, ${analysis.tables.quality} quality table(s), and ${analysis.figures} figure(s).`, 'Break long prose into 35–95 word paragraphs, H2/H3 sections, a comparison table, and one explanatory figure.'),
    metric('urgencyMomentum', 'Urgency and momentum', urgency, 5, `${analysis.hasConversionTrigger ? 'A concrete next-step trigger is present' : 'No concrete next-step trigger'}, ${analysis.hasSpamScarcity ? 'with scarcity language' : 'without fake scarcity'}.`, 'Add a calculator, matcher, downloadable brief, drawing request, or comparison action.'),
    metric('anxietyReduction', 'Anxiety reduction', anxiety, 5, `${analysis.authorityLinkCount} authoritative link(s), ${analysis.hasFormula ? 'a formula' : 'no formula'}, ${analysis.hasCaveat ? 'caveats' : 'no explicit caveats'}, and ${analysis.pmf01Violation ? 'a PM-F01 contradiction' : 'no PM-F01 contradiction'}.`, 'Attribute primary sources, show assumptions and formulas, and label project-specific verification limits.'),
    metric('distractionControl', 'Distraction control', distraction, 4, `${analysis.signalToNoiseRatio}:1 substantive-to-noise ratio with ${analysis.noiseWords} estimated noise word(s).`, 'Remove script, style, navigation, and repetitive CTA clutter from the extraction path.'),
  ];
  const aioMetrics = [
    metric('answerFirstDirectness', 'Answer-first directness', answerFirst, 8, `${analysis.hasDirectAnswer ? 'The opening answer is 40–100 words and contains a technical fact' : 'The opening answer is missing or too short'}, with ${analysis.first120TokenFacts}/3 front-loaded fact anchors.`, 'Lead with a 40–100 word answer block that resolves the buyer question before background context.'),
    metric('statisticalEntityDensity', 'Statistical entity density', statDensity, 7, `${analysis.metricEntityFacts} metric-plus-technical-entity fact(s) were detected.`, 'Pair named products, standards, or system entities with explicit values and units.'),
    metric('tabularExtractability', 'Tabular extractability', tables, 6, `${analysis.tables.total} table(s), ${analysis.tables.quality} with explicit headers and at least four data rows.`, 'Add a headered comparison matrix with at least four factual rows.'),
    metric('citationGraphAuthority', 'Citation graph authority', citation, 5, `${analysis.authorityLinkCount} distinct authoritative domain(s) are linked inline.`, 'Add at least three attributed links to official standards, OEM, or trade technical sources.'),
    metric('schemaAndAgentParity', 'Schema and agent parity', schema, 5, `${[...analysis.schemaTypes].join(', ') || 'no JSON-LD types'}, SSR ${analysis.hasSsrContent ? 'present' : 'absent'}, llms.txt ${analysis.hasLlmsTxt ? 'present' : 'absent'}, agent Markdown ${analysis.hasAgentMarkdown ? 'present' : 'absent'}.`, 'Ship TechArticle or Article, FAQPage, BreadcrumbList, SSR content, /llms.txt, and agent Markdown together.'),
    metric('faqQueryCoverage', 'FAQ query coverage', faq, 4, `${analysis.faqCount} buyer FAQ pair(s) detected.`, 'Answer at least three concise buyer follow-up questions with direct, verifiable responses.'),
  ];
  const attentionMetrics = [
    metric('attentionSinkFrontLoad', 'Attention-sink front load', frontLoad, 7, `${analysis.first120TokenFacts}/3 required anchors appear in the first 120 tokens.`, 'Move the primary entity, quantitative range, and buyer takeaway into the first 120 tokens.'),
    metric('lostInTheMiddleDefense', 'Lost-in-the-middle defense', middle, 6, `${analysis.middleAnchorCount} structural or numeric anchor(s) were found in the middle 40% of the document.`, 'Place H2 anchors, tables, figures, bold constraints, and numeric facts through the middle of long pages.'),
    metric('ragChunkAtomicity', 'RAG chunk atomicity', chunk, 6, `${Math.round(analysis.optimalChunkRatio * 100)}% of ${analysis.sections.length} section(s) are 100–380 words with a heading and factual payload.`, 'Split walls into headed 100–380 word passages and remove empty stubs.'),
    metric('coreferenceClarity', 'Coreference clarity', coref, 6, `${Math.round(analysis.orphanPronounRatio * 100)}% orphan-pronoun ratio across ${sentences(analysis.rawText).length} sentence(s).`, 'Replace sentence-leading “It/This/They/These/That/Such” with an explicit noun phrase.'),
    metric('crawlerSignalToNoise', 'Crawler signal-to-noise', crawler, 5, `${analysis.signalToNoiseRatio}:1 substantive-to-noise ratio after HTML/script/style stripping.`, 'Keep semantic content server-rendered and reduce boilerplate and code tokens around the article.'),
  ];
  const liftScore = liftMetrics.reduce((sum, item) => sum + item.score, 0);
  const aioScore = aioMetrics.reduce((sum, item) => sum + item.score, 0);
  const attentionScore = attentionMetrics.reduce((sum, item) => sum + item.score, 0);
  const totalScore = liftScore + aioScore + attentionScore;
  const report: BenchmarkReport = {
    subject: analysis.subject,
    mode: analysis.mode,
    totalScore,
    grade: grade(totalScore),
    dimensions: {
      lift: { score: liftScore, max: 35, pct: scorePct(liftScore, 35), metrics: liftMetrics },
      aioGeo: { score: aioScore, max: 35, pct: scorePct(aioScore, 35), metrics: aioMetrics },
      attentionRag: { score: attentionScore, max: 30, pct: scorePct(attentionScore, 30), metrics: attentionMetrics },
    },
    personaReadiness: {
      endClient: Math.round(((valueProp / 8) * 30 + (clarity / 7) * 20 + (urgency / 5) * 15 + (anxiety / 5) * 15 + (answerFirst / 8) * 20)),
      integrator: Math.round(((statDensity / 7) * 25 + (tables / 6) * 20 + (coref / 6) * 20 + (citation / 5) * 20 + (chunk / 6) * 15)),
      procurement: Math.round(((anxiety / 5) * 25 + (relevance / 6) * 20 + (tables / 6) * 15 + (faq / 4) * 15 + (citation / 5) * 15 + (valueProp / 8) * 10)),
    },
    telemetry: {
      wordCount: analysis.wordCount,
      first120TokenFacts: analysis.first120TokenFacts,
      tableCount: analysis.tables.total,
      figureCount: analysis.figures,
      mediaLinkCount: analysis.mediaLinkCount,
      faqCount: analysis.faqCount,
      sectionCount: analysis.sections.length,
      optimalChunkRatio: analysis.optimalChunkRatio,
      orphanPronounRatio: analysis.orphanPronounRatio,
      signalToNoiseRatio: analysis.signalToNoiseRatio,
    },
    humanAttention: attention,
    innflowsNcbc: innflows,
    hallucinationGuard: guard,
    topFixes: [],
  };
  report.topFixes = buildFixes(report);
  if (guard.p0Fix) report.topFixes = [{ priority: 'P0' as const, metricId: 'hallucinationGuard', dimension: 'Hallucination Guard', message: guard.p0Fix, potentialGain: guard.hardRedlines.length }, ...report.topFixes].slice(0, 6);
  return report;
}

export function benchmarkArticle(article: BenchmarkArticleInput): BenchmarkReport {
  const input = normalizeArticle(article);
  const source = [input.title ? `# ${input.title}` : '', input.tldr, input.body].filter(Boolean).join('\n\n');
  const report = benchmarkAnalysis(analyze(source, input, 'article'));
  report.geoGameTheory = evaluateGeoGame(article);
  return report;
}

export function benchmarkHtmlPage(html: string, meta: { url?: string; label?: string; hasLlmsTxt?: boolean; hasAgentMarkdown?: boolean } = {}): BenchmarkReport {
  const title = firstText(...[...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => stripHtml(match[1]!)), ...[...html.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>/gi)].map((match) => stripHtml(match[1]!)));
  const input: NormalizedInput = {
    subject: firstText(meta.label, meta.url, title, 'Untitled HTML page'),
    title,
    tldr: '',
    lead: '',
    body: html,
    html,
    buyerPersona: '',
    geoIntent: '',
    keywordHypothesis: '',
    region: '',
    category: '',
    pillarId: '',
    citations: [],
    figuresReported: 0,
    mediaReported: 0,
    faqsReported: 0,
    tablesReported: 0,
    sectionsReported: 0,
    jsonLd: undefined,
    hasLlmsTxt: meta.hasLlmsTxt === true,
    hasAgentMarkdown: meta.hasAgentMarkdown === true,
  };
  const report = benchmarkAnalysis(analyze(html, input, 'html', meta));
  report.geoGameTheory = evaluateGeoGame({ subject: firstText(meta.label, meta.url, title, 'Untitled HTML page'), html, hasLlmsTxt: meta.hasLlmsTxt, hasAgentMarkdown: meta.hasAgentMarkdown });
  return report;
}

export function benchmarkCorpus(articles: BenchmarkArticleInput[]): CorpusBenchmarkSummary {
  const reports = articles.map(benchmarkArticle);
  const scores = reports.map((report) => report.totalScore).sort((a, b) => a - b);
  const averageScore = scores.length ? round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 0;
  const medianScore = scores.length ? (scores.length % 2 ? scores[(scores.length - 1) / 2]! : round((scores[scores.length / 2 - 1]! + scores[scores.length / 2]!) / 2)) : 0;
  const gradeCounts: Record<BenchmarkGrade, number> = { S: 0, 'A+': 0, A: 0, B: 0, C: 0, D: 0 };
  for (const report of reports) gradeCounts[report.grade] += 1;
  const pillarGroups = new Map<string, BenchmarkReport[]>();
  for (let index = 0; index < reports.length; index += 1) {
    const pillar = firstText(articles[index]!.pillarId, articles[index]!.pillar_id, 'unassigned');
    const group = pillarGroups.get(pillar) ?? [];
    group.push(reports[index]!);
    pillarGroups.set(pillar, group);
  }
  const pillarLeaderboard = [...pillarGroups.entries()].map(([pillarId, group]) => {
    const avg = round(group.reduce((sum, report) => sum + report.totalScore, 0) / group.length);
    return { pillarId, count: group.length, averageScore: avg, averagePct: avg };
  }).sort((a, b) => b.averageScore - a.averageScore || a.pillarId.localeCompare(b.pillarId));
  const ranges = ['0–54', '55–67', '68–77', '78–84', '85–91', '92–100'];
  const scoreDistribution = ranges.map((range) => {
    const [min, max] = range.split('–').map(Number);
    return { range, count: scores.filter((score) => score >= min! && score <= max!).length };
  });
  const metricRows = new Map<string, { label: string; scores: number[]; max: number; failures: number; hint: string }>();
  for (const report of reports) {
    for (const item of [...report.dimensions.lift.metrics, ...report.dimensions.aioGeo.metrics, ...report.dimensions.attentionRag.metrics]) {
      const row = metricRows.get(item.id) ?? { label: item.label, scores: [], max: item.max, failures: 0, hint: item.fixHint ?? '' };
      row.scores.push(item.score);
      if (item.pct < 65) row.failures += 1;
      metricRows.set(item.id, row);
    }
  }
  const weakestSubMetrics = [...metricRows.entries()].map(([metricId, row]) => {
    const average = round(row.scores.reduce((sum, score) => sum + score, 0) / row.scores.length);
    return { metricId, label: row.label, averageScore: average, averagePct: scorePct(average, row.max) };
  }).sort((a, b) => a.averagePct - b.averagePct).slice(0, 8);
  const topFailingChecks = [...metricRows.entries()].map(([metricId, row]) => ({ metricId, count: row.failures, message: row.hint })).sort((a, b) => b.count - a.count || a.metricId.localeCompare(b.metricId)).slice(0, 8);
  const recommendations = weakestSubMetrics.slice(0, 5).map((item) => `Improve ${item.label} first. Corpus average is ${item.averagePct}% with the available evidence.`);
  return {
    articleCount: reports.length,
    totalArticles: reports.length,
    averageScore,
    medianScore,
    gradeCounts,
    pillarLeaderboard,
    scoreDistribution,
    weakestSubMetrics,
    topFailingChecks,
    recommendations,
    reports,
  };
}
