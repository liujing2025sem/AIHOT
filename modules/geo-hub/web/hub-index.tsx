import { useState } from 'react';
import {
  Form,
  Link,
  useLoaderData,
  useNavigate,
  useSearchParams,
  type LoaderFunctionArgs,
  type MetaDescriptor,
} from 'react-router';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Cpu,
  FileCode2,
  FileSpreadsheet,
  HelpCircle,
  Image as ImageIcon,
  Plus,
  Search,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import { API_BASE_URL, cachedPage, loadOr404, pageHeaders } from '@aihot/web/lib/api.server';
import { copyText } from '@aihot/web/lib/clipboard';
import { pageMeta, siteUrl } from '@aihot/web/lib/seo';
import type { Screen } from '@aihot/web/components/shell/screens';
import { CSM_LOCALES, type HubLocaleConfig, type HubLocaleHubCopy } from '@aihot/contracts/geo-hub-i18n';
import {
  GEO_PILLARS,
  HubMatcher,
  pillarMeta,
  type HubArticleSummary,
  type HubListResponse,
  type HubMatchRequest,
  type HubMatchResponse,
  type HubPillarStat,
} from './hub-matcher.tsx';
import './geo-hub.css';
import { renderBdiText, stripBdiMarkup, stripBdiTags } from './bdi-text.ts';

type HubPageResponse = HubListResponse & {
  locale?: string;
  localeConfig?: HubLocaleConfig;
  localeCopy?: HubLocaleHubCopy;
  chrome?: HubLocaleHubCopy['chrome'];
};

export const handle: Screen = { tab: 'hub', name: 'LED Engineering Hub' };
export { pageHeaders as headers };

interface HubFilters {
  q: string;
  pillar: string;
  category: string;
  persona: string;
  intent: string;
  minScore: string;
  sort: 'score' | 'newest' | 'depth' | 'title';
  page: number;
  pageSize: number;
}

const VALID_SORTS = new Set(['score', 'newest', 'depth', 'title']);

// Aligned 1:1 with master-plan.json geo_intent enum values
const INTENTS = [
  { value: '', label: 'All Intents' },
  { value: 'comparison', label: 'Comparison' },
  { value: 'specification', label: 'Specification' },
  { value: 'procurement', label: 'Procurement & RFP' },
  { value: 'troubleshooting', label: 'Troubleshooting' },
  { value: 'informational', label: 'Technical Reference' },
  { value: 'news_analysis', label: 'Market & Standards' },
];

interface PersonaQuickEntry {
  id: 'end_client' | 'integrator' | 'procurement';
  title: string;
  subtitle: string;
  intent: string;
  matcherPreset: Partial<HubMatchRequest>;
}

const PERSONA_ENTRIES: PersonaQuickEntry[] = [
  {
    id: 'end_client',
    title: 'End-Client / Venue Owner',
    subtitle: 'DOOH billboards, retail flagships & architecture trade-offs',
    intent: 'comparison',
    matcherPreset: {
      scenario: 'outdoor_dooh',
      widthM: 9.0,
      heightM: 4.5,
      viewingDistanceM: 12.0,
      environment: 'outdoor',
      priority: 'weather_reliability',
      region: 'US',
    },
  },
  {
    id: 'integrator',
    title: 'Pro-AV System Integrator',
    subtitle: 'Pixel pitch, 7680Hz camera refresh, signal ports & cabinet grids',
    intent: 'specification',
    matcherPreset: {
      scenario: 'virtual_production',
      widthM: 12.0,
      heightM: 4.0,
      viewingDistanceM: 3.5,
      environment: 'indoor',
      priority: 'camera_performance',
      region: 'US',
    },
  },
  {
    id: 'procurement',
    title: 'Procurement / RFP Manager',
    subtitle: '5-year power TCO, UL/CE compliance, spares & FAT/SAT checklists',
    intent: 'procurement',
    matcherPreset: {
      scenario: 'control_room',
      widthM: 6.0,
      heightM: 2.5,
      viewingDistanceM: 3.0,
      environment: 'indoor',
      priority: 'low_tco',
      region: 'EU',
    },
  },
];

function parseFilters(sp: URLSearchParams): HubFilters {
  const sortRaw = sp.get('sort') ?? 'score';
  const pageRaw = Number.parseInt(sp.get('page') ?? '1', 10);
  const pageSizeRaw = Number.parseInt(sp.get('pageSize') ?? '24', 10);
  return {
    q: (sp.get('q') ?? '').trim(),
    pillar: (sp.get('pillar') ?? '').trim().toUpperCase(),
    category: (sp.get('category') ?? '').trim(),
    persona: (sp.get('persona') ?? '').trim(),
    intent: (sp.get('intent') ?? '').trim(),
    minScore: (sp.get('minScore') ?? '').trim(),
    sort: (VALID_SORTS.has(sortRaw) ? sortRaw : 'score') as HubFilters['sort'],
    page: Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1,
    pageSize: Number.isFinite(pageSizeRaw) && pageSizeRaw >= 1 && pageSizeRaw <= 100 ? pageSizeRaw : 24,
  };
}

