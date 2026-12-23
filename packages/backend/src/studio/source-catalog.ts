// Read-only 92-site source catalog & EU/NA tender intelligence deep module.
// Strictly offline: reads the active pack’s source-catalog.json only, makes zero outbound network calls,
// never mutates active crawl sources, never inserts studio_questions, and never enqueues studioPrep jobs.
import { chipshowInternalBrand } from '@aihot/site/editorial';
import { hasCrawlRoster, industryData } from '../industry.ts';
import {
  CATALOG_CATEGORIES,
  CATALOG_REGIONS,
  CUSTOMER_COLUMNS,
  EVIDENCE_IDENTITIES,
  catalogRefSchema,
  promoteCatalogInputSchema,
  sourceCatalogFileSchema,
  sourceCatalogQuerySchema,
  type CatalogCategory,
  type CatalogEntryKind,
  type CatalogRef,
  type CatalogRegion,
  type CustomerColumn,
  type ProcurementExample,
  type PromoteCatalogResponse,
  type SourceCatalogBusinessSource,
  type SourceCatalogFile,
  type SourceCatalogResponse,
  type SourceCatalogSummary,
  type SourceCatalogWebsite,
} from '@aihot/contracts/source-catalog';
import { audit } from '../audit.ts';
import { sql, type Db } from '../db.ts';
import { sha256 } from '../lib/ids.ts';
import { piiCode } from './studio-demand-csv.ts';


const invalid = (message: string): never => {
  throw Object.assign(new Error(message), { statusCode: 400 });
};

let cachedCatalog: SourceCatalogFile | null = null;

/** Loads and validates the versioned 92-site catalog JSON from disk (cached in-process). */
export function loadSourceCatalog(): SourceCatalogFile {
  if (cachedCatalog) return cachedCatalog;
  if (!hasCrawlRoster) throw Object.assign(new Error('当前行业未配置采集目录。请在买家问题中使用已核实的原文链接。'), { statusCode: 422 });
  cachedCatalog = sourceCatalogFileSchema.parse(industryData('source-catalog.json'));
  return cachedCatalog;
}

/** Rejects PII (email/phone/URL) and cross-brand leaks in operator notes before persistence. */
export function validateCatalogNote(note?: string): string | undefined {
  if (note === undefined) return undefined;
  const trimmed = note.trim();
  if (!trimmed) return undefined;
  const pii = piiCode(trimmed);
  if (pii === 'PII_EMAIL') invalid('备注包含邮箱等隐私信息（PII），请删除后再保存候选。');
  if (pii === 'PII_PHONE') invalid('备注包含电话等隐私信息（PII），请删除后再保存候选。');
  if (pii === 'PII_URL') invalid('备注不要粘贴外部链接（PII/URL 限制）；原信源出处会自动随目录引用保留。');
  if (chipshowInternalBrand.test(trimmed.normalize('NFKC'))) {
    invalid('备注包含其他品牌或内部系统名称，请删除后再保存候选。');
  }
  return trimmed;
}

