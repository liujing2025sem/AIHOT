import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  ArrowUpRight,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  LoaderCircle,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { copyText } from '@aihot/web/lib/clipboard';
import type { HubLocaleConfig } from '@aihot/contracts/geo-hub-i18n';
import './geo-hub.css';

/* --------------------------------------------------------------------------
   Shared Structural Contract Types (aligned with geo-hub-contract.md)
   -------------------------------------------------------------------------- */
export const GEO_PILLARS = [
  { id: 'P01', slug: 'chips-packaging-optics', label: 'Chips, SMD/COB/MiP & Optics', labelZh: '芯片封装与光学物理' },
  { id: 'P02', slug: 'driver-ic-pwm-refresh', label: 'Driver ICs, PWM & Camera Refresh', labelZh: '驱动IC与高刷灰阶' },
  { id: 'P03', slug: 'control-processors-calibration', label: 'Control Systems & Calibration', labelZh: '控制系统与校准固件' },
  { id: 'P04', slug: 'power-thermal-tco', label: 'Power, Thermal & 5-Year TCO', labelZh: '电源热管理与TCO能耗' },
  { id: 'P05', slug: 'outdoor-dooh-permits', label: 'Outdoor DOOH, Climate & Permits', labelZh: '户外DOOH气候与法规' },
  { id: 'P06', slug: 'virtual-production-broadcast-rental', label: 'Virtual Production, Cinema & Rental', labelZh: '虚拟拍摄影院与租赁' },
  { id: 'P07', slug: 'retail-transparent-3d-stadium', label: 'Retail, Transparent, 3D & Stadium', labelZh: '零售透明3D与体育交通' },
  { id: 'P08', slug: 'indoor-fine-pitch-control-rooms', label: 'Meeting, Control Rooms & Fine-Pitch', labelZh: '室内会议控制室微间距' },
  { id: 'P09', slug: 'certifications-rfp-testing', label: 'Certifications, RFP & FAT/SAT QA', labelZh: '全球认证招投标与验收' },
  { id: 'P10', slug: 'horizon-radar-buyer-playbooks', label: 'Horizon Radar & Buyer Playbooks', labelZh: '雷达热点与采购避坑' },
] as const;

export type GeoPillarId = (typeof GEO_PILLARS)[number]['id'];

export interface HubScoreBreakdown {
  buyerIntent: number;
  technicalDepth: number;
  geoCitation: number;
  freshness: number;
  richMedia: number;
}

export interface HubArticleSummary {
  slug: string;
  pillarId: string;
  categoryKey: string;
  titleEn: string;
  titleZh: string;
  tldrEn: string;
  metaDescriptionEn: string;
  buyerPersona: string;
  geoIntent: string;
  keywordHypothesis: string;
  wordCount: number;
  tableCount: number;
  mediaLinkCount: number;
  figureCount: number;
  faqCount: number;
  geoScore: number;
  scoreTier: 'A+' | 'A' | 'B' | 'C' | string;
  scoreBreakdown: HubScoreBreakdown;
  publishedAt: string;
  draftId?: string | null;
}

export interface HubPillarStat {
  id: string;
  slug: string;
  label: string;
  labelZh: string;
  count: number;
  avgScore: number;
}

export interface HubStats {
  totalArticles: number;
  avgGeoScore: number;
  totalTables: number;
  totalMediaLinks: number;
  totalFigures: number;
  kbRecordCount: number;
}

export interface HubListResponse {
  total: number;
  page: number;
  pageSize: number;
  pillars: HubPillarStat[];
  stats: HubStats;
  items: HubArticleSummary[];
}

export type MatchScenario =
  | 'outdoor_dooh'
  | 'virtual_production'
  | 'control_room'
  | 'meeting_room'
  | 'retail_flagship'
  | 'stadium_perimeter'
  | 'touring_rental'
  | 'transparent_facade';

export type MatchEnvironment = 'indoor' | 'outdoor' | 'semi_outdoor';
export type MatchPriority =
  | 'image_clarity'
  | 'low_tco'
  | 'camera_performance'
  | 'weather_reliability'
  | 'fast_service';
export type MatchRegion = 'US' | 'EU' | 'GCC' | 'JP' | 'KR' | 'BR' | 'VN' | 'CN' | 'TW' | 'APAC' | 'GLOBAL';

export interface HubMatchRequest {
  scenario: MatchScenario;
  widthM: number;
  heightM: number;
  viewingDistanceM: number;
  environment: MatchEnvironment;
  priority: MatchPriority;
  region: MatchRegion;
  query?: string;
  locale?: string;
  cabinetMm?: [number, number];
  tariffPerKwh?: number;
}

export interface HubMatchEngineering {
  recommendedPitchMm: number;
  pitchRangeMm: [number, number];
  cabinetMm: [number, number];
  cols: number;
  rows: number;
  actualWidthM: number;
  actualHeightM: number;
  areaM2: number;
  resolutionPx: [number, number];
  pixelDensityPerM2: number;
  recommendedBrightnessNits: [number, number];
  refreshHzMin: number;
  estimatedPeakKw: number;
  estimatedAvgKw30Pct: number;
  estimatedAnnualKwh: number;
  complianceChecklist: string[];
  engineeringNotes: string[];
  figureSvg: string;
  elevationSvg?: string;
  riskGates?: Array<{ code: string; label: string; status: 'PASS' | 'REVIEW' | 'BLOCKED'; rule: string; detail: string }>;
  luminanceUnit?: 'cd/m²';
  brightnessNitsMin?: number;
  brightnessCdM2Min?: number;
  // Competitor-beating MEP, Signal & Lifecycle telemetry (optional for forward/backward compatibility)
  cabinetAspectNote?: string;
  operatingHoursPerDay?: number;
  estimatedNetWeightKg?: number;
  hvacBtuPerHr?: number;
  circuitAmperageLabel?: string;
  ethernet1GPorts8Bit?: number;
  ethernet1GPorts10Bit?: number;
  fiveYearEnergyKwh?: number;
  recommendedSparesNote?: string;
  recommendedLuminanceCdM2?: [number, number];
  tariffPerKwh?: number;
  tariffCurrency?: 'USD' | 'EUR' | string;
  estimatedFiveYearElectricityCost?: number;
  estimatedFiveYearHvacElectricityCost?: number | null;
  opexCaveat?: string;
  fiveYearOpexEstimate?: number | {
    total?: number;
    totalCost?: number;
    ledEnergy?: number;
    ledEnergyCost?: number;
    indoorHvac?: number | null;
    indoorHvacCost?: number | null;
    currency?: string;
    tariffPerKwh?: number;
    caveat?: string;
  } | null;
}

