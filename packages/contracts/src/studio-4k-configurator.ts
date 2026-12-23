import { ACTIVE_PACK } from '@aihot/site/pack';
import * as z from 'zod/mini';

const cmaxCampaign = (ACTIVE_PACK.slot5Delivery.campaigns as Record<string, {
  publicModelName?: string;
  controller?: string;
  catalog?: {
    catalogVersion: string;
    productId: string;
    approvalStatus: string;
    envDomain: string;
    kitId: string;
    wMm: number;
    hMm: number;
    dMm: number;
    pitchUm: readonly number[];
    markets: readonly string[];
    nitsRange: readonly [number, number];
  };
}> | undefined)?.cmax4k;
const cat = cmaxCampaign?.catalog;
const defaultController = (cmaxCampaign?.controller ?? 'primary-controller') as string;
export const UHD_4K_TARGET = { widthPx: 3840, heightPx: 2160 } as const;
export const mappingModes = ['one_to_one_center_crop', 'processor_scale_to_fill'] as const;
export const marketSupply = { US: { volts: [120, 208, 240, 277], hz: 60 }, EU: { volts: [230, 400], hz: 50 } } as const;
export const cmaxProductId: string = cat?.productId ?? 'pack-modular-panel-default';

// Public projection of the approved panel/cabinet from the active IndustryPack catalog (zero kernel hardcoding).
const cabinet = {
  id: cmaxProductId,
  productId: cmaxProductId,
  publicModelName: cmaxCampaign?.publicModelName ?? 'Modular 4K Unit',
  approvalStatus: cat?.approvalStatus ?? 'unconfigured',
  envDomain: cat?.envDomain ?? 'indoor',
  kitId: cat?.kitId ?? 'modular_unit',
  wMm: cat?.wMm ?? 0,
  hMm: cat?.hMm ?? 0,
  dMm: cat?.dMm ?? 0,
  pitchUm: cat?.pitchUm ?? [],
  markets: cat?.markets ?? ['US', 'EU'],
  controllers: [defaultController],
  lamps: [{ lamp: 'std', nitsRange: cat?.nitsRange ?? [0, 0] }],
  avgPowerW: { known: false as const },
  maxPowerW: { known: false as const },
  weightKg: { known: false as const },
  cabinetsPerCase: { known: false as const },
};
export const cmaxCatalog = { catalogVersion: cat?.catalogVersion ?? '2026q1-000000000000', cabinets: [cabinet] } as const;

interface CabinetGeometry {
  wMm: number; hMm: number; pitchUm: readonly number[];
  pixelMatrices?: readonly {pitchUm:number; wPx:number; hPx:number}[];
}
type Measurement = {known:false} | {known:true; value:number};
interface CatalogCabinet extends CabinetGeometry {
  productId:string; kitId:string; approvalStatus:string; envDomain:string;
  markets:readonly string[]; controllers:readonly string[];
  avgPowerW:Measurement; maxPowerW:Measurement; weightKg:Measurement; cabinetsPerCase:Measurement;
}
interface Catalog {catalogVersion:string; cabinets:readonly CatalogCabinet[]}

export function resolveCabinetPixelMatrix(cabinet:CabinetGeometry, pitchUm:number) {
  const signed = cabinet.pixelMatrices?.find(matrix => matrix.pitchUm === pitchUm);
  const widthPx = signed ? signed.wPx : cabinet.wMm * 1000 / pitchUm;
  const heightPx = signed ? signed.hPx : cabinet.hMm * 1000 / pitchUm;
  if (!cabinet.pitchUm.includes(pitchUm) || ![widthPx,heightPx].every(n => Number.isSafeInteger(n) && n > 0))
    return {ok:false, gate:'MISSING_DATA'} as const;
  return {ok:true, widthPx, heightPx} as const;
}

export function planUhd4kWall(cabinet:CabinetGeometry, pitchUm:number, target:{widthPx:number; heightPx:number} = UHD_4K_TARGET) {
  if (![target.widthPx,target.heightPx].every(n => Number.isSafeInteger(n) && n > 0))
    throw RangeError('Target dimensions must be positive whole pixels');
  const matrix = resolveCabinetPixelMatrix(cabinet,pitchUm);
  if (!matrix.ok) return matrix;
  const exactColumns = target.widthPx / matrix.widthPx, exactRows = target.heightPx / matrix.heightPx;
  const columns = Math.ceil(exactColumns), rows = Math.ceil(exactRows);
  const nativeWidthPx = columns * matrix.widthPx, nativeHeightPx = rows * matrix.heightPx;
  const excessWidthPx = nativeWidthPx - target.widthPx, excessHeightPx = nativeHeightPx - target.heightPx;
  const cropLeftPx = Math.floor(excessWidthPx / 2), cropTopPx = Math.floor(excessHeightPx / 2);
  return {ok:true, cabinetWidthPx:matrix.widthPx, cabinetHeightPx:matrix.heightPx, exactColumns, exactRows,
    columns, rows, totalCabinets:columns * rows, wallWMm:columns * cabinet.wMm, wallHMm:rows * cabinet.hMm,
    targetWidthPx:target.widthPx, targetHeightPx:target.heightPx, nativeWidthPx, nativeHeightPx,
    exactIntegerFit:excessWidthPx === 0 && excessHeightPx === 0, excessWidthPx, excessHeightPx,
    cropLeftPx, cropRightPx:excessWidthPx-cropLeftPx, cropTopPx, cropBottomPx:excessHeightPx-cropTopPx,
    mappingChoices:mappingModes} as const;
}

