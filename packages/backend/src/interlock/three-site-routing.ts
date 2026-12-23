import { ACTIVE_PACK } from '@aihot/site/pack';
import { CHIPSHOW_SITES, chipshowSiteForHostname, site as siteSchema, siteRouting, type LocalizedPage, type StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import { touchesSharedTemplate } from './index.ts';

function ownedCanonical(raw:string, site:LocalizedPage['site']) {
  const url = new URL(raw);
  return url.origin === 'https://'+siteRouting[site].canonicalHost && !url.username && !url.password
    && !url.search && !url.hash && url.pathname !== '/';
}

function normalizedTarget(raw:string, base:string) {
  if (/^[\/\\]{2}[a-z]{2}(?:-[a-z]{2,8})*(?:[\/\\]|$)/i.test(raw.trim())) return null;
  const hostPath = chipshowSiteForHostname(raw.split('/')[0]);
  const url = URL.parse(hostPath ? 'https://'+raw : raw, base);
  if (!url) return null;
  try {
    const path = decodeURIComponent(url.pathname).replaceAll('\\','/').replace(/\/{2,}/g,'/');
    const clean = new URL(url.origin);
    clean.protocol = 'https:';
    clean.hostname = clean.hostname.replace(/\.$/, '');
    clean.pathname = path.toLowerCase().replace(/\/$/, '');
    return clean;
  } catch (error) {
    if (error instanceof URIError || error instanceof TypeError) return null;
    throw error;
  }
}

const localePath = /^\/[a-z]{2}(?:-[a-z]{2,8})*(?:\/|$)/;

function changedPathTarget(raw: string, base: string) {
  const path = raw.trim().replaceAll('\\', '/');
  if (!path || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path) || chipshowSiteForHostname(path.split('/')[0])) return null;
  return normalizedTarget(base + '/' + path.replace(/^\/+/, ''), base);
}

export function csmSovereigntyFailures(targets:readonly string[], base:string, managed:readonly string[] = [], shared = false, changedPaths:readonly string[] = []) {
  const siteOrigin = new URL(base).origin;
  const globalOrigin = 'https://'+siteRouting.GLOBAL.canonicalHost;
  const protectedPaths = new Set(managed.flatMap(path => [
    normalizedTarget(path, base)?.href, normalizedTarget(path, siteOrigin)?.href, normalizedTarget(path, globalOrigin)?.href,
  ]));
  function blocked(url: URL | null, siteRelative: boolean) {
    if (!url) return true;
    return protectedPaths.has(url.href) || touchesSharedTemplate(url.pathname)
      || /\/csm-sitemap\.xml$/.test(url.pathname)
      || (siteRelative || url.hostname.replace(/^www\./, '') === CHIPSHOW_SITES.GLOBAL.ownedDomain) && localePath.test(url.pathname);
  }
  return shared || targets.some(raw => blocked(normalizedTarget(raw, base), false))
    || changedPaths.some(raw => blocked(changedPathTarget(raw, siteOrigin), true)) ? ['CSM_SOVEREIGNTY_BLOCKED'] : [];
}

export function assertDraftTargets(site:LocalizedPage['site'], canonical:string, targets:readonly string[],
  managed?:readonly string[], shared?:boolean, changed?:readonly string[]) {
  const base = new URL(canonical, 'https://' + siteRouting[site].canonicalHost);
  const failures = csmSovereigntyFailures([canonical, ...targets], base.href, managed, shared, changed);
  if (failures.length) throw Error(failures[0]);
  if (!ownedCanonical(canonical, site)) throw Error('SITE_URL');
}