export interface HubMatchResponse {
  engineering: HubMatchEngineering;
  recommendedArticles: HubArticleSummary[];
  markdownBrief: string;
}

export function sanitizeInlineSvg(svg: string | null | undefined): string {
  if (!svg) return '';
  const trimmed = svg.trim();
  if (!trimmed.toLowerCase().startsWith('<svg')) return '';
  return trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<animate(?:Motion|Transform)?[\s\S]*?<\/animate(?:Motion|Transform)?>/gi, '')
    .replace(/<set[\s\S]*?<\/set>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:href|xlink:href)\s*=\s*(['"])\s*(?:javascript:|data:|https?:|\/\/)[\s\S]*?\1/gi, '');
}

export function pillarMeta(pillarId: string) {
  return GEO_PILLARS.find((p) => p.id === pillarId) ?? null;
}

export const SCENARIO_OPTIONS: Array<{
  value: MatchScenario;
  label: string;
  env: MatchEnvironment;
  defaultW: number;
  defaultH: number;
  defaultD: number;
  defaultPriority: MatchPriority;
}> = [
  { value: 'outdoor_dooh', label: 'Outdoor DOOH Billboard / Facade', env: 'outdoor', defaultW: 9.0, defaultH: 4.5, defaultD: 12.0, defaultPriority: 'weather_reliability' },
  { value: 'virtual_production', label: 'Virtual Production / XR Stage', env: 'indoor', defaultW: 12.0, defaultH: 4.0, defaultD: 3.5, defaultPriority: 'camera_performance' },
  { value: 'control_room', label: '24/7 Control Room / NOC', env: 'indoor', defaultW: 6.0, defaultH: 2.5, defaultD: 3.0, defaultPriority: 'image_clarity' },
  { value: 'meeting_room', label: 'Boardroom / Executive Briefing', env: 'indoor', defaultW: 4.8, defaultH: 2.7, defaultD: 3.5, defaultPriority: 'image_clarity' },
  { value: 'retail_flagship', label: 'Retail Flagship / Window Display', env: 'semi_outdoor', defaultW: 5.0, defaultH: 3.0, defaultD: 4.5, defaultPriority: 'fast_service' },
  { value: 'stadium_perimeter', label: 'Stadium Perimeter / Scoreboard', env: 'outdoor', defaultW: 16.0, defaultH: 1.0, defaultD: 18.0, defaultPriority: 'weather_reliability' },
  { value: 'touring_rental', label: 'Touring / Live Event Rental', env: 'outdoor', defaultW: 10.0, defaultH: 5.0, defaultD: 8.0, defaultPriority: 'fast_service' },
  { value: 'transparent_facade', label: 'Transparent Glass Media Facade', env: 'semi_outdoor', defaultW: 10.0, defaultH: 6.0, defaultD: 15.0, defaultPriority: 'low_tco' },
];

const PRIORITY_OPTIONS: Array<{ value: MatchPriority; label: string }> = [
  { value: 'image_clarity', label: 'Image Clarity & Fine Pitch' },
  { value: 'low_tco', label: 'Low 5-Year Power TCO' },
  { value: 'camera_performance', label: 'Camera / Broadcast Refresh' },
  { value: 'weather_reliability', label: 'IP65+ Weather & Thermal Endurance' },
  { value: 'fast_service', label: 'Fast Front-Service & Modularity' },
];

const REGION_OPTIONS: Array<{ value: MatchRegion; label: string }> = [
  { value: 'US', label: 'United States (UL / FCC)' },
  { value: 'EU', label: 'European Union (CE / EN)' },
  { value: 'GCC', label: 'GCC (G-Mark / SASO / IEC)' },
  { value: 'JP', label: 'Japan (PSE / VCCI)' },
  { value: 'KR', label: 'Korea (KC)' },
  { value: 'BR', label: 'Brazil (INMETRO / NBR 5410)' },
  { value: 'VN', label: 'Vietnam (QCVN / CR)' },
  { value: 'CN', label: 'China (CCC / GB)' },
  { value: 'TW', label: 'Taiwan (BSMI / CNS)' },
  { value: 'APAC', label: 'Asia-Pacific (CCC / PSE / RCM)' },
  { value: 'GLOBAL', label: 'Global Multi-Region Rollout' },
];

const PRESETS: Array<{ label: string; req: HubMatchRequest }> = [
  { label: '135" 16:9 Conference', req: { scenario: 'meeting_room', widthM: 3, heightM: 1.69, viewingDistanceM: 4.5, environment: 'indoor', priority: 'image_clarity', region: 'US', query: '600 × 337.5 mm integer cabinet grid' } },
  { label: '163" 4K Boardroom', req: { scenario: 'meeting_room', widthM: 3.6, heightM: 2.03, viewingDistanceM: 5.5, environment: 'indoor', priority: 'image_clarity', region: 'US', query: '600 × 337.5 mm integer cabinet grid' } },
  { label: '3×6 m Retail', req: { scenario: 'retail_flagship', widthM: 6, heightM: 3, viewingDistanceM: 6, environment: 'semi_outdoor', priority: 'fast_service', region: 'GLOBAL', query: '500 × 500 mm integer cabinet grid' } },
  { label: '9×4.5 m VP Volume', req: { scenario: 'virtual_production', widthM: 9, heightM: 4.5, viewingDistanceM: 4, environment: 'indoor', priority: 'camera_performance', region: 'US', query: '500 × 500 mm integer cabinet grid' } },
  { label: '4×12 m Outdoor DOOH', req: { scenario: 'outdoor_dooh', widthM: 12, heightM: 4, viewingDistanceM: 18, environment: 'outdoor', priority: 'weather_reliability', region: 'US', query: '960 × 960 mm integer cabinet grid' } },
  { label: 'OAAA 14×48 ft Billboard', req: { scenario: 'outdoor_dooh', widthM: 14.6304, heightM: 4.2672, viewingDistanceM: 30, environment: 'outdoor', priority: 'weather_reliability', region: 'US', query: 'OAAA bulletin dimensions using NIST 0.3048 m/ft' } },
];

const VALID_SCENARIOS = new Set<MatchScenario>(SCENARIO_OPTIONS.map((s) => s.value));
const VALID_ENVS = new Set<MatchEnvironment>(['indoor', 'outdoor', 'semi_outdoor']);
const VALID_PRIORITIES = new Set<MatchPriority>(PRIORITY_OPTIONS.map((p) => p.value));
const VALID_REGIONS = new Set<MatchRegion>(REGION_OPTIONS.map((r) => r.value));

const FT_PER_M = 3.28084;
const round2 = (n: number) => Math.round(n * 100) / 100;
type CabinetOverride = 'auto' | '600x337.5' | '640x480' | '500x500' | '500x1000' | '960x960';
const CABINET_OPTIONS: Array<{ value: CabinetOverride; label: string; mm?: [number, number] }> = [
  { value: 'auto', label: 'Auto (Scenario Default)' },
  { value: '600x337.5', label: '600 × 337.5 mm (16:9 COB)' , mm: [600, 337.5] },
  { value: '640x480', label: '640 × 480 mm (4:3 PM-F01)', mm: [640, 480] },
  { value: '500x500', label: '500 × 500 mm (1:1 Rental)', mm: [500, 500] },
  { value: '500x1000', label: '500 × 1000 mm (Touring)', mm: [500, 1000] },
  { value: '960x960', label: '960 × 960 mm (Outdoor DOOH)', mm: [960, 960] },
];

function cabinetOverrideFromParam(raw: string | null): CabinetOverride {
  return CABINET_OPTIONS.some((option) => option.value === raw) ? raw as CabinetOverride : 'auto';
}

function cabinetMmForOverride(value: CabinetOverride): [number, number] | undefined {
  return CABINET_OPTIONS.find((option) => option.value === value)?.mm;
}

function cabinetOverrideForMm(mm: [number, number] | undefined): CabinetOverride {
  if (!mm) return 'auto';
  return CABINET_OPTIONS.find((option) => option.mm?.[0] === mm[0] && option.mm?.[1] === mm[1])?.value ?? 'auto';
}

function defaultTariffForRegion(region: MatchRegion): number {
  return region === 'EU' ? 0.28 : 0.15;
}

function parseTariffParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed >= 0.01 && parsed <= 5 ? round2(parsed) : undefined;
}