const positiveInt = z.int().check(z.positive());
const intentSchema = z.strictObject({
  v:z.literal(1), catalogVersion:z.string().check(z.regex(/^\d{4}q[1-4]-[a-f0-9]{12}$/)),
  draftVersion:positiveInt, productId:z.literal(cmaxProductId), pitchUm:positiveInt,
  wMm:positiveInt, hMm:positiveInt, market:z.enum(['US','EU']), siteV:z.literal([120,208,240,277,230,400]),
  phases:z.literal([1,3]), controller:z.string().check(z.refine(v => v === defaultController)), fps:z.literal([50,60,120]),
  bitDepth:z.literal([8,10,12]), mappingMode:z.enum(mappingModes),
});
export type StudioIntentV1 = z.infer<typeof intentSchema>;

export function encodeStudioIntentV1(input:StudioIntentV1) {
  return btoa(JSON.stringify(intentSchema.parse(input))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

export function decodeStudioIntentV1(encoded:unknown) {
  const invalid = {ok:false, reason:'invalid'} as const;
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{1,1800}$/.test(encoded)) return invalid;
  let payload:unknown;
  try {
    const json = atob(encoded.replaceAll('-','+').replaceAll('_','/'));
    if (btoa(json).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'') !== encoded) return invalid;
    payload = JSON.parse(json);
  } catch (error) {
    if (error instanceof SyntaxError || (error instanceof Error && error.name === 'InvalidCharacterError')) return invalid;
    throw error;
  }
  const version = z.object({v:z.int()}).safeParse(payload);
  if (version.success && version.data.v !== 1) return {ok:false, reason:'unsupported_v'} as const;
  const result = intentSchema.safeParse(payload);
  return result.success ? {ok:true, intent:result.data} as const : invalid;
}

export function evaluateCmaxWall(intent:Omit<StudioIntentV1,'market'> & {market:'US'|'EU'|'GLOBAL'}, catalog:Catalog) {
  const blocked = (gate:string) => ({ok:false, intent, gates:[gate], submittalAllowed:false, layout:null, frequencyHz:null} as const);
  if (intent.catalogVersion !== catalog.catalogVersion) return blocked('CATALOG_MISMATCH');
  if (intent.market === 'GLOBAL') return blocked('PROJECT_MARKET_REQUIRED');
  const supply = marketSupply[intent.market];
  if (!supply.volts.some(v => v === intent.siteV)) return blocked('MARKET_VOLTAGE_MISMATCH');
  const validPhases = intent.market === 'EU' ? intent.phases === (intent.siteV === 400 ? 3 : 1)
    : intent.phases === 1 || intent.siteV === 208;
  const row = catalog.cabinets.find(c => c.productId === intent.productId && c.approvalStatus === 'approved_for_studio'
    && c.kitId === cabinet.kitId && c.envDomain === 'indoor' && c.markets.includes(intent.market)
    && c.pitchUm.includes(intent.pitchUm) && c.controllers.includes(intent.controller));
  if (!validPhases || !row) return blocked('INVALID_OPTION_FOR_DOMAIN');
  const layout = planUhd4kWall(row, intent.pitchUm);
  if (!layout.ok) return blocked(layout.gate);
  if (intent.wMm !== layout.wallWMm || intent.hMm !== layout.wallHMm) return blocked('WALL_DIMENSION_MISMATCH');
  const missing = (['avgPowerW','maxPowerW','weightKg','cabinetsPerCase'] as const).filter(key => !row[key].known);
  // This catalog projection has no signed signal routing or engineering submittal profile.
  const gates = missing.length ? ['MISSING_DATA'] : ['PROFILE_REVIEW'];
  return {ok:false, intent, gates, submittalAllowed:false, layout, frequencyHz:supply.hz, missing} as const;
}

export function replayCmaxInquiry(encoded:unknown, action:'inquiry'|'submittal' = 'inquiry') {
  const decoded = decodeStudioIntentV1(encoded);
  if (!decoded.ok) return {ok:false, errorCode:decoded.reason} as const;
  const intent = decoded.intent, snapshot = evaluateCmaxWall(intent,cmaxCatalog);
  if (!snapshot.layout) return {ok:false, errorCode:snapshot.gates[0]} as const;
  if (action === 'submittal' && !snapshot.submittalAllowed)
    return {ok:false, errorCode:'SUBMITTAL_BLOCKED_MISSING_DATA'} as const;
  return {ok:true, intent, market:intent.market, catalogVersion:intent.catalogVersion, draftVersion:intent.draftVersion,
    snapshot, submittalAllowed:snapshot.submittalAllowed} as const;
}

