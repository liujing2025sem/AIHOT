// Server-side Zero-Hallucination Provenance Verifier & Editorial Gate adapter.
// Reuses lib/http-fetch.ts guardedFetch (SSRF guard + per-redirect checks), enforces exact HTTP 200,
// detects Soft-404s, computes content SHA-256, and bridges P1-P5 BLOCKs into every editorial exit.
import { spawnSync } from 'node:child_process';
import { load } from 'cheerio';
import { renderReviewedBody, renderedCitations } from '../studio/studio-reviewed-html.ts';
import { contentDocument, UnavailablePageError } from '../lib/page-content.ts';
import type { SourceRow } from '../sources/types.ts';
import type { PublicationDate } from '../sources/dates.ts';
import { detailPublicationDate } from '../sources/web-list.ts';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { classifyNewsKind, windowDaysFor } from '@aihot/industry/news-eligibility';
import type { ActivePackManifest } from '@aihot/contracts/industry-pack';
import {
  evaluateProvenanceDocument,
  inspectCanonicalSourceUrl,
  inspectSourceHttpAndContent,
  scanDecodedPii,
  type ProvenanceDocumentInput,
  type ProvenanceFinding,
  type ProvenanceVerdict,
  type SourceReceiptInput,
  type StructuredEndpointSnapshot,
  type TrustedLabReceipt,
} from '@aihot/contracts/provenance';
import type { EditorialDraft, Finding, Packet } from '@aihot/contracts/studio-handoff';
import { guardedFetch, type GuardedResponse } from '../lib/http-fetch.ts';
import { sha256 } from '../lib/ids.ts';

type LiveFailure = {
  ok: false;
  url: string;
  canonicalUrl: string | null;
  locator: string | null;
  httpStatus: number | null;
  contentType: string | null;
  pageTitle: string | null;
  bodyTextExcerpt: string;
  contentSha256: string | null;
  editorialVerifiedAt: string;
  errorCode: string;
  reasonZh: string;
  repairZh: string;
};

type LiveDocument = {
  ok: true;
  url: string;
  canonicalUrl: string;
  locator: string | null;
  httpStatus: 200;
  contentType: string;
  pageTitle: string;
  bodyText: string;
  pageText: string;
  sourceDate: PublicationDate;
  bodyTextExcerpt: string;
  contentSha256: string;
  editorialVerifiedAt: string;
  errorCode: null;
  reasonZh: null;
  repairZh: null;
};

export type LiveSourceVerificationReceipt = LiveFailure | LiveDocument;

const compact = (text: string) => text.replace(/\s+/g, ' ').trim();

