import { hubMatchRequest, type HubArticleSummary, type HubMatchEngineering, type HubMatchRequest, type HubMatchResponse, type HubRiskGate } from '@aihot/contracts/geo-hub';
import { CSM_LOCALES } from '@aihot/contracts/geo-hub-i18n';
import { listHubArticles } from '@aihot/backend/publication/hub';
import { renderHubElevationSvg, renderHubFigureSvg } from './svg-figure.ts';

export type CabinetGrid = { cabinetMm: [number, number]; cols: number; rows: number; actualWidthM: number; actualHeightM: number };

export function parseHubMatchInput(input: unknown) {
  const parsed = hubMatchRequest.safeParse(input);
  return parsed.success
    ? { ok: true as const, request: parsed.data }
    : { ok: false as const, error: 'invalid_request' as const, issues: parsed.error.issues };
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const round = (n: number, digits = 2) => Number(n.toFixed(digits));

const STANDARD_PITCHES_BY_CABINET: Record<string, readonly number[]> = {
  '600x337.5': [0.9375, 1.25, 1.5625, 1.875, 2.5],
  '640x480': [1.25, 1.53, 1.86, 2, 2.5, 3.07, 4],
  '500x500': [1.95, 2.6, 2.97, 3.91, 4.81, 5.95],
  '500x1000': [2.6, 2.97, 3.91, 4.81, 5.95, 7.81],
  '960x960': [4, 5, 6.67, 8, 10, 16],
};

function snapPitchToCabinet(rawPitch: number, cabinetMm: [number, number], outdoorScenario: boolean): number {
  if (outdoorScenario && cabinetMm[0] === 960 && cabinetMm[1] === 960) return rawPitch;
  const series = STANDARD_PITCHES_BY_CABINET[`${cabinetMm[0]}x${cabinetMm[1]}`];
  if (!series) return rawPitch;
  return series.reduce((best, candidate) => Math.abs(candidate - rawPitch) < Math.abs(best - rawPitch) ? candidate : best, series[0]!);
}

function pixelsAlongAxis(cabinetSideMm: number, pitchMm: number): number {
  const exact = cabinetSideMm / pitchMm;
  const nearest = Math.round(exact);
  return Math.max(1, Math.abs(exact - nearest) <= 0.15 ? nearest : Math.floor(exact));
}

/** Fits a display to integer cabinets. PM-F01 treats a 640 × 480 cabinet as 4:3. */
export function fitCabinetGrid(widthM: number, heightM: number, cabinetMm: [number, number] = [500, 500]): CabinetGrid {
  if (widthM <= 0 || heightM <= 0 || cabinetMm[0] <= 0 || cabinetMm[1] <= 0) throw new Error('Display and cabinet dimensions must be positive.');
  const targetRatio = widthM / heightM;
  let cols = Math.max(1, Math.round(widthM * 1000 / cabinetMm[0]));
  let rows = Math.max(1, Math.round(heightM * 1000 / cabinetMm[1]));
  if (cabinetMm[0] === 640 && cabinetMm[1] === 480 && targetRatio >= 1.7 && targetRatio <= 1.9) {
    let best = { cols, rows, error: Number.POSITIVE_INFINITY };
    for (let k = 1; k <= 100; k += 1) {
      const candidateCols = 4 * k, candidateRows = 3 * k;
      const error = Math.abs(candidateCols * cabinetMm[0] / (candidateRows * cabinetMm[1]) - targetRatio) + Math.abs(candidateCols * cabinetMm[0] / 1000 - widthM) / Math.max(widthM, 1) + Math.abs(candidateRows * cabinetMm[1] / 1000 - heightM) / Math.max(heightM, 1);
      if (error < best.error) best = { cols: candidateCols, rows: candidateRows, error };
    }
    cols = best.cols;
    rows = best.rows;
  }
  return { cabinetMm, cols, rows, actualWidthM: round(cols * cabinetMm[0] / 1000), actualHeightM: round(rows * cabinetMm[1] / 1000) };
}

function outdoorPitch(distanceM: number): number {
  if (distanceM <= 3) return 2.6;
  if (distanceM <= 5) return 3.9;
  if (distanceM <= 8) return 4;
  if (distanceM <= 10) return 5;
  if (distanceM <= 18) return 6.67;
  if (distanceM <= 30) return 8;
  if (distanceM <= 45) return 10;
  return 16;
}

function rawPitchFor(request: HubMatchRequest): number {
  const distancePitch = request.viewingDistanceM * 0.32;
  const scenarioBase: Record<HubMatchRequest['scenario'], number> = {
    outdoor_dooh: 10, virtual_production: 2.6, control_room: 1.9, meeting_room: 1.9, retail_flagship: 2.6, stadium_perimeter: 10, touring_rental: 3.9, transparent_facade: 6,
  };
  const priorityOffset: Record<HubMatchRequest['priority'], number> = { image_clarity: 0, low_tco: 0.6, camera_performance: -0.4, weather_reliability: 0.3, fast_service: 0 };
  const outdoorScenario = request.scenario === 'outdoor_dooh' || request.scenario === 'stadium_perimeter';
  const baseline = outdoorScenario ? outdoorPitch(request.viewingDistanceM) : Math.min(distancePitch, scenarioBase[request.scenario]);
  const minimum = outdoorScenario ? 1.2 : 0.9375;
  return clamp(Math.round(Math.max(minimum, Math.min(16, baseline + (outdoorScenario ? 0 : priorityOffset[request.priority]))) * 100) / 100, minimum, 16);
}

function brightness(request: HubMatchRequest): [number, number] {
  if (request.environment === 'outdoor') return [4500, 6500];
  if (request.environment === 'semi_outdoor') return [2500, 4000];
  if (request.priority === 'camera_performance' || request.scenario === 'virtual_production') return [800, 1200];
  return [600, 1000];
}

function compliance(region: HubMatchRequest['region'], environment: HubMatchRequest['environment']): string[] {
  const common = ['IEC 62368-1', 'EMC emissions and immunity test report', 'Installation load and structural sign-off'];
  const cabinetListing = 'UL 48 (outdoor signs) / UL 62368-1 (indoor AV) complete cabinet listing — verify full-cabinet certificate separately from UL-Recognized power supplies';
  const byRegion: Record<HubMatchRequest['region'], string[]> = {
    US: [cabinetListing, 'FCC Part 15 Class A', 'NEC 600 and local AHJ permit'],
    EU: ['CE marking', 'EN 55032 / EN 55035', '230/400 V 50 Hz and 30 mA RCD coordination'],
    GCC: ['G-Mark / SASO where applicable', 'IEC 62368-1', '230/400 V 50/60 Hz, SPD Type 2 and IP66 review'],
    JP: ['PSE and VCCI Class A/B where applicable', '100/200 V 50/60 Hz site review', 'Seismic and front-service review'],
    KR: ['KC Safety & EMC', 'KS C IEC 62368-1', '220/380 V 60 Hz site review'],
    BR: ['INMETRO / ANATEL where applicable', 'NBR 5410', '127/220 V or 220/380 V 60 Hz site review'],
    VN: ['QCVN / CR Mark where applicable', 'IEC 60529 IP65/IP66', 'Monsoon humidity and salt-fog review'],
    CN: ['CCC and GB 4943.1 where applicable', 'SJ/T 11141', '220/380 V 50 Hz site review'],
    TW: ['BSMI and CNS 15598-1 where applicable', '110/220 V 60 Hz site review', 'Typhoon wind-load and humidity review'],
    APAC: ['IEC 62368-1', 'Local EMC and electrical safety mark', 'Site voltage and seismic review'],
    GLOBAL: [cabinetListing, 'FCC / CE / local EMC requirements by installation market', 'Local electrical and structural authority review'],
  };
  const usOutdoorDooh = region === 'US' && environment === 'outdoor'
    ? ['OAAA 0.3 foot-candles (fc) above ambient light nighttime auto-dimming sensor compliance (OAAA 0.3 fc nighttime auto-dimming); verify the ambient light sensor and local AHJ limit.']
    : [];
  return [...byRegion[region], ...usOutdoorDooh, ...common, ...(environment === 'outdoor' ? ['Ingress protection target IP65 or higher', 'Wind load and drainage detail'] : [])];
}

function localeFor(request: HubMatchRequest) {
  if (request.locale) return CSM_LOCALES.find((item) => item.locale === request.locale) ?? CSM_LOCALES[0];
  const byRegion: Record<string, string> = { US: 'en', EU: 'de', GCC: 'ar', JP: 'ja', KR: 'ko', BR: 'pt-br', VN: 'vi', CN: 'zh-cn', TW: 'zh-tw' };
  return CSM_LOCALES.find((item) => item.locale === byRegion[request.region]) ?? CSM_LOCALES[0];
}

function riskGate(code: string, label: string, status: HubRiskGate['status'], rule: string, detail: string): HubRiskGate {
  return { code, label, status, rule, detail };
}

function riskGates(request: HubMatchRequest, cabinet: CabinetGrid, cabinetMm: [number, number], resolutionPx: [number, number], localeStandards: readonly string[]): HubRiskGate[] {
  const deltaWidth = Math.round((cabinet.actualWidthM - request.widthM) * 1000);
  const deltaHeight = Math.round((cabinet.actualHeightM - request.heightM) * 1000);
  const maxDelta = Math.max(Math.abs(deltaWidth), Math.abs(deltaHeight));
  const fitStatus: HubRiskGate['status'] = maxDelta <= 5 ? 'PASS' : maxDelta <= 25 ? 'REVIEW' : 'BLOCKED';
  const regionalStatus: HubRiskGate['status'] = request.region === 'GLOBAL' || request.region === 'APAC' ? 'REVIEW' : 'PASS';
  const thermal24h = request.scenario === 'control_room';
  const thermalStatus: HubRiskGate['status'] = thermal24h && request.environment === 'outdoor' ? 'BLOCKED' : thermal24h ? 'REVIEW' : 'PASS';
  const ports8 = Math.max(1, Math.ceil((resolutionPx[0] * resolutionPx[1]) / 655_360));
  const ports10 = Math.max(1, Math.ceil((resolutionPx[0] * resolutionPx[1]) / 327_680));
  const portNeed = Math.max(ports8, ports10);
  const ethernetStatus: HubRiskGate['status'] = portNeed <= 16 ? 'PASS' : portNeed <= 32 ? 'REVIEW' : 'BLOCKED';
  const pmf01Applicable = cabinetMm[0] === 640 && cabinetMm[1] === 480;
  const ratio = request.widthM / request.heightM;
  const pmf01Pass = !pmf01Applicable || (Math.abs(ratio - 16 / 9) < 0.08 && cabinet.cols % 4 === 0 && cabinet.rows % 3 === 0);
  return [
    riskGate('OPENING_FIT', 'Opening fit tolerance', fitStatus, 'PASS at ≤5 mm, REVIEW at ≤25 mm, BLOCKED above 25 mm on either axis.', `Fitted array delta is ${deltaWidth >= 0 ? '+' : ''}${deltaWidth} mm × ${deltaHeight >= 0 ? '+' : ''}${deltaHeight} mm.`),
    riskGate('REGIONAL_COMPLIANCE', 'Regional voltage and compliance lock', regionalStatus, 'The selected region and standards must be confirmed against the project electrical schedule.', `${request.region} uses ${localeStandards.join(', ')}. ${request.region === 'GLOBAL' ? 'A target-country lock is still required.' : 'Confirm the written certificate and site voltage before release.'}`),
    riskGate('THERMAL_24_7', '24/7 thermal derating', thermalStatus, '24-hour operation requires a thermal return-air and derating sign-off. Outdoor 24-hour operation is blocked until a suitable thermal design is selected.', thermal24h ? `Operating profile is ${request.scenario} at ${request.environment}. Thermal derating evidence is required.` : 'The selected operating profile is below 24 hours per day.'),
    riskGate('ETHERNET_HEADROOM', 'Ethernet port headroom', ethernetStatus, 'Allow at least one spare 1G port above the calculated 8-bit and 10-bit requirement.', `Calculated need is ${ports8} port(s) at 8-bit and ${ports10} at 10-bit. Add spare headroom in the processor schedule.`),
    riskGate('PM-F01', 'PM-F01 geometry check', pmf01Pass ? 'PASS' : 'BLOCKED', 'A 640 × 480 mm cabinet is 4:3. A 16:9 wall must be an explicit 4 × 3 cabinet array or another documented geometry.', pmf01Applicable ? (pmf01Pass ? 'The 640 × 480 mm cabinet geometry is documented as a compatible 4:3-to-16:9 array.' : 'The requested ratio does not have a documented 4:3 cabinet array fit.') : 'The selected cabinet is not the 640 × 480 mm PM-F01 case.'),
  ];
}

function pillarFor(request: HubMatchRequest): string {
  if (request.environment === 'outdoor' || request.scenario === 'stadium_perimeter' || request.scenario === 'outdoor_dooh') return 'P05';
  if (request.scenario === 'virtual_production' || request.scenario === 'touring_rental') return 'P06';
  if (request.scenario === 'control_room' || request.scenario === 'meeting_room') return 'P08';
  if (request.scenario === 'retail_flagship' || request.scenario === 'transparent_facade') return 'P07';
  return 'P04';
}

function cabinetFor(request: HubMatchRequest, pitch: number): [number, number] {
  if (request.scenario === 'meeting_room') return request.priority === 'image_clarity' || pitch <= 1.25 ? [600, 337.5] : [640, 480];
  if (request.scenario === 'control_room') return [600, 337.5];
  if (request.scenario === 'outdoor_dooh' || request.scenario === 'stadium_perimeter') return [960, 960];
  return [500, 500];
}

function pitchFor(request: HubMatchRequest): { recommended: number; range: [number, number]; cabinetMm: [number, number] } {
  const rawPitch = rawPitchFor(request);
  const cabinetMm = request.cabinetMm ? [...request.cabinetMm] as [number, number] : cabinetFor(request, rawPitch);
  const outdoorScenario = request.scenario === 'outdoor_dooh' || request.scenario === 'stadium_perimeter';
  const indoorFinePitchFloor = cabinetMm[0] === 600 && cabinetMm[1] === 337.5 && request.viewingDistanceM > 2.2 ? Math.max(1.2, rawPitch) : rawPitch;
  const recommended = snapPitchToCabinet(indoorFinePitchFloor, cabinetMm, outdoorScenario);
  return { recommended, range: [Math.max(0.9375, round(recommended - 0.4, 2)), round(recommended + 0.7, 2)], cabinetMm };
}

const TARIFF_DEFAULTS: Record<HubMatchRequest['region'], { rate: number; currency: 'USD' | 'EUR' }> = {
  US: { rate: 0.15, currency: 'USD' }, EU: { rate: 0.28, currency: 'EUR' }, JP: { rate: 0.21, currency: 'USD' },
  KR: { rate: 0.12, currency: 'USD' }, GCC: { rate: 0.08, currency: 'USD' }, BR: { rate: 0.16, currency: 'USD' },
  VN: { rate: 0.09, currency: 'USD' }, CN: { rate: 0.11, currency: 'USD' }, TW: { rate: 0.11, currency: 'USD' },
  GLOBAL: { rate: 0.15, currency: 'USD' }, APAC: { rate: 0.15, currency: 'USD' },
};

function resolveTariff(request: HubMatchRequest): { tariffPerKwh: number; tariffCurrency: 'USD' | 'EUR' } {
  const localeEu = request.locale === 'de' || request.locale === 'fr' || request.locale === 'es';
  const regional = TARIFF_DEFAULTS[request.region];
  const defaultConfig = localeEu ? { rate: 0.28, currency: 'EUR' as const } : regional;
  return { tariffPerKwh: round(request.tariffPerKwh ?? defaultConfig.rate, 3), tariffCurrency: defaultConfig.currency };
}

function operatingHours(request: HubMatchRequest): number {
  if (request.scenario === 'control_room') return 24;
  if (request.scenario === 'outdoor_dooh' || request.scenario === 'retail_flagship') return 18;
  if (request.scenario === 'meeting_room' || request.scenario === 'virtual_production' || request.scenario === 'touring_rental') return 10;
  if (request.scenario === 'stadium_perimeter') return 8;
  return 12;
}

function peakWattsPerM2(request: HubMatchRequest, pitch: number): number {
  if (request.environment === 'semi_outdoor') return 650;
  if (request.environment === 'outdoor') return pitch <= 4 ? 850 : 750;
  if (pitch <= 1.5 || request.scenario === 'virtual_production') return 550;
  if (pitch <= 2.6) return 500;
  return 420;
}

function weightKgPerM2(request: HubMatchRequest): number {
  if (request.scenario === 'touring_rental') return 30;
  if (request.environment === 'outdoor') return 35;
  return 26;
}

function circuitAmperage(request: HubMatchRequest, peakKw: number, averageKw: number): string {
  const usPeak = peakKw * 1000 / (Math.sqrt(3) * 208);
  const usAverage = averageKw * 1000 / (Math.sqrt(3) * 208);
  const euPeak = peakKw * 1000 / (Math.sqrt(3) * 400);
  if (request.region === 'US') return `208V 3-Phase (~${round(usPeak, 1)} A peak / ${round(usAverage, 1)} A @ 30% scenario)`;
  if (request.region === 'EU') return `400V 3-Phase / 230V L-N (~${round(euPeak, 1)} A peak)`;
  return `230V Single-Phase planning basis (~${round(peakKw * 1000 / 230, 1)} A peak / ${round(averageKw * 1000 / 230, 1)} A @ 30% scenario)`;
}

function engineering(request: HubMatchRequest): HubMatchEngineering {
  const pitch = pitchFor(request);
  const cabinetMm = pitch.cabinetMm;
  const cabinet = fitCabinetGrid(request.widthM, request.heightM, cabinetMm);
  const pixelsPerCabinet: [number, number] = [pixelsAlongAxis(cabinetMm[0], pitch.recommended), pixelsAlongAxis(cabinetMm[1], pitch.recommended)];
  const resolutionPx: [number, number] = [cabinet.cols * pixelsPerCabinet[0], cabinet.rows * pixelsPerCabinet[1]];
  const areaM2 = round(cabinet.actualWidthM * cabinet.actualHeightM, 3);
  const pixelDensityPerM2 = Math.round(1_000_000 / (pitch.recommended ** 2));
  const brightnessNits = brightness(request);
  const refreshHzMin = request.scenario === 'virtual_production' || request.scenario === 'stadium_perimeter' || request.priority === 'camera_performance' ? 7680 : 3840;
  const peakKw = round(areaM2 * peakWattsPerM2(request, pitch.recommended) / 1000, 2);
  const estimatedAvgKw30Pct = round(peakKw * 0.3, 2);
  const hours = operatingHours(request);
  const estimatedAnnualKwh = Math.round(estimatedAvgKw30Pct * hours * 365);
  const fiveYearEnergyKwh = estimatedAnnualKwh * 5;
  const { tariffPerKwh, tariffCurrency } = resolveTariff(request);
  const ledEnergyCost5Yr = Math.round(fiveYearEnergyKwh * tariffPerKwh);
  const hvacEnergyCost5Yr = request.environment === 'outdoor' ? 0 : Math.round((fiveYearEnergyKwh / 3.2) * tariffPerKwh);
  const totalEnergyCost5Yr = ledEnergyCost5Yr + hvacEnergyCost5Yr;
  const opexCaveat = 'Illustrative 5-year planning estimate based on 0.30 scenario factor and local tariff; verify actual utility rate and site duty cycle.';
  const fiveYearOpexEstimate = { currency: tariffCurrency, tariffPerKwh, ledEnergyCost5Yr, hvacEnergyCost5Yr, totalEnergyCost5Yr, hvacCop: 3.2 as const, caveat: opexCaveat };
  const weightDensityKgM2 = weightKgPerM2(request);
  const estimatedNetWeightKg = Math.round(weightDensityKgM2 * areaM2);
  const hvacBtuPerHr = request.environment === 'outdoor' ? null : Math.round(estimatedAvgKw30Pct * 3412);
  const ethernetPixels = resolutionPx[0] * resolutionPx[1];
  const cabinetCount = cabinet.cols * cabinet.rows;
  const ethernet1GPorts8Bit = Math.max(1, Math.ceil(ethernetPixels / 655_360));
  const ethernet1GPorts10Bit = Math.max(1, Math.ceil(ethernetPixels / 327_680));
  const cabinetAspectNote = cabinetMm[0] === 640 && cabinetMm[1] === 480
    ? '640 × 480 mm single cabinet is 4:3; a 4 × 3 wall (2560 × 1440 mm) achieves 16:9.'
    : cabinetMm[0] === 600 && cabinetMm[1] === 337.5
      ? '600 × 337.5 mm native cabinet is 16:9 for fine-pitch COB/MiP layouts.'
      : `${cabinetMm[0]} × ${cabinetMm[1]} mm cabinet aspect is ${round(cabinetMm[0] / cabinetMm[1], 3)}:1.`;
  const figureSvg = renderHubFigureSvg({ template: 'grid-sizer', title: 'Integer cabinet layout', caption: 'Exact cabinet grid for the requested display envelope', params: { targetWidthM: cabinet.actualWidthM, targetHeightM: cabinet.actualHeightM, option1: { cols: cabinet.cols, rows: cabinet.rows, resolutionPx }, option2: { cols: cabinet.cols, rows: cabinet.rows, resolutionPx } } });
  const locale = localeFor(request);
  const elevationSvg = renderHubElevationSvg({ targetWidthM: request.widthM, targetHeightM: request.heightM, actualWidthM: cabinet.actualWidthM, actualHeightM: cabinet.actualHeightM, cols: cabinet.cols, rows: cabinet.rows, cabinetMm, title: 'Target opening and fitted cabinet elevation' });
  const gates = riskGates(request, cabinet, cabinetMm, resolutionPx, locale.certStandards);
  const complianceChecklist = [...compliance(request.region, request.environment), 'Luminance basis: ' + brightnessNits[0].toLocaleString('en-US') + ' cd/m\u00b2 minimum; preserve calibrated SI units in the submittal.'];
  const cabinetOverrideNote = request.cabinetMm?.[0] === 600 && request.cabinetMm?.[1] === 337.5 && request.environment === 'outdoor'
    ? 'Cabinet override note: 600 × 337.5 mm fine-pitch cabinets are typically indoor COB/MiP; verify IP65+ outdoor enclosure availability with factory engineering.'
    : null;
  const commonNotes = [
    'Dimensions use exact integer cabinet counts.',
    cabinetAspectNote,
    `Luminance basis: ${brightnessNits[0].toLocaleString('en-US')}–${brightnessNits[1].toLocaleString('en-US')} cd/m² (${brightnessNits[0].toLocaleString('en-US')} cd/m² minimum; equivalent to the same numeric nit range).`,
    `Peak power uses ${peakWattsPerM2(request, pitch.recommended)} W/m² for ${request.environment}; average power is a planning scenario at 30% of peak (${estimatedAvgKw30Pct} kW), with no common-cathode discount stacked.`,
    `Annual energy uses ${hours} operating hours per day and 365 days per year.`,
    `5-year LED energy estimate is ${ledEnergyCost5Yr.toLocaleString('en-US')} ${tariffCurrency}; indoor HVAC electrical estimate is ${hvacEnergyCost5Yr.toLocaleString('en-US')} ${tariffCurrency} at COP 3.2. ${opexCaveat}`,
    `Estimated cabinet net weight is ~${estimatedNetWeightKg} kg total (${weightDensityKgM2} kg/m² × ${areaM2} m²), excluding primary steel structure and mounting frames.`,
    `1G port planning uses ${cabinetCount} whole cabinets and 655,360 px @ 8-bit / 327,680 px @ 10-bit at 60 Hz per port budget.`,
    ...(cabinetOverrideNote ? [cabinetOverrideNote] : []),
  ];
  return {
    recommendedPitchMm: pitch.recommended, pitchRangeMm: pitch.range, cabinetMm, cols: cabinet.cols, rows: cabinet.rows,
    actualWidthM: cabinet.actualWidthM, actualHeightM: cabinet.actualHeightM, areaM2, resolutionPx, pixelDensityPerM2,
    recommendedBrightnessNits: brightnessNits, recommendedLuminanceCdM2: brightnessNits,
    brightnessNitsMin: brightnessNits[0], brightnessCdM2Min: brightnessNits[0], luminanceUnit: 'cd/m²',
    refreshHzMin, estimatedPeakKw: peakKw, estimatedAvgKw30Pct, estimatedAnnualKwh, complianceChecklist,
    engineeringNotes: [...commonNotes, `Target-country basis: ${locale.voltageLabel}; luminance is reported in cd/m².`, ...gates.filter((gate) => gate.status !== 'PASS').map((gate) => `${gate.code}: ${gate.detail}`)], figureSvg, elevationSvg, riskGates: gates, cabinetAspectNote, operatingHoursPerDay: hours, estimatedNetWeightKg,
    hvacBtuPerHr, circuitAmperageLabel: circuitAmperage(request, peakKw, estimatedAvgKw30Pct), ethernet1GPorts8Bit, ethernet1GPorts10Bit,
    fiveYearEnergyKwh, recommendedSparesNote: 'Specify 3%–5% same-batch spare modules, power supplies, and receiving cards in the contract.',
    tariffPerKwh, tariffCurrency, estimatedFiveYearElectricityCost: ledEnergyCost5Yr,
    estimatedFiveYearHvacElectricityCost: request.environment === 'outdoor' ? null : hvacEnergyCost5Yr,
    opexCaveat, fiveYearOpexEstimate,
  };
}

export function markdownBrief(request: HubMatchRequest, result: HubMatchEngineering): string {
  const luminance = result.recommendedLuminanceCdM2;
  const opex = result.fiveYearOpexEstimate;
  if (!luminance || !opex) throw new Error('Matcher engineering output is missing required luminance or OPEX telemetry.');
  const currencySymbol = opex.currency === 'EUR' ? '?' : '$';
  return [
    '# Client LED Specification Brief',
    '',
    `- Scenario: ${request.scenario}`,
    `- Environment and region: ${request.environment} / ${request.region}`,
    `- Cabinet grid: ${result.cols} ? ${result.rows} (${result.actualWidthM} m ? ${result.actualHeightM} m)`,
    `- Cabinet: ${result.cabinetMm.join(' ? ')} mm`,
    `- Pixel pitch: ${result.recommendedPitchMm} mm (range ${result.pitchRangeMm.join('?')} mm)`,
    `- Resolution: ${result.resolutionPx.join(' ? ')} px`,
    `- Luminance (SI): ${luminance[0].toLocaleString('en-US')}?${luminance[1].toLocaleString('en-US')} cd/m? (${result.brightnessCdM2Min.toLocaleString('en-US')} cd/m? minimum; equivalent to ${result.recommendedBrightnessNits[0].toLocaleString('en-US')}?${result.recommendedBrightnessNits[1].toLocaleString('en-US')} nits)`,
    `- Minimum refresh: ${result.refreshHzMin} Hz`,
    `- Power planning: ${result.estimatedPeakKw} kW peak, ${result.estimatedAvgKw30Pct} kW at 30% average, ${result.estimatedAnnualKwh} kWh/year, ${result.fiveYearEnergyKwh} kWh over five years`,
    `- 5-year estimated electricity OPEX: ${currencySymbol}${opex.totalEnergyCost5Yr.toLocaleString('en-US')} ${opex.currency} (${opex.ledEnergyCost5Yr.toLocaleString('en-US')} LED + ${opex.hvacEnergyCost5Yr.toLocaleString('en-US')} HVAC at COP 3.2, ${opex.tariffPerKwh.toFixed(2)}/kWh; illustrative planning estimate)`,
    `- Operating hours: ${result.operatingHoursPerDay} h/day`,
    `- Net cabinet weight: ~${result.estimatedNetWeightKg} kg total excluding steel structure`,
    `- HVAC planning load: ${result.hvacBtuPerHr ?? 'outdoor / no HVAC value'} BTU/hr`,
    `- Circuit: ${result.circuitAmperageLabel}`,
    `- 1G ports: ${result.ethernet1GPorts8Bit} @ 8-bit or ${result.ethernet1GPorts10Bit} @ 10-bit`,
    '',
    '## Risk gates',
    ...result.riskGates.map((gate) => `- ${gate.status} ${gate.code}: ${gate.detail}`),
    '',
    '## Compliance checklist',
    ...result.complianceChecklist.map((item) => `- ${item}`),
    '',
    '## Engineering notes',
    ...result.engineeringNotes.map((item) => `- ${item}`),
  ].join('\n');
}

export async function matchHubSolution(input: unknown): Promise<HubMatchResponse> {
  const request = hubMatchRequest.parse(input);
  const result = engineering(request);
  const targetPillar = pillarFor(request);
  const freeQuery = request.query?.trim();
  const matched = freeQuery
    ? await listHubArticles({ q: freeQuery, pillar: targetPillar, sort: 'score', page: 1, pageSize: 6 })
    : await listHubArticles({ pillar: targetPillar, sort: 'score', page: 1, pageSize: 6 });
  let items = [...matched.items];
  if (items.length < 6) {
    const fallback = await listHubArticles({ pillar: targetPillar, sort: 'score', page: 1, pageSize: 6 });
    const seen = new Set(items.map((item) => item.slug));
    for (const item of fallback.items) {
      if (!seen.has(item.slug) && items.length < 6) {
        items.push(item);
        seen.add(item.slug);
      }
    }
  }
  return { engineering: result, recommendedArticles: items.slice(0, 6) as HubArticleSummary[], markdownBrief: markdownBrief(request, result) };
}

export const matchClientSpec = matchHubSolution;
export const matchClientLedEngineering = matchHubSolution;
export const calculateEngineering = (input: unknown) => engineering(hubMatchRequest.parse(input));
export const buildEngineeringSpec = calculateEngineering;
