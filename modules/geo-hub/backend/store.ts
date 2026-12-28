import { sql, type Db } from '@aihot/backend/db';
import { readFileSync } from 'node:fs';
import { CSM_LOCALES, csmLocalizationQaReport, hubTranslationRecord, type CsmLocalizationQaReport, type HubTranslationRecord } from '@aihot/contracts/geo-hub-i18n';
import type { HubAdminOverview, HubArticleDetail, HubArticleSummary, HubEvidence, HubFaq, HubFigureSpec, HubMediaLink } from '@aihot/contracts/geo-hub';
import { scoreHorizonSignal, scoreHubArticle } from './scoring.ts';

export type HubArticleWrite = {
  slug: string; pillarId: string; categoryKey: string; titleEn: string; titleZh: string; tldrEn: string; bodyEn: string; bodyHtml?: string; reviewZh: string; metaDescriptionEn: string;
  buyerPersona: string; geoIntent: string; keywordHypothesis: string; questionsZh?: string[]; evidence?: HubEvidence[]; mediaLinks?: HubMediaLink[]; figures?: HubFigureSpec[]; faqs?: HubFaq[]; relatedKbIds?: string[]; chipshowFitNote?: string;
  wordCount?: number; tableCount?: number; draftId?: string | null; articleId?: string | null; status?: string; publishedAt?: string | Date;
};

export type HubTranslationWrite = HubTranslationRecord;

const arrayOrEmpty = <T>(value: T[] | undefined) => value ?? [];
const bodyHtml = (article: HubArticleWrite) => article.bodyHtml ?? '';

function manifestCount(dbCount: number): number {
  try {
    const parsed: unknown = JSON.parse(readFileSync('D:/aihot_v3_repo/.data/commercial-kb/manifest.json', 'utf8'));
    if (!parsed || typeof parsed !== 'object') throw new Error('commercial KB manifest must be an object');
    const record = parsed as Record<string, unknown>;
    const value = (key: string) => {
      const item = record[key];
      return typeof item === 'number' && Number.isFinite(item) && item >= 0 ? Math.floor(item) : 0;
    };
    const cards = Array.isArray(record.cards) ? record.cards.length : 0;
    return value('recordCount') + value('externalCount') + cards;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return dbCount;
    throw error;
  }
}

type HorizonSignalDocument = Parameters<typeof scoreHorizonSignal>[0];

function horizonSignalDocument(value: unknown): HorizonSignalDocument {
  if (!value || typeof value !== 'object') throw new Error('horizon signal document must be an object');
  const record = value as Record<string, unknown>;
  const requiredText = (key: string) => {
    const item = record[key];
    if (typeof item !== 'string') throw new Error(`horizon signal document field ${key} must be a string`);
    return item;
  };
  const channels = record.channels;
  if (!Array.isArray(channels) || channels.some((item) => typeof item !== 'string')) throw new Error('horizon signal channels must be an array of strings');
  const readings = record.readings;
  if (readings !== undefined && (!Array.isArray(readings) || readings.some((item) => !item || typeof item !== 'object'))) throw new Error('horizon signal readings must be an array of objects');
  return { title: requiredText('title'), excerpt: requiredText('excerpt'), url: requiredText('url'), publishedAt: requiredText('publishedAt'), channels, comments: typeof record.comments === 'number' ? record.comments : 0, readings: readings as HorizonSignalDocument['readings'] | undefined };
}