function buildHubQuery(filters: HubFilters, patch: Partial<HubFilters> = {}, basePath = '/hub'): string {
  const merged = { ...filters, ...patch };
  const sp = new URLSearchParams();
  if (merged.q) sp.set('q', merged.q);
  if (merged.pillar) sp.set('pillar', merged.pillar);
  if (merged.category) sp.set('category', merged.category);
  if (merged.persona) sp.set('persona', merged.persona);
  if (merged.intent) sp.set('intent', merged.intent);
  if (merged.minScore) sp.set('minScore', merged.minScore);
  if (merged.sort && merged.sort !== 'score') sp.set('sort', merged.sort);
  if (merged.page > 1) sp.set('page', String(merged.page));
  if (merged.pageSize !== 24) sp.set('pageSize', String(merged.pageSize));
  const qs = sp.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

function localeFromPath(pathname: string): string | undefined {
  const segment = pathname.split('/')[2]?.toLowerCase();
  return CSM_LOCALES.some((item) => item.locale === segment && segment !== 'en') ? segment : undefined;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const locale = localeFromPath(url.pathname);
  const filters = parseFilters(url.searchParams);
  const apiParams = new URLSearchParams();
  if (filters.q) apiParams.set('q', filters.q);
  if (filters.pillar) apiParams.set('pillar', filters.pillar);
  if (filters.category) apiParams.set('category', filters.category);
  if (filters.persona) apiParams.set('persona', filters.persona);
  if (filters.intent) apiParams.set('intent', filters.intent);
  if (filters.minScore) apiParams.set('minScore', filters.minScore);
  apiParams.set('sort', filters.sort);
  apiParams.set('page', String(filters.page));
  apiParams.set('pageSize', String(filters.pageSize));

  const upstream = new Headers();
  const endpoint = locale ? `/api/v1/hub/l10n/${locale}/articles?${apiParams.toString()}` : `/api/v1/hub/articles?${apiParams.toString()}`;
  const data = await loadOr404<HubPageResponse>(endpoint, {
    responseHeaders: upstream,
    signal: request.signal,
  });
  const matchRequest: HubMatchRequest = {
    scenario: 'meeting_room',
    widthM: 4.8,
    heightM: 2.7,
    viewingDistanceM: 3.5,
    environment: 'indoor',
    priority: 'image_clarity',
    region: (data.localeConfig?.regionCode ?? 'US') as HubMatchRequest['region'],
    ...(locale ? { locale } : {}),
  };
  const matchResponse = await fetch(`${API_BASE_URL}/api/v1/hub/match`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'x-aihot-ssr': '1' },
    body: JSON.stringify(matchRequest),
    signal: request.signal,
  });
  if (!matchResponse.ok) throw new Error(`hub matcher returned HTTP ${matchResponse.status}`);
  const initialMatch = (await matchResponse.json()) as HubMatchResponse;
  return cachedPage(60, { data, filters, locale: locale ?? 'en', localeConfig: data.localeConfig, localeCopy: data.localeCopy, initialMatch }, upstream);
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
  data?: { data?: HubPageResponse; filters?: HubFilters; locale?: string };
  loaderData?: { data?: HubPageResponse; filters?: HubFilters; locale?: string };
}) {
  const payload = args.loaderData ?? args.data;
  const f = payload?.filters;
  const locale = payload?.locale && payload.locale !== 'en' ? payload.locale : undefined;
  const localeCopy = payload?.data?.localeCopy;
  const hubPath = locale ? `/hub/${locale}` : '/hub';
  const pillar = f?.pillar ? pillarMeta(f.pillar) : null;
  const hasSecondaryFilters = !!(
    f && (f.q || f.intent || f.category || f.persona || f.minScore || f.page > 1)
  );
  // Single-pillar views (/hub?pillar=P01..P10) remain indexable with self-referencing canonicals (FIX-P1-03)
  const isSinglePillarView = Boolean(pillar && !hasSecondaryFilters);
  const canonicalPath = isSinglePillarView
    ? `${hubPath}?pillar=${encodeURIComponent(pillar!.id)}`
    : hubPath;
  const noindex = hasSecondaryFilters;

  const title = stripBdiTags(pillar
    ? `${pillar.id} ${pillar.label} — Commercial LED Engineering Hub`
    : localeCopy?.chrome.title ?? 'Commercial LED Engineering Knowledge & Solution Hub');
  const description = stripBdiTags(pillar
    ? `Chipshow technical buyer guides, specification tables, parametric layouts, and compliance references for ${pillar.label}.`
    : localeCopy?.chrome.subtitle ?? 'Commercial LED engineering hub with deterministic integer cabinet spec matcher, parametric SVG layouts, CSV specification tables, and source-linked compliance standards.');

  const base = siteUrl();
  const items = payload?.data?.items ?? [];

  const jsonLdBlocks: Array<Record<string, unknown>> = [];
  if (!noindex && items.length > 0) {
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: title,
      url: `${base}${canonicalPath}`,
      numberOfItems: items.length,
      itemListElement: items.slice(0, 30).map((item, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: stripBdiTags(item.titleEn),
        url: `${base}${locale ? `/hub/${locale}/${item.slug}` : `/hub/${item.slug}`}`,
      })),
    });
  }
  if (!noindex && !pillar) {
    jsonLdBlocks.push({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Interactive LED Spec & Solution Matcher',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      url: `${base}${hubPath}#spec-matcher`,
      description:
        'Deterministic commercial LED display configurator calculating integer cabinet grids, pixel pitch, native resolution, power load, HVAC BTU/h, Ethernet port capacity, and regional compliance checklists.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    });
  }

  if (!noindex) {
    const faqs = (localeCopy?.faqs ?? []).map((faq) => ({ '@type': 'Question', name: stripBdiTags(faq.q), acceptedAnswer: { '@type': 'Answer', text: stripBdiTags(faq.a) } }));
    jsonLdBlocks.unshift({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'CollectionPage', '@id': `${base}${hubPath}#collection`, name: title, url: `${base}${hubPath}`, inLanguage: localeCopy?.locale ?? 'en' },
        jsonLdBlocks.find((block) => block['@type'] === 'ItemList') ?? { '@type': 'ItemList', itemListElement: [] },
        jsonLdBlocks.find((block) => block['@type'] === 'SoftwareApplication') ?? { '@type': 'SoftwareApplication', name: 'LED Wall Fit, Power & Submittal Calculator', applicationCategory: 'BusinessApplication', operatingSystem: 'Web' },
        { '@type': 'FAQPage', mainEntity: faqs, inLanguage: localeCopy?.locale ?? 'en' },
        { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'LED Engineering Hub', item: `${base}${hubPath}` }] },
      ],
    });
  }

  const tags = withHubLocale(
    pageMeta({
      title,
      description,
      path: canonicalPath,
      noindex,
      jsonLd: jsonLdBlocks.length ? stripBdiMarkup(jsonLdBlocks) : undefined,
    }),
    locale ?? 'en',
    canonicalPath,
  );

  tags.push({
    tagName: 'link',
    rel: 'alternate',
    type: 'text/markdown',
    href: locale ? `/api/v1/agent/hub/l10n/${locale}` : '/api/v1/agent/hub',
  });

  const alternateTags: MetaDescriptor[] = [
    { tagName: 'link', rel: 'alternate', href: `${siteUrl()}/hub`, hrefLang: 'x-default' },
    { tagName: 'link', rel: 'alternate', href: `${siteUrl()}/hub`, hrefLang: 'en' },
    ...CSM_LOCALES.filter((item) => item.locale !== 'en').map((item) => ({ tagName: 'link' as const, rel: 'alternate' as const, href: `${siteUrl()}/hub/${item.locale}`, hrefLang: item.hreflang })),
  ];

  return [...tags, ...alternateTags];
}