function currencySymbol(currency: string | undefined): string {
  return currency === 'EUR' ? '€' : '$';
}

function luminanceRange(eng: HubMatchEngineering): [number, number] {
  return eng.recommendedLuminanceCdM2 ?? eng.recommendedBrightnessNits;
}

function opexDisplay(eng: HubMatchEngineering): { value: string; sub: string } | null {
  const estimate = eng.fiveYearOpexEstimate;
  const currency = eng.tariffCurrency ?? 'USD';
  const symbol = currencySymbol(currency);
  let total: number | undefined;
  let ledEnergy: number | undefined = eng.estimatedFiveYearElectricityCost;
  let indoorHvac: number | null | undefined = eng.estimatedFiveYearHvacElectricityCost;
  let rate = eng.tariffPerKwh;
  let caveat = eng.opexCaveat;
  if (typeof estimate === 'number' && Number.isFinite(estimate)) total = estimate;
  if (estimate && typeof estimate === 'object') {
    total = estimate.total ?? estimate.totalCost;
    ledEnergy = estimate.ledEnergy ?? estimate.ledEnergyCost ?? ledEnergy;
    indoorHvac = estimate.indoorHvac ?? estimate.indoorHvacCost ?? indoorHvac;
    rate = estimate.tariffPerKwh ?? rate;
    caveat = estimate.caveat ?? caveat;
  }
  total ??= typeof ledEnergy === 'number' ? ledEnergy + (typeof indoorHvac === 'number' ? indoorHvac : 0) : undefined;
  if (typeof total !== 'number' || !Number.isFinite(total)) return null;
  const detail = [
    typeof ledEnergy === 'number' ? `LED ${symbol}${Math.round(ledEnergy).toLocaleString()}` : null,
    typeof indoorHvac === 'number' ? `Indoor HVAC ${symbol}${Math.round(indoorHvac).toLocaleString()}` : null,
    typeof rate === 'number' ? `${symbol}${rate.toFixed(2)}/kWh` : null,
  ].filter((item): item is string => Boolean(item)).join(' · ');
  const note = caveat && /illustrative planning estimate/i.test(caveat) ? caveat : `Illustrative planning estimate${caveat ? ` · ${caveat}` : ''}`;
  return { value: `${symbol}${Math.round(total).toLocaleString()} ${currency}`, sub: [note, detail].filter(Boolean).join(' · ') };
}

function parsePositiveParam(raw: string | null, fallback: number, min = 0.5, max = 500): number {
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return round2(parsed);
}

function readInitialRequestFromSearch(sp: URLSearchParams, locale?: string, localeConfig?: HubLocaleConfig): {
  req: HubMatchRequest;
  hasUrlMatcherParams: boolean;
  fromArticle: string;
  cabinetOverride: CabinetOverride;
  tariffCustom: boolean;
} {
  const rawScenario = (sp.get('scenario') ?? '').trim() as MatchScenario;
  const hasScenario = VALID_SCENARIOS.has(rawScenario);
  const scenario: MatchScenario = hasScenario ? rawScenario : 'outdoor_dooh';
  const scenarioDefaults = SCENARIO_OPTIONS.find((s) => s.value === scenario) ?? SCENARIO_OPTIONS[0];

  const rawEnv = (sp.get('env') ?? '').trim() as MatchEnvironment;
  const environment: MatchEnvironment = VALID_ENVS.has(rawEnv) ? rawEnv : scenarioDefaults.env;

  const rawPriority = (sp.get('priority') ?? '').trim() as MatchPriority;
  const priority: MatchPriority = VALID_PRIORITIES.has(rawPriority)
    ? rawPriority
    : scenarioDefaults.defaultPriority;

  const rawRegion = (sp.get('region') ?? '').trim().toUpperCase() as MatchRegion;
  const localeRegion = localeConfig?.regionCode as MatchRegion | undefined;
  const region: MatchRegion = VALID_REGIONS.has(rawRegion) ? rawRegion : localeRegion && VALID_REGIONS.has(localeRegion) ? localeRegion : 'US';

  const widthM = parsePositiveParam(sp.get('w'), scenarioDefaults.defaultW, 0.5, 200);
  const heightM = parsePositiveParam(sp.get('h'), scenarioDefaults.defaultH, 0.5, 100);
  const viewingDistanceM = parsePositiveParam(sp.get('d') ?? sp.get('dist'), scenarioDefaults.defaultD, 0.5, 250);
  const fromArticle = (sp.get('from') ?? '').trim();
  const cabinetOverride = cabinetOverrideFromParam(sp.get('cab'));
  const tariffPerKwh = parseTariffParam(sp.get('tariff'));

  const hasUrlMatcherParams = Boolean(
    hasScenario ||
      sp.has('w') ||
      sp.has('h') ||
      sp.has('d') ||
      sp.has('dist') ||
      sp.has('env') ||
      sp.has('region') ||
      sp.has('priority') ||
      sp.has('cab') ||
      sp.has('tariff'),
  );

  return {
    req: {
      scenario,
      widthM,
      heightM,
      viewingDistanceM,
      environment,
      priority,
      region,
      ...(locale ? { locale } : {}),
      ...(cabinetMmForOverride(cabinetOverride) ? { cabinetMm: cabinetMmForOverride(cabinetOverride) } : {}),
      ...(tariffPerKwh != null ? { tariffPerKwh } : {}),
    },
    hasUrlMatcherParams,
    fromArticle,
    cabinetOverride,
    tariffCustom: tariffPerKwh != null,
  };
}