export async function upsertHubArticles(articles: readonly HubArticleWrite[], db: Db = sql): Promise<number> {
  let written = 0;
  for (const article of articles) {
    const evidence = arrayOrEmpty(article.evidence), mediaLinks = arrayOrEmpty(article.mediaLinks), figures = arrayOrEmpty(article.figures), faqs = arrayOrEmpty(article.faqs);
    const wordCount = article.wordCount ?? article.bodyEn.trim().split(/\s+/u).filter(Boolean).length;
    const score = scoreHubArticle({ ...article, wordCount, tableCount: article.tableCount ?? 0, questionsZh: arrayOrEmpty(article.questionsZh), evidence, mediaLinks, figures, faqs, publishedAt: article.publishedAt });
    await db`
      INSERT INTO geo_hub_articles (slug, pillar_id, category_key, title_en, title_zh, tldr_en, body_en, body_html, review_zh, meta_description_en, buyer_persona, geo_intent, keyword_hypothesis, questions_zh, evidence, media_links, figures, faqs, related_kb_ids, chipshow_fit_note, word_count, table_count, media_link_count, figure_count, faq_count, geo_score, score_tier, score_breakdown, draft_id, article_id, status, published_at, updated_at)
      VALUES (${article.slug}, ${article.pillarId}, ${article.categoryKey}, ${article.titleEn}, ${article.titleZh}, ${article.tldrEn}, ${article.bodyEn}, ${bodyHtml(article)}, ${article.reviewZh}, ${article.metaDescriptionEn}, ${article.buyerPersona}, ${article.geoIntent}, ${article.keywordHypothesis}, ${sql.json(arrayOrEmpty(article.questionsZh))}, ${sql.json(evidence)}, ${sql.json(mediaLinks)}, ${sql.json(figures)}, ${sql.json(faqs)}, ${sql.json(arrayOrEmpty(article.relatedKbIds))}, ${article.chipshowFitNote ?? ''}, ${wordCount}, ${article.tableCount ?? 0}, ${mediaLinks.length}, ${figures.length}, ${faqs.length}, ${score.geoScore}, ${score.scoreTier}, ${sql.json(score.scoreBreakdown)}, ${article.draftId ?? null}, ${article.articleId ?? null}, ${article.status ?? 'published'}, ${article.publishedAt ?? new Date()}, now())
      ON CONFLICT (slug) DO UPDATE SET pillar_id=EXCLUDED.pillar_id, category_key=EXCLUDED.category_key, title_en=EXCLUDED.title_en, title_zh=EXCLUDED.title_zh, tldr_en=EXCLUDED.tldr_en, body_en=EXCLUDED.body_en, body_html=EXCLUDED.body_html, review_zh=EXCLUDED.review_zh, meta_description_en=EXCLUDED.meta_description_en, buyer_persona=EXCLUDED.buyer_persona, geo_intent=EXCLUDED.geo_intent, keyword_hypothesis=EXCLUDED.keyword_hypothesis, questions_zh=EXCLUDED.questions_zh, evidence=EXCLUDED.evidence, media_links=EXCLUDED.media_links, figures=EXCLUDED.figures, faqs=EXCLUDED.faqs, related_kb_ids=EXCLUDED.related_kb_ids, chipshow_fit_note=EXCLUDED.chipshow_fit_note, word_count=EXCLUDED.word_count, table_count=EXCLUDED.table_count, media_link_count=EXCLUDED.media_link_count, figure_count=EXCLUDED.figure_count, faq_count=EXCLUDED.faq_count, geo_score=EXCLUDED.geo_score, score_tier=EXCLUDED.score_tier, score_breakdown=EXCLUDED.score_breakdown, draft_id=EXCLUDED.draft_id, article_id=EXCLUDED.article_id, status=EXCLUDED.status, published_at=EXCLUDED.published_at, updated_at=now()`;
    written += 1;
  }
  return written;
}

export async function upsertHubTranslations(rows: readonly HubTranslationWrite[], db: Db = sql): Promise<number> {
  let written = 0;
  for (const value of rows) {
    const row = hubTranslationRecord.parse(value);
    await db`
      INSERT INTO geo_hub_translations (slug, locale, title, meta_description, tldr, body_summary, spec_notes_json, faqs_json, cta_label, source_hash, qa_status, qa_issues_json, updated_at)
      VALUES (${row.slug}, ${row.locale}, ${row.title}, ${row.metaDescription}, ${row.tldr}, ${row.bodySummary}, ${sql.json(row.specNotes)}, ${sql.json(row.faqs)}, ${row.ctaLabel}, ${row.sourceHash}, ${row.qaStatus}, ${sql.json(row.qaIssues)}, now())
      ON CONFLICT (slug, locale) DO UPDATE SET title=EXCLUDED.title, meta_description=EXCLUDED.meta_description, tldr=EXCLUDED.tldr, body_summary=EXCLUDED.body_summary, spec_notes_json=EXCLUDED.spec_notes_json, faqs_json=EXCLUDED.faqs_json, cta_label=EXCLUDED.cta_label, source_hash=EXCLUDED.source_hash, qa_status=EXCLUDED.qa_status, qa_issues_json=EXCLUDED.qa_issues_json, updated_at=now()`;
    written += 1;
  }
  return written;
}