// Poppler decodes PDF font maps and preserves physical page boundaries as form feeds.
// No shell, filesystem staging, or scan of the compressed bytes for printable strings.
function extractDocument(res: GuardedResponse, contentType: string, locator: string | null, config: SourceRow['config']) {
  const undated = { publishedAt: null, publicationTime: null };
  if (/^application\/pdf\b/i.test(contentType)) {
    if (res.body.subarray(0, 5).toString('ascii') !== '%PDF-') throw new Error('PDF 响应缺少文件标记');
    const parsed = spawnSync('pdftotext', ['-enc', 'UTF-8', '-', '-'], {
      input: res.body, encoding: 'utf8', windowsHide: true, maxBuffer: 12 * 1024 * 1024, timeout: 20_000,
    });
    if (parsed.error) throw parsed.error;
    if (parsed.status !== 0) throw new Error('PDF 无法解析，请核对文件、加密状态与 Poppler');
    const pages = parsed.stdout.trimEnd().split('\f').map(compact);
    const bodyText = compact(pages.join(' '));
    const page = locator?.match(/^#page=([1-9]\d*)(?:&|$)/i);
    if (locator && !page) throw new Error('PDF 定位应指定物理页码');
    const pageText = page ? pages[Number(page[1]) - 1] : bodyText;
    if (!pageText) throw new Error('指定页不存在或没有可核对的文字');
    return { pageTitle: pages[0]!.slice(0, 200), bodyText, pageText, sourceDate: undated };
  }
  const raw = res.text();
  if (!/html/i.test(contentType)) {
    const bodyText = compact(raw);
    return { pageTitle: bodyText.slice(0, 140), bodyText, pageText: bodyText, sourceDate: undated };
  }
  const $ = load(raw);
  const pageTitle = compact($('title').first().text());
  const sourceDate = detailPublicationDate(config, $, contentDocument(raw), raw);
  $('script,style,noscript,template,svg,nav,footer,[hidden]').remove();
  $('p,li,br,th,td,tr,div,h1,h2,h3,h4,section,article').each((_, el) => { $(el).after(' '); });
  const main = $('main,[role="main"]').first();
  const bodyText = compact((main.length ? main : $('body')).text());
  return { pageTitle, bodyText, pageText: bodyText, sourceDate };
}

/** The fingerprint, extracted text, title and redirect chain all belong to one response. */
export async function verifyLiveSourceUrl(
  rawUrl: string,
  opts: {
    fetcher?: (url: string, options?: Parameters<typeof guardedFetch>[1]) => Promise<GuardedResponse>;
    pack?: ActivePackManifest;
    sourceConfig?: SourceRow['config'];
    now?: Date;
    timeoutMs?: number;
  } = {},
): Promise<LiveSourceVerificationReceipt> {
  const policies = (opts.pack ?? ACTIVE_PACK).slot3Sources.registeredCmsQueryKeys;
  const first = inspectCanonicalSourceUrl(rawUrl, policies);
  const fail = (errorCode: string, reasonZh: string, repairZh: string, res?: GuardedResponse): LiveFailure => ({
    ok: false, url: rawUrl, canonicalUrl: res?.url ?? (first.ok ? first.canonicalUrl : null),
    locator: first.ok ? first.locator : null, httpStatus: res?.status ?? null,
    contentType: res?.headers.get('content-type') ?? null, pageTitle: null,
    bodyTextExcerpt: '', contentSha256: res ? sha256(res.body) : null,
    editorialVerifiedAt: (opts.now ?? new Date()).toISOString(), errorCode, reasonZh, repairZh,
  });
  if (!first.ok) return fail(first.code, first.reasonZh, first.repairZh);
  let res: GuardedResponse;
  try {
    res = await (opts.fetcher ?? guardedFetch)(first.canonicalUrl, {
      timeoutMs: opts.timeoutMs ?? 20_000, maxBytes: 12 * 1024 * 1024, maxRedirects: 5,
      validateRedirect: next => {
        const hop = inspectCanonicalSourceUrl(next.href, policies);
        if (!hop.ok) throw new Error(hop.code + ': ' + hop.reasonZh);
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = /^(PROXY_REDIRECT_URL_FORBIDDEN|HOMEPAGE_NOT_SOURCE|NON_SPECIFIC_URL):/.exec(message)?.[1];
    return fail(code ?? 'FETCH_FAILED', '无法核验信源链接。' + message.slice(0, 160), '检查实际可达的官方内容页，核验前退回待核。');
  }
  const final = inspectCanonicalSourceUrl(res.url, policies);
  if (!final.ok) return fail(final.code, final.reasonZh, final.repairZh, res);
  const contentType = res.headers.get('content-type')?.trim();
  if (!contentType || res.truncated) return fail('UNSUPPORTED_CONTENT_TYPE', '缺少媒体类型或响应被截断。', '请提供完整原文。', res);
  const headers = { url: final.canonicalUrl, http_status: res.status, content_type: contentType };
  const status = inspectSourceHttpAndContent(headers);
  if (!status.ok) return fail(status.code, status.reasonZh, status.repairZh, res);
  let doc: ReturnType<typeof extractDocument>;
  try {
    doc = extractDocument(res, contentType, first.locator, opts.sourceConfig ?? {});
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof UnavailablePageError) {
      return fail(/\b(?:404|410|not found|gone)\b/i.test(message) ? 'SOFT_404_DETECTED' : 'FETCH_FAILED',
        '原文不可用。' + message.slice(0, 150), '请核实原文地址与访问权限。', res);
    }
    return fail('UNSUPPORTED_CONTENT_TYPE', '原文解析失败。' + message.slice(0, 150), '检查源文件、PDF 页码及 pdftotext 安装。', res);
  }
  const check = inspectSourceHttpAndContent({ ...headers, page_title: doc.pageTitle, body_text: doc.bodyText });
  if (!check.ok) return fail(check.code, check.reasonZh, check.repairZh, res);
  if (!doc.pageTitle) return fail('SOFT_404_DETECTED', '页面没有可核对的标题。', '请核对原文页面。', res);
  return {
    ok: true, url: rawUrl, canonicalUrl: final.canonicalUrl, locator: first.locator, httpStatus: 200,
    contentType, ...doc, bodyTextExcerpt: doc.bodyText.slice(0, 1200), contentSha256: sha256(res.body),
    editorialVerifiedAt: (opts.now ?? new Date()).toISOString(), errorCode: null, reasonZh: null, repairZh: null,
  };
}

/** Map provenance findings into Studio's UTF-16 editorial Finding[] contract (preserving title_en / meta_description_en / body_en locations). */
export function toEditorialFindings(draft: EditorialDraft, findings: readonly ProvenanceFinding[], enOnly = false): Finding[] {
  const mapped: Finding[] = [];
  const fields = ['title_en','title_zh','meta_description_en','body_en','review_zh'] as const;
  let cursor = 0;
  const sections = fields.flatMap(field => {
    if (!draft[field] || (enOnly && field.endsWith('_zh'))) return [];
    if (cursor) cursor += field === 'review_zh' && draft.body_en ? 2 : 1;
    const start = cursor;
    cursor += draft[field].length;
    return [{field,start,end:cursor}];
  });
  // Decoding changes offsets. Keep only a synthetic, masked span for each affected field.
  const privateFields = findings.some(f => f.code === 'PII_LEAKAGE_DETECTED')
    ? sections.flatMap(({field}) => scanDecodedPii(draft[field]).map(({kind}) => ({field, quote:`[REDACTED_PII:${kind}]`}))) : [];
  for (const f of findings) {
    const reason = `[${f.code}] ${f.reasonZh}（修复：${f.repairZh}）`;
    if (f.code === 'PII_LEAKAGE_DETECTED') {
      const index = privateFields.findIndex(item => item.quote === f.quote);
      const field = index < 0 ? 'body_en' : privateFields.splice(index,1)[0].field;
      mapped.push({ruleId:f.ruleId, severity:'BLOCK', field,
        start:0, end:f.quote.length, quote:f.quote, reason});
      continue;
    }
    const pushForField = (field: typeof fields[number], idx: number, quoteLen: number) => {
      const text = draft[field];
      const start = idx >= 0 ? idx : 0;
      const end = idx >= 0 ? idx + quoteLen : Math.min(text.length, Math.max(1, Math.min(180, text.length)));
      mapped.push({
        ruleId: f.ruleId,
        severity: f.severity,
        field,
        start,
        end: Math.max(start, end),
        quote: text.slice(start, Math.max(start, end)) || f.quote,
        reason,
      });
    };
    // The same value can be valid for one model and false for the next. Keep each exact source span.
    const section = f.field === 'body' && f.quote && sections.find(s => f.start >= s.start && f.end <= s.end &&
      draft[s.field].slice(f.start - s.start,f.end - s.start) === f.quote);
    if (section) {
      pushForField(section.field, f.start - section.start, f.end - f.start);
      continue;
    }
    if (f.field === 'title_en' || f.field === 'meta_description_en') {
      const idx = f.quote ? draft[f.field].indexOf(f.quote) : -1;
      pushForField(f.field, idx, f.quote.length);
      continue;
    }
    const q = f.quote;
    const titleIdx = q ? draft.title_en.indexOf(q) : -1;
    const metaIdx = q ? draft.meta_description_en.indexOf(q) : -1;
    const bodyIdx = q ? draft.body_en.indexOf(q) : -1;
    let matchedAny = false;
    if (titleIdx >= 0) { pushForField('title_en', titleIdx, q.length); matchedAny = true; }
    if (metaIdx >= 0) { pushForField('meta_description_en', metaIdx, q.length); matchedAny = true; }
    if (bodyIdx >= 0) { pushForField('body_en', bodyIdx, q.length); matchedAny = true; }
    if (!matchedAny) pushForField('body_en', -1, 0);
  }
  return mapped;
}

/** Run the authoritative provenance gate over the complete final draft (including corrections & upgrade fragments). */
export function evaluateDraftProvenance(
  packet: Packet,
  draft: EditorialDraft,
  opts: {
    pack?: ActivePackManifest;
    trustedLabReceipts?: readonly TrustedLabReceipt[];
    structuredEndpoints?: readonly StructuredEndpointSnapshot[];
    structuredSyncChecks?: readonly { key: string; expectedValue: string; forbiddenStaleValues?: readonly string[] }[];
    extraSources?: readonly SourceReceiptInput[];
    reviewLanguage?: 'zh' | 'en';
  } = {},
): ProvenanceVerdict {
  const pack = opts.pack ?? ACTIVE_PACK;
  const primary = packet.articles.find(a => a.binding.article_id === draft.source.article_id);
  const briefEvent = packet.brief?.events.find(e => e.article_id === draft.source.article_id);
  const verifiedAt = primary?.binding.editorial_verified_at ?? null;
  const windowDays = windowDaysFor(classifyNewsKind({
    title: primary?.title ?? draft.title_en,
    bodyText: primary?.body_text,
    versionSource: briefEvent?.date_basis === 'observed_version',
  }));
  const sources: SourceReceiptInput[] = [
    ...packet.articles.map(a => ({
      url: a.binding.url,
      publisher: a.source_name,
      body_text: a.body_text ?? undefined,
      // Only attach draft.evidence quotes that belong to this article's body_text so cross-article quotes don't false-flag.
      anchor_quotes: draft.evidence.map(e => e.quote).filter(q => (a.body_text ?? '').includes(q)),
      content_sha256: a.binding.content_sha256,
      source_published_at: a.binding.published_at ?? 'UNKNOWN',
      editorial_verified_at: a.binding.editorial_verified_at ?? undefined,
    })),
    ...(opts.extraSources ?? []),
  ];
  const enOnly = opts.reviewLanguage === 'en';
  const docInput: ProvenanceDocumentInput = {
    title: enOnly ? draft.title_en : [draft.title_en, draft.title_zh].filter(Boolean).join('\n'),
    body: enOnly ? draft.body_en : [draft.body_en, draft.review_zh].filter(Boolean).join('\n\n'),
    metaDescription: draft.meta_description_en,
    renderedCitations: /[<\[]/.test(draft.body_en) ? renderedCitations(load(renderReviewedBody(draft.body_en), {}, false)) : [],
    sources,
    primarySourceUrl: draft.source.url,
    claimedSourcePublishedAt: draft.source.published_at,
    editorialVerifiedAt: verifiedAt,
    evaluationAt: new Date().toISOString(),
    windowDays,
    dateBasis: briefEvent?.date_basis ?? null,
    observedVersionAt: briefEvent?.observed_version_at ?? null,
    targetSite: packet.writing?.site ?? null,
    pack,
    trustedLabReceipts: opts.trustedLabReceipts,
    structuredEndpoints: opts.structuredEndpoints,
    structuredSyncChecks: opts.structuredSyncChecks,
  };
  return evaluateProvenanceDocument(docInput);
}

/**
 * Unconditional provenance checks enforced across editorial-gate (including unmasked upgrade fragments)
 * and publishing/corrections (F6, F9, F10, F11, B02, B03): never drops P1-P5 BLOCK findings.
 */
export function editorialProvenanceFindings(
  packet: Packet,
  draft: EditorialDraft,
  opts: {
    trustedLabReceipts?: readonly TrustedLabReceipt[];
    pack?: ActivePackManifest;
    reviewLanguage?: 'zh' | 'en';
  } = {},
): Finding[] {
  const pack = opts.pack ?? ACTIVE_PACK;
  const verdict = evaluateDraftProvenance(packet, draft, {
    pack,
    trustedLabReceipts: opts.trustedLabReceipts,
    reviewLanguage: opts.reviewLanguage,
  });
  const engineerConfirmed = packet.pitch?.engineer.mode === 'engineer' && packet.pitch.engineer.answers.length > 0;
  const applicable = verdict.findings.filter(f => !engineerConfirmed || f.code !== 'ENGINEERING_SIGNOFF_UNVERIFIED');
  return toEditorialFindings(draft, applicable, opts.reviewLanguage === 'en');
}