function cleanQueryParam(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function matchesSearch(haystack: Array<string | null | undefined>, needle: string): boolean {
  if (!needle) return true;
  const q = needle.toLowerCase();
  return haystack.some((part) => typeof part === 'string' && part.toLowerCase().includes(q));
}

function buildSummary(
  catalog: SourceCatalogFile,
  filteredWebsites: SourceCatalogWebsite[],
  filteredBusinessSources: SourceCatalogBusinessSource[],
  filteredProcurementExamples: ProcurementExample[],
): SourceCatalogSummary {
  const byRegion = Object.fromEntries(CATALOG_REGIONS.map((r) => [r, 0])) as Record<CatalogRegion, number>;
  const byCustomerColumn = Object.fromEntries(CUSTOMER_COLUMNS.map((c) => [c, 0])) as Record<CustomerColumn, number>;
  const byEvidenceIdentity = Object.fromEntries(EVIDENCE_IDENTITIES.map((e) => [e, 0])) as Record<
    (typeof EVIDENCE_IDENTITIES)[number],
    number
  >;
  const byCategory: Record<string, number> = {};

  for (const site of catalog.websites) {
    byRegion[site.region] += 1;
    byCustomerColumn[site.customerColumn] += 1;
    byEvidenceIdentity[site.evidenceIdentity] += 1;
    byCategory[site.category] = (byCategory[site.category] ?? 0) + 1;
  }

  return {
    totalWebsites: catalog.websites.length,
    filteredWebsites: filteredWebsites.length,
    totalBusinessSources: catalog.businessSources.length,
    filteredBusinessSources: filteredBusinessSources.length,
    euTenderPortals: catalog.businessSources.filter((b) => b.subGroup === 'eu_tender').length,
    naTenderPortals: catalog.businessSources.filter((b) => b.subGroup === 'na_tender').length,
    commercialIntelSources: catalog.businessSources.filter((b) => b.subGroup === 'commercial_intel').length,
    totalProcurementExamples: catalog.procurementExamples.length,
    filteredProcurementExamples: filteredProcurementExamples.length,
    activeProcurementExamples: catalog.procurementExamples.filter((p) => p.activeOpportunity).length,
    competitorWebsites: catalog.websites.filter((s) => s.evidenceIdentity === 'BENCHMARK_ONLY').length,
    upstreamWebsites: catalog.websites.filter((s) => s.evidenceIdentity === 'UPSTREAM_SUPPLIER_REF').length,
    crawlLinkedWebsites: catalog.websites.filter((s) => s.crawlLinked).length,
    byRegion,
    byCustomerColumn,
    byEvidenceIdentity,
    byCategory,
  };
}

/** Pure read-only catalog query with zero outbound network calls. */
export function querySourceCatalog(rawQuery: Record<string, unknown> = {}): SourceCatalogResponse {
  const catalog = loadSourceCatalog();
  const parsed = sourceCatalogQuerySchema.parse({
    q: cleanQueryParam(rawQuery.q),
    region: cleanQueryParam(rawQuery.region),
    category: cleanQueryParam(rawQuery.category),
    customerColumn: cleanQueryParam(rawQuery.customerColumn),
    stage: cleanQueryParam(rawQuery.stage),
    verificationStatus: cleanQueryParam(rawQuery.verificationStatus),
    tab: cleanQueryParam(rawQuery.tab),
  });

  const q = parsed.q ?? '';
  const portalCategoryByKey = new Map(catalog.websites.map((w) => [w.key, w.category]));

  const websites = catalog.websites.filter((site) => {
    if (parsed.region && site.region !== parsed.region) return false;
    if (parsed.category && site.category !== parsed.category) return false;
    if (parsed.customerColumn && site.customerColumn !== parsed.customerColumn) return false;
    if (parsed.verificationStatus && site.verificationStatus !== parsed.verificationStatus) return false;
    return matchesSearch(
      [site.key, site.name, site.category, site.jurisdiction, site.purpose, site.note, site.homeUrl, site.entryUrl],
      q,
    );
  });

  const businessSources = catalog.businessSources.filter((bs) => {
    if (parsed.region && bs.region !== parsed.region) return false;
    if (parsed.category && bs.category !== parsed.category) return false;
    if (parsed.customerColumn && bs.customerColumn !== parsed.customerColumn) return false;
    if (parsed.verificationStatus && bs.verificationStatus !== parsed.verificationStatus) return false;
    return matchesSearch(
      [
        bs.key,
        bs.name,
        bs.category,
        bs.jurisdiction,
        bs.authority,
        bs.sourceRole,
        bs.audience,
        bs.decision,
        bs.contentIdea,
        bs.noticeSemanticsNote,
        bs.entryUrl,
      ],
      q,
    );
  });

  const procurementExamples = catalog.procurementExamples.filter((ex) => {
    if (parsed.region && ex.region !== parsed.region) return false;
    if (parsed.customerColumn && ex.customerColumn !== parsed.customerColumn) return false;
    if (parsed.stage && ex.procurementStage !== parsed.stage) return false;
    if (parsed.verificationStatus && ex.verificationStatus !== parsed.verificationStatus) return false;
    if (parsed.category) {
      const portalCategory = portalCategoryByKey.get(ex.sourcePortalKey);
      if (portalCategory !== parsed.category) return false;
    }
    return matchesSearch(
      [
        ex.key,
        ex.title,
        ex.buyer,
        ex.jurisdiction,
        ex.sourceId,
        ex.nativeNoticeType,
        ex.procurementRegime,
        ex.procedureOrLot,
        ex.scope,
        ex.technologyClass,
        ex.customerUse,
        ex.editorialGuardrail,
        ex.sourceUrl,
      ],
      q,
    );
  });

  const contentPlans = parsed.customerColumn
    ? catalog.contentPlans.filter((plan) => plan.customerColumn === parsed.customerColumn)
    : catalog.contentPlans;

  const categories = [...CATALOG_CATEGORIES].filter((cat) =>
    catalog.websites.some((site) => site.category === cat),
  ) as CatalogCategory[];

  return {
    schema: catalog.schema,
    asOfLocal: catalog.asOfLocal,
    timezone: catalog.timezone,
    readOnly: true,
    outboundNetworkCalls: 0,
    filters: {
      q,
      region: parsed.region ?? '',
      category: parsed.category ?? '',
      customerColumn: parsed.customerColumn ?? '',
      stage: parsed.stage ?? '',
      verificationStatus: parsed.verificationStatus ?? '',
      tab: parsed.tab ?? 'sites',
    },
    categories,
    summary: buildSummary(catalog, websites, businessSources, procurementExamples),
    websites,
    businessSources,
    procurementExamples,
    contentPlans,
  };
}

export interface CatalogCandidateDocument {
  key: string;
  trigger: 'M';
  origin: 'catalog';
  question_id: null;
  article_id: null;
  article_revision: null;
  title: string;
  change: string;
  reason: string;
  evidence: [];
  catalog_refs: CatalogRef[];
  action: 'new_explainer';
  channels: ['blog', 'social'];
  existing_url: '';
  requires_first_party: false;
  needs_material: true;
  demand_mentions: 0;
  priority: 2;
}

type FoundCatalogEntry =
  | { kind: 'site'; entry: SourceCatalogWebsite }
  | { kind: 'business_source'; entry: SourceCatalogBusinessSource }
  | { kind: 'procurement_example'; entry: ProcurementExample };

function findCatalogEntry(catalog: SourceCatalogFile, kind: CatalogEntryKind, key: string): FoundCatalogEntry | null {
  if (kind === 'site') {
    const entry = catalog.websites.find((w) => w.key === key);
    return entry ? { kind, entry } : null;
  }
  if (kind === 'business_source') {
    const entry = catalog.businessSources.find((b) => b.key === key);
    return entry ? { kind, entry } : null;
  }
  const entry = catalog.procurementExamples.find((p) => p.key === key);
  return entry ? { kind, entry } : null;
}

function extractAddendumMeta(
  amendmentNote: string | null | undefined,
  noticeVersionRelation?: string | null,
): {
  addendumVersion: string | null;
  addendumPublishedAt: string | null;
} {
  if (!amendmentNote?.trim()) return { addendumVersion: null, addendumPublishedAt: null };
  // Extract dates ONLY when attached to an actual addendum/补遗 (never page modification dates on unrelated notices like PAVCO).
  const isAddendum = noticeVersionRelation === '补遗' || /\baddendum\b|补遗/i.test(amendmentNote);
  if (!isAddendum) return { addendumVersion: null, addendumPublishedAt: null };
  const paired = [...amendmentNote.matchAll(/\b(Addendum\s*#?\s*\d+)\b[^0-9\n]{0,12}(\d{4}-\d{2}-\d{2})?/gi)];
  if (paired.length > 0) {
    const last = paired[paired.length - 1]!;
    const dates = paired.map((m) => m[2]).filter((d): d is string => Boolean(d)).sort();
    return {
      addendumVersion: last[1]!.replace(/\s+/g, ' ').trim(),
      addendumPublishedAt: dates.length ? dates[dates.length - 1]! : null,
    };
  }
  const dates = [...amendmentNote.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].map((m) => m[1]!).sort();
  return {
    addendumVersion: null,
    addendumPublishedAt: dates.length ? dates[dates.length - 1]! : null,
  };
}

function buildRefAndCopy(found: FoundCatalogEntry, note?: string): {
  catalogRef: CatalogRef;
  title: string;
  change: string;
  reason: string;
} {
  const noteSuffix = note ? `｜运营备注：${note}` : '';
  if (found.kind === 'procurement_example') {
    const ex = found.entry;
    const { addendumVersion, addendumPublishedAt } = extractAddendumMeta(ex.amendmentNote, ex.noticeVersionRelation);
    const catalogRef = catalogRefSchema.parse({
      kind: 'procurement_example',
      key: ex.key,
      title: ex.title,
      sourceUrl: ex.sourceUrl,
      evidenceIdentity: ex.evidenceIdentity,
      verificationStatus: ex.verificationStatus,
      bomGuard: null,
      region: ex.region,
      jurisdiction: ex.jurisdiction,
      buyer: ex.buyer,
      nativeNoticeType: ex.nativeNoticeType,
      procedureOrLot: ex.procedureOrLot,
      procurementStage: ex.procurementStage,
      noticeVersionRelation: ex.noticeVersionRelation,
      customerColumn: ex.customerColumn,
      deadline: ex.deadline,
      timezone: ex.timezone,
      amountType: ex.amountType,
      addendumVersion,
      addendumPublishedAt,
      amendmentNote: ex.amendmentNote,
      editorialGuardrail: ex.editorialGuardrail,
      lastVerifiedAt: ex.lastVerifiedAt,
      licenseAttribution: ex.licenseAttribution,
    });
    return {
      catalogRef,
      title: `[${ex.customerColumn}] ${ex.buyer}: ${ex.title}`.slice(0, 220),
      change: `${ex.procurementStage}（${ex.noticeVersionRelation} · ${ex.nativeNoticeType}）｜截止：${ex.deadline}（${ex.timezone}）｜范围：${ex.scope}${noteSuffix}`,
      reason: `欧美真实招标参考（${ex.evidenceIdentity} · ${ex.participationPath}）：${ex.customerUse}。编辑边界：${ex.editorialGuardrail}。目录引用仅作线索出处，成稿仍须按原流程绑定完整原文证据。`,
    };
  }

  if (found.kind === 'business_source') {
    const bs = found.entry;
    const catalogRef = catalogRefSchema.parse({
      kind: 'business_source',
      key: bs.key,
      title: bs.name,
      sourceUrl: bs.entryUrl,
      evidenceIdentity: bs.evidenceIdentity,
      verificationStatus: bs.verificationStatus,
      bomGuard: null,
      region: bs.region,
      jurisdiction: bs.jurisdiction,
      procurementStage: null,
      noticeVersionRelation: null,
      customerColumn: bs.customerColumn,
      deadline: null,
      timezone: null,
      amountType: null,
      lastVerifiedAt: bs.lastVerifiedAt,
      licenseAttribution: bs.licenseAttribution,
    });
    return {
      catalogRef,
      title: `[${bs.customerColumn}] ${bs.name}（${bs.category}）`.slice(0, 220),
      change: `${bs.decision}｜内容方向：${bs.contentIdea}${noteSuffix}`,
      reason: `商业与招投标信源参考（${bs.evidenceIdentity} · ${bs.jurisdiction}）：${bs.coverageScope}。许可要求：${bs.licenseAttribution.note}。本候选不自动采集，成稿仍须绑定原文证据。`,
    };
  }

  const site = found.entry;
  const catalogRef = catalogRefSchema.parse({
    kind: 'site',
    key: site.key,
    title: site.name,
    sourceUrl: site.entryUrl ?? site.homeUrl,
    evidenceIdentity: site.evidenceIdentity,
    verificationStatus: site.verificationStatus,
    bomGuard: site.bomGuard,
    region: site.region,
    jurisdiction: site.jurisdiction,
    procurementStage: null,
    noticeVersionRelation: null,
    customerColumn: site.customerColumn,
    deadline: null,
    timezone: null,
    amountType: null,
    lastVerifiedAt: site.lastVerifiedAt,
    licenseAttribution: site.licenseAttribution,
  });
  const guardLabel =
    site.evidenceIdentity === 'BENCHMARK_ONLY'
      ? '竞品对标参考（BENCHMARK_ONLY，严禁转为自有产品能力陈述）'
      : site.evidenceIdentity === 'UPSTREAM_SUPPLIER_REF'
        ? `上游器件参考（UPSTREAM_SUPPLIER_REF · ${site.bomGuard}）`
        : site.evidenceIdentity === 'SPEC_CATALOG_BOUND'
          ? '自有站点基准（SPEC_CATALOG_BOUND，不替代实测证据）'
          : '外部权威/行业参考（EXTERNAL_AUTHORITY_REF）';
  return {
    catalogRef,
    title: `[${site.customerColumn}] ${site.name}（${site.category}）`.slice(0, 220),
    change: `${site.purpose}${site.note ? `｜${site.note}` : ''}${noteSuffix}`,
    reason: `行业信源目录参考｜${guardLabel}｜核验：${site.verificationNote}（${site.lastVerifiedAt}）。目录引用保留参考身份，不自动入采或写入问题地图，成稿仍须绑定完整原文。`,
  };
}

/** Pure builder used by both persistence and standalone contract tests. */
export function buildCatalogCandidateDocument(rawInput: unknown): {
  id: string;
  inputKey: string;
  catalogRef: CatalogRef;
  document: CatalogCandidateDocument;
  note?: string;
} {
  const input = promoteCatalogInputSchema.parse(rawInput);
  const note = validateCatalogNote(input.note);
  const catalog = loadSourceCatalog();
  const found = findCatalogEntry(catalog, input.kind, input.key);
  if (!found) {
    throw Object.assign(new Error(`目录中未找到 ${input.kind}:${input.key}`), { statusCode: 404 });
  }
  const inputKey = `catalog:${input.kind}:${input.key}`;
  const id = `recommendation-${sha256(inputKey).slice(0, 32)}`;
  const { catalogRef, title, change, reason } = buildRefAndCopy(found, note);
  const document: CatalogCandidateDocument = {
    key: inputKey,
    trigger: 'M',
    origin: 'catalog',
    question_id: null,
    article_id: null,
    article_revision: null,
    title,
    change,
    reason,
    evidence: [],
    catalog_refs: [catalogRef],
    action: 'new_explainer',
    channels: ['blog', 'social'],
    existing_url: '',
    requires_first_party: false,
    needs_material: true,
    demand_mentions: 0,
    priority: 2,
  };
  return { id, inputKey, catalogRef, document, note };
}

/**
 * Promotes a catalog site, business source, or procurement example into an idempotent local
 * recommendation candidate (`question_id = null`, `origin = 'catalog'`, typed `catalog_refs`).
 * Writes only to `studio_recommendations` + `audit_log`; zero `studio_questions` writes,
 * zero paid `studioPrep` jobs enqueued, and zero outbound network calls.
 */
export async function promoteCatalogCandidate(
  rawInput: unknown,
  actor: string,
  db: Db = sql,
): Promise<PromoteCatalogResponse | null> {
  const input = promoteCatalogInputSchema.parse(rawInput);
  const note = validateCatalogNote(input.note);
  const catalog = loadSourceCatalog();
  const found = findCatalogEntry(catalog, input.kind, input.key);
  if (!found) return null;

  const { id, inputKey, catalogRef, document } = buildCatalogCandidateDocument({
    kind: input.kind,
    key: input.key,
    ...(note ? { note } : {}),
  });

  const persist = async (tx: Db): Promise<PromoteCatalogResponse> => {
    const inserted = await tx<{ id: string }[]>`
      INSERT INTO studio_recommendations (id, input_key, question_id, document, updated_by)
      VALUES (${id}, ${inputKey}, ${null}, ${tx.json(document as never)}, ${actor})
      ON CONFLICT (input_key) DO NOTHING
      RETURNING id
    `;
    if (inserted.length > 0) {
      await audit(
        actor,
        'studio.recommendation.catalog',
        `studio-recommendation:${id}`,
        note ?? null,
        null,
        {
          kind: input.kind,
          key: input.key,
          origin: 'catalog',
          evidence_identity: catalogRef.evidenceIdentity,
          customer_column: catalogRef.customerColumn,
          procurement_stage: catalogRef.procurementStage,
        },
        { db: tx },
      );
    }
    const [card] = await tx<
      {
        id: string;
        input_key: string;
        question_id: null;
        status: string;
        task_id: string | null;
        document: Record<string, unknown> & { title?: string; catalog_refs?: CatalogRef[] };
      }[]
    >`SELECT id, input_key, question_id, status, task_id, document FROM studio_recommendations WHERE input_key = ${inputKey} FOR UPDATE`;

    let resolvedRefs: CatalogRef[] = card.document.catalog_refs ?? [catalogRef];
    // Refresh stale catalog_refs on existing cards from older builds (e.g. legacy PAVCO page modification date previously parsed as addendumPublishedAt).
    if (inserted.length === 0) {
      const staleNonAddendum = resolvedRefs.some(
        (ref) =>
          ref.key === catalogRef.key
          && ref.noticeVersionRelation !== '补遗'
          && Boolean(ref.addendumPublishedAt)
          && !catalogRef.addendumPublishedAt,
      );
      if (staleNonAddendum) {
        resolvedRefs = resolvedRefs.map((ref) => (ref.key === catalogRef.key ? catalogRef : ref));
        const nextDoc = { ...card.document, catalog_refs: resolvedRefs };
        await tx`UPDATE studio_recommendations SET document = ${tx.json(nextDoc as never)}, updated_by = ${actor} WHERE id = ${card.id}`;
      }
    }

    return {
      id: card.id,
      input_key: card.input_key,
      question_id: null,
      status: card.status,
      task_id: card.task_id,
      created: inserted.length > 0,
      origin: 'catalog',
      title: card.document.title ?? document.title,
      catalog_refs: resolvedRefs,
    };
  };

  return db === sql ? sql.begin(persist) : persist(db);
}
