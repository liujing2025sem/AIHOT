import assert from 'node:assert/strict';
import { test } from 'node:test';
import { querySchema } from '../../horizon/contract.ts';
import { fitCabinetGrid, calculateEngineering, markdownBrief, parseHubMatchInput } from '../backend/matcher.ts';
import { scoreHubArticle, scoreHorizonSignal } from '../backend/scoring.ts';
import { generateSvgFigure, renderHubFigureSvg } from '../backend/svg-figure.ts';
import { hubLocaleSitemapXml, renderHubBodyHtml } from '@aihot/backend/publication/hub';
import { CSM_LOCALES, csmLocalizationQaReport } from '@aihot/contracts/geo-hub-i18n';
import { csmLocalizationQaOverview } from '../backend/store.ts';
import type { Db } from '@aihot/backend/db';
import { renderBdiText, stripBdiTags } from '../web/bdi-text.ts';

test('GEO article scoring is deterministic and rewards quantitative evidence', () => {
  const article = { titleEn: 'Outdoor LED display specification and cost comparison', tldrEn: 'A buyer guide for brightness, refresh and power.', bodyEn: 'pixel pitch 2.6 mm brightness 4500 nits refresh 3840 Hz cabinet power 650 W/m2 certification '.repeat(40), buyerPersona: 'procurement director', geoIntent: 'comparison', keywordHypothesis: 'outdoor LED wall', questionsZh: ['Q'], evidence: [{ claim: 'Brightness target', quote: 'The standard target is 4500 nits for this outdoor installation.' }], mediaLinks: [{ url: 'https://ul.com', organization: 'UL' }], figures: [{}], faqs: [{ q: 'Q', a: 'A' }], tableCount: 2, publishedAt: '2026-12-25T00:00:00Z' };
  const a = scoreHubArticle(article, new Date('2026-12-26T00:00:00Z'));
  assert.deepEqual(a, scoreHubArticle(article, new Date('2026-12-26T00:00:00Z')));
  assert.ok(a.scoreBreakdown.technicalDepth >= 70);
  assert.ok(a.scoreBreakdown.geoCitation >= 50);
  assert.ok(a.geoScore >= 0 && a.geoScore <= 100);
  assert.ok(['A+', 'A', 'B', 'C'].includes(a.scoreTier));
});

test('keyword stuffing above 2.5% is penalized', () => {
  const body = `${'outdoor LED wall '.repeat(80)} pixel pitch 2.6 mm brightness 4500 nits refresh 3840 Hz`;
  const stuffed = scoreHubArticle({ titleEn: 'Outdoor LED wall', bodyEn: body, keywordHypothesis: 'outdoor LED wall', publishedAt: '2026-12-26T00:00:00Z' }, new Date('2026-12-26T00:00:00Z'));
  const clean = scoreHubArticle({ titleEn: 'Outdoor LED wall', bodyEn: 'pixel pitch 2.6 mm brightness 4500 nits refresh 3840 Hz', keywordHypothesis: 'outdoor LED wall', publishedAt: '2026-12-26T00:00:00Z' }, new Date('2026-12-26T00:00:00Z'));
  assert.ok(stuffed.geoScore < clean.geoScore + 20);
});

test('Horizon score stays independent from the upstream reading score', () => {
  const score = scoreHorizonSignal({ title: 'Outdoor LED refresh and power', excerpt: 'Buyer specification for a stadium', url: 'https://example.com/item', publishedAt: '2026-12-26T00:00:00Z', channels: ['rss'], readings: [{ score: 8.8, summary: 'Refresh and thermal details', tags: ['stadium', 'refresh'], blocks: [{}], references: [{}] }] }, new Date('2026-12-26T00:00:00Z'));
  assert.ok(score.label);
  assert.equal(score.pillarId, 'P05');
  assert.ok(score.total >= 0 && score.total <= 100);
});

test('future publication dates are not rewarded as fresh', () => {
  const score = scoreHubArticle({ titleEn: 'Future LED item', publishedAt: '2027-12-27T00:00:00Z' }, new Date('2026-12-27T00:00:00Z'));
  assert.equal(score.scoreBreakdown.freshness, 0);
});