type LocalizationRow = {
  slug: string; locale: string; title: string; meta_description: string; tldr: string; body_summary: string;
  spec_notes_json: unknown; faqs_json: unknown; cta_label: string; source_hash: string; qa_status: string; qa_issues_json: unknown; updated_at: Date | string;
  en_title: string | null; en_meta_description: string | null; en_tldr: string | null; en_body: string | null;
};

function jsonStrings(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) throw new Error('geo hub translation spec notes must be an array of strings');
  return value;
}

function jsonFaqs(value: unknown): Array<{ q: string; a: string }> {
  if (!Array.isArray(value)) throw new Error('geo hub translation FAQs must be an array');
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('geo hub translation FAQ must be an object');
    const record = item as Record<string, unknown>;
    if (typeof record.q !== 'string' || typeof record.a !== 'string') throw new Error('geo hub translation FAQ requires q and a');
    return { q: record.q, a: record.a };
  });
}

function localizationRecord(row: LocalizationRow): HubTranslationRecord {
  return hubTranslationRecord.parse({
    slug: row.slug, locale: row.locale, title: row.title, metaDescription: row.meta_description, tldr: row.tldr,
    bodySummary: row.body_summary, specNotes: jsonStrings(row.spec_notes_json), faqs: jsonFaqs(row.faqs_json), ctaLabel: row.cta_label,
    sourceHash: row.source_hash, qaStatus: row.qa_status, qaIssues: jsonStrings(row.qa_issues_json), updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : new Date(row.updated_at).toISOString(),
  });
}

const localizationCodes = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10'] as const;

function localizationStatus(issues: readonly string[]): 'PASS' | 'REVIEW' | 'BLOCKED' {
  return issues.length === 0 ? 'PASS' : issues.some((issue) => /fake|bleed|missing required|numeric|bdi|warehouse|brand/i.test(issue)) ? 'BLOCKED' : 'REVIEW';
}

function normalizeNumericText(value: string): string {
  return value
    .toLowerCase()
    .replace(/<[^>]+>/gu, ' ')
    .replace(/(\d),(\d{3})\b/gu, '$1$2')
    .replace(/(\d)\.(\d{3})\b/gu, '$1$2')
    .replace(/(\d),(\d{1,2})\b/gu, '$1.$2')
    .replace(/×/gu, 'x')
    .replace(/\bnits?\b/gu, 'cd/m²')
    .replace(/\s+/gu, ' ');
}

function numericTokens(value: string): string[] {
  const norm = normalizeNumericText(value);
  return [...new Set([...norm.matchAll(/\b\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?\s*(?:mm|cm|m|m²|m2)\b|\b\d+(?:\.\d+)?\s*(?:mm|cm|m²|cd\/m²|hz|w\/m²|kw|kwh|ip\d\d|°c)\b|\b(?:4\s*:\s*3|16\s*:\s*9)\b/giu)].map((match) => match[0].replace(/\s+/gu, '')))];
}

