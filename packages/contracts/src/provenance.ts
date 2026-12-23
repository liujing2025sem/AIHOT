// Browser-safe Zero-Hallucination Provenance, Dual-Freshness & Compliance Gate contract.
// Single authoritative decision schema shared by editorial review, publishing, exports,
// public projections, and single-source AI Studio sandbox verification.
import { z } from 'zod';
import { unsupportedClaims } from './claim-evidence.ts';
export { extractScopedVersions } from './claim-evidence.ts';
import { evaluatePackRedlines, type ActivePackManifest } from './industry-pack.ts';

export const PROVENANCE_GATE_VERSION = 'aihot-provenance-gate/1' as const;

export const PROVENANCE_ERROR_CODES = [
  'NON_SPECIFIC_URL',
  'HOMEPAGE_NOT_SOURCE',
  'PROXY_REDIRECT_URL_FORBIDDEN',
  'SOFT_404_DETECTED',
  'FABRICATED_SOURCE_DATE',
  'UNANCHORED_SPEC_OR_VERSION',
  'MUTUAL_EXCLUSION_CONTRADICTION',
  'UNVERIFIED_FIRST_PARTY_MEASUREMENT',
  'PACK_REDLINE_VIOLATION',
  'ENGINEERING_SIGNOFF_UNVERIFIED',
  'STRUCTURED_SYNC_DRIFT',
  'UNVERIFIED_ABSOLUTE_CLAIM',
  'PII_LEAKAGE_DETECTED',
  'CROSS_BRAND_CONTAMINATION',
  'EVIDENCE_EXPIRED_OR_REVOKED',
  'UNSUPPORTED_CONTENT_TYPE',
] as const;
export type ProvenanceErrorCode = (typeof PROVENANCE_ERROR_CODES)[number];
export type ProvenanceRuleId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

export const dualFreshnessSchema = z.object({
  source_published_at: z.union([
    z.literal('UNKNOWN'),
    z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/),
  ]),
  source_date_precision: z.enum(['exact', 'day', 'unknown']),
  source_date_basis: z.enum(['published', 'observed_version', 'unknown']).optional(),
  observed_version_at: z.union([
    z.null(),
    z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/),
  ]).optional(),
  editorial_verified_at: z.union([z.literal('UNKNOWN'), z.iso.datetime({ offset: true })]),
  freshness_class: z.enum(['current_news', 'historical_reference', 'evergreen_spec', 'regulatory_standard']),
  is_current_news: z.boolean(),
  window_days: z.number().int().positive().optional(),
}).strict();
export type DualFreshness = z.infer<typeof dualFreshnessSchema>;

export const sourceReceiptSchema = z.object({
  url: z.string().min(1),
  canonical_url: z.string().min(1).optional(),
  locator: z.string().nullable().optional(),
  publisher: z.string().trim().min(1).max(160).optional(),
  http_status: z.number().int().min(100).max(599).optional(),
  content_type: z.string().optional(),
  page_title: z.string().optional(),
  body_text: z.string().optional(),
  anchor_quotes: z.array(z.string().min(1)).default([]),
  content_sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  source_published_at: z.string().nullable().optional(),
  editorial_verified_at: z.string().optional(),
  expires_at: z.string().nullable().optional(),
  revoked_at: z.string().nullable().optional(),
  exclusions: z.array(z.object({
    termA: z.string().min(1),
    termB: z.string().min(1),
    anchorQuote: z.string().min(4),
  }).strict()).optional(),
}).strict();
export type SourceReceiptInput = z.input<typeof sourceReceiptSchema>;

export type TrustedLabReceipt = {
  receiptId: string;
  entity: string;
  metric: string;
  value: string;
  method: string;
  sample: string;
  conditions: string;
  market: string;
  publicAllowed: boolean;
  verifiedAt: string;
  expiresAt?: string | null;
  revokedAt?: string | null;
};

export type StructuredEndpointSnapshot = {
  path: string;
  content: string;
  keyValues?: Record<string, string | number | boolean | null>;
};

export type ProvenanceFinding = {
  ruleId: ProvenanceRuleId;
  code: ProvenanceErrorCode;
  severity: 'BLOCK' | 'WARN';
  field: string;
  start: number;
  end: number;
  quote: string;
  reasonZh: string;
  repairZh: string;
  sourceUrl?: string;
};

export type ProvenanceVerdict = {
  version: typeof PROVENANCE_GATE_VERSION;
  verdict: 'PASS' | 'BLOCK' | 'HOLD';
  blocked: boolean;
  findings: ProvenanceFinding[];
  dualFreshness: DualFreshness;
};

export type CmsQueryPolicy = {
  readonly allowedPaths: readonly string[];
  readonly requiredKeys: readonly string[];
  readonly uniqueKeys?: readonly string[];
};

const PROXY_REDIRECT_HOSTS = [
  /^vertexaisearch\.cloud\.google\.com$/i, /^(?:www\.)?google\.[a-z.]+$/i,
  /^news\.google\.com$/i, /^(?:www\.)?bing\.com$/i, /^(?:www\.)?baidu\.com$/i,
  /^(?:www\.)?duckduckgo\.com$/i, /^search\.yahoo\.com$/i, /^(?:www\.)?yandex\.[a-z.]+$/i,
  /^r\.jina\.ai$/i, /^t\.co$/i, /^bit\.ly$/i, /^tinyurl\.com$/i,
];
const PROXY_REDIRECT_PATH_RE = /\/grounding-api-redirect\/|\/url\b|\/search\b|\/s\b|\/ck\/a\b|\/rss\/articles\//i;
const TRACKING_PARAM_RE = /^(?:utm_[a-z0-9_]+|fbclid|gclid|msclkid|spm|ref|source|token|share_id|from)$/i;
const GENERIC_ROOT_OR_INDEX_RE = /^\/(?:(?:[a-z]{2}(?:-[a-z]{2,4})?)\/?)?(?:index\.(?:html?|php|aspx?)|default\.(?:html?|aspx?)|home\/?)?$/i;
const GENERIC_DETAIL_STUB_RE = /^\/(?:detail|products?|downloads?|articles?|news|page)(?:\.html?)?\/?$/i;
const SOFT_404_TITLE_RE = /\b404\b|not\s+found|page\s+not\s+found|页面不存在|页面未找到|找不到该页面|抱歉.*不存在|error\s+404/i;
const SOFT_404_BODY_RE = /\b(?:404\s+not\s+found|page\s+(?:could\s+)?not\s+(?:be\s+)?found|the\s+requested\s+url\s+was\s+not\s+found|error\s+404)\b|404\s*[-–—]\s*页面未找到|抱歉，?您访问的页面不存在|页面不存在或已删除/i;
const FIRST_PARTY_MEASUREMENT_RE = /(?:(?:我们|我司|本站|本公司|实验室)?实测(?:显示|数据|结果|耗时|延迟|亮度|功耗|解读)?|\b(?:we|our\s+(?:lab|laboratory|team|engineers?))\s+(?:measured|tested|benchmarked|recorded|verified\s+in\s+the\s+lab)\b)/gi;
const DEGENERATE_SHA_RE = /^([0-9a-f])\1{63}$/i;