test('640×480 cabinets retain PM-F01 4:3 geometry and 4×3 is 16:9', () => {
  const grid = fitCabinetGrid(2.56, 1.44, [640, 480]);
  assert.equal(grid.cols, 4);
  assert.equal(grid.rows, 3);
  assert.ok(Math.abs(grid.actualWidthM / grid.actualHeightM - 16 / 9) < 1e-12);
});

test('matcher scales outdoor cabinet geometry and pitch with distance', () => {
  const result = calculateEngineering({ scenario: 'outdoor_dooh', widthM: 9, heightM: 4.5, viewingDistanceM: 40, environment: 'outdoor', priority: 'weather_reliability', region: 'US' });
  assert.equal(result.recommendedPitchMm, 10);
  assert.deepEqual(result.cabinetMm, [960, 960]);
  assert.equal(result.cols, 9);
  assert.equal(result.rows, 5);
  assert.equal(result.hvacBtuPerHr, null);
  assert.match(result.circuitAmperageLabel ?? '', /^208V 3-Phase/);
  assert.ok((result.ethernet1GPorts8Bit ?? 0) > 0);
  assert.ok((result.fiveYearEnergyKwh ?? 0) > result.estimatedAnnualKwh);
  assert.ok(result.complianceChecklist.some((item) => item.includes('UL 48 (outdoor signs)')));
  assert.match(result.figureSvg, /^<svg /);
});

test('P2-01 snaps a 600 x 337.5 mm wall to exact 4K and validates cabinet overrides', () => {
  const result = calculateEngineering({ scenario: 'meeting_room', widthM: 4.8, heightM: 2.7, viewingDistanceM: 2.5, environment: 'indoor', priority: 'image_clarity', region: 'US' });
  assert.equal(result.recommendedPitchMm, 1.25);
  assert.deepEqual(result.cabinetMm, [600, 337.5]);
  assert.equal(result.cols, 8);
  assert.equal(result.rows, 8);
  assert.deepEqual(result.resolutionPx, [3840, 2160]);
  const override = calculateEngineering({ scenario: 'control_room', widthM: 5.12, heightM: 2.88, viewingDistanceM: 5, environment: 'indoor', priority: 'image_clarity', region: 'US', cabinetMm: [640, 480] });
  assert.deepEqual(override.cabinetMm, [640, 480]);
  assert.deepEqual([override.cols, override.rows], [8, 6]);
  assert.equal(override.riskGates.find((gate) => gate.code === 'PM-F01')?.status, 'PASS');
  assert.equal(parseHubMatchInput({ scenario: 'control_room', widthM: 5, heightM: 3, viewingDistanceM: 5, environment: 'indoor', priority: 'image_clarity', region: 'US', cabinetMm: [700, 700] }).ok, false);
});

test('P2-02 and P2-06 expose SI luminance, tariff OPEX, and US OAAA dimming', () => {
  const base = { scenario: 'meeting_room' as const, widthM: 4.8, heightM: 2.7, viewingDistanceM: 2.5, environment: 'indoor' as const, priority: 'image_clarity' as const, region: 'US' as const };
  const us = calculateEngineering(base);
  assert.equal(us.tariffPerKwh, 0.15);
  assert.equal(us.tariffCurrency, 'USD');
  assert.equal(us.fiveYearOpexEstimate?.hvacCop, 3.2);
  assert.equal(us.fiveYearOpexEstimate?.totalEnergyCost5Yr, (us.fiveYearOpexEstimate?.ledEnergyCost5Yr ?? 0) + (us.fiveYearOpexEstimate?.hvacEnergyCost5Yr ?? 0));
  assert.match(us.opexCaveat ?? '', /illustrative 5-year planning estimate/i);
  const eu = calculateEngineering({ ...base, region: 'EU' });
  assert.equal(eu.tariffPerKwh, 0.28);
  assert.equal(eu.tariffCurrency, 'EUR');
  const custom = calculateEngineering({ ...base, tariffPerKwh: 0.22 });
  assert.equal(custom.tariffPerKwh, 0.22);
  assert.equal(custom.estimatedFiveYearElectricityCost, Math.round((custom.fiveYearEnergyKwh ?? 0) * 0.22));
  const outdoor = calculateEngineering({ scenario: 'outdoor_dooh', widthM: 9, heightM: 4.5, viewingDistanceM: 40, environment: 'outdoor', priority: 'weather_reliability', region: 'US' });
  assert.ok(outdoor.complianceChecklist.some((item) => /OAAA 0\.3 fc nighttime auto-dimming/i.test(item)));
  const brief = markdownBrief(base, us);
  assert.ok(brief.indexOf('cd/m') < brief.indexOf('nits'));
});