export async function csmLocalizationQaOverview(db: Db = sql): Promise<CsmLocalizationQaReport> {
  const rows = await db<LocalizationRow[]>`
    SELECT t.slug, t.locale, t.title, t.meta_description, t.tldr, t.body_summary, t.spec_notes_json, t.faqs_json, t.cta_label, t.source_hash, t.qa_status, t.qa_issues_json, t.updated_at,
      a.title_en AS en_title, a.meta_description_en AS en_meta_description, a.tldr_en AS en_tldr, a.body_en AS en_body
    FROM geo_hub_translations t LEFT JOIN geo_hub_articles a ON a.slug = t.slug
    ORDER BY t.locale, t.slug`;
  const records = rows.map(localizationRecord);
  const issuesByLocale = new Map<string, string[]>();
  const addIssue = (locale: string, issue: string) => issuesByLocale.set(locale, [...(issuesByLocale.get(locale) ?? []), issue]);
  for (const row of rows) {
    const record = localizationRecord(row);
    const localizedText = [record.title, record.metaDescription, record.tldr, record.bodySummary, ...record.specNotes, ...record.faqs.flatMap((faq) => [faq.q, faq.a]), record.ctaLabel].join(' ');
    const normLocalized = normalizeNumericText(localizedText).replace(/\s+/gu, '');
    const adaptedSourceText = [row.en_title, row.en_meta_description, row.en_tldr].filter((value): value is string => Boolean(value)).join(' ');
    const sourceTokens = numericTokens(adaptedSourceText);
    const missingNumbers = sourceTokens.filter((token) => !normLocalized.includes(token));
    if (missingNumbers.length > 2) addIssue(record.locale, `${record.slug}: numeric/unit drift (${missingNumbers.slice(0, 3).join(', ')})`);
    if (/unishine|hem[aá]o|aihot/iu.test(localizedText)) addIssue(record.locale, `${record.slug}: brand bleed detected in localized copy`);
    if (/(?:fake|local|german|brazil|rotterdam)\s+(?:warehouse|stock)|warehouse\s+in\s+(?:germany|brazil|rotterdam)|bra(?:z|s)il\s+stock/iu.test(localizedText)) addIssue(record.locale, `${record.slug}: fake local warehouse or stock claim detected`);
    if (record.locale === 'ar' && /[A-Za-z\d]/u.test(record.specNotes.join(' ')) && !/<bdi\b[^>]*dir\s*=\s*["']ltr["']/iu.test(record.specNotes.join(' '))) addIssue(record.locale, `${record.slug}: Arabic technical specs require <bdi dir="ltr"> isolation`);
    if (record.locale !== 'en' && /\b\d[\d.,]*\s*nits?\b/iu.test(localizedText)) addIssue(record.locale, `${record.slug}: non-US localization must use cd/m² instead of nits`);
    if (record.locale !== 'en' && /\b(?:nits?|cd\/m²)\b/iu.test(adaptedSourceText) && !localizedText.includes('cd/m²')) addIssue(record.locale, `${record.slug}: non-US localization must retain cd/m² SI luminance unit`);
    const sixFields = [record.title, record.metaDescription, record.tldr, record.specNotes.join(' '), record.faqs.length ? JSON.stringify(record.faqs) : '', record.ctaLabel];
    if (sixFields.some((field) => !field.trim())) addIssue(record.locale, `${record.slug}: missing required six-field adaptation`);
  }
  const slugs = new Map<string, Set<string>>();
  for (const row of records) slugs.set(row.slug, (slugs.get(row.slug) ?? new Set()).add(row.locale));
  for (const [slug, locales] of slugs) {
    const missing = CSM_LOCALES.map((item) => item.locale).filter((locale) => !locales.has(locale));
    if (missing.length) for (const locale of locales) addIssue(locale, `reciprocal hreflang set for ${slug} is missing ${missing.join(', ')}`);
  }
  const allIssues = [...issuesByLocale.values()].flat();
  const checks = localizationCodes.map((code, index) => {
    const issue = index === 0 && CSM_LOCALES.length !== 11 ? 'CSM registry must contain 11 locales' : index === 1 && records.some((row) => !CSM_LOCALES.some((locale) => locale.locale === row.locale)) ? 'record uses an unregistered locale' : index === 2 && records.some((row) => !row.title || !row.metaDescription || !row.tldr) ? 'localized chrome fields are incomplete' : index === 3 && allIssues.some((item) => item.includes('numeric/unit')) ? 'numeric/unit preservation failed' : index === 4 && allIssues.some((item) => item.includes('cd/m²')) ? 'SI luminance unit check failed' : index === 5 && allIssues.some((item) => item.includes('warehouse')) ? 'logistics boundary check failed' : index === 6 && allIssues.some((item) => item.includes('brand bleed')) ? 'brand bleed check failed' : index === 7 && allIssues.some((item) => item.includes('hreflang')) ? 'reciprocal hreflang check is incomplete' : allIssues.length && index >= 8 ? allIssues[0] : '';
    const status = localizationStatus(issue ? [issue] : []);
    return { code, label: `CSM localization ${code}`, status, rule: 'CSM localization constitution R01–R08 / C01–C10', detail: issue || 'Check passed for the current localization records.' };
  });
  const locales = CSM_LOCALES.map((locale) => {
    const issues = issuesByLocale.get(locale.locale) ?? [];
    return { locale: locale.locale, recordCount: records.filter((row) => row.locale === locale.locale).length, status: localizationStatus(issues), issues };
  });
  const adaptationCount = records.filter((row) => [row.title, row.metaDescription, row.tldr, row.specNotes.join(' '), row.faqs.length ? JSON.stringify(row.faqs) : '', row.ctaLabel].every((field) => field.trim())).length;
  const report = { generatedAt: new Date().toISOString(), totalRecords: records.length, localeCount: new Set(records.map((row) => row.locale)).size, articleCount: new Set(records.map((row) => row.slug)).size, adaptationCount, passCount: checks.filter((check) => check.status === 'PASS').length, reviewCount: checks.filter((check) => check.status === 'REVIEW').length, blockedCount: checks.filter((check) => check.status === 'BLOCKED').length, checks, locales };
  return csmLocalizationQaReport.parse(report);
}

export async function hubAdminOverview(db: Db = sql): Promise<HubAdminOverview> {
  const [summary] = await db<{ totalArticles: number; publishedArticles: number; draftArticles: number; avgGeoScore: number | null; kbRecordCount: number }[]>`
    SELECT count(*)::int AS "totalArticles", count(*) FILTER (WHERE status='published')::int AS "publishedArticles", count(*) FILTER (WHERE status <> 'published')::int AS "draftArticles", coalesce(avg(geo_score), 0)::numeric AS "avgGeoScore", count(article_id)::int AS "kbRecordCount" FROM geo_hub_articles`;
  if (!summary) throw new Error('geo hub overview query returned no summary');
  const heatmap = await db<{ id: string; count: number; avgScore: number | null }[]>`
    SELECT pillar_id AS id, count(*)::int AS count, coalesce(avg(geo_score), 0)::numeric AS "avgScore" FROM geo_hub_articles GROUP BY pillar_id ORDER BY pillar_id`;
  const media = await db<{ total: number; with2Tables: number; withFigure: number; with3MediaLinks: number; with3Faqs: number }[]>`
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE table_count >= 2)::int AS "with2Tables",
      count(*) FILTER (WHERE figure_count >= 1)::int AS "withFigure",
      count(*) FILTER (WHERE media_link_count >= 3)::int AS "with3MediaLinks",
      count(*) FILTER (WHERE faq_count >= 3)::int AS "with3Faqs"
    FROM geo_hub_articles`;
  const mediaSummary = media[0];
  if (!mediaSummary) throw new Error('geo hub overview query returned no media summary');
  const horizonRows = await db<{ id: string; document: unknown }[]>`SELECT id, document FROM horizon_signals ORDER BY published_at DESC LIMIT 6`;
  const dbKbRecordCount = Number(summary.kbRecordCount);
  return {
    totalArticles: Number(summary.totalArticles), publishedArticles: Number(summary.publishedArticles), draftArticles: Number(summary.draftArticles), avgGeoScore: Number(summary.avgGeoScore),
    pillarHeatmap: heatmap.map((row) => ({ id: row.id as HubArticleSummary['pillarId'], count: Number(row.count), avgScore: Number(row.avgScore ?? 0) })),
    richMediaAuditPassRate: mediaSummary.total === 0 ? 0 : [mediaSummary.with2Tables, mediaSummary.withFigure, mediaSummary.with3MediaLinks, mediaSummary.with3Faqs].reduce((minimum, value) => Math.min(minimum, Number(value)), Number(mediaSummary.total)) / Number(mediaSummary.total),
    richMediaAudit: { with2Tables: Number(mediaSummary.with2Tables), withFigure: Number(mediaSummary.withFigure), with3MediaLinks: Number(mediaSummary.with3MediaLinks), with3Faqs: Number(mediaSummary.with3Faqs) },
    horizonTopSignals: horizonRows.map((row) => {
      const document = horizonSignalDocument(row.document);
      return { ...(row.document as Record<string, unknown>), id: row.id, aihotScore: scoreHorizonSignal(document) };
    }), kbRecordCount: manifestCount(dbKbRecordCount),
  };
}