function buildCompleteRfqBrief(req: HubMatchRequest, result: HubMatchResponse): string {
  const base = (result.markdownBrief || '').trim();
  const eng = result.engineering;
  const extras: string[] = [];
  const luminance = luminanceRange(eng);
  const siLuminanceLine = `- Luminance (SI): ${luminance[0].toLocaleString('en-US')}–${luminance[1].toLocaleString('en-US')} cd/m² (${(eng.brightnessCdM2Min ?? luminance[0]).toLocaleString('en-US')} cd/m² minimum; equivalent to ${eng.recommendedBrightnessNits[0].toLocaleString('en-US')}–${eng.recommendedBrightnessNits[1].toLocaleString('en-US')} nits)`;
  const normalizedBase = /^- Luminance \(SI\):/m.test(base)
    ? base
    : /^- Brightness:/m.test(base)
      ? base.replace(/^- Brightness:.*$/m, siLuminanceLine)
      : `${base}\n${siLuminanceLine}`;

  if (typeof eng.estimatedNetWeightKg === 'number' && !/net.*weight/i.test(base)) {
    extras.push(`- Estimated net cabinet mass: ${eng.estimatedNetWeightKg.toLocaleString()} kg (LED cabinets only; excludes secondary steel)`);
  }
  if (typeof eng.hvacBtuPerHr === 'number' && !/btu/i.test(base)) {
    extras.push(`- Estimated HVAC cooling load: ${Math.round(eng.hvacBtuPerHr).toLocaleString()} BTU/h`);
  }
  if (eng.circuitAmperageLabel && !/amperage|circuit/i.test(base)) {
    extras.push(`- Circuit / feeder sizing: ${eng.circuitAmperageLabel}`);
  }
  if (
    (typeof eng.ethernet1GPorts8Bit === 'number' || typeof eng.ethernet1GPorts10Bit === 'number') &&
    !/ethernet/i.test(base)
  ) {
    extras.push(
      `- 1G Ethernet processor ports: ${eng.ethernet1GPorts8Bit ?? '—'} ports (8-bit) / ${eng.ethernet1GPorts10Bit ?? '—'} ports (10-bit)`,
    );
  }
  if (typeof eng.fiveYearEnergyKwh === 'number' && !/5-year|five-year/i.test(base)) {
    extras.push(
      `- 5-year planning energy: ${Math.round(eng.fiveYearEnergyKwh).toLocaleString()} kWh${eng.operatingHoursPerDay ? ` (${eng.operatingHoursPerDay} h/day)` : ''}`,
    );
  }
  const opex = opexDisplay(eng);
  if (opex && (!/OPEX/i.test(base) || !/Illustrative planning estimate/i.test(base))) {
    extras.push(`- 5-Year Est. LED Energy + Indoor HVAC OPEX: ${opex.value} — ${opex.sub}`);
  }
  if (eng.cabinetAspectNote && !base.includes(eng.cabinetAspectNote)) {
    extras.push(`- Cabinet aspect note: ${eng.cabinetAspectNote}`);
  }
  if (eng.recommendedSparesNote && !base.includes(eng.recommendedSparesNote)) {
    extras.push(`- Recommended same-batch spares: ${eng.recommendedSparesNote}`);
  }

  const shareUrl = buildShareUrl(req);
  const footer = [
    '',
    '## RFQ Handoff Metadata',
    `- Shareable specification link: ${shareUrl}`,
    '- Note: Deterministic planning estimate; final steel load, breaker schedule, and stamped CAD drawings confirmed by factory engineering.',
  ];

  return [
    normalizedBase,
    ...(extras.length ? ['', '## MEP, Signal & Lifecycle Telemetry', ...extras] : []),
    ...footer,
  ]
    .join('\n')
    .trim() + '\n';
}

function buildShareUrl(req: HubMatchRequest): string {
  if (typeof window === 'undefined') {
    const sp = new URLSearchParams({
      scenario: req.scenario,
      w: String(req.widthM),
      h: String(req.heightM),
      d: String(req.viewingDistanceM),
      env: req.environment,
      region: req.region,
      priority: req.priority,
    });
    if (req.cabinetMm) sp.set('cab', cabinetOverrideForMm(req.cabinetMm));
    if (req.tariffPerKwh != null) sp.set('tariff', String(req.tariffPerKwh));
    return `/hub?${sp.toString()}#spec-matcher`;
  }
  const url = new URL(window.location.href);
  url.searchParams.set('scenario', req.scenario);
  url.searchParams.set('w', String(req.widthM));
  url.searchParams.set('h', String(req.heightM));
  url.searchParams.set('d', String(req.viewingDistanceM));
  url.searchParams.set('env', req.environment);
  url.searchParams.set('region', req.region);
  url.searchParams.set('priority', req.priority);
  if (req.cabinetMm) url.searchParams.set('cab', cabinetOverrideForMm(req.cabinetMm));
  else url.searchParams.delete('cab');
  if (req.tariffPerKwh != null) url.searchParams.set('tariff', String(req.tariffPerKwh));
  else url.searchParams.delete('tariff');
  url.hash = 'spec-matcher';
  return url.toString();
}

function buildFactoryContactUrl(req: HubMatchRequest, eng: HubMatchEngineering, fromArticle: string): string {
  const params = new URLSearchParams({
    source: 'chipshow-hub',
    scenario: req.scenario,
    size: `${eng.actualWidthM}x${eng.actualHeightM}m`,
    grid: `${eng.cols}x${eng.rows}`,
    pitch: `P${eng.recommendedPitchMm}`,
    region: req.region,
    env: req.environment,
    peak_kw: eng.estimatedPeakKw.toFixed(2),
  });
  const luminance = luminanceRange(eng);
  params.set('cab', cabinetOverrideForMm(req.cabinetMm));
  if (req.tariffPerKwh != null) params.set('tariff', String(req.tariffPerKwh));
  params.set('luminance_cd_m2', `${luminance[0]}-${luminance[1]}`);
  if (fromArticle) params.set('from', fromArticle);
  return `https://www.chipshow.com/contact-us/?${params.toString()}`;
}

