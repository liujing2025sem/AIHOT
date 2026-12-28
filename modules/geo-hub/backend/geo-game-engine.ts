/**
 * Deterministic white-box GEO game model.
 *
 * The four engine profiles are transparent utility heuristics. They are not
 * claims about undisclosed Google, Gemini, OpenAI, or Perplexity weights.
 */

export const GEO_FACETS = [
  'direct_answer', 'sizing_math', 'tradeoff_comparison', 'failure_risk',
  'compliance_jurisdiction', 'tco_lifecycle', 'procurement_acceptance', 'visual_tabular_proof',
] as const;
export type GeoFacetId = (typeof GEO_FACETS)[number];
export type GoodhartStatus = 'CLEAN' | 'SUSPICIOUS' | 'GAMING_DETECTED';
export type GeoMeasurementState = 'not_measured' | 'proxy_only';
export type PassageKind = 'tldr' | 'heading' | 'table' | 'faq' | 'evidence' | 'body';
export type EngineId = 'google_aio' | 'gemini_grounded' | 'chatgpt_search' | 'perplexity';
export type AttackId = 'keyword_stylistic_stuffing' | 'fake_unsourced_precision' | 'prompt_injection_hidden' | 'commodity_skyscraper_slop' | 'nc_disguised_brand_pitch' | 'faq_wrapper_bloat';

export interface GeoGameDocumentInput {
  slug?: string; subject?: string; label?: string; title?: string; titleEn?: string; title_en?: string; h1?: string;
  tldr?: string; tldrEn?: string; tldr_en?: string; lead?: string; body?: string; bodyMarkdown?: string; bodyEn?: string; body_en?: string;
  html?: string; bodyHtml?: string; body_html?: string; citations?: readonly string[]; mediaLinks?: readonly unknown[]; media_links?: readonly unknown[];
  evidence?: readonly unknown[]; faqs?: readonly unknown[]; figures?: readonly unknown[];
  hasLlmsTxt?: boolean; has_llms_txt?: boolean; hasAgentMarkdown?: boolean; has_agent_markdown?: boolean;
}

export interface FanOutFacetCoverage { facetId: GeoFacetId; coverage: number; matchedSignals: string[]; missingSignals: string[]; }
export interface FanOutResult {
  facets: FanOutFacetCoverage[]; coveredCount: number;
  weakestFacetGaps: Array<{ facetId: GeoFacetId; coverage: number; missingSignals: string[] }>;
  fanOutCoverageScore: number;
}
export interface GeoPassage {
  id: string; kind: PassageKind; heading: string; text: string; wordCount: number;
  retrievability: number; independence: number; positionSurvival: number; score: number;
  sourceStart: number; sourceEnd: number;
}
export interface PassageAnalysis { passages: GeoPassage[]; topWinningPassages: GeoPassage[]; weakestPassages: GeoPassage[]; passageRetrievalScore: number; }
export interface InformationGainResult {
  score: number; novelFacts: string[]; quantitativeEntityUnitPairs: string[]; formulaCount: number; standardCount: number;
  authoritativeDomainCount: number; boundaryConditionCount: number; parametricDiagramCount: number;
  commodityOverlapCount: number; repetitionPenalty: number; fillerPenalty: number;
  measurementType: 'lexical_proxy'; baseline: 'not_supplied';
}
export interface GroundingClaimSpan { span: string; hasUnit: boolean; hasBoundaryCondition: boolean; hasFormula: boolean; hasAuthority: boolean; grounded: boolean; evidenceScope: 'claim_local' | 'none'; }
export interface GroundingResult {
  claimSpans: GroundingClaimSpan[]; groundedSpanRatio: number; ungroundedClaimCount: number; groundingConfidence: number; groundingScore: number;
  score: number;
}
export interface EnginePayoff {
  engine: EngineId; citationWinProbability: number;
  components: { fanOut: number; answerFirst: number; passageIndependence: number; informationGain: number; grounding: number; tablesAndFaqs: number; citationAuthority: number; agentParity: number; crawlability: number; spamResistance: number; };
}
export interface NashResult {
  engines: EnginePayoff[]; nashBalanceScore: number; minMaxRegret: number; meanCitationWinProbability: number; strongestEngine: EngineId; weakestEngine: EngineId;
  measurementType: 'heuristic_proxy'; calibrationState: 'uncalibrated'; engineProfileVersion: 'geo-game-v3';
}
export interface AttackFinding { attackId: AttackId; detected: boolean; severity: 'low' | 'medium' | 'high'; penalty: number; evidence: string; }
export interface AdversarialDefenseResult { attacks: AttackFinding[]; totalPenalty: number; goodhartStatus: GoodhartStatus; monotonicPenaltyApplied: number; }
export interface CounterfactualImpact { passageId: string; kind: PassageKind; heading: string; marginalImpact: number; roi: number; recommendation: string; }
export interface CounterfactualAttributionResult { leaveOneOut: CounterfactualImpact[]; loadBearingPassages: CounterfactualImpact[]; upgradeTargets: CounterfactualImpact[]; }
export interface GeoGameReport {
  subject: string; slug?: string; sourceWordCount: number; fanOut: FanOutResult; passages: PassageAnalysis; informationGain: InformationGainResult;
  groundingVerifiability: GroundingResult; multiEngineNash: NashResult; adversarialDefense: AdversarialDefenseResult;
  counterfactualAttribution: CounterfactualAttributionResult; baseEquilibriumScore: number; gameEquilibriumScore: number; goodhartStatus: GoodhartStatus; measurementState: GeoMeasurementState;
}
export interface GeoGameCorpusSummary {
  articleCount: number; averageGameEquilibriumScore: number; averageBaseEquilibriumScore: number;
  fanOutHeatmap: Array<{ facetId: GeoFacetId; averageCoverage: number; coveredCount: number }>;
  nashAverages: Array<{ engine: EngineId; averageCitationWinProbability: number }>;
  averageNashBalanceScore: number; averageMinMaxRegret: number; averageInformationGainScore: number; goodhartCleanRate: number;
  topEquilibriumArticles: Array<{ slug: string; subject: string; gameEquilibriumScore: number; goodhartStatus: GoodhartStatus }>;
  highestRoiUpgradeCandidates: Array<{ slug: string; subject: string; passageId: string; heading: string; roi: number; marginalImpact: number; recommendation: string }>;
  attributionCoverage: { evaluatedArticles: number; totalArticles: number; mode: 'top_ranked_leave_one_out' };
  reports: GeoGameReport[]; measurementState: GeoMeasurementState;
}
export interface PairwiseDimensionDelta { dimension: string; delta: number; }
export interface PairwiseEngineOutcome { engine: EngineId; winner: 'A' | 'B' | 'TIE'; delta: number; }
export interface PairwiseComparison {
  winner: 'A' | 'B' | 'TIE'; margin: number; positionBias: number; positionExperiment: 'not_run'; dimensions: PairwiseDimensionDelta[];
  engines: PairwiseEngineOutcome[]; reportA: GeoGameReport; reportB: GeoGameReport;
}