export default function HubIndex() {
  const { data, filters, locale = 'en', localeConfig, localeCopy, initialMatch } = useLoaderData<typeof loader>();
  const hubBasePath = locale === 'en' ? '/hub' : `/hub/${locale}`;
  const hubArticlePath = (slug: string) => locale === 'en' ? `/hub/${slug}` : `/hub/${locale}/${slug}`;
  const localized = locale !== 'en';
  const ui = localeCopy?.ui ?? {};
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null);
  const [activePersona, setActivePersona] = useState<PersonaQuickEntry['id'] | null>(null);
  const [matcherPreset, setMatcherPreset] = useState<Partial<HubMatchRequest> | null>(null);
  const [matcherPresetSeq, setMatcherPresetSeq] = useState<number>(0);

  // Apple-style 2–3 guide side-by-side comparison state
  const [compareItems, setCompareItems] = useState<HubArticleSummary[]>([]);
  const [compareDrawerOpen, setCompareDrawerOpen] = useState<boolean>(false);

  const hasActiveFilter = !!(
    filters.q ||
    filters.pillar ||
    filters.category ||
    filters.persona ||
    filters.intent ||
    filters.minScore
  );

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  const pillarLookup = new Map<string, HubPillarStat>(data.pillars.map((p) => [p.id, p]));
  const orderedPillars = GEO_PILLARS.map((def) => {
    const live = pillarLookup.get(def.id);
    return {
      ...def,
      count: live?.count ?? 0,
      avgScore: live?.avgScore ?? 0,
    };
  });

  const coveredPillarsCount = orderedPillars.filter((p) => p.count > 0).length;
  const matrixRows = localeCopy?.pillarMatrix ?? orderedPillars.map((pillar) => ({
    id: pillar.id,
    label: pillar.label,
    intent: 'engineering reference',
    verdict: pillar.label,
    pitch: '0.7–10 mm',
    luminance: '600–10,000 cd/m²',
    refresh: '≥3,840 Hz',
    standards: 'IEC 62368-1 · EMC · project dossier',
  }));

  async function copyEndpoint(path: string) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    try {
      await copyText(`${origin}${path}`);
      setCopiedEndpoint(path);
      setTimeout(() => setCopiedEndpoint((prev) => (prev === path ? null : prev)), 1500);
    } catch {
      // ignore clipboard error
    }
  }

  function handleSortChange(nextSort: HubFilters['sort']) {
    const next = new URLSearchParams();
    if (filters.q) next.set('q', filters.q);
    if (filters.pillar) next.set('pillar', filters.pillar);
    if (filters.category) next.set('category', filters.category);
    if (filters.persona) next.set('persona', filters.persona);
    if (filters.intent) next.set('intent', filters.intent);
    if (filters.minScore) next.set('minScore', filters.minScore);
    if (nextSort !== 'score') next.set('sort', nextSort);
    setSearchParams(next, { preventScrollReset: true });
  }

  function handlePersonaSelect(entry: PersonaQuickEntry) {
    setActivePersona(entry.id);
    setMatcherPreset(entry.matcherPreset);
    setMatcherPresetSeq((n) => n + 1);
    navigate(buildHubQuery(filters, { intent: entry.intent, page: 1 }, hubBasePath), { preventScrollReset: true });
  }

  function toggleCompare(item: HubArticleSummary) {
    setCompareItems((prev) => {
      const exists = prev.some((x) => x.slug === item.slug);
      if (exists) {
        const next = prev.filter((x) => x.slug !== item.slug);
        if (next.length === 0) setCompareDrawerOpen(false);
        return next;
      }
      if (prev.length >= 3) return prev;
      return [...prev, item];
    });
  }

  function personaIcon(id: PersonaQuickEntry['id']) {
    if (id === 'end_client') return <Building2 size={15} aria-hidden="true" />;
    if (id === 'integrator') return <Cpu size={15} aria-hidden="true" />;
    return <Briefcase size={15} aria-hidden="true" />;
  }

  return (
    <div className="gh-root">
      <div className={`gh-hub ${compareItems.length > 0 ? 'gh-hub-has-compare' : ''}`}>
        {/* 1. Engineering Telemetry Header */}
        <header className="gh-hero">
          <nav className="gh-locale-bar" aria-label="Language and market">
            <Link to="/hub" aria-current={!localized ? 'page' : undefined}>EN</Link>
            {CSM_LOCALES.filter((item) => item.locale !== 'en').map((item) => (
              <Link key={item.locale} to={`/hub/${item.locale}`} aria-current={locale === item.locale ? 'page' : undefined}>{item.hreflang === 'zh-CN' ? '简体' : item.hreflang === 'zh-TW' ? '繁體' : item.hreflang.toUpperCase()}</Link>
            ))}
          </nav>
          <div className="gh-hero-copy">
            <h1>{renderBdiText(localeCopy?.chrome.title ?? 'Commercial LED Display Engineering Hub: 0.7–10 mm Pitch, 600–10,000 cd/m² & Source-linked Cabinet Specs')}</h1>
            <section id="tldr" className="gh-direct-answer" aria-label="Direct engineering answer">
              {renderBdiText(localeCopy?.heroDirectAnswer ?? 'Chipshow commercial LED walls are sized from an integer cabinet grid, then checked against viewing distance, power and local compliance. A 640 × 480 mm cabinet is 4:3, so a 4 × 3 array creates a 16:9 wall. Plan peak power first, then use 0.30 of peak as an operating scenario. Select the regional dossier before procurement, including UL and NEC in the US, CE and IEC in Europe, PSE in Japan, KC in Korea, or the applicable local authority.')}
            </section>
          </div>
          {localized && localeConfig && (
            <section className="gh-country-strip" aria-label={`${localeConfig.regionCode} electrical and compliance basis`}>
              <strong>{renderBdiText(localeCopy?.targetCountrySpecBanner.title ?? `${localeConfig.regionCode} target-country basis`)}</strong>
              <span>{renderBdiText(localeCopy?.targetCountrySpecBanner.voltageLabel ?? localeConfig.voltageLabel)}</span>
              <span>{renderBdiText((localeCopy?.targetCountrySpecBanner.standards ?? localeConfig.certStandards).join(' · '))}</span>
              <span>{renderBdiText(localeCopy?.targetCountrySpecBanner.climateProfile ?? localeConfig.climateProfile)}</span>
              <small>{renderBdiText(localeCopy?.targetCountrySpecBanner.logisticsBoundary ?? localeConfig.logisticsBoundary)}</small>
            </section>
          )}
        </header>

        {/* 2. 3-Persona Quick-Entry Strip (FIX-P1-02) */}
        <section className="gh-persona-strip" aria-label="Select your buyer role">
          <div className="gh-persona-strip-label">{ui.personaLabel ?? 'Choose a decision role'}</div>
          <div className="gh-persona-cards">
            {PERSONA_ENTRIES.map((entry) => {
              const isSelected = activePersona === entry.id || (!activePersona && filters.intent === entry.intent);
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="gh-persona-card"
                  aria-pressed={isSelected}
                  onClick={() => handlePersonaSelect(entry)}
                >
                  <div className="gh-persona-card-top">
                    <span className="gh-persona-icon">{personaIcon(entry.id)}</span>
                    <strong>{entry.title}</strong>
                    <ArrowRight size={13} aria-hidden="true" className="gh-persona-arrow" />
                  </div>
                  <span>{entry.subtitle}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Interactive Client LED Spec & Solution Matcher */}
        <HubMatcher
          defaultOpen={!hasActiveFilter}
          compactToggle
          locale={locale}
          localeConfig={localeConfig}
          ui={ui}
          externalPreset={matcherPreset}
          externalPresetSeq={matcherPresetSeq}
          initialMatch={initialMatch}
        />

        <section className="gh-reference-band" aria-labelledby="gh-matrix-title">
          <div className="gh-section-head">
            <div>
              <span className="gh-section-kicker">Engineering quick reference</span>
              <h2 id="gh-matrix-title">Ten-pillar cabinet, signal and compliance matrix</h2>
            </div>
            <span className="gh-section-note">SI units · integer cabinet fit · source-led review</span>
          </div>
          <div className="gh-table-scroll">
            <table className="gh-pillar-matrix">
              <thead><tr><th scope="col">Pillar</th><th scope="col">Buyer intent</th><th scope="col">Engineering verdict</th><th scope="col">Pitch</th><th scope="col">Luminance</th><th scope="col">Refresh / control</th><th scope="col">Governing basis</th></tr></thead>
              <tbody>{matrixRows.map((row) => <tr key={row.id}><th scope="row"><Link to={buildHubQuery(filters, { pillar: row.id, page: 1 }, hubBasePath)}>{row.id} · {renderBdiText(row.label)}</Link></th><td>{renderBdiText(row.intent)}</td><td>{renderBdiText(row.verdict)}</td><td className="gh-num">{renderBdiText(row.pitch)}</td><td className="gh-num">{renderBdiText(row.luminance)}</td><td className="gh-num">{renderBdiText(row.refresh)}</td><td>{renderBdiText(row.standards)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>

        <section className="gh-authority-strip" aria-label="Governing standards and primary authorities">
          <strong>Primary authorities</strong>
          {[
            ['NIST', 'https://www.nist.gov/'], ['UL', 'https://www.ul.com/'], ['IEC', 'https://www.iec.ch/'], ['AVIXA', 'https://www.avixa.org/'],
            ['SMPTE', 'https://www.smpte.org/'], ['OAAA', 'https://oaaa.org/'], ['ASHRAE', 'https://www.ashrae.org/'], ['FCC', 'https://www.fcc.gov/'],
          ].map(([label, href]) => <a key={label} href={href} target="_blank" rel="noopener noreferrer">{label}</a>)}
        </section>

        <section className="gh-hub-faq" id="faq" aria-labelledby="gh-hub-faq-title">
          <h2 id="gh-hub-faq-title">Buyer questions answered</h2>
          {(localeCopy?.faqs ?? [
            { q: 'How is a wall size selected?', a: 'Fit the opening to an integer cabinet grid, then check viewing distance, service access and structural load.' },
            { q: 'Which luminance unit is used?', a: 'Public specifications use cd/m². Final brightness is confirmed against the application and site conditions.' },
            { q: 'What should procurement lock?', a: 'Lock cabinet dimensions, voltage, refresh, standards, spares, acceptance tests and the stamped drawing.' },
            { q: 'Is local stock guaranteed?', a: 'No. Availability and delivery are confirmed in writing for the selected configuration.' },
          ]).map((faq, index) => <details key={index} open><summary>{renderBdiText(faq.q)}</summary><p>{renderBdiText(faq.a)}</p></details>)}
        </section>

        {/* 4. 74HC Rapid Datasheet Lookup & Filter Panel */}
        <section className="gh-catalog" aria-label="Technical guide catalog">
          <div className="gh-filter-panel">
            <Form
              method="get"
              action={hubBasePath}
              className="gh-search-row"
              key={`${filters.q}-${filters.pillar}-${filters.intent}`}
            >
              {filters.pillar && <input type="hidden" name="pillar" value={filters.pillar} />}
              {filters.intent && <input type="hidden" name="intent" value={filters.intent} />}
              {filters.sort !== 'score' && <input type="hidden" name="sort" value={filters.sort} />}
              <div className="gh-search-box">
                <Search size={16} aria-hidden="true" style={{ color: 'var(--gh-ink-4)', flex: 'none' }} />
                <input
                  type="search"
                  name="q"
                  aria-label="Search engineering guides"
                  placeholder="Instant lookup: pixel pitch, COB vs SMD, 7680Hz PWM, UL 48, common cathode TCO..."
                  defaultValue={filters.q}
                />
                {filters.q && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => navigate(buildHubQuery(filters, { q: '', page: 1 }, hubBasePath), { preventScrollReset: true })}
                    style={{ border: 0, background: 'none', color: 'var(--gh-ink-4)', padding: 2 }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <button type="submit" className="gh-btn gh-btn-primary">
                Search Guides
              </button>
              <select
                aria-label="Sort engineering guides"
                className="gh-select"
                value={filters.sort}
                onChange={(e) => handleSortChange(e.target.value as HubFilters['sort'])}
              >
                <option value="score">Sort: Recommended</option>
                <option value="newest">Sort: Newest</option>
                <option value="depth">Sort: Technical Depth</option>
                <option value="title">Sort: Title A–Z</option>
              </select>
            </Form>

            {/* 10 Industry Pillar Filter Pills */}
            <nav className="gh-pillar-pills" aria-label="10 LED Industry Pillars">
              <Link
                to={buildHubQuery(filters, { pillar: '', page: 1 }, hubBasePath)}
                preventScrollReset
                className="gh-pillar-pill"
                aria-current={!filters.pillar ? 'true' : undefined}
              >
                <code>ALL</code>
                <span>All Pillars</span>
                <span className="gh-pill-count">{data.stats.totalArticles}</span>
              </Link>
              {orderedPillars.map((p) => (
                <Link
                  key={p.id}
                  to={buildHubQuery(filters, { pillar: p.id, page: 1 }, hubBasePath)}
                  preventScrollReset
                  className="gh-pillar-pill"
                  aria-current={filters.pillar === p.id ? 'true' : undefined}
                  title={`${p.id} · ${p.label}`}
                >
                  <code>{p.id}</code>
                  <span>{p.label}</span>
                  <span className="gh-pill-count">{p.count}</span>
                </Link>
              ))}
            </nav>

            {/* Intent Chips & Result Counter */}
            <div className="gh-intent-row">
              <div className="gh-intent-chips" role="navigation" aria-label="Buyer intent filter">
                {INTENTS.map((intent) => (
                  <Link
                    key={intent.value || 'all'}
                    to={buildHubQuery(filters, { intent: intent.value, page: 1 }, hubBasePath)}
                    preventScrollReset
                    className="gh-intent-chip"
                    aria-current={filters.intent === intent.value ? 'true' : undefined}
                    onClick={() => setActivePersona(null)}
                  >
                    {intent.label}
                  </Link>
                ))}
              </div>
              <div className="gh-results-meta">
                <span className="gh-mono">
                  {data.total.toLocaleString()} {data.total === 1 ? 'guide' : 'guides'}
                  {totalPages > 1 ? ` · Page ${data.page}/${totalPages}` : ''}
                </span>
                {hasActiveFilter && (
                  <Link
                    to={hubBasePath}
                    preventScrollReset
                    className="gh-clear-link"
                    onClick={() => setActivePersona(null)}
                  >
                    <X size={13} aria-hidden="true" />
                    Reset Filters
                  </Link>
                )}
              </div>
            </div>
          </div>

          {/* 5. 2-Column Scannable Engineering Article Grid */}
          {data.items.length > 0 ? (
            <ol className="gh-article-grid gh-swiss-index">
              {data.items.map((item) => {
                const pInfo = pillarMeta(item.pillarId);
                const isCompared = compareItems.some((c) => c.slug === item.slug);
                const compareDisabled = !isCompared && compareItems.length >= 3;
                return (
                  <li key={item.slug} className="gh-card">
                    <div className="gh-card-top">
                      <div className="gh-card-tags">
                        <span className="gh-pillar-tag" title={pInfo ? pInfo.label : item.pillarId}>
                          {item.pillarId}
                        </span>
                        {item.geoIntent && (
                          <span className="gh-intent-tag">{item.geoIntent.replace('_', ' ')}</span>
                        )}
                      </div>
                      <div className="gh-card-top-actions" data-nosnippet="">
                        <span className="gh-verified-pill">
                          <ShieldCheck size={11} aria-hidden="true" />
                          Source-linked
                        </span>
                        <button
                          type="button"
                          className="gh-compare-toggle"
                          aria-pressed={isCompared}
                          disabled={compareDisabled}
                          title={
                            compareDisabled
                              ? 'Maximum 3 guides selected for comparison'
                              : isCompared
                                ? 'Remove from comparison'
                                : 'Add to side-by-side comparison'
                          }
                          onClick={() => toggleCompare(item)}
                        >
                          {isCompared ? <Check size={11} aria-hidden="true" /> : <Plus size={11} aria-hidden="true" />}
                          {isCompared ? 'Comparing' : 'Compare'}
                        </button>
                      </div>
                    </div>

                    <Link to={hubArticlePath(item.slug)} className="gh-card-link">
                      <h2 className="gh-card-title">{renderBdiText(item.titleEn)}</h2>
                      <p className="gh-card-tldr">{renderBdiText(item.tldrEn || item.metaDescriptionEn)}</p>
                    </Link>

                    <div className="gh-card-foot">
                      <span>{renderBdiText(item.buyerPersona || pInfo?.label || 'LED Engineering Buyer')}</span>
                      <div className="gh-media-pills" aria-label="Article engineering assets">
                        <span className="gh-media-pill" title="Word count">
                          <BookOpen size={11} aria-hidden="true" />
                          {item.wordCount}w
                        </span>
                        {item.tableCount > 0 && (
                          <span className="gh-media-pill" title="Specification tables">
                            <Table2 size={11} aria-hidden="true" />
                            {item.tableCount}T
                          </span>
                        )}
                        {item.figureCount > 0 && (
                          <span className="gh-media-pill" title="Parametric SVG figures">
                            <ImageIcon size={11} aria-hidden="true" />
                            {item.figureCount}F
                          </span>
                        )}
                        {item.mediaLinkCount > 0 && (
                          <span className="gh-media-pill" title="Source-linked primary references">
                          <FileSpreadsheet size={11} aria-hidden="true" />
                          {item.mediaLinkCount}M · source-linked
                          </span>
                        )}
                        {item.faqCount > 0 && (
                          <span className="gh-media-pill" title="Buyer FAQs">
                            <HelpCircle size={11} aria-hidden="true" />
                            {item.faqCount}Q
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="gh-empty">
              <p style={{ margin: '0 0 12px', fontWeight: 600, color: 'var(--gh-ink)' }}>
                No engineering guides matched your current filters.
              </p>
              <Link to={hubBasePath} className="gh-btn" onClick={() => setActivePersona(null)}>
                View All {data.stats.totalArticles} Guides
              </Link>
            </div>
          )}

          {/* 6. Pagination */}
          {totalPages > 1 && (
            <nav className="gh-pagination" aria-label="Hub pagination">
              {data.page > 1 ? (
                <Link to={buildHubQuery(filters, { page: data.page - 1 }, hubBasePath)} className="gh-btn gh-btn-sm">
                  <ChevronLeft size={14} aria-hidden="true" />
                  Previous
                </Link>
              ) : (
                <span className="gh-btn gh-btn-sm" style={{ opacity: 0.4, pointerEvents: 'none' }}>
                  <ChevronLeft size={14} aria-hidden="true" />
                  Previous
                </span>
              )}
              <span className="gh-mono" style={{ fontSize: 12.5, color: 'var(--gh-ink-3)' }}>
                Page {data.page} of {totalPages}
              </span>
              {data.page < totalPages ? (
                <Link to={buildHubQuery(filters, { page: data.page + 1 }, hubBasePath)} className="gh-btn gh-btn-sm">
                  Next
                  <ChevronRight size={14} aria-hidden="true" />
                </Link>
              ) : (
                <span className="gh-btn gh-btn-sm" style={{ opacity: 0.4, pointerEvents: 'none' }}>
                  Next
                  <ChevronRight size={14} aria-hidden="true" />
                </span>
              )}
            </nav>
          )}
        </section>

        {/* 7. Technical & Machine-Readable Endpoints Footer (moved out of above-the-fold hero per FIX-P1-02) */}
        <footer className="gh-hub-footer" data-nosnippet="" aria-label="Machine-readable engineering endpoints">
          <div className="gh-agent-bar">
            <span className="gh-agent-bar-label">
              <Bot size={15} aria-hidden="true" />
              AI-Agent &amp; LLM Direct Markdown Endpoints
            </span>
            <div className="gh-agent-links">
              <a href="/api/v1/agent/hub" target="_blank" rel="noopener noreferrer" className="gh-agent-chip">
                <FileCode2 size={12} aria-hidden="true" />
                /api/v1/agent/hub
              </a>
              <button
                type="button"
                className="gh-agent-chip"
                onClick={() => void copyEndpoint('/api/v1/agent/hub')}
                aria-label="Copy AI agent hub Markdown URL"
              >
                {copiedEndpoint === '/api/v1/agent/hub' ? <Check size={12} /> : <Copy size={12} />}
                {copiedEndpoint === '/api/v1/agent/hub' ? 'Copied' : 'Copy MD Index'}
              </button>
              <a href="/llms.txt" target="_blank" rel="noopener noreferrer" className="gh-agent-chip">
                /llms.txt
                <ArrowUpRight size={11} aria-hidden="true" />
              </a>
            </div>
          </div>
        </footer>
      </div>

      {/* Docked Bottom Compare Bar (UPG-03) */}
      {compareItems.length > 0 && (
        <div className="gh-compare-bar" data-nosnippet="" role="region" aria-label="Selected guides for comparison">
          <div className="gh-compare-bar-inner">
            <div className="gh-compare-chips">
              <span className="gh-compare-count gh-mono">
                <Columns3 size={14} aria-hidden="true" />
                Compare ({compareItems.length}/3)
              </span>
              {compareItems.map((item) => (
                <span key={item.slug} className="gh-compare-chip">
                  <span className="gh-mono">{item.pillarId}</span>
                  <span className="gh-compare-chip-title">{item.titleEn}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${item.titleEn}`}
                    onClick={() => toggleCompare(item)}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
            <div className="gh-compare-bar-actions">
              <button
                type="button"
                className="gh-btn gh-btn-sm"
                onClick={() => {
                  setCompareItems([]);
                  setCompareDrawerOpen(false);
                }}
              >
                Clear
              </button>
              <button
                type="button"
                className="gh-btn gh-btn-sm gh-btn-primary"
                onClick={() => setCompareDrawerOpen(true)}
              >
                Side-by-Side Matrix ({compareItems.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Apple-Style 2–3 Guide Side-by-Side Compare Drawer (UPG-03) */}
      {compareDrawerOpen && compareItems.length > 0 && (
        <div
          className="gh-compare-overlay"
          data-nosnippet=""
          role="dialog"
          aria-modal="true"
          aria-labelledby="gh-compare-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCompareDrawerOpen(false);
          }}
        >
          <div className="gh-compare-drawer">
            <div className="gh-compare-drawer-head">
              <div>
                <h2 id="gh-compare-dialog-title">Side-by-Side Engineering Guide Comparison</h2>
                <p>Compare technical pillars, buyer scope, key engineering takeaways, and source-linked data assets.</p>
              </div>
              <button
                type="button"
                className="gh-btn gh-btn-sm"
                onClick={() => setCompareDrawerOpen(false)}
                aria-label="Close comparison drawer"
              >
                <X size={14} aria-hidden="true" />
                Close
              </button>
            </div>

            <div className="gh-compare-table-wrap">
              <table className="gh-compare-table">
                <thead>
                  <tr>
                    <th scope="col">Dimension</th>
                    {compareItems.map((item) => (
                      <th key={item.slug} scope="col">
                        <div className="gh-compare-col-head">
                          <span className="gh-pillar-tag">{item.pillarId}</span>
                          <button
                            type="button"
                            className="gh-compare-remove-btn"
                            aria-label={`Remove ${item.titleEn}`}
                            onClick={() => toggleCompare(item)}
                          >
                            <X size={12} />
                          </button>
                        </div>
                        <div className="gh-compare-col-title">{item.titleEn}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Pillar</th>
                    {compareItems.map((item) => {
                      const p = pillarMeta(item.pillarId);
                      return (
                        <td key={item.slug}>
                          {item.pillarId}
                          {p ? ` · ${p.label}` : ''}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <th scope="row">Buyer Role</th>
                    {compareItems.map((item) => (
                      <td key={item.slug}>{item.buyerPersona || 'LED Engineering Buyer'}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Intent</th>
                    {compareItems.map((item) => (
                      <td key={item.slug}>
                        <span className="gh-intent-tag">{(item.geoIntent || 'reference').replace('_', ' ')}</span>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Engineering Verdict</th>
                    {compareItems.map((item) => (
                      <td key={item.slug}>{item.tldrEn || item.metaDescriptionEn}</td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Spec Tables / SVGs</th>
                    {compareItems.map((item) => (
                      <td key={item.slug} className="gh-mono">
                        {item.tableCount} Tables · {item.figureCount} SVGs
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Sources / FAQs</th>
                    {compareItems.map((item) => (
                      <td key={item.slug} className="gh-mono">
                        {item.mediaLinkCount} Primary Sources · {item.faqCount} FAQs
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Depth &amp; Updated</th>
                    {compareItems.map((item) => (
                      <td key={item.slug} className="gh-mono">
                        {item.wordCount.toLocaleString()} words
                        {item.publishedAt ? ` · ${item.publishedAt.slice(0, 10)}` : ''}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row">Full Datasheet</th>
                    {compareItems.map((item) => (
                      <td key={item.slug}>
                        <Link
                          to={`/hub/${item.slug}`}
                          className="gh-btn gh-btn-sm gh-btn-primary"
                          onClick={() => setCompareDrawerOpen(false)}
                        >
                          Open Guide
                          <ArrowRight size={12} aria-hidden="true" />
                        </Link>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
