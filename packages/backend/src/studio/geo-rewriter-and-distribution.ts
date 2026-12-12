import { load } from 'cheerio';
import { z } from 'zod';
import { chipshowSiteForHostname } from '@aihot/contracts/chipshow-sites';
import { belongsToSite, geoId, geoSite } from '@aihot/contracts/geo-v4';
import { normalizedGeoUrl } from '@aihot/contracts/studio-geo-revenue';
import { seedingChannelFor } from './geo-citation-radar.ts';

const locale = z.string().regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i);
const factIds = z.array(geoId).max(150);
const copy = z.string().trim().min(1).max(32000);

// Only the server's current, site-scoped evidence projection supplies approvals.
export const eeatSelfCheckInputSchema = z.strictObject({
  site: geoSite,
  locale: locale.default('en'),
  title: copy.optional(),
  hero: copy.optional(),
  body: copy,
  factIds: factIds.default([]),
  approvedFactIds: factIds.default([]),
  stockApprovals: z.array(z.strictObject({
    factId: geoId, market: z.enum(['US', 'NL']), statement: copy,
  })).max(30).default([]),
});

const disclaimer = /for (?:reference|informational)(?: purposes)? only|non[ -]?binding|not a guarantee|subject to actual (?:conditions|circumstances)|disclaimer|仅供参考|不构成承诺|具体以实际为准/i;
const road = /\b(?:road(?:way|side)?|highway|traffic)[ -]+(?:traffic[ -]+)?(?:VMS|variable message signs?)\b|\bVMS for (?:road|highway|traffic)\b/i;
const commercial = /\b(?:commercial|DOOH|retail|advertising)\b/i;
const excluded = /(?:\bnon[- ]|\b(?:not(?: an| covered by)?|excludes?|excluding|excluded from|exempt from|does not require|outside the scope of)\s+)EN[ -]*12966\b|\bEN[ -]*12966\s+(?:(?:is|does)\s+)?(?:not (?:applicable|required|apply|cover)|excluded|out of scope)\b/gi;
const markets = {
  US: /\b(?:US|USA|United States|American)\b/i,
  NL: /\b(?:NL|Netherlands|Dutch|Holland|Rotterdam)\b/i,
};
const availability = /\b(?:in[ -]stock|stock(?:ed|s)?|inventory|ready to ship|ships? (?:today|immediately)|available (?:now|immediately)|warehouse availability)\b/i;

function visible(text: string) {
  return text.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\bU\.S\.(?:A\.)?/gi, 'US')
    .replace(/[\u2010-\u2015]/g, '-').replace(/[^\S\n]+/g, ' ').trim();
}