function validLocale(locale:string) {
  try { return Intl.getCanonicalLocales(locale).length === 1; }
  catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export function validateReciprocalHreflang(pages:readonly LocalizedPage[], managed:readonly string[] = []) {
  const failures = new Set<string>();
  const byUrl = new Map(pages.map(p => [p.canonicalUrl, p]));
  const [first] = pages;
  const defaults = pages.flatMap(page => page.alternates.filter(a => a.locale === 'x-default').map(a => a.url));
  if (new Set(defaults).size > 1) failures.add('HREFLANG_INVALID_X_DEFAULT');
  if (byUrl.size !== pages.length || new Set(pages.map(p => p.locale.toLowerCase())).size !== pages.length)
    failures.add('HREFLANG_INVALID_LOCALE');
  for (const page of pages) {
    const {alternates, canonicalUrl, locale} = page;
    for (const code of csmSovereigntyFailures([canonicalUrl, ...alternates.map(a => a.url)], canonicalUrl, managed)) failures.add(code);
    if (!page.ownershipApproved || !ownedCanonical(canonicalUrl, page.site)) failures.add('SITE_OWNERSHIP_CONFLICT');
    if (page.intentKey !== first.intentKey || page.questionId !== first.questionId) failures.add('HREFLANG_INTENT_MISMATCH');
    if (!validLocale(locale) || new Set(alternates.map(a => a.locale.toLowerCase())).size !== alternates.length)
      failures.add('HREFLANG_INVALID_LOCALE');
    if (!alternates.some(a => a.url === canonicalUrl && a.locale.toLowerCase() === locale.toLowerCase()))
      failures.add('HREFLANG_MISSING_SELF');
    if (pages.some(peer => !alternates.some(a => a.url === peer.canonicalUrl && a.locale.toLowerCase() === peer.locale.toLowerCase())))
      failures.add('HREFLANG_MISSING_RETURN');
    for (const link of alternates) {
      const peer = byUrl.get(link.url);
      if (link.locale === 'x-default') {
        if (!peer || !peer.ownershipApproved) failures.add('HREFLANG_INVALID_X_DEFAULT');
        continue;
      }
      if (!validLocale(link.locale) || peer && peer.locale.toLowerCase() !== link.locale.toLowerCase())
        failures.add('HREFLANG_INVALID_LOCALE');
      if (!peer?.alternates.some(a => a.url === canonicalUrl && a.locale.toLowerCase() === locale.toLowerCase()))
        failures.add('HREFLANG_MISSING_RETURN');
    }
  }
  return [...failures];
}

export function checkSiteRouting(review:StudioInterlockReview, articleLinks:string[]) {
  const {site, questionId, canonicalUrl, relatedLinks = [], hreflangPages = [], csmManagedPaths = []} = review;
  const visibleUrls = [canonicalUrl, ...relatedLinks.map(l => l.url), ...articleLinks];
  const failures = csmSovereigntyFailures(visibleUrls, canonicalUrl, csmManagedPaths, review.touchesSharedTemplate, review.changedPaths);
  failures.push(...validateReciprocalHreflang(hreflangPages, csmManagedPaths));
  const current = hreflangPages.find(p => p.canonicalUrl === canonicalUrl);
  if (hreflangPages.length && (!current || current.site !== site || current.questionId !== questionId || current.intentKey !== review.intentKey))
    failures.push('HREFLANG_INTENT_MISMATCH');
  if (!ownedCanonical(canonicalUrl, site)) failures.push('SITE_URL');
  if (relatedLinks.some(link => !siteSchema.options.some(key => ownedCanonical(link.url, key))))
    failures.push('RELATED_LINK_SITE');
  const rolloutOnly = new Set(hreflangPages.filter(p => p.canonicalUrl !== canonicalUrl).map(p => p.canonicalUrl));
  if (visibleUrls.some(raw => {
    const url = URL.parse(raw, canonicalUrl);
    return !url || rolloutOnly.has(url.href) || /(?:^|[./_-])(?:staging|preview|candidate|localhost)(?:[./_:-]|$)/i.test(url.host+url.pathname)
      || /^(?:127\.|\[::1\]$)/.test(url.hostname) || url.searchParams.has('preview');
  })) failures.push('PUBLIC_DRAFT_URL');
  // Only the original, sealed Ticket 01 review predates explicit scopes.
  const legacy = questionId === ACTIVE_PACK.slot5Delivery.defaultRoutingQuestionId && site === 'GLOBAL' && !review.contentScope && !review.projectJurisdiction;
  if (!legacy && !relatedLinks.length && !hreflangPages.length) failures.push('RELATED_LINK_MISSING');
  if (!legacy && (!review.contentScope || !review.projectJurisdiction)) failures.push('PROJECT_SCOPE_MISSING');
  if (review.contentScope && review.contentScope !== 'GLOBAL' && review.contentScope !== site) failures.push('REGION_TEXT');
  const routing = {siteKey:site, ...siteRouting[site], contentScope:review.contentScope ?? 'GLOBAL',
    projectJurisdiction:review.projectJurisdiction ?? 'GLOBAL', robots:'noindex, nofollow',
    hreflangFile:'hreflang-candidates.json', csmStatus:failures.includes('CSM_SOVEREIGNTY_BLOCKED') ? 'BLOCKED' : 'CLEAR'} as const;
  return {failures, routing, candidates:current?.alternates ?? []};
}
