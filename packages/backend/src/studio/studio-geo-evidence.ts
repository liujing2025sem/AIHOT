import { chipshowPageOwnership, evidenceIdentitySchema, httpUrl, type DraftOption,
  type StructuredEvidenceRef } from '@aihot/contracts/studio-seo-geo';
import { loadSourceCatalog } from './source-catalog.ts';

export type PreflightDraftRow = DraftOption & {
  bodyEn: string;
  metaDescriptionEn: string | null;
  sourceUrl: string | null;
  existingUrl: string | null;
  evidence: unknown;
  evidenceIdentitiesRaw: unknown;
  taskRequest: unknown;
  recommendationCatalogRefs: unknown;
};

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function collectRawCatalogRefs(taskRequest: unknown, recommendationCatalogRefs: unknown): Record<string, unknown>[] {
  const req = asRecord(taskRequest);
  const plan = asRecord(req?.editorial_plan);
  // When the authoritative DB recommendation card explicitly stores catalog_refs (even []), use ONLY those so cleared/stale task copies cannot leak back.
  const sources = Array.isArray(recommendationCatalogRefs)
    ? recommendationCatalogRefs
    : (Array.isArray(plan?.catalog_refs) ? plan.catalog_refs : []);
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const item of sources) {
    const rec = asRecord(item);
    if (!rec) continue;
    const key = asString(rec.key) ?? asString(rec.source_key) ?? asString(rec.id) ?? asString(rec.sourceUrl) ?? asString(rec.source_url) ?? JSON.stringify(rec);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rec);
  }
  return out;
}

function normalizeCatalogReuseMode(
  rawReuse: string | null,
  identity: string,
): StructuredEvidenceRef['reuseMode'] {
  if (identity === 'BENCHMARK_ONLY' || rawReuse === 'benchmark_internal_only') return 'benchmark_internal_only';
  if (rawReuse === 'verbatim_permitted') return 'verbatim_permitted';
  if (
    rawReuse === 'restricted_verify_license'
    || rawReuse === 'standard_link_only_no_mirror'
    || rawReuse === 'member_or_paywall_no_mirror'
  ) return 'restricted_verify_license';
  if (
    rawReuse === 'link_and_summary'
    || rawReuse === 'link_and_original_summary'
    || rawReuse === 'public_notice_attribution'
    || rawReuse === 'own_site_reference'
  ) return 'link_and_summary';
  return undefined;
}

function hostOf(rawUrl: string): string | null {
  const parsed = URL.parse(rawUrl);
  return parsed ? parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '') : null;
}

function normalizeCompareUrl(rawUrl: string): string | null {
  const parsed = URL.parse(rawUrl.trim());
  if (!parsed) return null;
  parsed.hash = '';
  const pathClean = parsed.pathname.replace(/\/+$/, '') || '/';
  return `${parsed.protocol}//${parsed.hostname.toLowerCase().replace(/^www\./, '')}${parsed.port ? ':' + parsed.port : ''}${pathClean}${parsed.search}`;
}

export function classifySourceUrlFromCatalog(
  safeSourceUrl: string,
  catalogRefs: readonly Record<string, unknown>[],
  readCatalog = loadSourceCatalog,
): { identity: StructuredEvidenceRef['identity']; verificationStatus: NonNullable<StructuredEvidenceRef['verificationStatus']>; reuseMode?: StructuredEvidenceRef['reuseMode'] } {
  if (chipshowPageOwnership(safeSourceUrl) === 'own') {
    return { identity: 'SPEC_CATALOG_BOUND', verificationStatus: 'verified_primary' };
  }
  const normalizedSource = normalizeCompareUrl(safeSourceUrl);
  const sourceHost = hostOf(safeSourceUrl);
  for (const ref of catalogRefs) {
    const refUrl = asString(ref.sourceUrl) ?? asString(ref.source_url) ?? asString(ref.url);
    if (!refUrl) continue;
    const sameUrl = refUrl.trim() === safeSourceUrl || (normalizedSource !== null && normalizeCompareUrl(refUrl) === normalizedSource);
    if (!sameUrl) continue;
    const rawId = asString(ref.evidenceIdentity) ?? asString(ref.evidence_identity) ?? asString(ref.identity);
    const parsedId = rawId ? evidenceIdentitySchema.safeParse(rawId) : null;
    if (parsedId?.success) {
      const rawStatus = asString(ref.verificationStatus) ?? asString(ref.verification_status);
      // Missing verificationStatus on a card ref stays unverified rather than implicitly promoted to verified_primary.
      const verificationStatus = (rawStatus === 'verified_primary' || rawStatus === 'verified_secondary' || rawStatus === 'archive_only' || rawStatus === 'unverified')
        ? rawStatus
        : 'unverified';
      const reuseMode = parsedId.data === 'BENCHMARK_ONLY' ? 'benchmark_internal_only' as const : undefined;
      return { identity: parsedId.data, verificationStatus, reuseMode };
    }
  }
  if (sourceHost) {
    const catalog = readCatalog();
    // Match procurement examples by exact normalized URL only so an unrelated notice hosted on the same portal (e.g. bidlocker.us) cannot inherit another notice's verification status.
    const matchedExample = catalog.procurementExamples.find(
      ex => ex.sourceUrl === safeSourceUrl || (normalizedSource !== null && normalizeCompareUrl(ex.sourceUrl) === normalizedSource),
    );
    if (matchedExample) {
      return { identity: matchedExample.evidenceIdentity, verificationStatus: matchedExample.verificationStatus };
    }
    const matchedSite = catalog.websites.find(site => {
      const urls = [site.homeUrl, site.entryUrl].filter((u): u is string => Boolean(u));
      return urls.some(u => {
        const h = hostOf(u);
        return h && (sourceHost === h || sourceHost.endsWith('.' + h));
      });
    });
    if (matchedSite) {
      return {
        identity: matchedSite.evidenceIdentity,
        verificationStatus: matchedSite.verificationStatus,
        reuseMode: matchedSite.evidenceIdentity === 'BENCHMARK_ONLY' ? 'benchmark_internal_only' : undefined,
      };
    }
  }
  // Unlisted external URLs stay unverified until explicitly matched to a verified catalog authority or own Chipshow page.
  return { identity: 'EXTERNAL_AUTHORITY_REF', verificationStatus: 'unverified' };
}