export function runEeatSelfCheck(input: z.input<typeof eeatSelfCheckInputSchema>) {
  const data = eeatSelfCheckInputSchema.parse(input);
  const { site, locale, factIds, approvedFactIds, stockApprovals } = data;
  const issues: { code: string; field: string; detail: string }[] = [];
  const approved = new Set(approvedFactIds);
  const bound = new Set<string>();
  if (!factIds.length) issues.push({ code: 'MISSING_FACT_IDS', field: 'factIds', detail: '请绑定已批签的产品事实。' });
  for (const id of new Set(factIds)) {
    const pm = /^PM-F(?:0[1-9]|1\d|20)(?:\.(GLOBAL|US|EU))?$/.exec(id);
    const allowed = !/^PM-F/i.test(id) || (pm && (!pm[1] || pm[1] === site.toUpperCase()));
    if (approved.has(id) && allowed) bound.add(id);
    else issues.push({ code: 'UNBOUND_FACT_ID', field: 'factIds', detail: id });
  }

  const $ = load(data.body, {}, false);
  const headings = $('h1,h2,[role="heading"],.hero').map((_, el) => $(el).text()).get();
  const labels = $('[alt],[aria-label]').map((_, el) => [$(el).attr('alt'), $(el).attr('aria-label')]).get();
  $('br,p,h1,h2,li,section,div,tr,footer').each((_, el) => { $(el).before('\n').after('\n'); });
  const body = visible($.root().text());
  const lead = body.split(/\n/)[0];
  const hero = visible([data.title, data.hero, ...headings, lead, ...(body.match(/^#{1,2}\s+.+/gm) ?? [])].join('\n'));
  const text = visible([data.title, data.hero, body, ...labels].join('\n'));
  if (/^en(?:-|$)/i.test(locale) && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text))
    issues.push({ code: 'CJK', field: 'copy', detail: '英文公开文案含中日韩文字。' });
  if (/\b110[\s-]*(?:v(?:ac|dc|olts?)?)\b/i.test(text))
    issues.push({ code: 'OBSOLETE_VOLTAGE', field: 'copy', detail: '请核对该市场的场地供电与型号输入。' });
  if (disclaimer.test(hero))
    issues.push({ code: 'HERO_DISCLAIMER', field: 'hero', detail: '首屏直接回答采购问题，工程条件放入页脚。' });

  const statements = text.split(/\n+|[;!?。]|\.(?=\s|$)|\s+(?:but|however)\s+/i).map(s => s.trim());
  for (const statement of statements) {
    // Remove only the excluded occurrence, never grant a blanket exception to an entire paragraph.
    const claim = statement.replace(excluded, '').replace(/,?\s+not (?:for )?(?:commercial )?(?:DOOH|retail|advertising)\b/gi, '');
    const roadway = road.test(claim) && !commercial.test(claim) && !/\b(?:not|non)[ -](?:a )?road/i.test(claim);
    if (/\bEN[ -]*12966\b/i.test(claim) && !roadway)
      issues.push({ code: 'VMS_STANDARD_MISUSE', field: 'copy', detail: '道路 VMS 标准不能用于普通商业显示。' });
    const stock = statement.replace(/\b(?:not in stock|no stock|out of stock|check (?:the )?stock|contact us)\b/gi, '');
    if (!availability.test(stock)) continue;
    for (const market of ['US', 'NL'] as const) {
      if (!markets[market].test(stock)) continue;
      const verified = site === (market === 'US' ? 'us' : 'eu') && stockApprovals.some(a =>
        a.market === market && bound.has(a.factId) && /^PM-F16(?:\.(US|EU))?$/.test(a.factId) &&
        visible(a.statement).replace(/[.!?。]$/, '') === statement);
      if (!verified) issues.push({ code: 'UNVERIFIED_STOCK', field: 'copy', detail: market });
    }
  }
  return { passed: issues.length === 0, issues, boundFactIds: [...bound] };
}

const pageUrl = z.httpUrl({ abort: true }).max(2048).refine(raw => {
  const url = new URL(raw);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port;
}, 'A public HTTPS URL without credentials is required');
const canonical = pageUrl.refine(raw => {
  const url = new URL(raw);
  return chipshowSiteForHostname(url.hostname)?.canonicalHost === url.hostname &&
    !url.search && !url.hash && !/\/\/|%2f|%5c|%25|4edaa026|csm-sitemap\.xml/i.test(url.pathname);
}, 'Use an owned canonical URL without tracking or CSM infrastructure paths');
const page = {
  site: geoSite,
  canonicalUrl: canonical,
  locale: locale.default('en'),
  hreflang: z.array(z.strictObject({ lang: z.union([locale, z.literal('x-default')]), url: canonical }))
    .max(64).refine(rows => new Set(rows.map(r => r.lang.toLowerCase())).size === rows.length, 'Duplicate hreflang'),
};

export const rewritePlanInputSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    ...page, mode: z.literal('GEO_BRAND_PURIFY'), hreflang: page.hreflang.default([]),
    query: z.string().trim().min(1).max(1200), impressions: z.int().positive(), clicks: z.int().nonnegative(),
  }).refine(p => p.clicks <= p.impressions && /^en(?:-|$)/i.test(p.locale) && belongsToSite(p.canonicalUrl, p.site),
    'Use a valid English landing page and page-level GSC counts'),
  z.strictObject({
    ...page, mode: z.literal('FAITHFUL_LOCALE_REFRESH'), sourceLocale: locale,
  }).refine(p => p.hreflang.some(h => h.lang.toLowerCase() === p.locale.toLowerCase() && h.url === p.canonicalUrl),
    'The refreshed locale must retain its self-referencing hreflang'),
]).refine(p => chipshowSiteForHostname(new URL(p.canonicalUrl).hostname)?.geoKey === p.site, 'Wrong canonical owner');

