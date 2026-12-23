import { ACTIVE_PACK } from '@aihot/site/pack';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { marketSupply, resolveCabinetPixelMatrix } from './studio-4k-configurator.ts';

const outdoorCampaign = (ACTIVE_PACK.slot5Delivery.campaigns as Record<string, { publicModelName?: string }> | undefined)?.outdoorCslim;
const unknownMeasurement = {known:false} as const;
const cabinet = {
  publicModelName: outdoorCampaign?.publicModelName ?? 'Outdoor P6.67', kitId:'cabinet_960x960', wMm:960, hMm:960, dMm:90,
  pitchUm:[6670], psuInput:['100-240'], en12966Eligible:false, avgPowerW:unknownMeasurement,
  maxPowerW:unknownMeasurement, weightKg:unknownMeasurement, cabinetsPerCase:unknownMeasurement,
} as const;
const commercial = {...cabinet, approvalStatus:'approved_for_studio', envDomain:'outdoor_dooh'} as const;
const standard = {lamp:'std', nitsRange:[6000,7000], approvedForWholeScreen:true, psuReview:false, evidenceIdentity:'SPEC_CATALOG_BOUND'} as const;
const bright = {lamp:'high-bright', nitsRange:[10000,11000], approvedForWholeScreen:true, psuReview:true, evidenceIdentity:'SPEC_CATALOG_BOUND'} as const;
const supplier = {lamp:'high-bright', nitsRange:[12500,13500], approvedForWholeScreen:false, psuReview:true, evidenceIdentity:'UPSTREAM_SUPPLIER_REF'} as const;
export const outdoorCatalog = {catalogVersion:'2026q2-f85bf032dee4', cabinets:[
  {...commercial, id:'d1-fixed-00c37a74cbda192db27e', lamps:[bright]},
  {...commercial, id:'d1-fixed-9fdc632db85782bbc752', lamps:[standard,supplier]},
  {...commercial, id:'d1-fixed-88e7592d0843ca7dc45a', lamps:[standard,supplier]},
  {...cabinet, id:'d1-traffic-5234a4ee9f5307db3cab', approvalStatus:'catalog_only', envDomain:'traffic_vms', lamps:[supplier]},
]} as const;

export const outdoorMarkets = z.enum(['US','EU']);
export type OutdoorMarket = z.infer<typeof outdoorMarkets>;
export const electricalBasis = {
  US:{currency:'USD', standards:['NFPA 70','UL 48']},
  EU:{currency:'EUR', standards:['CE','IEC 60364','EN 55032']},
} as const;
const source = z.string().trim().min(1).max(500);
const power = z.discriminatedUnion('known',[z.strictObject({known:z.literal(false)}),
  z.strictObject({known:z.literal(true), value:z.number().positive(), sourceRef:source})]);
export const regionalTariff = z.strictObject({
  market:outdoorMarkets, currency:z.enum(['USD','EUR']), ratePerKwh:z.number().nonnegative(),
  billingBasis:source, operatingHoursPerDay:z.number().positive().max(24), daysPerYear:z.int().positive().max(366),
  sourceRef:source, verifiedDate:z.iso.date(), ttlDays:z.int().nonnegative(),
}).refine(t => t.currency === electricalBasis[t.market].currency, 'Tariff currency must match its market');
export const outdoorDependencies = z.strictObject({
  market:outdoorMarkets, variantId:z.string(), tariffSample:regionalTariff.nullable(), avgPowerW:power, asOf:z.iso.date(),
}).refine(i => !i.tariffSample || i.tariffSample.market === i.market, 'Tariff must belong to the project market');
type Dependencies = z.infer<typeof outdoorDependencies>;
export const outdoorArtifacts = {
  geometry_r5:'geometry', rear_sealing_r4:'geometry', tco_chart_r2:'tco_tariff',
  sales_card_pdf:'tco_tariff', video_tco_captions:'tco_tariff', body_tco_numbers:'tco_tariff',
} as const;

