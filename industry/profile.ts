import type { BatchPreviewExamples } from './batch-examples.ts';
import type { ActivePackManifest } from '@aihot/contracts/industry-pack';

export type GeoProfile = {
  questions: Record<string, {
    role: string; scenario: string; dimension: string; term: string; english: string; tutorial?: boolean;
  }>;
  productChecks: readonly string[];
  graphics: readonly {
    id: 'cabinet_fit' | 'port_load' | 'us_power' | 'eu_scope';
    name: string; site: 'global' | 'us' | 'eu'; fields: readonly string[];
  }[];
  baseline: {
    inquiryRows: string[];
    topics: readonly [query: string, host: string, position: number, volume: number | null, title: string, needsCard: boolean][];
    period: string;
    label: string;
  } | null;
};

// Only vocabulary is browser-visible. Crawl configuration, source lists and prompt files stay on the server.
export type IndustryProfile = (pack: ActivePackManifest) => {
  batchExamples: BatchPreviewExamples | null;
  geo: GeoProfile;
  demandCsvRows: string;
  buyerRoles: readonly string[];
  questionDimensions: readonly string[];
  writingExample: { file: string; handoff: string } | null;
  selectionContext: string;
  PLAIN_TERMS: readonly string[];
  TOPIC_TAGS: readonly string[];
  ENTITY_TAGS: readonly string[];
  EDITORIAL_ENTITY_IDS: readonly string[];
  TAG_SYNONYMS: Readonly<Record<string, string>>;
  ENTITIES: Record<string, { name: string; displayTag: string | null; aliases: string[]; orgNames?: string[]; otherNames?: string[] }>;
  IDENTITY_LEXICON: ReadonlyArray<{ id: string; name: string; patterns: RegExp[] }>;
  PUBLISHER_DOMAINS: ReadonlyArray<{ entityId: string; domains: readonly string[] }>;
  IDENTITY_CONTEXT_ALIASES: ReadonlyArray<{ entityId: string; pattern: RegExp }>;
  news: {
    projects: RegExp | null;
    component: RegExp | null;
    versionContext: RegExp;
    versionMarker: RegExp;
    upstreamCategories: readonly string[];
  };
};

// Packs without a crawl roster start with their own category and buyer vocabulary only.
export const industryFor: IndustryProfile = pack => {
  const { packId: id, brandName: name, brandNameZh } = pack;
  const aliases = [...new Set([name, brandNameZh, pack.slot1Identity.organization.name])];
  const { l1BuyerPainMap, strategicLanes } = pack.slot2Strategy;
  return {
    batchExamples: null,
    geo: {
      questions: Object.fromEntries(strategicLanes.map(lane => [lane.key, {
        role: l1BuyerPainMap.primaryBuyers[0], scenario: lane.label, dimension: '场景',
        term: lane.shortLabel, english: pack.industryLabelEn,
      }])),
      productChecks: Object.values(pack.slot4Editorial.kbSyncLabels),
      graphics: [],
      baseline: null,
    },
    demandCsvRows: '2026-W45,未知,网站,未知,采购需求,方案对比,选型|交付,需核对哪些适用条件与交付范围？,未知\r\n',
    buyerRoles: [...pack.slot2Strategy.l1BuyerPainMap.primaryBuyers, '未知'],
    questionDimensions: ['场景', ...pack.slot2Strategy.l1BuyerPainMap.searchIaDimensions],
    writingExample: null,
    selectionContext: pack.slot2Strategy.l0BrandSoul.proofBoundary,
    PLAIN_TERMS: [name.toLowerCase()],
    TOPIC_TAGS: pack.slot3Sources.categories.map(c => c.label),
    ENTITY_TAGS: [name],
    EDITORIAL_ENTITY_IDS: [id],
    TAG_SYNONYMS: {},
    ENTITIES: { [id]: { name, displayTag: name, aliases } },
    IDENTITY_LEXICON: [{ id, name, patterns: aliases.map(label => new RegExp(label.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'iu')) }],
    PUBLISHER_DOMAINS: [{ entityId: id, domains: pack.slot1Identity.ownedSites.map(s => s.ownedDomain) }],
    IDENTITY_CONTEXT_ALIASES: [],
    news: {
      projects: null,
      component: null,
      versionContext: /\b(?:firmware|software|release notes)\b|固件|软件|版本更新/iu,
      versionMarker: /(?:\b(?:version|release|firmware)|版本号?|固件)[\s:：.-]*$/i,
      upstreamCategories: [],
    },
  };
};