export function compileRewritePlan(input: z.input<typeof rewritePlanInputSchema>) {
  const plan = rewritePlanInputSchema.parse(input);
  const preserve = ['canonicalUrl', 'hreflang', 'entityId', 'factId', 'units', 'qualifiers', 'sources'];
  if (plan.mode === 'GEO_BRAND_PURIFY') return {
    ...plan, checkMode: 'BRAND_RESTRUCTURE' as const, ctr: plan.clicks / plan.impressions,
    preserve: [...preserve, 'lockedNarratives', 'forms', 'tracking'],
    steps: [
      '先核对搜索词、规范页、实际版本及同窗对照页。首轮只测试标题。',
      `围绕「${plan.query}」前置答案，再以已批准的工程算例解释适用边界。`,
      '独立复核第二阶段差异、EEAT 和询盘入口，保留未选段。按相同窗口复测点击与引用。',
    ],
  };
  return {
    ...plan, checkMode: 'FAITHFUL_TRANSLATION' as const,
    preserve: [...preserve, 'paragraphOrder', 'negation', 'tables', 'links'],
    steps: [
      `对齐 ${plan.sourceLocale} 原段与 ${plan.locale} 译稿，逐段核对型号、数值和否定条件。`,
      '仅调整目标语表达，回译复核。保持规范页和所有语言回链不变。',
      '译稿交 CSM，未经批准不得替换英文原稿。',
    ],
  };
}

const channel = z.enum(['official_site', 'linkedin', 'youtube', 'reddit', 'github', 'medium', 'trade_press']);
const entry = z.strictObject({
  channel, url: pageUrl, backlink: pageUrl, publishedAt: z.iso.date(), source: z.string().trim().min(1).max(64).optional(),
});

function channelMatches(name: z.infer<typeof channel>, host: string) {
  if (chipshowSiteForHostname(host)) return name === 'official_site';
  const kind = seedingChannelFor(host).channel;
  if (name === 'trade_press') return kind === 'trade_media' || kind === 'other';
  if (name === 'medium') return host === 'medium.com' || host.endsWith('.medium.com');
  return kind === name;
}

function attribution(row: z.infer<typeof entry>, canonicalUrl: string) {
  const link = new URL(row.backlink);
  const params = link.searchParams;
  if (link.hash || normalizedGeoUrl(row.backlink) !== normalizedGeoUrl(canonicalUrl)) return false;
  if (row.channel === 'official_site') return row.url === canonicalUrl && row.backlink === canonicalUrl &&
    (!row.source || row.source === row.channel);
  if (row.source && row.source !== row.channel) return false;
  if (!params.size) return row.source === row.channel;
  return params.get('utm_source') === row.channel && params.has('utm_medium') && params.has('utm_campaign') &&
    [...params].every(([k, v]) => /^utm_(source|medium|campaign|content|term)$/.test(k) &&
      params.getAll(k).length === 1 && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(v));
}

export const multiChannelDistributionInputSchema = z.strictObject({
  site: geoSite, canonicalUrl: canonical, draftId: geoId, draftVersion: z.int().positive(),
  entries: z.array(entry).min(1).max(100),
}).superRefine((data, ctx) => {
  if (!belongsToSite(data.canonicalUrl, data.site))
    ctx.addIssue({ code: 'custom', path: ['canonicalUrl'], message: 'Canonical URL must belong to this site' });
  const seen = new Set<string>();
  for (const [i, row] of data.entries.entries()) {
    const url = new URL(row.url);
    const key = row.channel + '\0' + normalizedGeoUrl(row.url).replace(/^https:\/\/www\./, 'https://');
    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['entries', i], message: 'Duplicate channel URL' });
    seen.add(key);
    if (!channelMatches(row.channel, url.hostname) || url.hash ||
      [...url.searchParams].some(([k, v]) => /^utm_|token|secret|password|api_key|email/i.test(k) || v.includes('@')))
      ctx.addIssue({ code: 'custom', path: ['entries', i, 'url'], message: 'Use the clean public URL for this channel' });
    if (!attribution(row, data.canonicalUrl))
      ctx.addIssue({ code: 'custom', path: ['entries', i, 'backlink'], message: 'Canonical backlink or source attribution mismatch' });
  }
});

// Return a validated registration snapshot. A registration alone is never a verified publication receipt.
export function registerMultiChannelDistribution(input: z.input<typeof multiChannelDistributionInputSchema>) {
  const data = multiChannelDistributionInputSchema.parse(input);
  const entries = data.entries.map(row => ({ ...row, source: row.channel }));
  return { ...data, entries, channels: [...new Set(entries.map(row => row.channel))] };
}