export function extractStructuredEvidence(row: PreflightDraftRow): {
  structuredEvidenceRefs: StructuredEvidenceRef[];
  evidenceIdentities: string[];
  catalogRefs: Record<string, unknown>[];
} {
  const structuredEvidenceRefs: StructuredEvidenceRef[] = [];
  const evidenceIdentities: string[] = [];

  if (Array.isArray(row.evidenceIdentitiesRaw)) {
    for (const item of row.evidenceIdentitiesRaw) {
      if (typeof item === 'string' && item.trim()) evidenceIdentities.push(item.trim());
    }
  }

  const catalogRefs = collectRawCatalogRefs(row.taskRequest, row.recommendationCatalogRefs);

  const safeSourceUrl = row.sourceUrl && httpUrl(row.sourceUrl) ? row.sourceUrl.trim() : null;
  if (safeSourceUrl && Array.isArray(row.evidence)) {
    const classified = classifySourceUrlFromCatalog(safeSourceUrl, catalogRefs);
    row.evidence.forEach((entry, idx) => {
      const rec = asRecord(entry);
      const claim = asString(rec?.claim);
      const quote = asString(rec?.quote);
      if (!claim || !quote) return;
      structuredEvidenceRefs.push({
        id: `draft-evidence-${idx + 1}`,
        identity: classified.identity,
        sourceUrl: safeSourceUrl,
        verificationStatus: classified.verificationStatus,
        ...(classified.reuseMode ? { reuseMode: classified.reuseMode } : {}),
        claim,
        quote,
      });
    });
  }

  catalogRefs.forEach((rec, idx) => {
    const rawIdentity = asString(rec.evidenceIdentity) ?? asString(rec.evidence_identity) ?? asString(rec.identity);
    const parsedIdentity = rawIdentity ? evidenceIdentitySchema.safeParse(rawIdentity) : null;
    if (!parsedIdentity?.success) return;
    const licenseAttr = asRecord(rec.licenseAttribution);
    const refUrl = asString(rec.sourceUrl) ?? asString(rec.source_url) ?? asString(rec.url) ?? asString(licenseAttr?.sourceUrl);
    if (refUrl && !httpUrl(refUrl)) return;
    const rawReuse = asString(licenseAttr?.reuseMode) ?? asString(rec.reuse_mode) ?? asString(rec.reuseMode);
    const rawStatus = asString(rec.verificationStatus) ?? asString(rec.verification_status);
    const verificationStatus = (rawStatus === 'verified_primary' || rawStatus === 'verified_secondary' || rawStatus === 'archive_only' || rawStatus === 'unverified')
      ? rawStatus
      : undefined;
    structuredEvidenceRefs.push({
      id: asString(rec.key) ?? asString(rec.source_key) ?? asString(rec.id) ?? `catalog-ref-${idx + 1}`,
      identity: parsedIdentity.data,
      sourceUrl: refUrl,
      ...(verificationStatus ? { verificationStatus } : {}),
      publisher: asString(rec.buyer) ?? asString(rec.publisher) ?? asString(rec.entity_or_authority) ?? asString(rec.title),
      reuseMode: normalizeCatalogReuseMode(rawReuse, parsedIdentity.data),
      attributionRequired: licenseAttr?.required === true || rec.attribution_required === true || rec.attributionRequired === true,
      attributionText: asString(licenseAttr?.note) ?? asString(rec.attribution_note) ?? asString(rec.attribution_text) ?? asString(rec.attributionText),
      verifiedAt: asString(rec.lastVerifiedAt) ?? asString(rec.verified_at) ?? asString(rec.last_verified_at),
    });
  });

  return { structuredEvidenceRefs, evidenceIdentities, catalogRefs };
}