const digest = (parts:readonly unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export function evaluateTcoDependencyGraph({market, variantId, tariffSample:t, avgPowerW:p, asOf}:Dependencies) {
  const variant = outdoorCatalog.cabinets.find(c => c.id === variantId);
  if (variant?.envDomain !== 'outdoor_dooh') throw RangeError('INVALID_OPTION_FOR_DOMAIN');
  if (t && (t.market !== market || t.currency !== electricalBasis[market].currency)) throw RangeError('TARIFF_MARKET_MISMATCH');
  const ageDays = t && (Date.parse(asOf) - Date.parse(t.verifiedDate)) / 86400000;
  const tariffStatus = !t ? 'MISSING_DATA' : ageDays! < 0 ? 'NOT_YET_VERIFIED' : ageDays! > t.ttlDays ? 'EXPIRED' : 'CURRENT';
  const tcoAmount = t && p.known && tariffStatus === 'CURRENT'
    ? Math.round(p.value / 1000 * t.operatingHoursPerDay * t.daysPerYear * t.ratePerKwh * 100) / 100 : null;
  return {tcoAmount, currencyAmountHidden:tcoAmount === null, tariffStatus, currency:electricalBasis[market].currency,
    geometryHash:digest([variant.id,variant.wMm,variant.hMm,variant.dMm,'R4_SCHEMATIC']),
    tcoTariffHash:digest([market,variantId,p.known && [p.value,p.sourceRef],tariffStatus,
      t && [t.market,t.currency,t.ratePerKwh,t.billingBasis,t.operatingHoursPerDay,t.daysPerYear,t.sourceRef,t.verifiedDate,t.ttlDays]])};
}

export function diffOutdoorDependencies(prev:Dependencies, next:Dependencies) {
  if (prev.market !== next.market) throw RangeError('Compare revisions of the same project market');
  const before = evaluateTcoDependencyGraph(prev), after = evaluateTcoDependencyGraph(next);
  const artifacts = Object.entries(outdoorArtifacts).map(([artifactId,dependency]) => {
    const key = dependency === 'geometry' ? 'geometryHash' : 'tcoTariffHash';
    return {artifactId, dependsOn:[dependency], previousVersion:before[key], version:after[key],
      status:before[key] === after[key] ? 'UNCHANGED_VALID' : 'INVALIDATED'};
  });
  return {market:next.market,before,after,artifacts};
}

type Selection = {variantId:string; lamp:'std'|'high-bright'; market:OutdoorMarket; siteV:number; phases:1|3};
// Engineering supplies this verified record after review. Unresolved IDs cannot unlock formal quotes.
export const verifiedPsuSignOffSchema = z.strictObject({
  catalogVersion:z.literal(outdoorCatalog.catalogVersion),
  variantId:z.string().trim().min(1),
  lamp:z.enum(['std','high-bright']),
  market:outdoorMarkets,
  siteV:z.number().int().positive(),
  phases:z.union([z.literal(1),z.literal(3)]),
  signedRecordId:z.string().trim().min(1).max(120),
  recordStatus:z.literal('VERIFIED'),
  evidenceIdentity:z.enum(['FIRST_PARTY_MEASURED','SPEC_CATALOG_BOUND']),
  signedBy:z.string().trim().min(1).max(120),
  verifiedDate:z.iso.date(),
  signedSpecHash:z.string().regex(/^[a-f0-9]{64}$/),
});
export type PsuSignOff = z.infer<typeof verifiedPsuSignOffSchema>;
export function evaluateOutdoorBrightnessOption(input:Selection & Partial<Pick<Dependencies,'avgPowerW'|'tariffSample'|'asOf'>>,
  signOff?:PsuSignOff) {
  const {market, variantId, lamp, siteV, phases} = input;
  const variant = outdoorCatalog.cabinets.find(c => c.id === variantId);
  const option = variant?.lamps.find(l => l.lamp === lamp);
  const blocked = (gate:string) => ({ok:false, gates:[gate], formalPowerOrQuoteAllowed:false, inquiryCaptureAllowed:false} as const);
  if (!option || variant?.approvalStatus !== 'approved_for_studio' || variant.envDomain !== 'outdoor_dooh')
    return blocked('INVALID_OPTION_FOR_DOMAIN');
  const supply = marketSupply[market];
  if (!supply.volts.some(v => v === siteV)) return blocked('MARKET_VOLTAGE_MISMATCH');
  if (!(market === 'EU' ? phases === (siteV === 400 ? 3 : 1) : phases === 1 || (siteV === 208 && phases === 3)))
    return blocked('INVALID_OPTION_FOR_DOMAIN');
  const avgPowerW = input.avgPowerW ?? variant.avgPowerW;
  const tariffSample = input.tariffSample ?? null;
  if (tariffSample && !input.asOf) throw RangeError('A dated tariff evaluation requires asOf');
  const tco = evaluateTcoDependencyGraph({market,variantId,avgPowerW,tariffSample,asOf:input.asOf ?? ''});
  const pixelMatrix = resolveCabinetPixelMatrix(variant, variant.pitchUm[0]);
  const psuReviewRequired = option.psuReview || option.nitsRange[0] >= 10000;
  const verifiedSignOff = signOff ? verifiedPsuSignOffSchema.safeParse(signOff) : null;
  const signed = Boolean(verifiedSignOff?.success
    && verifiedSignOff.data.variantId === variantId && verifiedSignOff.data.lamp === lamp
    && verifiedSignOff.data.siteV === siteV && verifiedSignOff.data.phases === phases
    && verifiedSignOff.data.market === market);
  const psuReviewReason = psuReviewRequired ? 'Engineering must check the high-bright lamp load and cabinet power supply against the project feed.' : null;
  const formalPowerOrQuoteAllowed = avgPowerW.known && option.approvedForWholeScreen && (!psuReviewRequired || Boolean(signed));
  const gaps = {...(!pixelMatrix.ok && {pixelMatrix:pixelMatrix.gate}), ...(!avgPowerW.known && {avgPowerW:'MISSING_DATA'}),
    ...(tco.tariffStatus !== 'CURRENT' && {tariffSample:tco.tariffStatus})};
  return {ok:true, market, variantId, lamp, option, frequencyHz:supply.hz, standards:electricalBasis[market].standards,
    psuReviewRequired, psuReviewReason, powerQuoteAllowed:formalPowerOrQuoteAllowed, formalPowerOrQuoteAllowed, inquiryCaptureAllowed:true,
    gates:[...(psuReviewRequired && !signed ? ['PSU_ENGINEERING_REVIEW'] : []), ...(!option.approvedForWholeScreen ? ['SUPPLIER_REFERENCE_ONLY'] : []),
      ...(Object.keys(gaps).length ? ['MISSING_DATA'] : [])], gaps, pixelMatrix, tco} as const;
}