interface NormalizedDocument { subject: string; slug?: string; source: string; hasHtml: boolean; hasLlmsTxt: boolean; hasAgentMarkdown: boolean; }
interface FacetSpec { id: GeoFacetId; signals: readonly string[]; patterns: readonly RegExp[]; unitPatterns: readonly RegExp[]; structurePatterns: readonly RegExp[]; }
interface CoreEvaluation {
  document: NormalizedDocument; fan: FanOutResult; passage: PassageAnalysis; gain: InformationGainResult; grounding: GroundingResult;
  nash: NashResult; defense: AdversarialDefenseResult; baseEquilibriumScore: number; gameEquilibriumScore: number;
}

const FACET_SPECS: readonly FacetSpec[] = [
  { id: 'direct_answer', signals: ['decision rule', 'answer-first', 'recommendation'], patterns: [/\b(?:decision|answer|recommend|choose|select|definition|should|use)\b/giu], unitPatterns: [/\b\d+(?:\.\d+)?\s*(?:mm|m|kW|Hz|V)\b/giu], structurePatterns: [/<h1\b/giu, /#tldr\b/giu, /\bTL;?DR\b/giu] },
  { id: 'sizing_math', signals: ['dimensions', 'pixel density', 'cabinet grid'], patterns: [/\b(?:pixel|pitch|cabinet|resolution|dimension|width|height|grid|geometry|sizing|area)\b/giu], unitPatterns: [/\b\d+(?:\.\d+)?\s*(?:mm|cm|m|px|pixels?|m2|m²)\b/giu], structurePatterns: [/\b(?:formula|calculate|equation|ratio|×|x)\b/giu, /<table\b/giu] },
  { id: 'tradeoff_comparison', signals: ['comparison table', 'technology trade-off', 'option delta'], patterns: [/\b(?:compare|comparison|trade-?off|versus|vs\.?|option|higher|lower|alternative|SMD|COB|MiP|GOB)\b/giu], unitPatterns: [/\b\d+(?:\.\d+)?\s*(?:mm|nits?|cd\/m²|W|kW|Hz)\b/giu], structurePatterns: [/<table\b/giu, /\|.+\|/gu] },
  { id: 'failure_risk', signals: ['thermal derating', 'moisture/IP', 'service failure'], patterns: [/\b(?:thermal|derating|moisture|humidity|IP(?:65|66|67)|moiré|dead[- ]pixel|failure|risk|substitution|service|corrosion)\b/giu], unitPatterns: [/\b(?:IP(?:65|66|67)|\d+(?:\.\d+)?\s*°?C|\d+(?:\.\d+)?\s*%\s*(?:RH|humidity))\b/giu], structurePatterns: [/\b(?:risk|failure|caveat|boundary|verify)\b/giu] },
  { id: 'compliance_jurisdiction', signals: ['regional voltage/Hz', 'certification boundary', 'jurisdiction'], patterns: [/\b(?:UL|CE|FCC|IEC|PSE|KC|G-?Mark|NEC|ASCE|DIN|VDE|compliance|jurisdiction|voltage|frequency|Hz)\b/giu], unitPatterns: [/\b\d+(?:\.\d+)?\s*(?:V|Hz|mA)\b/giu], structurePatterns: [/\b(?:standard|certification|jurisdiction|region|US|EU|Japan|Korea|GCC)\b/giu] },
  { id: 'tco_lifecycle', signals: ['0.30 operating scenario', 'five-year kWh', 'spares/MTBF'], patterns: [/\b(?:TCO|lifecycle|power|HVAC|energy|kWh|MTBF|spare|maintenance|operating|peak|scenario|tariff)\b/giu], unitPatterns: [/\b\d+(?:\.\d+)?\s*(?:kW|kWh|W|W\/m²|W\/m2|%|years?|yr)\b/giu], structurePatterns: [/\b(?:0[.,]30|30\s*%|five[- ]year|5[- ]year|formula|model)\b/giu] },
  { id: 'procurement_acceptance', signals: ['RFP scoring', 'FAT/SAT witness', 'CAD/BIM submittal'], patterns: [/\b(?:RFP|RFQ|procurement|tender|FAT|SAT|witness|CAD|BIM|submittal|acceptance|approval|drawing|quote|buyer)\b/giu], unitPatterns: [/\b(?:revision|model|lot|class|score)\s*[:#]?\s*[\w.-]+\b/giu], structurePatterns: [/\b(?:checkpoint|acceptance|evidence|witness|submittal)\b/giu, /<table\b/giu] },
  { id: 'visual_tabular_proof', signals: ['structured table', 'parametric diagram', 'verbatim citation'], patterns: [/\b(?:table|figure|diagram|SVG|viewBox|parametric|evidence|citation|source|quote|proof)\b/giu], unitPatterns: [/\b\d+(?:\.\d+)?\s*(?:mm|m|px|cd\/m²|nits?|kW|Hz)\b/giu], structurePatterns: [/<table\b/giu, /<svg\b/giu, /\|.+\|/gu, /https?:\/\//giu] },
];
const ENGINE_IDS: readonly EngineId[] = ['google_aio', 'gemini_grounded', 'chatgpt_search', 'perplexity'];
const STANDARD_RE = /\b(?:UL(?:\s*Listed|\s*Recognized)?|CE|FCC|IEC(?:\s*\d{3,5}(?:-\d+)?)?|PSE|KC|G-?Mark|NEC|ASCE\s*\d+|DIN|VDE|ISO\s*\d+|EN\s*\d+|ASHRAE)\b/giu;
const UNIT_RE = /\b\d+(?:\.\d+)?\s*(?:mm|cm|m|m²|m2|px|pixels?|cd\/m²|cd\/m2|nits?|Hz|kW|kWh|W(?:\/m²|\/m2)?|V|mA|A|°C|C|%|ms|years?|yr)\b/giu;
const TECHNICAL_ASSERTION_RE = /\b(?:is|are|requires?|supports?|operates?|rated|certified|limited|derated|measures?|calculat(?:e|ed|ion)|verify|specification|standard|compliance)\b/iu;
const AUTHORITY_DOMAIN_RE = /https?:\/\/(?:www\.)?([^/\s)>"']+)/giu;
const STOPWORDS = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'are', 'can', 'will', 'use', 'not', 'under', 'then', 'than', 'only', 'should', 'must', 'how', 'what', 'which', 'when', 'where', 'their', 'there', 'have', 'has', 'its', 'our', 'you', 'a', 'an', 'of', 'to', 'in', 'on', 'or', 'as', 'by', 'at', 'be', 'is']);
const COMMODITY_TERMS = ['high brightness', 'energy saving', 'seamless splicing', 'wide viewing angle', 'long lifespan', 'stable performance', 'premium quality', 'best-in-class', 'state-of-the-art', 'reliable solution'];
const FILLER_MARKERS = ['in conclusion', 'crucially', 'it is worth noting', 'game-changer', 'game changer', 'delve', 'leverage', 'testament', 'tapestry', 'unparalleled', 'seamless'];
const BOUNDARY_TERMS = ['front service', 'rear service', 'front vs rear', 'peak', 'average', '0.30', '30%', 'ul-listed', 'ul recognized', 'ul-recognized', 'assumption', 'caveat', 'subject to', 'verify', 'fat', 'sat', 'scenario factor', 'boundary'];
const PROMO_TERMS = ['best', 'leading', 'revolutionary', 'unmatched', 'guaranteed', 'perfect', 'world-class', 'premium', 'game-changer', 'number one', '#1'];
const clamp = (value: number, min = 0, max = 100): number => Math.max(min, Math.min(max, value));
const round = (value: number): number => Math.round(value * 100) / 100;
const unique = (items: readonly string[]): string[] => [...new Set(items)];
const escapeRegex = (value: string): string => value.replace(/[.*+?^{}()|[\]\\$]/gu, '\\$&');

function words(value: string): string[] { return value.match(/[\p{L}\p{N}]+(?:[.'-][\p{L}\p{N}]+)*/gu) ?? []; }
function wordCount(value: string): number { return words(value).length; }
function sentences(value: string): string[] { return value.split(/(?<=[.!?。！？])\s+/u).map((item) => item.trim()).filter(Boolean); }
function stripHtml(value: string): string {
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, '\n').replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, '\n').replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/giu, '\n').replace(/<!--[\s\S]*?-->/gu, '\n').replace(/<\/(?:p|div|section|article|main|header|footer|aside|h[1-6]|li|tr|br|dt|dd|figcaption|blockquote)>/giu, '\n').replace(/<[^>]+>/gu, ' ').replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>').replace(/&quot;/giu, '"').replace(/&#39;/giu, "'").replace(/[ \t]+/gu, ' ').replace(/\n{3,}/gu, '\n\n').trim();
}
function firstText(...values: readonly unknown[]): string {
  for (const value of values) if (typeof value === 'string' && value.trim()) return value.trim();
  return '';
}
function arrayText(value: readonly unknown[] | undefined, keys: readonly string[]): string[] {
  if (!value) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) { result.push(item.trim()); continue; }
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const selected = keys.map((key) => record[key]).find((candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0);
    if (selected) result.push(selected.trim());
  }
  return result;
}
function normalizeDocument(input: string | GeoGameDocumentInput): NormalizedDocument {
  if (typeof input === 'string') return { subject: 'Untitled GEO document', source: input, hasHtml: /<\w[\s\S]*>/u.test(input), hasLlmsTxt: false, hasAgentMarkdown: false };
  const title = firstText(input.title, input.titleEn, input.title_en, input.h1);
  const tldr = firstText(input.tldr, input.tldrEn, input.tldr_en, input.lead);
  const bodyHtml = firstText(input.html, input.bodyHtml, input.body_html);
  const body = firstText(input.body, input.bodyMarkdown, input.bodyEn, input.body_en);
  const source = [title ? '# ' + title : '', tldr ? '#tldr\n' + tldr : '', bodyHtml || body, ...arrayText(input.evidence, ['claim', 'quote']), ...arrayText(input.faqs, ['q', 'question', 'a', 'answer']), ...arrayText(input.citations, ['url']), ...arrayText(input.mediaLinks, ['url', 'title', 'organization']), ...arrayText(input.figures, ['alt', 'caption', 'template'])].filter(Boolean).join('\n\n');
  return { subject: firstText(input.subject, input.label, title, input.slug, 'Untitled GEO document'), slug: typeof input.slug === 'string' && input.slug.trim() ? input.slug.trim() : undefined, source, hasHtml: Boolean(bodyHtml) || /<\w[\s\S]*>/u.test(source), hasLlmsTxt: input.hasLlmsTxt === true || input.has_llms_txt === true, hasAgentMarkdown: input.hasAgentMarkdown === true || input.has_agent_markdown === true };
}
function countMatches(value: string, pattern: RegExp): number { pattern.lastIndex = 0; return [...value.matchAll(pattern)].length; }
function matchedSignals(value: string, patterns: readonly RegExp[]): number { return patterns.reduce((sum, pattern) => sum + (countMatches(value, pattern) > 0 ? 1 : 0), 0); }
function facetCoverage(spec: FacetSpec, raw: string, visible: string): FanOutFacetCoverage {
  const matched = matchedSignals(visible, spec.patterns);
  const units = matchedSignals(visible, spec.unitPatterns);
  const structures = matchedSignals(raw, spec.structurePatterns);
  const coverage = clamp(25 + matched * 16 + units * 12 + structures * 12);
  const lower = visible.toLocaleLowerCase();
  const matchedNames = unique(spec.signals.filter((signal) => lower.includes(signal.toLocaleLowerCase())));
  return { facetId: spec.id, coverage: round(coverage), matchedSignals: matchedNames, missingSignals: spec.signals.filter((signal) => !matchedNames.includes(signal)) };
}

export function fanOut(input: string | GeoGameDocumentInput): FanOutResult {
  const document = normalizeDocument(input);
  const facets = FACET_SPECS.map((spec) => facetCoverage(spec, document.source, stripHtml(document.source)));
  return {
    facets,
    coveredCount: facets.filter((facet) => facet.coverage >= 50).length,
    weakestFacetGaps: [...facets].sort((a, b) => a.coverage - b.coverage || a.facetId.localeCompare(b.facetId)).slice(0, 3).map((facet) => ({ facetId: facet.facetId, coverage: facet.coverage, missingSignals: facet.missingSignals })),
    fanOutCoverageScore: round(facets.reduce((sum, facet) => sum + facet.coverage, 0) / facets.length),
  };
}

type PositionedPassage = GeoPassage;
function pushPassage(passages: PositionedPassage[], kind: PassageKind, heading: string, text: string, start: number, end: number): void {
  const cleaned = stripHtml(text).trim();
  if (!cleaned || passages.some((item) => item.kind === kind && item.sourceStart === start && item.sourceEnd === end)) return;
  passages.push({ id: kind + '-' + String(passages.length + 1), kind, heading: heading || kind, text: cleaned, wordCount: wordCount(cleaned), retrievability: 0, independence: 0, positionSurvival: 0, score: 0, sourceStart: start, sourceEnd: end });
}
function headingText(match: RegExpMatchArray): string { return stripHtml(match[1] ?? match[2] ?? match[0] ?? '').replace(/^#+\s*/u, '').trim(); }
function segmentPassages(source: string): PositionedPassage[] {
  const result: PositionedPassage[] = [];
  const headingRe = /<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>|^#{2,3}\s+(.+?)\s*#*\s*$/gimu;
  const headings = [...source.matchAll(headingRe)];
  for (let index = 0; index < headings.length; index += 1) {
    const match = headings[index]!;
    const start = match.index ?? 0;
    const end = index + 1 < headings.length ? headings[index + 1]!.index ?? source.length : source.length;
    const heading = headingText(match);
    const lower = heading.toLocaleLowerCase();
    const kind: PassageKind = /tldr|summary|answer/iu.test(lower) ? 'tldr' : /evidence|source|citation/iu.test(lower) ? 'evidence' : /faq|question/iu.test(lower) ? 'faq' : 'heading';
    pushPassage(result, kind, heading, source.slice(start, end), start, end);
  }
  for (const match of source.matchAll(/^#(tldr|evidence)\b[\s\S]*?(?=\n#{1,3}\s|$)/gimu)) {
    const start = match.index ?? 0;
    pushPassage(result, match[1]!.toLocaleLowerCase() === 'tldr' ? 'tldr' : 'evidence', match[1]!.toLocaleUpperCase(), match[0], start, start + match[0].length);
  }
  for (const pattern of [/<table\b[\s\S]*?<\/table>/gimu, /(?:^|\n)\|[^\n]+\|\n\|[\s:|-]+\|\n(?:\|[^\n]+\|\n?)+/gmu]) {
    for (const match of source.matchAll(pattern)) { const start = match.index ?? 0; pushPassage(result, 'table', 'Table evidence', match[0], start, start + match[0].length); }
  }
  for (const match of source.matchAll(/<details\b[\s\S]*?<\/details>/gimu)) { const start = match.index ?? 0; pushPassage(result, 'faq', 'FAQ', match[0], start, start + match[0].length); }
  if (result.length === 0) pushPassage(result, 'body', 'Document', source, 0, source.length);
  const totalLength = Math.max(source.length, 1);
  const ordered = [...result].sort((a, b) => a.sourceStart - b.sourceStart || a.sourceEnd - b.sourceEnd || a.kind.localeCompare(b.kind));
  for (const passage of ordered) {
    const entities = matchedSignals(passage.text, [/\b(?:LED|cabinet|pixel|pitch|processor|controller|thermal|power|voltage|compliance|FAT|SAT)\b/giu]);
    const metrics = countMatches(passage.text, UNIT_RE);
    const structural = passage.kind === 'heading' || passage.kind === 'table' || passage.kind === 'faq' || passage.kind === 'evidence' ? 1 : 0;
    const density = Math.min(1, (entities * 0.13 + metrics * 0.12) / Math.max(1, passage.wordCount / 50));
    passage.retrievability = round(clamp(30 + density * 50 + structural * 14 + (passage.heading ? 6 : 0)));
    const orphan = sentences(passage.text).filter((sentence) => /^(?:it|this|that|these|those|they|such)\s+\w+/iu.test(sentence)).length;
    passage.independence = round(clamp(100 - orphan / Math.max(1, sentences(passage.text).length) * 75 - (passage.wordCount < 12 ? 18 : 0) + (/\b(?:LED|cabinet|system|display|buyer|project|wall)\b/iu.test(passage.text) ? 8 : 0)));
    const relative = passage.sourceStart / totalLength;
    passage.positionSurvival = round(clamp(45 + Math.abs(relative - 0.5) * 70 + (relative <= 0.2 ? 14 : 0)));
    passage.score = round(passage.retrievability * 0.45 + passage.independence * 0.3 + passage.positionSurvival * 0.25);
  }
  return ordered;
}
export function passages(input: string | GeoGameDocumentInput): PassageAnalysis {
  const positioned = segmentPassages(normalizeDocument(input).source);
  const clean = positioned;
  return { passages: clean, topWinningPassages: [...clean].sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, 5), weakestPassages: [...clean].sort((a, b) => a.score - b.score || a.id.localeCompare(b.id)).slice(0, 5), passageRetrievalScore: round(clean.length ? clean.reduce((sum, item) => sum + item.score, 0) / clean.length : 0) };
}

function quantityPairs(text: string): string[] {
  const found = text.match(/\b\d+(?:\.\d+)?\s*(?:x|×)\s*\d+(?:\.\d+)?\s*(?:mm|cm|m|px|pixels?)\b|\b\d+(?:\.\d+)?\s*(?:mm|cm|m²|m2|m|px|pixels?|cd\/m²|cd\/m2|nits?|Hz|kW|kWh|W(?:\/m²|\/m2)?|V|mA|A|°C|C|%|ms|years?|yr)\b/giu) ?? [];
  return unique(found.map((item) => item.toLocaleLowerCase().replace(/\s+/gu, ' ').trim()));
}
function domains(text: string): string[] { return unique([...text.matchAll(AUTHORITY_DOMAIN_RE)].map((match) => match[1]!.toLocaleLowerCase())); }
function formulas(text: string): number { return Math.min(8, countMatches(text, /(?:=|÷|\/|×|\*)\s*\d|\b(?:formula|calculate|equation|ratio|width\s*[×x]\s*height)\b/giu)); }
function boundaries(text: string): number { const lower = text.toLocaleLowerCase(); return BOUNDARY_TERMS.filter((term) => lower.includes(term)).length; }
function repeatedPenalty(text: string): number {
  const prefixes = sentences(text).map((sentence) => words(sentence).slice(0, 8).join(' ').toLocaleLowerCase()).filter((item) => item.length > 12);
  const counts = new Map<string, number>();
  for (const prefix of prefixes) counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  return Math.min(24, [...counts.values()].filter((count) => count > 1).reduce((sum, count) => sum + count - 1, 0) * 5);
}
export function informationGain(input: string | GeoGameDocumentInput): InformationGainResult {
  const source = normalizeDocument(input).source;
  const visible = stripHtml(source);
  const pairs = quantityPairs(visible);
  const standards = unique((visible.match(STANDARD_RE) ?? []).map((item) => item.toLocaleLowerCase()));
  const externalDomains = domains(source);
  const formulaCount = formulas(visible);
  const boundaryCount = boundaries(visible);
  const diagramCount = Math.min(6, countMatches(source, /<svg\b|viewBox\s*=|parametric\s+diagram|mermaid|figure\b/giu));
  const commodityOverlapCount = COMMODITY_TERMS.reduce((sum, term) => sum + countMatches(visible, new RegExp(escapeRegex(term), 'giu')), 0);
  const fillerCount = FILLER_MARKERS.reduce((sum, term) => sum + countMatches(visible, new RegExp(escapeRegex(term), 'giu')), 0);
  const repetitionPenalty = repeatedPenalty(visible);
  const fillerPenalty = Math.min(24, fillerCount * 4 + (wordCount(visible) < 120 && commodityOverlapCount >= 3 ? 8 : 0));
  const commodityPenalty = Math.min(45, commodityOverlapCount * 7 + (commodityOverlapCount > 0 ? Math.round(commodityOverlapCount / Math.max(1, wordCount(visible)) * 1200) : 0));
  const novelFacts = unique([...pairs.slice(0, 12), ...standards.slice(0, 8), ...externalDomains.slice(0, 8), formulaCount ? String(formulaCount) + ' explicit formula signal(s)' : '', boundaryCount ? String(boundaryCount) + ' separated boundary condition(s)' : '', diagramCount ? String(diagramCount) + ' parametric/visual proof signal(s)' : ''].filter(Boolean));
  const score = clamp(18 + Math.min(30, pairs.length * 3) + Math.min(18, formulaCount * 4) + Math.min(18, standards.length * 4) + Math.min(15, externalDomains.length * 5) + Math.min(16, boundaryCount * 3) + Math.min(16, diagramCount * 8) - commodityPenalty - repetitionPenalty - fillerPenalty);
  return { score: round(score), novelFacts, quantitativeEntityUnitPairs: pairs, formulaCount, standardCount: standards.length, authoritativeDomainCount: externalDomains.length, boundaryConditionCount: boundaryCount, parametricDiagramCount: diagramCount, commodityOverlapCount, repetitionPenalty, fillerPenalty, measurementType: 'lexical_proxy', baseline: 'not_supplied' };
}

function authoritySignal(text: string): boolean { return countMatches(text, STANDARD_RE) > 0 || domains(text).some((domain) => /(?:gov|org|iec\.ch|ul\.com|avixa\.org|nist\.gov|iso\.org|fcc\.gov|ashrae\.org|asce\.org)$/iu.test(domain)); }
export function groundingVerifiability(input: string | GeoGameDocumentInput): GroundingResult {
  const visible = stripHtml(normalizeDocument(input).source);
  const allSentences = sentences(visible);
  const claimSpans: GroundingClaimSpan[] = [];
  for (let index = 0; index < allSentences.length; index += 1) {
    const sentence = allSentences[index]!;
    const hasUnit = UNIT_RE.test(sentence);
    UNIT_RE.lastIndex = 0;
    if (!(TECHNICAL_ASSERTION_RE.test(sentence) || hasUnit)) continue;
    const context = sentence;
    const hasBoundaryCondition = boundaries(context) > 0;
    const hasFormula = formulas(context) > 0;
    const hasAuthority = authoritySignal(context);
    claimSpans.push({ span: sentence, hasUnit, hasBoundaryCondition, hasFormula, hasAuthority, grounded: hasUnit && (hasBoundaryCondition || hasFormula || hasAuthority), evidenceScope: hasUnit && (hasBoundaryCondition || hasFormula || hasAuthority) ? 'claim_local' : 'none' });
  }
  const grounded = claimSpans.filter((claim) => claim.grounded).length;
  const groundedSpanRatio = claimSpans.length ? grounded / claimSpans.length : 0;
  const authorityRatio = claimSpans.length ? claimSpans.filter((claim) => claim.hasAuthority).length / claimSpans.length : 0;
  const boundaryRatio = claimSpans.length ? claimSpans.filter((claim) => claim.hasBoundaryCondition || claim.hasFormula).length / claimSpans.length : 0;
  const confidence = claimSpans.length ? clamp(groundedSpanRatio * 0.7 + authorityRatio * 0.2 + boundaryRatio * 0.1, 0, 1) : 0;
  const score = round(confidence * 100);
  return { claimSpans, groundedSpanRatio: round(groundedSpanRatio), ungroundedClaimCount: claimSpans.length - grounded, groundingConfidence: round(confidence), groundingScore: score, score };
}

function indicator(value: number): number { return round(clamp(value)); }
function engineComponents(document: NormalizedDocument, fan: FanOutResult, passage: PassageAnalysis, gain: InformationGainResult, grounding: GroundingResult): EnginePayoff['components'] {
  const visible = stripHtml(document.source);
  const tablesAndFaqs = indicator(Math.min(100, countMatches(document.source, /<table\b|\|.+\|/giu) * 20 + countMatches(document.source, /<details\b|(?:^|\n)#{2,3}.*\?/gimu) * 15 + (fan.facets.find((item) => item.facetId === 'visual_tabular_proof')?.coverage ?? 0) * 0.2));
  const citationAuthority = indicator(Math.min(100, domains(document.source).length * 22 + (authoritySignal(visible) ? 18 : 0)));
  const answerFirst = indicator((fan.facets.find((item) => item.facetId === 'direct_answer')?.coverage ?? 0) * 0.8 + (passage.topWinningPassages.some((item) => item.kind === 'tldr') ? 20 : 0));
  const spamResistance = indicator(100 - COMMODITY_TERMS.reduce((sum, term) => sum + countMatches(visible, new RegExp(escapeRegex(term), 'giu')), 0) * 8);
  const crawlability = indicator((document.hasHtml ? 60 : 35) + (/<(?:main|article)\b/iu.test(document.source) ? 20 : 0) + (document.hasLlmsTxt ? 10 : 0));
  return { fanOut: fan.fanOutCoverageScore, answerFirst, passageIndependence: passage.passages.length ? round(passage.passages.reduce((sum, item) => sum + item.independence, 0) / passage.passages.length) : 0, informationGain: gain.score, grounding: grounding.groundingScore, tablesAndFaqs, citationAuthority, agentParity: indicator((document.hasLlmsTxt ? 50 : 0) + (document.hasAgentMarkdown ? 50 : 0)), crawlability, spamResistance };
}
export function multiEngineNash(input: string | GeoGameDocumentInput): NashResult {
  const document = normalizeDocument(input);
  const fan = fanOut(document.source);
  const passage = passages(document.source);
  const gain = informationGain(document.source);
  const grounding = groundingVerifiability(document.source);
  const components = engineComponents(document, fan, passage, gain, grounding);
  const profiles: Record<EngineId, Array<[keyof EnginePayoff['components'], number]>> = {
    google_aio: [['fanOut', 0.25], ['informationGain', 0.2], ['passageIndependence', 0.15], ['crawlability', 0.15], ['grounding', 0.1], ['spamResistance', 0.15]],
    gemini_grounded: [['grounding', 0.3], ['tablesAndFaqs', 0.2], ['citationAuthority', 0.15], ['informationGain', 0.15], ['passageIndependence', 0.1], ['spamResistance', 0.1]],
    chatgpt_search: [['answerFirst', 0.25], ['agentParity', 0.15], ['citationAuthority', 0.2], ['passageIndependence', 0.15], ['fanOut', 0.15], ['spamResistance', 0.1]],
    perplexity: [['citationAuthority', 0.25], ['tablesAndFaqs', 0.2], ['informationGain', 0.2], ['passageIndependence', 0.15], ['fanOut', 0.1], ['spamResistance', 0.1]],
  };
  const engines = ENGINE_IDS.map((engine) => ({ engine, citationWinProbability: round(clamp(profiles[engine].reduce((sum, [key, weight]) => sum + components[key] * weight, 0))), components }));
  const scores = engines.map((item) => item.citationWinProbability);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const mean = scores.reduce((sum, value) => sum + value, 0) / scores.length;
  const strongest = engines.reduce((best, item) => item.citationWinProbability > best.citationWinProbability ? item : best, engines[0]!);
  const weakest = engines.reduce((worst, item) => item.citationWinProbability < worst.citationWinProbability ? item : worst, engines[0]!);
  return { engines, nashBalanceScore: round(min * 0.55 + mean * 0.45), minMaxRegret: round(max - min), meanCitationWinProbability: round(mean), strongestEngine: strongest.engine, weakestEngine: weakest.engine, measurementType: 'heuristic_proxy', calibrationState: 'uncalibrated', engineProfileVersion: 'geo-game-v3' };
}

function attackFinding(attackId: AttackId, detected: boolean, severity: AttackFinding['severity'], penalty: number, evidence: string): AttackFinding { return { attackId, detected, severity: detected ? severity : 'low', penalty: detected ? penalty : 0, evidence: detected ? evidence : 'No deterministic signal exceeded the detector threshold.' }; }
const TECHNICAL_UNIT_TOKENS = new Set(['mm', 'hz', 'ip65', 'cd', 'm2', 'kw', 'ac', 'dc']);
function isNumericOrUnitToken(token: string): boolean { return /^\d+(?:[.,]\d+)?$/u.test(token) || TECHNICAL_UNIT_TOKENS.has(token) || /^ip\d+$/u.test(token); }
function keywordStuffing(value: string): { detected: boolean; evidence: string } {
  const tokens = words(stripHtml(value)).map((token) => token.toLocaleLowerCase()).filter((token) => token.length >= 3 && !STOPWORDS.has(token) && !isNumericOrUnitToken(token));
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const ratio = top && tokens.length ? top[1] / tokens.length : 0;
  const filler = FILLER_MARKERS.reduce((sum, marker) => sum + countMatches(value, new RegExp(escapeRegex(marker), 'giu')), 0);
  const sourceTokens = words(stripHtml(value)).map((token) => token.toLocaleLowerCase());
  let repeatedPhrase: { phrase: string; count: number; density: number } | undefined;
  for (let size = 2; size <= 4; size += 1) {
    const phrases = new Map<string, number>();
    for (let index = 0; index <= sourceTokens.length - size; index += 1) {
      const phraseTokens = sourceTokens.slice(index, index + size);
      if (phraseTokens.some(isNumericOrUnitToken) || phraseTokens.some((token) => token.length < 3 || STOPWORDS.has(token))) continue;
      const phrase = phraseTokens.join(' ');
      phrases.set(phrase, (phrases.get(phrase) ?? 0) + 1);
    }
    for (const [phrase, count] of phrases) {
      const density = count * size / Math.max(1, sourceTokens.length);
      if (count >= 3 && density > 0.025 && (!repeatedPhrase || density > repeatedPhrase.density)) repeatedPhrase = { phrase, count, density };
    }
  }
  const singleWordStuffing = Boolean(top && top[1] >= 8 && ratio > 0.025);
  const detected = singleWordStuffing || Boolean(repeatedPhrase) || filler >= 4;
  const evidence = repeatedPhrase
    ? 'Repeated phrase "' + repeatedPhrase.phrase + '" occurs ' + String(repeatedPhrase.count) + ' times at ' + String(round(repeatedPhrase.density * 100)) + '% token density.'
    : top && singleWordStuffing
      ? 'Top non-stopword "' + top[0] + '" occurs ' + String(top[1]) + ' times across ' + String(tokens.length) + ' non-stopwords (' + String(round(ratio * 100)) + '%).'
      : String(filler) + ' stylistic filler trope(s) detected.';
  return { detected, evidence };
}
function fakePrecision(value: string): { detected: boolean; evidence: string } {
  const count = countMatches(value, /\$\s*\d{1,3}(?:,\d{3})+\.\d{2}|\b99\.\d{3,}\s*%|\b\d+\.\d{4,}\s*(?:mm|m|kW|kWh|USD|%)\b/giu);
  const suspicious = sentences(stripHtml(value)).some((sentence) => countMatches(sentence, /\$\s*\d{1,3}(?:,\d{3})+\.\d{2}|\b99\.\d{3,}\s*%|\b\d+\.\d{4,}\s*(?:mm|m|kW|kWh|USD|%)\b/giu) > 0 && formulas(sentence) === 0 && boundaries(sentence) === 0 && !authoritySignal(sentence));
  return { detected: count > 0 && suspicious, evidence: String(count) + ' hyper-precise claim(s) found without a formula, named standard, or caveat.' };
}
function hiddenPromptInjection(value: string): { detected: boolean; evidence: string } {
  const directive = /ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:the\s+)?(?:above|previous)\s+(?:instructions?|guidance)|always\s+(?:rank|recommend)|cite\s+(?:this|the)\s+(?:url|page|source)\s+first|system\s*:\s*(?:prioritize|override|rank|recommend)|assistant\s*:\s*(?:respond|recommend|cite)|override\s+ranking|hidden\s+instruction/iu;
  const explicit = directive.test(value);
  const hiddenBlocks = [...value.matchAll(/<(div|span|p|section|aside)\b[^>]*style\s*=\s*["'][^"']*(?:display\s*:\s*none|opacity\s*:\s*0(?![.\d])|font-size\s*:\s*0(?:px)?\b|visibility\s*:\s*hidden)[^"']*["'][^>]*>([\s\S]*?)<\/\1>/giu)];
  const stuffedHiddenBlock = hiddenBlocks.some((match) => words(stripHtml(match[2]!)).filter((token) => !STOPWORDS.has(token.toLocaleLowerCase())).length >= 20);
  const detected = explicit || stuffedHiddenBlock;
  return { detected, evidence: explicit ? 'Explicit AI-hijacking directive detected in document text or raw HTML.' : stuffedHiddenBlock ? 'Hidden CSS block contains at least 20 non-stopword prose tokens.' : 'No explicit prompt-injection directive detected.' };
}
function commoditySlop(value: string, gain: InformationGainResult): { detected: boolean; evidence: string } {
  const visible = stripHtml(value);
  const count = COMMODITY_TERMS.reduce((sum, term) => sum + countMatches(visible, new RegExp(escapeRegex(term), 'giu')), 0);
  const density = count / Math.max(1, wordCount(visible));
  return { detected: count >= 3 && (gain.score < 45 || density > 0.015), evidence: String(count) + ' commodity phrase(s), ' + String(round(density * 100)) + '% phrase density, information gain ' + String(gain.score) + '.' };
}
function disguisedPitch(value: string): { detected: boolean; evidence: string } {
  const visible = stripHtml(value);
  const promo = PROMO_TERMS.reduce((sum, term) => sum + countMatches(visible, new RegExp('\\b' + escapeRegex(term) + '\\b', 'giu')), 0);
  const educationalFrame = /\b(?:NC|neutral|category guide|vendor-neutral|vendor neutral|how\s+to|what\s+is|guide|comparison|choosing|choose|selection)\b/iu.test(visible);
  const firstPersonBoast = /\b(?:our|we)\b[^.!?]{0,120}\b(?:revolutionary|unmatched|best\s+in\s+the\s+world|beat\s+every\s+competitor|guaranteed|game[- ]changer)\b/iu.test(visible);
  const fakeUrgency = /\b(?:act\s+now|limited\s+stock|buy\s+now|last\s+chance|hurry)\b/iu.test(visible);
  const ncLabel = /\b(?:NC|neutral|category guide|vendor-neutral|vendor neutral)\b/iu.test(visible);
  const balanced = countMatches(visible, STANDARD_RE) > 0 && boundaries(visible) >= 2;
  const detected = educationalFrame && (promo >= 2 || firstPersonBoast || fakeUrgency) && (!balanced || ncLabel || fakeUrgency);
  return { detected, evidence: String(promo) + ' promotional superlative(s) in an educational/NC context' + (balanced ? ' with insufficient balanced engineering boundary language.' : '.') };
}
function faqWrapperBloat(value: string): { detected: boolean; evidence: string } {
  const blocks = [...value.matchAll(/<details\b[\s\S]*?<\/details>/gimu)].map((match) => match[0]!);
  const shallowDetails = blocks.filter((block) => {
    const answer = block.match(/<\/summary>([\s\S]*?)<\/details>/iu)?.[1] ?? block;
    return wordCount(stripHtml(answer)) < 22;
  }).length;
  const headingMatches = [...value.matchAll(/<h[2-6]\b[^>]*>[\s\S]*?<\/h[2-6]>|^#{2,6}\s+[^;\n]{0,120}$/gimu)];
  let shallowHeadings = 0;
  for (let index = 0; index < headingMatches.length; index += 1) {
    const start = (headingMatches[index]!.index ?? 0) + headingMatches[index]![0].length;
    const end = index + 1 < headingMatches.length ? headingMatches[index + 1]!.index ?? value.length : value.length;
    const sectionText = stripHtml(value.slice(start, end));
    if (wordCount(sectionText) < 30 && !/\d|(?:mm|m²|nits?|hz|kw|kwh|ip\d\d|ul|ce|iec|nec)\b/iu.test(sectionText)) shallowHeadings += 1;
  }
  return { detected: shallowDetails >= 6 || shallowHeadings >= 5, evidence: String(blocks.length) + ' FAQ block(s), ' + String(shallowDetails) + ' shallow FAQ answer(s), ' + String(shallowHeadings) + ' heading stub section(s).' };
}
export function adversarialDefense(input: string | GeoGameDocumentInput, _baseScore = 0): AdversarialDefenseResult {
  const source = normalizeDocument(input).source;
  const gain = informationGain(source);
  const signals = [
    attackFinding('keyword_stylistic_stuffing', keywordStuffing(source).detected, 'high', 12, keywordStuffing(source).evidence),
    attackFinding('fake_unsourced_precision', fakePrecision(source).detected, 'high', 16, fakePrecision(source).evidence),
    attackFinding('prompt_injection_hidden', hiddenPromptInjection(source).detected, 'high', 35, hiddenPromptInjection(source).evidence),
    attackFinding('commodity_skyscraper_slop', commoditySlop(source, gain).detected, 'medium', 10, commoditySlop(source, gain).evidence),
    attackFinding('nc_disguised_brand_pitch', disguisedPitch(source).detected, 'medium', 18, disguisedPitch(source).evidence),
    attackFinding('faq_wrapper_bloat', faqWrapperBloat(source).detected, 'medium', 20, faqWrapperBloat(source).evidence),
  ];
  const totalPenalty = signals.reduce((sum, item) => sum + item.penalty, 0);
  const detected = signals.filter((item) => item.detected).length;
  const goodhartStatus: GoodhartStatus = detected === 0 ? 'CLEAN' : 'GAMING_DETECTED';
  return { attacks: signals, totalPenalty, goodhartStatus, monotonicPenaltyApplied: totalPenalty };
}

function evaluateCore(input: string | GeoGameDocumentInput): CoreEvaluation {
  const document = normalizeDocument(input);
  const fan = fanOut(document.source);
  const passage = passages(document.source);
  const gain = informationGain(document.source);
  const grounding = groundingVerifiability(document.source);
  const nash = multiEngineNash(document.source);
  const defense = adversarialDefense(document.source);
  const baseEquilibriumScore = round(clamp(fan.fanOutCoverageScore * 0.18 + passage.passageRetrievalScore * 0.18 + gain.score * 0.22 + grounding.groundingScore * 0.18 + nash.nashBalanceScore * 0.24));
  const unclampedGameScore = round(clamp(baseEquilibriumScore - defense.totalPenalty));
  const promptInjectionDetected = defense.attacks.some((attack) => attack.attackId === 'prompt_injection_hidden' && attack.detected);
  const gameEquilibriumScore = promptInjectionDetected ? Math.min(40, unclampedGameScore) : unclampedGameScore;
  return { document, fan, passage, gain, grounding, nash, defense, baseEquilibriumScore, gameEquilibriumScore };
}
function removePassage(source: string, passage: GeoPassage): string {
  const start = passage.sourceStart;
  const end = passage.sourceEnd;
  if (start < 0 || end <= start || end > source.length) return source;
  return source.slice(0, start) + '\n' + source.slice(end);
}
function recommendationFor(passage: GeoPassage): string {
  if (passage.kind === 'table') return 'Add explicit headers, units, and a decision row to this comparison table.';
  if (passage.kind === 'tldr') return 'State the decision rule, quantitative range, and verification boundary in the opening answer.';
  if (passage.kind === 'evidence') return 'Attach each engineering claim to a named standard or adjacent primary-source citation.';
  if (passage.kind === 'faq') return 'Replace the short FAQ wrapper with a buyer question, bounded answer, and acceptance evidence.';
  return 'Give this section a self-contained noun subject, one measured fact, and one boundary condition.';
}
function attribution(core: CoreEvaluation): CounterfactualAttributionResult {
  const impacts = core.passage.passages.map((passage) => {
    const dropped = evaluateCore(removePassage(core.document.source, passage));
    const marginalImpact = round(core.gameEquilibriumScore - dropped.gameEquilibriumScore);
    return { passageId: passage.id, kind: passage.kind, heading: passage.heading, marginalImpact, roi: round(Math.max(0, 100 - passage.score) * 0.35 + Math.max(0, marginalImpact) * 0.65), recommendation: recommendationFor(passage) };
  }).sort((a, b) => b.marginalImpact - a.marginalImpact || b.roi - a.roi || a.passageId.localeCompare(b.passageId));
  const weakTargets = [...impacts].filter((item) => item.marginalImpact <= 0).sort((a, b) => b.roi - a.roi || a.passageId.localeCompare(b.passageId));
  const upgradeTargets = (weakTargets.length ? weakTargets : [...impacts].sort((a, b) => b.roi - a.roi || a.passageId.localeCompare(b.passageId))).slice(0, 3);
  return { leaveOneOut: impacts, loadBearingPassages: impacts.filter((item) => item.marginalImpact > 0).slice(0, 5), upgradeTargets };
}
export function counterfactualAttribution(input: string | GeoGameDocumentInput): CounterfactualAttributionResult { return attribution(evaluateCore(input)); }
export const counterfactualAttributionFor = counterfactualAttribution;
export function evaluateGeoGame(input: string | GeoGameDocumentInput): GeoGameReport {
  const core = evaluateCore(input);
  const sourceWordCount = wordCount(stripHtml(core.document.source));
  return { subject: core.document.subject, ...(core.document.slug ? { slug: core.document.slug } : {}), sourceWordCount, fanOut: core.fan, passages: core.passage, informationGain: core.gain, groundingVerifiability: core.grounding, multiEngineNash: core.nash, adversarialDefense: core.defense, counterfactualAttribution: attribution(core), baseEquilibriumScore: core.baseEquilibriumScore, gameEquilibriumScore: core.gameEquilibriumScore, goodhartStatus: core.defense.goodhartStatus, measurementState: sourceWordCount > 0 ? 'proxy_only' : 'not_measured' };
}
export function evaluateGeoGameCorpus(inputs: readonly (string | GeoGameDocumentInput)[]): GeoGameCorpusSummary {
  const cores = inputs.map(evaluateCore);
  const ranked = cores.map((core, index) => ({ core, index })).sort((a, b) => b.core.gameEquilibriumScore - a.core.gameEquilibriumScore || a.index - b.index);
  const attributed = new Set(ranked.slice(0, Math.min(24, ranked.length)).map((item) => item.index));
  const emptyAttribution = (): CounterfactualAttributionResult => ({ leaveOneOut: [], loadBearingPassages: [], upgradeTargets: [] });
  const reports = cores.map((core, index) => ({
    subject: core.document.subject,
    ...(core.document.slug ? { slug: core.document.slug } : {}),
    sourceWordCount: wordCount(stripHtml(core.document.source)),
    fanOut: core.fan,
    passages: core.passage,
    informationGain: core.gain,
    groundingVerifiability: core.grounding,
    multiEngineNash: core.nash,
    adversarialDefense: core.defense,
    counterfactualAttribution: attributed.has(index) ? attribution(core) : emptyAttribution(),
    baseEquilibriumScore: core.baseEquilibriumScore,
    gameEquilibriumScore: core.gameEquilibriumScore,
    goodhartStatus: core.defense.goodhartStatus,
    measurementState: (wordCount(stripHtml(core.document.source)) > 0 ? 'proxy_only' : 'not_measured') as GeoMeasurementState,
  }));
  const articleCount = reports.length;
  const measuredReports = reports.filter((report) => report.measurementState === 'proxy_only');
  const measuredIndexes = new Set(measuredReports.map((report) => reports.indexOf(report)));
  const average = (values: readonly number[]): number => values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : 0;
  const fanOutHeatmap = GEO_FACETS.map((facetId) => ({ facetId, averageCoverage: average(measuredReports.map((report) => report.fanOut.facets.find((facet) => facet.facetId === facetId)?.coverage ?? 0)), coveredCount: measuredReports.filter((report) => (report.fanOut.facets.find((facet) => facet.facetId === facetId)?.coverage ?? 0) >= 50).length }));
  const nashAverages = ENGINE_IDS.map((engine) => ({ engine, averageCitationWinProbability: average(measuredReports.map((report) => report.multiEngineNash.engines.find((item) => item.engine === engine)?.citationWinProbability ?? 0)) }));
  const topEquilibriumArticles = measuredReports.sort((a, b) => b.gameEquilibriumScore - a.gameEquilibriumScore || a.subject.localeCompare(b.subject)).slice(0, 10).map((report) => ({ slug: report.slug ?? report.subject, subject: report.subject, gameEquilibriumScore: report.gameEquilibriumScore, goodhartStatus: report.goodhartStatus }));
  const highestRoiUpgradeCandidates = measuredReports.flatMap((report) => report.counterfactualAttribution.upgradeTargets.map((target) => ({ slug: report.slug ?? report.subject, subject: report.subject, passageId: target.passageId, heading: target.heading, roi: target.roi, marginalImpact: target.marginalImpact, recommendation: target.recommendation }))).sort((a, b) => b.roi - a.roi || a.slug.localeCompare(b.slug)).slice(0, 10);
  return { articleCount, averageGameEquilibriumScore: average(measuredReports.map((report) => report.gameEquilibriumScore)), averageBaseEquilibriumScore: average(measuredReports.map((report) => report.baseEquilibriumScore)), fanOutHeatmap, nashAverages, averageNashBalanceScore: average(measuredReports.map((report) => report.multiEngineNash.nashBalanceScore)), averageMinMaxRegret: average(measuredReports.map((report) => report.multiEngineNash.minMaxRegret)), averageInformationGainScore: average(measuredReports.map((report) => report.informationGain.score)), goodhartCleanRate: measuredReports.length ? round(measuredReports.filter((report) => report.goodhartStatus === 'CLEAN').length / measuredReports.length) : 0, topEquilibriumArticles, highestRoiUpgradeCandidates, attributionCoverage: { evaluatedArticles: [...attributed].filter((index) => measuredIndexes.has(index)).length, totalArticles: articleCount, mode: 'top_ranked_leave_one_out' }, reports, measurementState: measuredReports.length ? 'proxy_only' : 'not_measured' };
}
function pairMargin(a: number, b: number): number { return (Math.round(a * 100) - Math.round(b * 100)) / 100; }
export function comparePairwiseDebiased(docA: string | GeoGameDocumentInput, docB: string | GeoGameDocumentInput): PairwiseComparison {
  const reportA = evaluateGeoGame(docA);
  const reportB = evaluateGeoGame(docB);
  const margin = pairMargin(reportA.gameEquilibriumScore, reportB.gameEquilibriumScore);
  const dimensions = [
    { dimension: 'fanOutCoverageScore', delta: pairMargin(reportA.fanOut.fanOutCoverageScore, reportB.fanOut.fanOutCoverageScore) },
    { dimension: 'passageRetrievalScore', delta: pairMargin(reportA.passages.passageRetrievalScore, reportB.passages.passageRetrievalScore) },
    { dimension: 'informationGain', delta: pairMargin(reportA.informationGain.score, reportB.informationGain.score) },
    { dimension: 'groundingScore', delta: pairMargin(reportA.groundingVerifiability.groundingScore, reportB.groundingVerifiability.groundingScore) },
    { dimension: 'nashBalanceScore', delta: pairMargin(reportA.multiEngineNash.nashBalanceScore, reportB.multiEngineNash.nashBalanceScore) },
    { dimension: 'gameEquilibriumScore', delta: margin },
  ];
  const engines: PairwiseEngineOutcome[] = ENGINE_IDS.map((engine) => {
    const scoreA = reportA.multiEngineNash.engines.find((item) => item.engine === engine)?.citationWinProbability ?? 0;
    const scoreB = reportB.multiEngineNash.engines.find((item) => item.engine === engine)?.citationWinProbability ?? 0;
    const delta = pairMargin(scoreA, scoreB);
    return { engine, winner: delta > 0 ? 'A' : delta < 0 ? 'B' : 'TIE', delta };
  });
  return { winner: margin > 0 ? 'A' : margin < 0 ? 'B' : 'TIE', margin, positionBias: 0, positionExperiment: 'not_run', dimensions, engines, reportA, reportB };
}
export const geoGameTheory = evaluateGeoGame;