test('control room and meeting room expose scenario telemetry and PM-F01 note', () => {
  const control = calculateEngineering({ scenario: 'control_room', widthM: 6, heightM: 3, viewingDistanceM: 5, environment: 'indoor', priority: 'camera_performance', region: 'EU' });
  assert.equal(control.operatingHoursPerDay, 24);
  assert.equal(control.refreshHzMin, 7680);
  assert.equal(control.hvacBtuPerHr, Math.round(control.estimatedAvgKw30Pct * 3412));
  assert.match(control.circuitAmperageLabel ?? '', /^400V 3-Phase/);
  const meeting = calculateEngineering({ scenario: 'meeting_room', widthM: 2.56, heightM: 1.44, viewingDistanceM: 6, environment: 'indoor', priority: 'low_tco', region: 'GLOBAL' });
  assert.deepEqual(meeting.cabinetMm, [640, 480]);
  assert.match(meeting.cabinetAspectNote ?? '', /4:3/);
  assert.match(meeting.cabinetAspectNote ?? '', /16:9/);
  assert.equal(meeting.operatingHoursPerDay, 10);
});

test('Horizon accepts the aihot order alias', () => {
  assert.equal(querySchema.parse({ order: 'aihot' }).order, 'aihot');
  assert.equal(querySchema.parse({ sort: 'score' }).sort, 'score');
});

test('SVG generator unwraps params, scales six bars, and uses unique IDs', () => {
  const bars = generateSvgFigure({ template: 'bar-compare', params: { items: [1, 2, 3, 4, 5, 1234567] } });
  assert.match(bars, /viewBox="0 0 800 386"/);
  assert.match(bars, /1,234,567/);
  assert.ok([...bars.matchAll(/<rect x="190" y="(\d+)"/gu)].every((match) => Number(match[1]) + 28 < 386));
  const first = renderHubFigureSvg({ template: 'signal-flow', alt_en: 'First', caption_en: 'Signal', params: { ports: 16, grid: [3, 2], backup: true } });
  const second = renderHubFigureSvg({ template: 'signal-flow', alt_en: 'Second', caption_en: 'Signal', params: { ports: 16, grid: [3, 2], backup: true } });
  const firstId = first.match(/id="fig-title-([^"]+)"/u)?.[1];
  const secondId = second.match(/id="fig-title-([^"]+)"/u)?.[1];
  assert.ok(firstId && secondId && firstId !== secondId);
  assert.match(first, /text-anchor="middle"/);
  assert.match(first, /backup return path/);
  assert.match(first, /16 × 1G ports/);
});

test('SVG layer stack and grid sizer expose exact options and pixel counts', () => {
  const stack = generateSvgFigure({ template: 'layer-stack', params: { layers: ['SMD', 'COB', 'MiP', 'GOB'] } });
  for (const layer of ['SMD', 'COB', 'MiP', 'GOB']) assert.match(stack, new RegExp(layer));
  const grid = generateSvgFigure({ template: 'grid-sizer', params: { targetWidthM: 3, targetHeightM: 1.5, option1: { cols: 6, rows: 3, resolutionPx: [1920, 960] }, option2: { cols: 4, rows: 2, resolutionPx: [1600, 800] } } });
  assert.match(grid, /6 × 3 cabinets/);
  assert.match(grid, /1,920 × 960 px/);
  assert.match(grid, /4 × 2 cabinets/);
  assert.match(grid, /1,600 × 800 px/);
});

test('publication wraps tables server-side and removes a leading duplicate H1', () => {
  const html = renderHubBodyHtml('<h1>Duplicate title</h1><p>Intro</p><table><tr><th>Pitch</th><th>Power</th></tr><tr><td>2.6 mm</td><td>650 W/m²</td></tr></table>');
  assert.doesNotMatch(html, /^\s*<h1/iu);
  assert.match(html, /<div class="gh-table-scroll"><table>/u);
});