export function HubMatcher({
  defaultOpen = true,
  compactToggle = false,
  externalPreset = null,
  externalPresetSeq = 0,
  initialMatch = null,
  locale,
  localeConfig,
  ui = {},
}: {
  defaultOpen?: boolean;
  compactToggle?: boolean;
  externalPreset?: Partial<HubMatchRequest> | null;
  externalPresetSeq?: number;
  initialMatch?: HubMatchResponse | null;
  locale?: string;
  localeConfig?: HubLocaleConfig;
  ui?: Record<string, string>;
}) {
  const [searchParams] = useSearchParams();
  const initial = useMemo(() => readInitialRequestFromSearch(searchParams, locale, localeConfig), [searchParams, locale, localeConfig]);

  const [open, setOpen] = useState<boolean>(() => defaultOpen || initial.hasUrlMatcherParams);
  const [unit, setUnit] = useState<'m' | 'ft'>('m');
  const [scenario, setScenario] = useState<MatchScenario>(initial.req.scenario);
  const [widthVal, setWidthVal] = useState<string>(String(initial.req.widthM));
  const [heightVal, setHeightVal] = useState<string>(String(initial.req.heightM));
  const [distanceVal, setDistanceVal] = useState<string>(String(initial.req.viewingDistanceM));
  const [environment, setEnvironment] = useState<MatchEnvironment>(initial.req.environment);
  const [priority, setPriority] = useState<MatchPriority>(initial.req.priority);
  const [region, setRegion] = useState<MatchRegion>(initial.req.region);
  const [cabinetOverride, setCabinetOverride] = useState<CabinetOverride>(initial.cabinetOverride);
  const [tariffVal, setTariffVal] = useState<string>(String(initial.req.tariffPerKwh ?? defaultTariffForRegion(initial.req.region)));
  const [tariffCustom, setTariffCustom] = useState<boolean>(initial.tariffCustom);
  const [query, setQuery] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HubMatchResponse | null>(initialMatch);
  const [lastRequest, setLastRequest] = useState<HubMatchRequest>(initial.req);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [figureMode, setFigureMode] = useState<'elevation' | 'grid'>('elevation');

  const abortRef = useRef<AbortController | null>(null);
  const mountedPresetSeqRef = useRef<number>(externalPresetSeq);

  const syncUrlParams = useCallback((payload: HubMatchRequest) => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('scenario', payload.scenario);
      url.searchParams.set('w', String(payload.widthM));
      url.searchParams.set('h', String(payload.heightM));
      url.searchParams.set('d', String(payload.viewingDistanceM));
      url.searchParams.set('env', payload.environment);
      url.searchParams.set('region', payload.region);
      url.searchParams.set('priority', payload.priority);
      if (payload.cabinetMm) url.searchParams.set('cab', cabinetOverrideForMm(payload.cabinetMm));
      else url.searchParams.delete('cab');
      if (payload.tariffPerKwh != null) url.searchParams.set('tariff', String(payload.tariffPerKwh));
      else url.searchParams.delete('tariff');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore history errors in restricted sandboxes
    }
  }, []);

  const runMatch = useCallback(
    async (payload: HubMatchRequest, opts: { updateUrl?: boolean } = {}) => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      setLoading(true);
      setError(null);
      setCopiedBrief(false);
      setCopiedLink(false);
      setLastRequest(payload);
      if (opts.updateUrl) {
        syncUrlParams(payload);
      }

      try {
        const res = await fetch('/api/v1/hub/match', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(payload),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { detail?: string; error?: string } | null;
          throw new Error(body?.detail || body?.error || `Specification engine returned HTTP ${res.status}`);
        }
        const data = (await res.json()) as HubMatchResponse;
        if (!ctrl.signal.aborted) {
          setResult(data);
        }
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to calculate LED specification right now.');
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [syncUrlParams],
  );

  // Auto-expand when #spec-matcher is active and run an immediate initial live calculation on mount.
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#spec-matcher') {
      setOpen(true);
    }
    const onHashChange = () => {
      if (window.location.hash === '#spec-matcher') {
        setOpen(true);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    if (initial.hasUrlMatcherParams && !initialMatch) {
      void runMatch(initial.req, { updateUrl: false });
    }

    return () => {
      window.removeEventListener('hashchange', onHashChange);
      abortRef.current?.abort();
    };
  }, [initial.req, runMatch]);

  // React to persona quick-entry strip pre-configurations from HubIndex.
  useEffect(() => {
    if (!externalPreset || externalPresetSeq === mountedPresetSeqRef.current) return;
    mountedPresetSeqRef.current = externalPresetSeq;

    const nextScenario = externalPreset.scenario ?? scenario;
    const scenarioDef = SCENARIO_OPTIONS.find((s) => s.value === nextScenario) ?? SCENARIO_OPTIONS[0];
    const nextCabinetMm = externalPreset.cabinetMm ?? cabinetMmForOverride(cabinetOverride);
    const nextTariff = externalPreset.tariffPerKwh ?? (tariffCustom ? parseTariffParam(tariffVal) : undefined);
    const nextReq: HubMatchRequest = {
      scenario: nextScenario,
      widthM: externalPreset.widthM ?? scenarioDef.defaultW,
      heightM: externalPreset.heightM ?? scenarioDef.defaultH,
      viewingDistanceM: externalPreset.viewingDistanceM ?? scenarioDef.defaultD,
      environment: externalPreset.environment ?? scenarioDef.env,
      priority: externalPreset.priority ?? scenarioDef.defaultPriority,
      region: externalPreset.region ?? region,
      ...(locale ? { locale } : {}),
      ...(externalPreset.query ? { query: externalPreset.query } : {}),
      ...(nextCabinetMm ? { cabinetMm: nextCabinetMm } : {}),
      ...(nextTariff != null ? { tariffPerKwh: nextTariff } : {}),
    };

    const factor = unit === 'ft' ? FT_PER_M : 1;
    setOpen(true);
    setScenario(nextReq.scenario);
    setEnvironment(nextReq.environment);
    setPriority(nextReq.priority);
    setRegion(nextReq.region);
    setCabinetOverride(cabinetOverrideForMm(nextReq.cabinetMm));
    if (nextReq.tariffPerKwh != null) {
      setTariffVal(String(nextReq.tariffPerKwh));
      setTariffCustom(true);
    } else if (!tariffCustom) {
      setTariffVal(String(defaultTariffForRegion(nextReq.region)));
    }
    setQuery(nextReq.query ?? '');
    setWidthVal(String(round2(nextReq.widthM * factor)));
    setHeightVal(String(round2(nextReq.heightM * factor)));
    setDistanceVal(String(round2(nextReq.viewingDistanceM * factor)));
    void runMatch(nextReq, { updateUrl: true });
  }, [externalPreset, externalPresetSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  function switchUnit(next: 'm' | 'ft') {
    if (next === unit) return;
    const factor = next === 'ft' ? FT_PER_M : 1 / FT_PER_M;
    const convert = (raw: string) => {
      const parsed = Number.parseFloat(raw);
      return Number.isFinite(parsed) && parsed > 0 ? String(round2(parsed * factor)) : raw;
    };
    setWidthVal((v) => convert(v));
    setHeightVal((v) => convert(v));
    setDistanceVal((v) => convert(v));
    setUnit(next);
  }

  function applyScenario(next: MatchScenario) {
    setScenario(next);
    const matched = SCENARIO_OPTIONS.find((s) => s.value === next);
    if (matched) setEnvironment(matched.env);
    if (!tariffCustom) setTariffVal(String(defaultTariffForRegion(region)));
  }

  function applyRegion(next: MatchRegion) {
    setRegion(next);
    if (!tariffCustom) setTariffVal(String(defaultTariffForRegion(next)));
  }

  function applyPreset(preset: HubMatchRequest) {
    setOpen(true);
    setScenario(preset.scenario);
    setEnvironment(preset.environment);
    setPriority(preset.priority);
    setRegion(preset.region);
    setQuery(preset.query ?? '');
    const factor = unit === 'ft' ? FT_PER_M : 1;
    setWidthVal(String(round2(preset.widthM * factor)));
    setHeightVal(String(round2(preset.heightM * factor)));
    setDistanceVal(String(round2(preset.viewingDistanceM * factor)));
    const nextReq: HubMatchRequest = {
      ...preset,
      ...(locale ? { locale } : {}),
      ...(cabinetMmForOverride(cabinetOverride) ? { cabinetMm: cabinetMmForOverride(cabinetOverride) } : {}),
      ...(tariffCustom && parseTariffParam(tariffVal) != null ? { tariffPerKwh: parseTariffParam(tariffVal) } : {}),
    };
    void runMatch(nextReq, { updateUrl: true });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const toM = (raw: string, fallback: number) => {
      const n = Number.parseFloat(raw);
      if (!Number.isFinite(n) || n <= 0) return fallback;
      return round2(unit === 'ft' ? n / FT_PER_M : n);
    };
    const payload: HubMatchRequest = {
      scenario,
      widthM: toM(widthVal, 6),
      heightM: toM(heightVal, 3.5),
      viewingDistanceM: toM(distanceVal, 6),
      environment,
      priority,
      region,
      ...(locale ? { locale } : {}),
      ...(query.trim() ? { query: query.trim() } : {}),
      ...(cabinetMmForOverride(cabinetOverride) ? { cabinetMm: cabinetMmForOverride(cabinetOverride) } : {}),
      ...(tariffCustom && parseTariffParam(tariffVal) != null ? { tariffPerKwh: parseTariffParam(tariffVal) } : {}),
    };
    void runMatch(payload, { updateUrl: true });
  }

  async function handleCopyBrief() {
    if (!result) return;
    try {
      await copyText(buildCompleteRfqBrief(lastRequest, result));
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      setError('Clipboard access failed in this browser.');
    }
  }

  async function handleCopyShareLink() {
    try {
      syncUrlParams(lastRequest);
      await copyText(buildShareUrl(lastRequest));
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setError('Clipboard access failed in this browser.');
    }
  }

  const eng = result?.engineering;
  const safeSvg = sanitizeInlineSvg(eng?.figureSvg);
  const safeElevationSvg = sanitizeInlineSvg(eng?.elevationSvg);
  const isRtl = localeConfig?.dir === 'rtl';
  const luminance = eng ? luminanceRange(eng) : null;
  const opex = eng ? opexDisplay(eng) : null;

  // Build extended MEP / Signal / Lifecycle telemetry cards defensively whenever present
  const extendedTelemetry = useMemo(() => {
    if (!eng) return [];
    const cards: Array<{ label: string; value: string; sub: string }> = [];
    if (typeof eng.estimatedNetWeightKg === 'number' && Number.isFinite(eng.estimatedNetWeightKg)) {
      cards.push({
        label: 'Net Cabinet Mass',
        value: `${Math.round(eng.estimatedNetWeightKg).toLocaleString()} kg`,
        sub: 'LED cabinets only · excl. secondary steel',
      });
    }
    if (typeof eng.hvacBtuPerHr === 'number' && Number.isFinite(eng.hvacBtuPerHr)) {
      cards.push({
        label: 'HVAC Cooling Load',
        value: `${Math.round(eng.hvacBtuPerHr).toLocaleString()} BTU/h`,
        sub: 'Steady-state heat rejection at 30% APL',
      });
    }
    if (eng.circuitAmperageLabel) {
      cards.push({
        label: '3-Phase Circuit Feed',
        value: eng.circuitAmperageLabel,
        sub: `Region: ${lastRequest.region} feeder planning`,
      });
    }
    if (
      typeof eng.ethernet1GPorts8Bit === 'number' ||
      typeof eng.ethernet1GPorts10Bit === 'number'
    ) {
      const p8 = typeof eng.ethernet1GPorts8Bit === 'number' ? eng.ethernet1GPorts8Bit : null;
      const p10 = typeof eng.ethernet1GPorts10Bit === 'number' ? eng.ethernet1GPorts10Bit : null;
      cards.push({
        label: '1G Ethernet Ports',
        value:
          p8 != null && p10 != null
            ? `${p8} (8-bit) / ${p10} (10-bit)`
            : p8 != null
              ? `${p8} ports (8-bit)`
              : `${p10} ports (10-bit)`,
        sub: 'Verify whole-cabinet port mapping margin',
      });
    }
    if (typeof eng.fiveYearEnergyKwh === 'number' && Number.isFinite(eng.fiveYearEnergyKwh)) {
      cards.push({
        label: '5-Year Energy Est.',
        value: `${Math.round(eng.fiveYearEnergyKwh).toLocaleString()} kWh`,
        sub: eng.operatingHoursPerDay
          ? `${eng.operatingHoursPerDay} h/day · 30% planning load`
          : '5-year cumulative planning consumption',
      });
    }
    if (opex) {
      cards.push({
        label: '5-Year Est. LED Energy + Indoor HVAC OPEX',
        value: opex.value,
        sub: opex.sub,
      });
    }
    if (eng.recommendedSparesNote) {
      cards.push({
        label: 'Same-Batch Spares',
        value: '3%–5% Buffer',
        sub: eng.recommendedSparesNote,
      });
    }
    return cards;
  }, [eng, lastRequest.region, opex]);

  return (
    <section id="spec-matcher" className="gh-matcher" aria-labelledby="gh-matcher-title">
      <div className="gh-matcher-head">
        <div>
          <h2 id="gh-matcher-title">
            <Calculator size={17} aria-hidden="true" />
            {ui.matcherTitle ?? 'LED Wall Fit, Power & Submittal Calculator'}
          </h2>
          <p>
            Deterministic integer cabinet grid, viewing-distance pitch, power &amp; MEP envelope, compliance checklist, and RFQ brief.
          </p>
        </div>
        <div className="gh-matcher-presets" data-nosnippet="">
          {PRESETS.map((p) => (
            <button key={p.label} type="button" className="gh-preset-btn gh-preset-segment" onClick={() => applyPreset(p.req)}>
              {p.label}
            </button>
          ))}
          {compactToggle && (
            <button
              type="button"
              className="gh-btn gh-btn-sm"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              {open ? 'Collapse' : 'Open Matcher'}
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="gh-matcher-body">
          <form className="gh-matcher-form" onSubmit={handleSubmit}>
            <div className="gh-matcher-inputs">
              <div className="gh-field gh-field-span-2">
                <label htmlFor="gh-scenario">Application Scenario</label>
                <select
                  id="gh-scenario"
                  value={scenario}
                  onChange={(e) => applyScenario(e.target.value as MatchScenario)}
                >
                  {SCENARIO_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gh-field">
                <label htmlFor="gh-width">
                  <span>Opening Width ({unit})</span>
                  <span className="gh-unit-toggle" role="group" aria-label="Dimension unit">
                    <button type="button" aria-pressed={unit === 'm'} onClick={() => switchUnit('m')}>
                      m
                    </button>
                    <button type="button" aria-pressed={unit === 'ft'} onClick={() => switchUnit('ft')}>
                      ft
                    </button>
                  </span>
                </label>
                <input
                  id="gh-width"
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="200"
                  required
                  value={widthVal}
                  onChange={(e) => setWidthVal(e.target.value)}
                />
              </div>

              <div className="gh-field">
                <label htmlFor="gh-height">Opening Height ({unit})</label>
                <input
                  id="gh-height"
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="100"
                  required
                  value={heightVal}
                  onChange={(e) => setHeightVal(e.target.value)}
                />
              </div>

              <div className="gh-field">
                <label htmlFor="gh-distance">Min Viewing Distance ({unit})</label>
                <input
                  id="gh-distance"
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="250"
                  required
                  value={distanceVal}
                  onChange={(e) => setDistanceVal(e.target.value)}
                />
              </div>

              <div className="gh-field">
                <label htmlFor="gh-env">Environment</label>
                <select
                  id="gh-env"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as MatchEnvironment)}
                >
                  <option value="indoor">Indoor Controlled</option>
                  <option value="semi_outdoor">Semi-Outdoor / Canopy / Window</option>
                  <option value="outdoor">Full Outdoor Direct Sun</option>
                </select>
              </div>

              <div className="gh-field">
                <label htmlFor="gh-priority">Engineering Priority</label>
                <select
                  id="gh-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as MatchPriority)}
                >
                  {PRIORITY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gh-field">
                <label htmlFor="gh-region">Compliance Region</label>
                <select
                  id="gh-region"
                  value={region}
                  onChange={(e) => applyRegion(e.target.value as MatchRegion)}
                >
                  {REGION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="gh-field gh-field-span-2">
                <label htmlFor="gh-cabinet">Cabinet Form Factor</label>
                <select
                  id="gh-cabinet"
                  value={cabinetOverride}
                  onChange={(e) => setCabinetOverride(cabinetOverrideFromParam(e.target.value))}
                >
                  {CABINET_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>

              <div className="gh-field">
                <label htmlFor="gh-tariff">Electricity Tariff / kWh ({currencySymbol(region === 'EU' ? 'EUR' : 'USD')})</label>
                <input
                  id="gh-tariff"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="5"
                  value={tariffVal}
                  onChange={(e) => {
                    setTariffVal(e.target.value);
                    setTariffCustom(true);
                  }}
                />
              </div>

              <div className="gh-field gh-field-span-4">
                <label htmlFor="gh-query">Optional Engineering Constraint or Site Requirement</label>
                <input
                  id="gh-query"
                  type="text"
                  maxLength={240}
                  placeholder="e.g., Coastal salt-fog IP66 requirement, redundant receiving cards, or a 480V 3-phase feed..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>

            <div className="gh-matcher-submit-row">
              <span className="gh-matcher-note">
                <ShieldCheck size={14} aria-hidden="true" />
                Deterministic integer-cabinet sizing · Planning estimate subject to stamped factory submittal
              </span>
              <button type="submit" className="gh-btn gh-btn-primary" disabled={loading}>
                {loading ? (
                  <>
                    <LoaderCircle size={15} className="gh-spin" aria-hidden="true" />
                    Computing Spec...
                  </>
                ) : (
                  <>
                    <Calculator size={15} aria-hidden="true" />
                    Calculate LED Specification
                  </>
                )}
              </button>
            </div>
          </form>

          {error && (
            <div className="gh-matcher-error" role="alert">
              {error}
            </div>
          )}

          {eng && result && (
            <div className="gh-matcher-result" aria-live="polite">
              {/* Core 6-Metric Industrial Telemetry Matrix */}
              <div className="gh-spec-matrix" aria-label="Calculated LED engineering metrics">
                <div className="gh-spec-cell">
                  <div className="gh-spec-cell-label">Recommended Pitch</div>
                  <div className="gh-spec-cell-val">P{eng.recommendedPitchMm}</div>
                  <div className="gh-spec-cell-sub">
                    Envelope: {eng.pitchRangeMm[0]}–{eng.pitchRangeMm[1]} mm
                  </div>
                </div>
                <div className="gh-spec-cell">
                  <div className="gh-spec-cell-label">Integer Cabinet Grid</div>
                  <div className="gh-spec-cell-val">
                    {eng.cols} × {eng.rows}
                  </div>
                  <div className="gh-spec-cell-sub">
                    {eng.cabinetMm[0]}×{eng.cabinetMm[1]} mm · {eng.actualWidthM}×{eng.actualHeightM} m ({eng.areaM2} m²)
                  </div>
                  {eng.cabinetAspectNote && (
                    <div className="gh-spec-cell-note">{eng.cabinetAspectNote}</div>
                  )}
                </div>
                <div className="gh-spec-cell">
                  <div className="gh-spec-cell-label">Native Resolution</div>
                  <div className="gh-spec-cell-val">
                    {eng.resolutionPx[0].toLocaleString()} × {eng.resolutionPx[1].toLocaleString()}
                  </div>
                  <div className="gh-spec-cell-sub">
                    {eng.pixelDensityPerM2.toLocaleString()} px/m²
                  </div>
                </div>
                <div className="gh-spec-cell">
                  <div className="gh-spec-cell-label">Luminance (SI) &amp; Refresh</div>
                  <div className="gh-spec-cell-val">
                    <bdi dir={isRtl ? 'ltr' : undefined}>{luminance?.[0].toLocaleString()}–{luminance?.[1].toLocaleString()} cd/m²</bdi>
                  </div>
                  <div className="gh-spec-cell-sub">
                    <bdi dir={isRtl ? 'ltr' : undefined}>Equivalent {eng.recommendedBrightnessNits[0].toLocaleString()}–{eng.recommendedBrightnessNits[1].toLocaleString()} nits · camera floor ≥{eng.refreshHzMin.toLocaleString()} Hz</bdi>
                  </div>
                </div>
                <div className="gh-spec-cell">
                  <div className="gh-spec-cell-label">Power Envelope</div>
                  <div className="gh-spec-cell-val">{eng.estimatedPeakKw.toFixed(2)} kW peak</div>
                  <div className="gh-spec-cell-sub">
                    Avg @ 30% APL: {eng.estimatedAvgKw30Pct.toFixed(2)} kW
                  </div>
                </div>
                <div className="gh-spec-cell">
                  <div className="gh-spec-cell-label">Annual Energy Est.</div>
                  <div className="gh-spec-cell-val">{Math.round(eng.estimatedAnnualKwh).toLocaleString()} kWh</div>
                  <div className="gh-spec-cell-sub">
                    {eng.operatingHoursPerDay ? `${eng.operatingHoursPerDay} h/day · ` : ''}
                    {lastRequest.region} · {lastRequest.environment.replace('_', '-')}
                  </div>
                </div>
              </div>

              {/* Extended MEP, Signal & Lifecycle Telemetry (rendered when backend provides fields) */}
              {extendedTelemetry.length > 0 && (
                <div className="gh-spec-matrix gh-spec-matrix-ext" aria-label="MEP, signal and lifecycle telemetry">
                  {extendedTelemetry.map((card) => (
                    <div key={card.label} className="gh-spec-cell">
                      <div className="gh-spec-cell-label">{card.label}</div>
                      <div className="gh-spec-cell-val gh-spec-cell-val-sm">{card.value}</div>
                      <div className="gh-spec-cell-sub">{card.sub}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Split Parametric Layout SVG + Compliance/Notes */}
              <div className="gh-matcher-split">
                {(safeElevationSvg || safeSvg) && (
                  <div className="gh-svg-stage">
                    <div className="gh-svg-stage-bar">
                      <span>{figureMode === 'elevation' ? 'ROOM ELEVATION FIT' : 'PARAMETRIC CABINET LAYOUT'}</span>
                      <span>
                        {eng.cols}C × {eng.rows}R · {eng.actualWidthM} m × {eng.actualHeightM} m
                      </span>
                    </div>
                    {(safeElevationSvg || safeSvg) && (
                      <div className="gh-figure-toggle" role="group" aria-label="Engineering figure view">
                        <button type="button" className="gh-btn gh-btn-sm" aria-pressed={figureMode === 'elevation'} onClick={() => setFigureMode('elevation')}>Elevation View</button>
                        <button type="button" className="gh-btn gh-btn-sm" aria-pressed={figureMode === 'grid'} onClick={() => setFigureMode('grid')}>Grid Spec View</button>
                      </div>
                    )}
                    <div className="gh-svg-canvas" dir="ltr" dangerouslySetInnerHTML={{ __html: figureMode === 'elevation' ? (safeElevationSvg || safeSvg) : (safeSvg || safeElevationSvg) }} />
                  </div>
                )}

                <div className="gh-compliance-box">
                  <div>
                    <h3>Compliance Checklist ({lastRequest.region})</h3>
                    <ul className="gh-check-list" style={{ marginTop: 8 }}>
                      {eng.complianceChecklist.map((item) => (
                        <li key={item}>
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {eng.engineeringNotes.length > 0 && (
                    <div>
                      <h3>Engineering Assumptions</h3>
                      <ul className="gh-notes-list" style={{ marginTop: 8 }}>
                        {eng.engineeringNotes.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="gh-cta-row" data-nosnippet="">
                    <button
                      type="button"
                      className={`gh-btn ${copiedBrief ? 'gh-btn-copied' : ''}`}
                      onClick={() => void handleCopyBrief()}
                    >
                      {copiedBrief ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {copiedBrief ? 'Copied RFQ Brief ✓' : 'Copy Complete RFQ Spec Brief (Markdown)'}
                    </button>
                    <button
                      type="button"
                      className={`gh-btn ${copiedLink ? 'gh-btn-copied' : ''}`}
                      onClick={() => void handleCopyShareLink()}
                    >
                      {copiedLink ? <Check size={14} aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                      {copiedLink ? 'Link Copied ✓' : 'Copy Shareable Spec Link'}
                    </button>
                    <a
                      href={buildFactoryContactUrl(lastRequest, eng, initial.fromArticle)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="gh-btn gh-btn-primary"
                    >
                      Request Factory Layout Drawing
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </a>
                  </div>
                  <p className="gh-rfq-assurance">
                    Request timing and follow-up preferences are confirmed in writing. Calculated dimensions carry forward automatically.
                  </p>
                </div>
              </div>

              {eng.riskGates && eng.riskGates.length > 0 && (
                <section className="gh-risk-gates" aria-label="Engineering risk gates">
                  <h3>Engineering Risk Gates</h3>
                  <div className="gh-risk-gate-list">
                    {eng.riskGates.map((gate) => (
                      <div key={gate.code} className="gh-risk-gate" data-status={gate.status}>
                        <div className="gh-risk-gate-head"><strong>{gate.status}</strong><span>{gate.code} · {gate.label}</span></div>
                        <p>{gate.rule}</p>
                        <small>{gate.detail}</small>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Top 6 Recommended Engineering Guides */}
              {result.recommendedArticles.length > 0 && (
                <div className="gh-matcher-guides">
                  <h3>Recommended Engineering Guides ({result.recommendedArticles.length})</h3>
                  <div className="gh-matcher-guides-grid">
                    {result.recommendedArticles.slice(0, 6).map((article) => (
                      <Link key={article.slug} to={`/hub/${article.slug}`} className="gh-mini-guide">
                        <div className="gh-mini-guide-top">
                          <span className="gh-pillar-tag">{article.pillarId}</span>
                          <span className="gh-verified-pill">
                            {article.tableCount}T · {article.mediaLinkCount} Sources
                          </span>
                        </div>
                        <strong>{article.titleEn}</strong>
                        <p>{article.tldrEn}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