export type UrlInspectionResult =
  | { ok: true; canonicalUrl: string; locator: string | null; hostname: string }
  | { ok: false; code: 'NON_SPECIFIC_URL' | 'HOMEPAGE_NOT_SOURCE' | 'PROXY_REDIRECT_URL_FORBIDDEN'; reasonZh: string; repairZh: string };

const urlErr = (code: 'NON_SPECIFIC_URL' | 'HOMEPAGE_NOT_SOURCE' | 'PROXY_REDIRECT_URL_FORBIDDEN', reasonZh: string, repairZh: string): UrlInspectionResult =>
  ({ ok: false, code, reasonZh, repairZh });

export function decodeRepeated(text: string): string {
  let decoded = text;
  for (let i = 0; i < 4; i++) {
    const next = decoded.replace(/(?:%[0-9a-f]{2})+/gi, seg => { try { return decodeURIComponent(seg); } catch { return seg; } });
    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}


/** Single authoritative validity check for evidence expiry and revocation (F12). Fails closed on malformed dates. */
export function isEvidenceValidAt(record: { expires_at?: string | null; revoked_at?: string | null }, now: Date | string = new Date()): boolean {
  if (record.revoked_at) return false;
  if (record.expires_at === null || record.expires_at === undefined || record.expires_at === '') return true;
  const parsedExp = parseIsoCalendar(record.expires_at);
  if (!parsedExp) return false;
  const nowMs = now instanceof Date ? now.getTime() : parseIsoCalendar(now)?.ms;
  if (nowMs === undefined) return false;
  if (!Number.isFinite(nowMs)) return false;
  // Date-only YYYY-MM-DD expiry remains valid through the end of that UTC calendar day (matches publication/scope.ts).
  const expMs = parsedExp.precision === 'day' ? parsedExp.ms + 86_400_000 - 1 : parsedExp.ms;
  return expMs >= nowMs;
}

/** Inspect a source citation URL against Veto-1 laws & Gate 1 F6 rules. */
export function inspectCanonicalSourceUrl(rawInput: string, cmsPolicies: Readonly<Record<string, CmsQueryPolicy>> = {}): UrlInspectionResult {
  const raw = rawInput.trim();
  if (!raw) return urlErr('NON_SPECIFIC_URL', '缺少可点击的原始信源超链接。', '补充具体文章/产品/文档页的 HTTPS 直链，找不到则标记待核/退回。');
  const parsed = URL.parse(raw);
  if (!parsed || !/^https?:\/\//i.test(raw) || !parsed.hostname.includes('.') || parsed.username || parsed.password) {
    return urlErr('NON_SPECIFIC_URL', '信源链接格式无效或包含凭据信息。', '提供不含账号密码的公开 HTTPS 内容页直链。');
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const decodedHref = decodeRepeated(parsed.href);
  const decodedPath = decodeRepeated(parsed.pathname || '/');
  if (/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect/i.test(decodedHref)
      || (PROXY_REDIRECT_HOSTS.some(re => re.test(host)) && (
        ['r.jina.ai', 't.co', 'bit.ly', 'tinyurl.com', 'duckduckgo.com', 'www.duckduckgo.com'].includes(host)
        || PROXY_REDIRECT_PATH_RE.test(decodedPath)
        || (parsed.searchParams.has('q') && /(?:google|bing|baidu|yahoo|yandex)/i.test(host))
      ))) {
    return urlErr('PROXY_REDIRECT_URL_FORBIDDEN', '禁止将搜索结果或中转跳转链接作为正式信源。', '核对最终落地的具体原文直链。');
  }
  if (parsed.protocol !== 'https:' || /^(?:\d+\.){3}\d+$/.test(host) || /\.(?:localhost|local|internal)$/.test(host)) {
    return urlErr('NON_SPECIFIC_URL', '原文需要公开域名下的 HTTPS 直链。', '使用公开机构的正式域名和内容页。');
  }
  if (/[?&](?:access[_-]?token|token|sig(?:nature)?|api[_-]?key|password|secret)=/i.test(decodedHref)) {
    return urlErr('NON_SPECIFIC_URL', '来源链接包含临时凭据。', '请提供无需登录的公开原文直链。');
  }
  const locator = parsed.hash && parsed.hash.length > 1 ? parsed.hash : null;
  const pathname = decodedPath.replace(/\/{2,}/g, '/');
  const keyCounts = new Map<string, number>();
  for (const [k] of parsed.searchParams) {
    const lk = k.toLowerCase();
    keyCounts.set(lk, (keyCounts.get(lk) ?? 0) + 1);
    if (keyCounts.get(lk)! > 1) return urlErr('NON_SPECIFIC_URL', `信源链接包含重复查询参数（${k}），无法唯一确定目标文档。`, '清理重复参数，保留唯一可定位目标页面的规范直链。');
  }
  const meaningfulParams = [...parsed.searchParams.entries()].filter(([k, v]) => !TRACKING_PARAM_RE.test(k) && v.trim().length > 0);
  const policy = cmsPolicies[host] ?? cmsPolicies[host.replace(/^www\./, '')];
  if (policy && policy.allowedPaths.some(p => p.toLowerCase() === pathname.toLowerCase())) {
    const nonEmptyKeysLower = new Set(meaningfulParams.map(([k]) => k.toLowerCase()));
    const missing = policy.requiredKeys.filter(req => !nonEmptyKeysLower.has(req.toLowerCase()));
    if (missing.length > 0 || meaningfulParams.length === 0) {
      return urlErr('HOMEPAGE_NOT_SOURCE', `CMS 动态页面缺少非空文档标识参数（缺少或为空：${missing.join(', ') || 'id'}）。`, '补全目标产品或下载条目的完整非空 CMS 参数直链并核验页面正文。');
    }
  } else {
    // Homepage / root / index / locale landing pages are NEVER valid primary content sources, even with arbitrary query params (?foo=1).
    if (GENERIC_ROOT_OR_INDEX_RE.test(pathname)) {
      return urlErr('HOMEPAGE_NOT_SOURCE', `信源链接指向官网首页或语言根目录（${parsed.origin}${pathname}），不得敷衍冒充具体出处。`, '补充具体新闻页、规格页或官方 PDF 文档直链，否则标记待核/退回。');
    }
    if (GENERIC_DETAIL_STUB_RE.test(pathname) && meaningfulParams.length === 0) {
      return urlErr('HOMEPAGE_NOT_SOURCE', '信源链接指向通用详情/下载入口且缺少有效文档标识参数。', '替换为永久可访问的具体内容页规范直链。');
    }
    if (/\/download\b/i.test(pathname) && parsed.searchParams.size > 0 && meaningfulParams.length === 0) {
      return urlErr('HOMEPAGE_NOT_SOURCE', '信源链接仅包含追踪/临时令牌参数，缺少具体内容文档身份。', '替换为永久可访问的具体内容页规范直链。');
    }
  }
  const clean = new URL(parsed.href);
  clean.hash = '';
  for (const key of [...clean.searchParams.keys()]) if (TRACKING_PARAM_RE.test(key)) clean.searchParams.delete(key);
  clean.searchParams.sort();
  return { ok: true, canonicalUrl: clean.href, locator, hostname: host };
}

/** Detect Soft-404 (HTTP 200 with 404/not-found shell or nav-padded 404 body) and non-200 responses (P-04). */
export function inspectSourceHttpAndContent(receipt: {
  http_status?: number; content_type?: string; page_title?: string; body_text?: string; url: string;
}): { ok: true } | { ok: false; code: 'SOFT_404_DETECTED' | 'UNSUPPORTED_CONTENT_TYPE'; reasonZh: string; repairZh: string } {
  if (receipt.http_status !== undefined && receipt.http_status !== 200) {
    return { ok: false, code: 'SOFT_404_DETECTED', reasonZh: `信源链接返回 HTTP ${receipt.http_status}（要求严格 HTTP 200）。`, repairZh: '确认一手页面是否已迁移或下架；不可访问则标记待核/退回，严禁继续出稿。' };
  }
  if (receipt.content_type && !/^(?:text\/html|application\/xhtml\+xml|application\/pdf|text\/plain|application\/json)\b/i.test(receipt.content_type.trim())) {
    return { ok: false, code: 'UNSUPPORTED_CONTENT_TYPE', reasonZh: `信源返回了不支持校验的媒体类型：${receipt.content_type}。`, repairZh: '提供可提取正文的官方 HTML 或 PDF 文档直链。' };
  }
  const title = (receipt.page_title ?? '').trim();
  const body = (receipt.body_text ?? '').trim();
  if (title && SOFT_404_TITLE_RE.test(title)) {
    return { ok: false, code: 'SOFT_404_DETECTED', reasonZh: `检测到 Soft-404 假 200 页面（页面标题为“${title.slice(0, 60)}”）。`, repairZh: '该链接实际为失效页或 404 壳页，请查找真实有效的一手内容页或退回待核。' };
  }
  if (receipt.body_text !== undefined) {
    const meaningful = body.replace(/\s+/g, ' ').trim();
    const blankLiveShell = receipt.http_status !== undefined && meaningful.length < 40;
    const headLead = meaningful.slice(0, 600);
    const has404Line = body.split(/\r?\n/).some(line => {
      const t = line.trim();
      return t.length > 0 && t.length <= 140 && SOFT_404_BODY_RE.test(t);
    });
    const explicitSoft404 = SOFT_404_BODY_RE.test(headLead) || has404Line;
    if (blankLiveShell || explicitSoft404) {
      return { ok: false, code: 'SOFT_404_DETECTED', reasonZh: '检测到 Soft-404 假 200 或空白正文外壳（未提取到有效一手正文内容）。', repairZh: '核对链接是否跳转至空白壳页或 404 提示页，必须提供含有效正文的直链。' };
    }
  }
  return { ok: true };
}

function parseIsoCalendar(value: string | null | undefined): { ms: number; precision: 'day' | 'exact'; day: string } | null {
  if (!value || typeof value !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/.exec(value.trim());
  if (!m) return null;
  const day = m[1]!;
  const cal = Date.parse(`${day}T00:00:00Z`);
  if (m[2] === '24' || !Number.isFinite(cal) || new Date(cal).toISOString().slice(0, 10) !== day) return null;
  const ms = Date.parse(m[2] ? value.trim() : `${day}T00:00:00Z`);
  return Number.isFinite(ms) ? { ms, precision: m[2] ? 'exact' : 'day', day } : null;
}

/** Strictly separate source_published_at (UNKNOWN if absent), observed_version_at, editorial_verified_at and evaluationAt (P-05, D1, F7, F8). */
export function evaluateDualFreshness(input: {
  rawSourcePublishedAt: string | null | undefined;
  claimedSourcePublishedAt?: string | null;
  editorialVerifiedAt: string | null | undefined;
  evaluationAt?: string | null;
  dateBasis?: 'published' | 'observed_version' | null;
  observedVersionAt?: string | null;
  draftText?: string;
  windowDays?: number;
  requireVerified?: boolean;
  isManualRevision?: boolean;
}): { dualFreshness: DualFreshness; findings: ProvenanceFinding[] } {
  const findings: ProvenanceFinding[] = [];
  const rawVerified = input.editorialVerifiedAt?.trim() || null;
  const verified = rawVerified && rawVerified !== 'UNKNOWN' ? parseIsoCalendar(rawVerified) : null;
  const hasVerified = Boolean(verified && verified.precision === 'exact');
  const evalClock = input.evaluationAt ? parseIsoCalendar(input.evaluationAt) : verified;
  const evidenceClock = verified && evalClock && verified.ms < evalClock.ms ? verified : evalClock;
  const windowDays = input.windowDays ?? 30;
  const rawPub = input.rawSourcePublishedAt?.trim() || null;
  const claimedPub = input.claimedSourcePublishedAt?.trim() || null;
  const rawObserved = input.observedVersionAt?.trim() || null;
  const pushDateErr = (quote: string, reasonZh: string, field = 'source_published_at', start = 0) =>
    findings.push({ ruleId: 'P2', code: 'FABRICATED_SOURCE_DATE', severity: 'BLOCK', field, start, end: start + quote.length,
      quote, reasonZh, repairZh: '核实原文日期与时区。未标发布日期的资料保留 UNKNOWN，核验时间须单独记录。' });
  const source = rawPub && rawPub !== 'UNKNOWN' ? parseIsoCalendar(rawPub) : null;
  const observed = rawObserved && rawObserved !== 'UNKNOWN' ? parseIsoCalendar(rawObserved) : null;
  if (rawPub && rawPub !== 'UNKNOWN' && !source) pushDateErr(rawPub, '原文发布日期无效。');
  if (rawObserved && rawObserved !== 'UNKNOWN' && !observed) pushDateErr(rawObserved, '版本首次观测日期无效。', 'observed_version_at');
  if (rawVerified && rawVerified !== 'UNKNOWN' && !hasVerified) {
    pushDateErr(rawVerified, '采编核验时间无效或缺少时区。', 'editorial_verified_at');
  } else if (!hasVerified && (input.requireVerified || !input.evaluationAt)) {
    pushDateErr(input.editorialVerifiedAt ?? 'UNKNOWN', '采编核验时间无效或缺少时区。', 'editorial_verified_at');
  }
  if (input.evaluationAt && !evalClock) pushDateErr(input.evaluationAt, '评估时间无效。', 'evaluation_at');
  if (source && evidenceClock && source.ms > evidenceClock.ms + 3_600_000) {
    pushDateErr(rawPub!, '发布日期晚于实际核验或评估时刻。');
  }
  if (observed && evidenceClock && observed.ms > evidenceClock.ms + 3_600_000) {
    pushDateErr(rawObserved!, '版本首次观测日期晚于实际核验或评估时刻。', 'observed_version_at');
  }
  if (claimedPub && claimedPub !== 'UNKNOWN') {
    const claim = parseIsoCalendar(claimedPub);
    if (!claim || !source) pushDateErr(claimedPub, '原文没有可核实的对应发布日期，稿件不得推测。');
    else if (claim.precision === 'exact' && source.precision === 'exact' ? claim.ms !== source.ms : claim.day !== source.day) {
      pushDateErr(claimedPub, '所标注的发布日期与原文不符。');
    }
  }
  const sourceDateBasis: 'published' | 'observed_version' | 'unknown' =
    input.dateBasis === 'observed_version' && observed ? 'observed_version' : source ? 'published' : 'unknown';
  const effectiveDate = sourceDateBasis === 'observed_version' ? observed : source;
  // Missing verification can NEVER produce verified current news; manual revisions never establish product launch news.
  const ageDays = effectiveDate && evalClock ? (evalClock.ms - effectiveDate.ms) / 86_400_000 : null;
  const isCurrentNews = hasVerified && !input.isManualRevision && !findings.length
    && ageDays !== null && ageDays >= -0.05 && ageDays <= windowDays;
  const draftText = input.draftText ?? '';
  const hype = /今日(?:发布|推出|首发)|最新推出|新一代发布|刚刚发布|\b(?:just\s+(?:announced|launched|released)|(?:announced|released|launched|introduced|unveiled)\s+today|today\s+(?:announced|released|launched)|brand[- ]new\s+release|today['’]?s\s+launch)\b/gi;
  for (const m of draftText.matchAll(hype)) {
    const today = /今日|today/i.test(m[0]);
    if (isCurrentNews && (!today || (evalClock && effectiveDate && evalClock.day === effectiveDate.day))) continue;
    const before = draftText.slice(Math.max(0, m.index - 30), m.index);
    if (/(?:并非|不是|禁止|严禁|not(?:\s+a|\s+being)?|never)\s*["“']?$/i.test(before)) continue;
    pushDateErr(m[0], '原文时效或核验状态无法支持稿件中的新品或当日发布表述。', 'body', m.index);
  }
  if (input.isManualRevision) {
    const manualLaunch = /\b(?:product\s+launch(?:\s+date)?|launched\s+(?:on|in)|product\s+released\s+(?:on|in)|officially\s+launched)\b|产品(?:上市|发布)(?:日期|于)|新品(?:上市|发布)|首发日期/gi;
    for (const m of draftText.matchAll(manualLaunch)) {
      const before = draftText.slice(Math.max(0, m.index - 30), m.index);
      if (/(?:并非|不是|不能作为|不代表|禁止|严禁|not(?:\s+a|\s+an)?|never|cannot\s+establish)\s*["“']?$/i.test(before)) continue;
      pushDateErr(m[0], '手册修订日期仅代表文档修订，不能作为产品发布或上市日期。', 'body', m.index);
    }
  }
  const freshnessClass: DualFreshness['freshness_class'] = input.isManualRevision
    ? 'evergreen_spec'
    : !effectiveDate ? 'evergreen_spec'
      : isCurrentNews ? 'current_news'
        : 'historical_reference';
  return {
    dualFreshness: {
      source_published_at: source ? rawPub! : 'UNKNOWN',
      source_date_precision: source ? source.precision : 'unknown',
      source_date_basis: sourceDateBasis,
      observed_version_at: observed ? rawObserved : null,
      editorial_verified_at: hasVerified && rawVerified ? rawVerified : 'UNKNOWN',
      freshness_class: freshnessClass,
      is_current_news: isCurrentNews,
      window_days: windowDays,
    },
    findings,
  };
}


function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?。！？\n])/).map(s => s.trim()).filter(Boolean);
}

/** Decode repeated percent-encoding and check for PII leakage (P-09, F15). */
export function scanDecodedPii(text: string): Array<{ kind: string; match: string; start: number; end: number }> {
  const decoded = decodeRepeated(text);
  const patterns: Array<{ kind: string; re: RegExp }> = [
    { kind: 'EMAIL', re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
    { kind: 'CN_MOBILE', re: /(?<![A-Za-z0-9])1[3-9]\d{9}(?![A-Za-z0-9])/g },
    { kind: 'INTL_PHONE', re: /(?<!\d)\+\d{1,3}[\s.-]?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{3,4}(?!\d)/g },
    { kind: 'LABELED_PHONE', re: /(?:手机|电话|联系电话|Tel|Phone|Mobile|WhatsApp)[\s:：]*\+?\d[\d\s\-()]{6,16}\d/gi },
    { kind: 'WECHAT_QQ', re: /(?:(?:微信(?:号)?|微信号)[\s:：]*[a-zA-Z0-9_-]{4,}|(?:WeChat|VX|QQ(?:号)?)[\s:：]+[a-zA-Z0-9_-]{4,})/gi },
    { kind: 'PERSONAL_CONTACT_NAME', re: /(?:联系人|业务员|负责人|经理|Contact\s*Person)[\s:：]+[\u4e00-\u9fff]{2,4}(?:\s|$|[，,。；;])/gi },
    { kind: 'SECRET_QUERY_TOKEN', re: /[?&](?:api[_-]?key|access[_-]?token|password|secret|token)=[A-Za-z0-9_.-]{6,}/gi },
  ];
  const hits: Array<{ kind: string; match: string; start: number; end: number }> = [];
  for (const { kind, re } of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(decoded)) !== null) hits.push({ kind, match: m[0], start: m.index, end: m.index + m[0].length });
  }
  return hits;
}

/** Check structured endpoints for missing files/fields, redline violations, and drift against body values (P-07, B07). */
export function checkStructuredEndpointSync(
  bodyText: string,
  endpoints: readonly StructuredEndpointSnapshot[],
  requiredSyncTerms: readonly { key: string; expectedValue: string; forbiddenStaleValues?: readonly string[] }[],
  pack?: ActivePackManifest,
): ProvenanceFinding[] {
  const findings: ProvenanceFinding[] = [];
  const report = (path: string, reasonZh: string, quote = path) =>
    findings.push({ruleId:'P5', code:'STRUCTURED_SYNC_DRIFT', severity:'BLOCK', field:'endpoint:'+path,
      start:0, end:quote.length, quote, reasonZh, repairZh:'同步正文、机器可读文件与导航中的核准值，并复检所有端点。'});
  const expected = pack?.slot2Strategy.l2EvidenceAndRedlines.structuredSyncEndpoints ?? [];
  const paths = new Set<string>();
  for (const term of requiredSyncTerms) {
    if (!term.expectedValue.trim() || !bodyText.includes(term.expectedValue)
        || term.forbiddenStaleValues?.some(v => v && bodyText.includes(v))) {
      report('body', '正文缺少核准值或仍含已撤回的口径。', term.key);
    }
  }
  for (const ep of endpoints) {
    if (paths.has(ep.path)) report(ep.path, '同一路径出现多份端点，无法确定实际交付的版本。');
    paths.add(ep.path);
    const req = expected.find(item => item.path === ep.path);
    let rendered = ep.content;
    if (req?.format === 'json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(ep.content);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        report(ep.path, '端点包含无效 JSON。');
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        report(ep.path, '端点应是含已核对字段的 JSON 对象。');
        continue;
      }
      const fields = new Map(Object.entries(parsed));
      for (const key of req.requiredFields) {
        const value: unknown = fields.get(key);
        const empty = value == null || (typeof value === 'string' && !value.trim())
          || (typeof value === 'object' && !Object.keys(value).length);
        if (empty) report(ep.path, '端点缺少必填值。', key);
      }
      rendered = JSON.stringify(parsed);
    }
    if (req?.format === 'txt') {
      const fields = new Map(ep.content.split(/\r?\n/).map(line => {
        const pos = line.indexOf(':');
        return [line.slice(0, pos).replace(/^[*\s-]+/, ''), line.slice(pos + 1).trim()];
      }));
      for (const key of req.requiredFields) {
        if (!fields.get(key)) report(ep.path, '机器可读导航缺少必填内容。', key);
      }
      for (const item of expected) {
        if (item.format === 'json' && !ep.content.includes(item.path)) report(ep.path, '导航未列出实际交付的文件。', item.path);
      }
    }
    for (const term of requiredSyncTerms) {
      if (!rendered.includes(term.expectedValue) || term.forbiddenStaleValues?.some(v => v && rendered.includes(v))) {
        report(ep.path, '端点与正文中的核准值不同步。', term.key);
      }
    }
    if (!pack) continue;
    for (const hit of evaluatePackRedlines(pack, rendered, 'all')) report(ep.path, hit.reasonZh, hit.match);
    if (pack.slot2Strategy.l2EvidenceAndRedlines.zeroPiiRequired && scanDecodedPii(rendered).length) {
      report(ep.path, '机器可读文件中存在隐私信息。');
    }
  }
  for (const req of expected) {
    if (!paths.has(req.path)) report(req.path, '缺少行业包要求的机器可读文件。');
  }
  return findings;
}

const METRIC_DOMAINS: Array<{ domain: string; re: RegExp }> = [
  { domain: 'brightness', re: /\b(?:brightness|luminance|nits?|cd\/m[²2])\b|亮度|尼特/i },
  { domain: 'latency', re: /\b(?:latency|delay|frame\s*delay|ms)\b|延迟|耗时/i },
  { domain: 'power', re: /\b(?:power|watt|kw|kwh|consumption|current|amp)\b|功耗|电量/i },
  { domain: 'weight', re: /\b(?:weight|mass|kg|lbs|load)\b|重量|荷载/i },
  { domain: 'waterproof', re: /\b(?:waterproof|ip\d{2}|hydrostatic|leak|seam|peel)\b|防水|漏水|剥离|气密/i },
  { domain: 'thermal', re: /\b(?:temperature|thermal|heat|°c|celsius)\b|温度|温升|热力/i },
];

function receiptMatchesSentence(receipt: TrustedLabReceipt, sentence: string): boolean {
  const recText = `${receipt.metric} ${receipt.entity} ${receipt.method} ${receipt.value}`.toLowerCase();
  const sentenceDomains = METRIC_DOMAINS.filter(d => d.re.test(sentence)).map(d => d.domain);
  const receiptDomains = METRIC_DOMAINS.filter(d => d.re.test(recText)).map(d => d.domain);
  if (sentenceDomains.length > 0 && receiptDomains.length > 0) {
    return sentenceDomains.some(d => receiptDomains.includes(d));
  }
  if (sentenceDomains.length > 0 && receiptDomains.length === 0) return false;
  return recText.split(/\W+/).filter(w => w.length >= 4).some(w => sentence.toLowerCase().includes(w));
}

export type ProvenanceDocumentInput = {
  title: string;
  body: string;
  metaDescription?: string;
  sourceDisplayLabel?: string;
  renderedCitations?: readonly string[];
  sources: SourceReceiptInput[];
  primarySourceUrl?: string | null;
  claimedSourcePublishedAt?: string | null;
  editorialVerifiedAt?: string | null;
  evaluationAt?: string | null;
  windowDays?: number;
  dateBasis?: 'published' | 'observed_version' | null;
  observedVersionAt?: string | null;
  targetSite?: string | null;
  pack: ActivePackManifest;
  trustedLabReceipts?: readonly TrustedLabReceipt[];
  structuredEndpoints?: readonly StructuredEndpointSnapshot[];
  structuredSyncChecks?: readonly { key: string; expectedValue: string; forbiddenStaleValues?: readonly string[] }[];
  requireStructuredEndpoints?: boolean;
  requireFullPrimaryAnchor?: boolean;
};

const urlSlot = (inspected: { canonicalUrl: string; locator: string | null }) =>
  inspected.canonicalUrl.replace(/\/+$/, '') + (inspected.locator ?? '');

/** Use the same rendered link boundaries for attribution and for source checks. */
export function inlineSourceUrls(text: string): string[] {
  // Chinese prose and lists often have no whitespace between consecutive links.
  const url = /https?:\/\/(?:(?!https?:\/\/)[^\s<>"'\]，。；！？、：）】》“”‘’])+/gi;
  return Array.from(text.matchAll(url), m => {
    let cleaned = m[0].replace(/&amp;/gi, '&').replace(/[.,;:!?，。；！？]+$/, '');
    while (cleaned.endsWith(')') && (cleaned.match(/\)/g)?.length ?? 0) > (cleaned.match(/\(/g)?.length ?? 0)) {
      cleaned = cleaned.slice(0, -1);
    }
    return cleaned;
  });
}

/** A source label must resolve on its own. A different, valid link elsewhere cannot repair it. */
export function inspectInlineSources(
  text: string,
  cmsPolicies: Readonly<Record<string, CmsQueryPolicy>> = {},
  registered?: ReadonlySet<string>,
  resolved: readonly string[] = [],
): ProvenanceFinding[] {
  const findings: ProvenanceFinding[] = [];
  const add = (code: ProvenanceErrorCode, quote: string, start: number, reasonZh: string, repairZh: string) => {
    findings.push({ruleId: 'P1', severity: 'BLOCK', code, field: 'body', quote, start, end: start + quote.length, reasonZh, repairZh});
  };
  const check = (addr: string, start: number, cites: boolean) => {
    const inspected = inspectCanonicalSourceUrl(addr, cmsPolicies);
    if (!inspected.ok) {
      if (cites || inspected.code === 'PROXY_REDIRECT_URL_FORBIDDEN') add(inspected.code, addr, start, inspected.reasonZh, inspected.repairZh);
    } else if (cites && registered && !registered.has(urlSlot(inspected))) {
      add('NON_SPECIFIC_URL', addr, start, '署名来源与实际绑定的原文不一致。', '核对来源网址、版本和已采纳的证据。');
    }
  };
  const pending = new Set(resolved);
  const sourceLabel = /(?:(?:^|[>(\n]|[.!?]\s+)(?:[*_-]+\s*)?(?:original |additional |primary )?(?:sources?|references?|citations?)|(?:^|[\s>*(])(?:来源|出处|信源))[：:]\s*/i;
  const sourceLink = /(?:\[(?:original |additional |primary )?source[^\]]*\]\(|<a\b[^>]*>\s*(?:source|原文|来源))/i;
  let offset = 0;
  for (const line of text.split('\n')) {
    const labelled = sourceLabel.exec(line);
    const subject = labelled ? line.slice(labelled.index) : line;
    const cites = labelled !== null || sourceLink.test(line);
    const addresses = inlineSourceUrls(subject);
    if (cites && !addresses.length && /(?:^|[\s·:：])(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\s|$|[),.;，。])/i.test(subject)) {
      add('NON_SPECIFIC_URL', subject.trim().slice(0, 160), offset + line.indexOf(subject.trim()), '来源只给出了域名，无法定位到原文。', '请附具体文章、产品或文档页的 HTTPS 直链。');
    }
    for (const addr of addresses) {
      const resolvedCitation = pending.delete(addr);
      check(addr, offset + Math.max(0, line.indexOf(addr)), resolvedCitation || cites);
    }
    offset += line.length + 1;
  }
  for (const addr of pending) check(addr, Math.max(0, text.indexOf(addr)), true);
  return findings;
}

export function evaluateProvenanceDocument(input: ProvenanceDocumentInput): ProvenanceVerdict {
  const findings: ProvenanceFinding[] = [];
  const fullText = [input.title, input.metaDescription ?? '', input.body].filter(Boolean).join('\n');
  const cmsPolicies = input.pack.slot3Sources.registeredCmsQueryKeys;


  // 2. Source URLs, HTTP/Soft-404, expiry/revocation, anchor verification & non-degenerate hash (P-01..P-04, B04, F6, F12).
  if (input.sources.length === 0) {
    findings.push({
      ruleId: 'P1', code: 'NON_SPECIFIC_URL', severity: 'BLOCK', field: 'sources',
      start: 0, end: Math.min(80, input.title.length), quote: input.title.slice(0, 80),
      reasonZh: '未绑定任何合格的一手来源记录，宁缺毋滥，禁止出稿。',
      repairZh: '至少绑定一条经 HTTP 200 与内容指纹校验的具体内容页一手信源，否则标记待核/退回。',
    });
  }
  const exclusions: Array<{ termA: string; termB: string; anchorQuote: string }> = [];
  const slot = (raw: string) => {
    const parsed = inspectCanonicalSourceUrl(raw, cmsPolicies);
    return parsed.ok ? urlSlot(parsed) : null;
  };
  const registered = new Set(input.sources.map(s=>slot(s.url)).filter((u):u is string=>u!==null));
  findings.push(...inspectInlineSources([input.sourceDisplayLabel, fullText].filter(Boolean).join('\n'), cmsPolicies, registered, input.renderedCitations));
  const primary = input.primarySourceUrl == null ? undefined : slot(input.primarySourceUrl);
  const authoritativeSources = input.primarySourceUrl == null
    ? input.sources
    : input.sources.filter(s => primary && (slot(s.url) === primary || (s.canonical_url && slot(s.canonical_url) === primary)));
  const primarySource = authoritativeSources[0];
  if (input.primarySourceUrl != null && !primarySource && !input.sources.some(s => s.url === input.primarySourceUrl)) {
    const check = inspectCanonicalSourceUrl(input.primarySourceUrl, cmsPolicies);
    findings.push({ruleId:'P1',code:check.ok ? 'NON_SPECIFIC_URL' : check.code,severity:'BLOCK',
      field:'primarySourceUrl',start:0,end:input.primarySourceUrl.length,quote:input.primarySourceUrl,
      reasonZh:'主来源没有绑定对应的已核原件。',repairZh:'恢复同一页面与版本的证据，不能借用其他来源的日期或参数。'});
  }

  const verifiedSourceBodies: string[] = [];
  let quotedEvidence = !!input.requireFullPrimaryAnchor;
  const manualRevisions = new Set<string>();
  const referenceClock = input.evaluationAt ?? input.editorialVerifiedAt ?? '';
  for (const rawSource of input.sources) {
    const urlCheck = inspectCanonicalSourceUrl(rawSource.url, cmsPolicies);
    if (!urlCheck.ok) {
      findings.push({ ruleId: 'P1', code: urlCheck.code, severity: 'BLOCK', field: 'sources.url', start: 0, end: rawSource.url.length, quote: rawSource.url, reasonZh: urlCheck.reasonZh, repairZh: urlCheck.repairZh, sourceUrl: rawSource.url });
    }
    const contentCheck = inspectSourceHttpAndContent(rawSource);
    if (!contentCheck.ok) {
      findings.push({ ruleId: 'P1', code: contentCheck.code, severity: 'BLOCK', field: 'sources.http', start: 0, end: rawSource.url.length, quote: rawSource.url, reasonZh: contentCheck.reasonZh, repairZh: contentCheck.repairZh, sourceUrl: rawSource.url });
    }
    if (!isEvidenceValidAt(rawSource, referenceClock)) {
      findings.push({
        ruleId: 'P1', code: 'EVIDENCE_EXPIRED_OR_REVOKED', severity: 'BLOCK', field: rawSource.revoked_at ? 'sources.revoked_at' : 'sources.expires_at',
        start: 0, end: rawSource.url.length, quote: rawSource.url,
        reasonZh: rawSource.revoked_at ? `该来源证据已于 ${rawSource.revoked_at} 撤销，不得继续对外引用。` : `该来源证据已于 ${rawSource.expires_at} 过期或过期时间格式无效。`,
        repairZh: '重新抓取核验并刷新有效证据指纹后再发布。', sourceUrl: rawSource.url,
      });
    }
    const strict = input.requireFullPrimaryAnchor === true;
    const canonical = rawSource.canonical_url && inspectCanonicalSourceUrl(rawSource.canonical_url, cmsPolicies);
    if (canonical && !canonical.ok) {
      findings.push({ruleId:'P1',code:canonical.code,severity:'BLOCK',field:'sources.canonical_url',
        start:0,end:rawSource.canonical_url!.length,quote:rawSource.canonical_url!,reasonZh:canonical.reasonZh,repairZh:canonical.repairZh});
    }
    const hash = rawSource.content_sha256;
    const body = rawSource.body_text?.replace(/\s+/g, ' ').trim() ?? '';
    const anchors = rawSource.anchor_quotes ?? [];
    const validHash = hash && /^[a-f0-9]{64}$/.test(hash) && !DEGENERATE_SHA_RE.test(hash);
    const incomplete = strict && (!validHash || !body || !anchors.length || !rawSource.page_title?.trim()
      || rawSource.http_status !== 200 || parseIsoCalendar(rawSource.editorial_verified_at)?.precision !== 'exact');
    const badQuote = anchors.find(q => (strict && q.trim().length < 8) || !body.includes(q.replace(/\s+/g, ' ').trim()));
    if (incomplete || (hash && !/^[a-f0-9]{64}$/.test(hash)) || (hash && /^0+$/.test(hash)) || badQuote !== undefined) {
      findings.push({
        ruleId: 'P1', code: 'UNANCHORED_SPEC_OR_VERSION', severity: 'BLOCK', field: 'sources.anchor_quotes',
        start: 0, end: rawSource.url.length, quote: rawSource.url,
        reasonZh: '原文摘录、核验时刻、HTTP 回执或内容指纹无法与来源对应。',
        repairZh: '重新核对具体内容页的正文、日期和摘要，按原文逐字摘录。',
      });
      continue;
    }
    if (body && authoritativeSources.includes(rawSource)) {
      const scoped = strict || !!rawSource.editorial_verified_at;
      quotedEvidence ||= scoped;
      verifiedSourceBodies.push(...(scoped ? anchors : [body]));
      // A manual's heading and its dated revision row often appear on separate physical pages.
      // That row identifies the manual only, never an associated firmware or software release.
      if (rawSource.content_type?.startsWith('application/pdf') && rawSource.page_title
          && /\bmanual\b|手册/i.test(rawSource.page_title) && anchors.includes(rawSource.page_title)) {
        for (const a of anchors) {
          const revision = /^V(\d+(?:\.\d+){1,3})\s+(\d{4}-\d\d-\d\d)$/i.exec(a.trim());
          if (revision && revision[2] === rawSource.source_published_at) manualRevisions.add(revision[1]!);
        }
      }
    }
    if (rawSource.exclusions?.length) exclusions.push(...rawSource.exclusions);
    if (rawSource.body_text) {
      const mExcl = /when\s+([a-z0-9][a-z0-9\s-]{2,32}?)\s+is\s+enabled[^.\n]{0,90}\bcannot\s+(?:be\s+set\s+to|work\s+with|be\s+enabled\s+with)\s+([a-z0-9][a-z0-9\s-]{2,28})/i.exec(rawSource.body_text);
      if (mExcl) exclusions.push({ termA: mExcl[1]!.trim(), termB: mExcl[2]!.trim(), anchorQuote: mExcl[0].slice(0, 200) });
    }
  }

  // 3. Dual Freshness scoped strictly to primarySource (P-05, B05, D1, F7, F8).
  const isManualRevision = manualRevisions.size > 0 || Boolean(
    primarySource?.content_type?.startsWith('application/pdf')
    && primarySource.page_title
    && /\b(?:user\s+)?manual\b|使用手册|用户手册/i.test(primarySource.page_title),
  );
  const { dualFreshness, findings: freshnessFindings } = evaluateDualFreshness({
    rawSourcePublishedAt: primarySource?.source_published_at,
    claimedSourcePublishedAt: input.claimedSourcePublishedAt,
    editorialVerifiedAt: input.editorialVerifiedAt,
    evaluationAt: input.evaluationAt,
    windowDays: input.windowDays,
    dateBasis: input.dateBasis,
    observedVersionAt: input.observedVersionAt,
    draftText: fullText,
    requireVerified: input.requireFullPrimaryAnchor === true,
    isManualRevision,
  });
  findings.push(...freshnessFindings);

  if (verifiedSourceBodies.length || quotedEvidence) {
    for (const issue of unsupportedClaims(fullText, verifiedSourceBodies, quotedEvidence, manualRevisions)) {
      findings.push({ruleId:'P3', code:'UNANCHORED_SPEC_OR_VERSION', severity:'BLOCK', field:'body', ...issue});
    }
  }

  // 5. Same-sentence mutual exclusion contradiction check (P-06, B06, F10).
  const draftSentences = splitSentences(fullText);
  for (const excl of exclusions) {
    const escA = excl.termA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const escB = excl.termB.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const reA = new RegExp(escA, 'i'), reB = new RegExp(escB, 'i');
    if (reA.test(fullText) && reB.test(fullText)) {
      const exclNegRe = /(?:cannot\s+(?:be\s+set\s+to|be\s+enabled\s+with|work\s+with|coexist)|mutually\s+exclusive|incompatible|disabled\s+when|不能同时开启|互斥|冲突)/i;
      const denies = /not\s+mutually\s+exclusive|unavailable\s+only\s+when\s+[^.\n]{0,40}disabled|同时开启|simultaneously|alongside\s+it/i.test(fullText)
        || new RegExp(`\\+\\s*${escB}`, 'i').test(fullText);
      const statesForTerms = draftSentences.some(s => (reA.test(s) || reB.test(s)) && exclNegRe.test(s));
      const affirmsBoth = draftSentences.some(s => reA.test(s) && reB.test(s) && !exclNegRe.test(s) && /(?:enabled|active|with|and|support|combine|开启|支持)/i.test(s));
      if (denies || affirmsBoth || !statesForTerms) {
        findings.push({
          ruleId: 'P4', code: 'MUTUAL_EXCLUSION_CONTRADICTION', severity: 'BLOCK', field: 'body',
          start: 0, end: Math.min(180, fullText.length), quote: `${excl.termA} + ${excl.termB}`,
          reasonZh: `稿件将互斥特性“${excl.termA}”与“${excl.termB}”并列组合或未针对该二特性声明互斥，与一手原文“${excl.anchorQuote}”直接冲突。`,
          repairZh: `在提及该二特性时如实声明一手手册互斥限制（${excl.anchorQuote}），严禁写成可同时开启。`,
        });
      }
    }
  }

  // 6. First-party lab measurement check with metric/entity receipt scoping (B06, F10).
  const validLabs = (input.trustedLabReceipts ?? []).filter(r => r.publicAllowed && isEvidenceValidAt({ expires_at: r.expiresAt, revoked_at: r.revokedAt }, referenceClock));
  FIRST_PARTY_MEASUREMENT_RE.lastIndex = 0;
  let lm: RegExpExecArray | null;
  while ((lm = FIRST_PARTY_MEASUREMENT_RE.exec(fullText)) !== null) {
    const before = fullText.slice(Math.max(0, lm.index - 24), lm.index);
    if (/(?:未(?:经|做)|非|禁止|不得|避免|not\s+|never\s+|without\s+)/i.test(before)) continue;
    const sentStart = Math.max(0, fullText.lastIndexOf('.', lm.index) + 1, fullText.lastIndexOf('\n', lm.index) + 1);
    const nextDot = fullText.indexOf('.', lm.index + lm[0].length);
    const nextNl = fullText.indexOf('\n', lm.index + lm[0].length);
    const sentEnd = [nextDot, nextNl].filter(i => i >= 0).sort((a, b) => a - b)[0] ?? fullText.length;
    const sentence = fullText.slice(sentStart, sentEnd);
    const matchedReceipt = validLabs.some(r => receiptMatchesSentence(r, sentence));
    if (!matchedReceipt) {
      findings.push({
        ruleId: 'P4', code: 'UNVERIFIED_FIRST_PARTY_MEASUREMENT', severity: 'BLOCK', field: 'body',
        start: lm.index, end: lm.index + lm[0].length, quote: lm[0],
        reasonZh: `检测到第一方实测表述“${lm[0]}”，但未绑定覆盖该测试指标/对象的有效实验室实测回执（无关测试回执或原厂转述不能授权）。`,
        repairZh: '改为“公开规格核验解读”或绑定覆盖同指标/同测试对象的服务端签核实验室回执后再发布。',
      });
    }
  }

  // 7. Pack compliance redlines (P-07, P-08, Veto-2).
  for (const hit of evaluatePackRedlines(input.pack, fullText, 'all')) {
    findings.push({ ruleId: 'P5', code: hit.code, severity: hit.severity, field: 'body', start: hit.start, end: hit.end, quote: hit.match, reasonZh: hit.reasonZh, repairZh: hit.rewriteSuggestionZh });
  }

  // 8. Structured endpoint sync drift (P-07, B07 fail-closed when endpoints required or supplied).
  if (input.structuredEndpoints !== undefined || input.structuredSyncChecks?.length || input.requireStructuredEndpoints) {
    findings.push(...checkStructuredEndpointSync(
      fullText,
      input.structuredEndpoints ?? [],
      input.structuredSyncChecks ?? [],
      input.pack,
    ));
  }

  // 9. Zero-PII decoded scan (P-09, Veto-3, F15).
  if (input.pack.slot2Strategy.l2EvidenceAndRedlines.zeroPiiRequired) {
    for (const pii of scanDecodedPii(fullText)) {
      findings.push({
        ruleId: 'P5', code: 'PII_LEAKAGE_DETECTED', severity: 'BLOCK', field: 'body',
        start: pii.start, end: pii.end, quote: `[REDACTED_PII:${pii.kind}]`,
        reasonZh: `检测到个人隐私或联系方式泄露（类型：${pii.kind}），触发 Zero-PII 一票否决红线。`,
        repairZh: '立即清除所有个人姓名、手机号、微信号、QQ 与个人邮箱，仅保留官方公开商务入口。',
      });
    }
  }

  // 10. Cross-brand & target-site contamination (P-10, Veto-4).
  const leakRe = new RegExp(input.pack.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern.source, input.pack.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern.flags);
  const leakMatch = leakRe.exec(fullText);
  if (leakMatch) {
    findings.push({
      ruleId: 'P5', code: 'CROSS_BRAND_CONTAMINATION', severity: 'BLOCK', field: 'body',
      start: leakMatch.index, end: leakMatch.index + leakMatch[0].length, quote: leakMatch[0],
      reasonZh: `检测到跨品牌或内部代号污染（“${leakMatch[0]}”），严禁混入当前行业包（${input.pack.packId}）公开内容。`,
      repairZh: `彻底移除“${leakMatch[0]}”及一切其他品牌产品/域名词，确认目标站点与当前行业包一致。`,
    });
  }
  if (input.targetSite) {
    const targetClean = input.targetSite.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]!;
    const allowed = new Set([
      ...input.pack.slot1Identity.ownedSites.map(s => s.ownedDomain.toLowerCase()),
      ...input.pack.slot1Identity.independentWritingSites.map(d => d.toLowerCase()),
    ]);
    if (!allowed.has(targetClean)) {
      findings.push({
        ruleId: 'P5', code: 'CROSS_BRAND_CONTAMINATION', severity: 'BLOCK', field: 'targetSite',
        start: 0, end: input.targetSite.length, quote: input.targetSite,
        reasonZh: `目标站点“${input.targetSite}”不属于当前激活行业包（${input.pack.packId}）的授权域名集合。`,
        repairZh: '核对目标站点域名，禁止跨站交付。',
      });
    }
  }

  const blocked = findings.some(f => f.severity === 'BLOCK');
  return { version: PROVENANCE_GATE_VERSION, verdict: blocked ? 'BLOCK' : 'PASS', blocked, findings, dualFreshness };
}