test('CSM registry contains the 11 required locales and SI luminance metadata', () => {
  assert.equal(CSM_LOCALES.length, 11);
  assert.deepEqual(CSM_LOCALES.map((locale) => locale.locale), ['en', 'ar', 'de', 'es', 'fr', 'ja', 'ko', 'pt-br', 'vi', 'zh-cn', 'zh-tw']);
  assert.equal(CSM_LOCALES.find((locale) => locale.locale === 'ar')?.dir, 'rtl');
  assert.equal(CSM_LOCALES.every((locale) => locale.luminanceUnit === 'cd/m²'), true);
  assert.doesNotMatch(CSM_LOCALES.find((locale) => locale.locale === 'de')?.certStandards.join(', ') ?? '', /EN 12966/u);
});

test('matcher returns Protolabs risk gates and a scale-calibrated elevation', () => {
  const result = calculateEngineering({ scenario: 'meeting_room', widthM: 2.56, heightM: 1.44, viewingDistanceM: 6, environment: 'indoor', priority: 'image_clarity', region: 'EU', locale: 'de' });
  assert.equal(result.riskGates.length, 5);
  assert.deepEqual(result.riskGates.map((gate) => gate.code), ['OPENING_FIT', 'REGIONAL_COMPLIANCE', 'THERMAL_24_7', 'ETHERNET_HEADROOM', 'PM-F01']);
  assert.match(result.elevationSvg, /1\.80 m/u);
  assert.match(result.elevationSvg, /stroke-dasharray/iu);
  assert.match(result.elevationSvg, /FITTED ARRAY/iu);
  assert.equal(result.luminanceUnit, 'cd/m²');
  assert.equal(result.brightnessNitsMin, result.recommendedBrightnessNits[0]);
  assert.equal(result.brightnessCdM2Min, result.recommendedBrightnessNits[0]);
});

test('matcher validation returns a clean 400-shaped invalid_request payload', () => {
  const parsed = parseHubMatchInput({ widthM: 4.8 });
  assert.equal(parsed.ok, false);
  if (parsed.ok) return;
  assert.equal(parsed.error, 'invalid_request');
  assert.ok(parsed.issues.some((issue) => issue.path.includes('scenario')));
});

test('CSM QA report exposes R01–R08 and C01–C10 checks with a safe empty audit', async () => {
  const fakeDb = ((..._args: unknown[]) => Promise.resolve([])) as unknown as Db;
  const report = await csmLocalizationQaOverview(fakeDb);
  assert.equal(csmLocalizationQaReport.parse(report).checks.length, 18);
  assert.deepEqual(report.checks.slice(0, 8).map((check) => check.code), ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08']);
  assert.deepEqual(report.checks.slice(8).map((check) => check.code), ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10']);
});

test('bidi text is rendered as elements and metadata strips markup', () => {
  const rendered = renderBdiText('Arabic <bdi dir="ltr">640 × 480 mm</bdi> cabinet');
  assert.ok(Array.isArray(rendered));
  assert.equal(stripBdiTags('Arabic <bdi dir="ltr">640 × 480 mm</bdi> cabinet'), 'Arabic 640 × 480 mm cabinet');
  assert.doesNotMatch(stripBdiTags('Arabic <bdi dir="ltr">640 × 480 mm</bdi> cabinet'), /<\/?bdi\b/iu);
});

test('hub sitemap emits all hubs, published articles and localized translations', async () => {
  const fakeDb = ((strings: TemplateStringsArray) => {
    const query = strings.join('');
    if (query.includes('geo_hub_articles')) return Promise.resolve(Array.from({ length: 200 }, (_, index) => ({ slug: `article-${index + 1}` })));
    return Promise.resolve(Array.from({ length: 100 }, (_, index) => ({ locale: CSM_LOCALES[(index % 10) + 1]!.locale, slug: `article-${index + 1}` })));
  }) as unknown as Db;
  const xml = await hubLocaleSitemapXml(fakeDb);
  assert.equal([...xml.matchAll(/<url>/gu)].length, 311);
  assert.equal([...xml.matchAll(/<loc>/gu)].length, 311);
  assert.equal([...xml.matchAll(/hreflang=/gu)].length, 311 * 12);
  assert.match(xml, /<loc>[^<]*\/hub\/ar<\/loc>/u);
  assert.match(xml, /<loc>[^<]*\/hub\/de\/article-2<\/loc>/u);
});
