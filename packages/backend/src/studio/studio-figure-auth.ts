import { z } from 'zod';
import { rightsRecord, type RightsRecord, type rightsGrant, type rightsRevoke } from '@aihot/contracts/geo-v5';
import { CHIPSHOW_SITES, reviewedFigureSchema, site as releaseSiteSchema, type ReviewedFigure } from '@aihot/contracts/studio-interlock';
import { audit } from '../audit.ts';
import type { Sql, Tx } from '../db.ts';
import { sha256, stableJson } from '../lib/ids.ts';
import { mediaLineageFailures, type BoundMediaAsset } from '../geo-gate/media.ts';
import { approvedFigureBindings } from './studio-figure-lineage.ts';
import { type Site as GeoSite } from '@aihot/contracts/geo-v4';
import { GeoProblem, readDraftContext, withSiteTx } from './geo-v4-store.ts';
import type { Site } from '../kb-ingest/policy.ts';

const id = z.string().trim().min(1).max(160);
const instant = z.iso.datetime({ offset: true });
const request = z.strictObject({
  provenanceId: id,
  rightsId: id,
  licenseScope: reviewedFigureSchema.shape.licenseScope,
  site: releaseSiteSchema,
  expiresAt: instant.nullable().default(null),
  revokedAt: instant.nullable().default(null),
});

export type DeterministicFigureAuthorization = z.infer<typeof request>;

function scopeAllows(scope: DeterministicFigureAuthorization['licenseScope'], site: Site) {
  return scope === 'GLOBAL_WEB' || scope === `${site}_WEB` || (scope === 'US_EU_WEB' && site !== 'GLOBAL');
}

function timeFailures(records: Pick<ReviewedFigure, 'expiresAt' | 'revokedAt'>[], now: Date) {
  const failures: string[] = [];
  if (records.some(r => r.expiresAt && Date.parse(r.expiresAt) <= now.getTime())) failures.push('MEDIA_AUTH_EXPIRED');
  if (records.some(r => r.revokedAt && Date.parse(r.revokedAt) <= now.getTime())) failures.push('MEDIA_AUTH_REVOKED');
  return failures;
}

/** Standalone deterministic exports receive a snapshot, not a stored ledger record. */
export function figureAuthorizationFailures(input: unknown, now = new Date()): string[] {
  const parsed = request.safeParse(input);
  if (!parsed.success) return ['MEDIA_AUTH_INVALID'];
  const failures = timeFailures([parsed.data], now);
  if (!scopeAllows(parsed.data.licenseScope, parsed.data.site)) failures.unshift('MEDIA_AUTH_SCOPE');
  return failures;
}

type RecordKey = Pick<RightsRecord, 'draftId' | 'draftVersion' | 'artifactId' | 'assetId'>;
export const rightsPrefix = (site: GeoSite) => 'studio.geo.rights/' + site;
const subject = (site: GeoSite, key: RecordKey) =>
  [rightsPrefix(site),key.draftId,key.draftVersion,key.artifactId,key.assetId].join('/');
export async function currentRights(tx: Tx, site: GeoSite, key: RecordKey) {
  const [row] = await tx<{ after: unknown }[]>`SELECT after FROM audit_log
    WHERE action='studio.figure.rights' AND subject=${subject(site, key)} ORDER BY id DESC LIMIT 1`;
  return row ? rightsRecord.parse(row.after) : null;
}

export function matchesFigure(item: ReviewedFigure, asset: BoundMediaAsset) {
  return item.assetId === asset.asset_id && item.sourceSha256 === asset.source_sha256 &&
    item.derivedJpgSha256 === asset.derivative_sha256 && item.webpPath === asset.public_webp_url &&
    item.webpSha256 === asset.webp_sha256 && sha256(stableJson(item)) === asset.jsonld_sha256;
}

export function checkRights(
  grant: RightsRecord | null, item: ReviewedFigure, context: { draftId: string; draftVersion: number; artifactId: string; site: Site },
  purpose: 'web' | 'storyboard', now: Date,
): string[] {
  if (!scopeAllows(item.licenseScope, context.site)) return ['MEDIA_LICENSE_SCOPE'];
  // Legacy non-deterministic diagrams have a site license but no ledger identifiers.
  if (!grant) {
    const legacy = purpose === 'web' && item.evidenceLevel === 'schematic' && !item.deterministic &&
      !item.provenanceId && !item.rightsId && !item.expiresAt && !item.revokedAt;
    return legacy ? [] : ['MEDIA_AUTH_MISSING'];
  }
  const failures = timeFailures([grant, item], now);
  if (!scopeAllows(grant.licenseScope, context.site)) failures.unshift('MEDIA_AUTH_SCOPE');
  if (grant.assetId !== item.assetId || grant.sourceSha256 !== item.sourceSha256 || grant.licenseScope !== item.licenseScope ||
      grant.draftId !== context.draftId || grant.draftVersion !== context.draftVersion ||
      grant.artifactId !== context.artifactId || grant.site !== CHIPSHOW_SITES[context.site].geoKey ||
      item.provenanceId !== grant.provenanceId || item.rightsId !== grant.rightsId) failures.push('MEDIA_AUTH_BINDING');
  if (!grant.purposes.includes(purpose)) failures.push('MEDIA_AUTH_PURPOSE');
  if (item.evidenceLevel === 'photograph' && (grant.portrait !== 'cleared' || !grant.portraitRef))
    failures.push('MEDIA_AUTH_PORTRAIT');
  return failures;
}

export function writeRights(db: Sql, site: GeoSite, input: z.infer<typeof rightsGrant> | z.infer<typeof rightsRevoke>,
  actor: string, asOf: string) {
  return withSiteTx(db, site, async tx => {
    const old = await currentRights(tx, site, input);
    const target = subject(site, input);
    if ('reason' in input) {
      if (!old || old.rightsId !== input.rightsId) throw new GeoProblem(409, '授权记录已改变，请重新读取');
      if (!old.revokedAt) await audit(actor, 'studio.figure.rights', target, input.reason, old, { ...old, revokedAt: asOf }, { db: tx });
      return { revoked: true };
    }
    const { confirmed: _, ...fields } = input;
    const parent = await readDraftContext(tx, site, fields.draftId, fields.draftVersion);
    if (parent.status !== 'approved') throw new GeoProblem(409, '仅已批准稿可登记授权');
    const releaseSite = Object.values(CHIPSHOW_SITES).find(s => s.geoKey === site)!.releaseKey;
    if (!parent.review || parent.review.site !== releaseSite || parent.review.artifactId !== fields.artifactId || parent.review.draftVersion !== fields.draftVersion)
      throw new GeoProblem(409, '该素材不属于已审成品');
    const figure = parent.review.figures.find(f => f.assetId === fields.assetId);
    const slots = await approvedFigureBindings(tx, releaseSite, fields.draftId);
    const selected = slots.find(s => s.slot === figure?.slot && s.artifact === fields.artifactId);
    if (!selected || selected.asset.source_sha256 !== fields.sourceSha256 ||
        mediaLineageFailures([selected.asset], releaseSite, selected.roadway, true).length)
      throw new GeoProblem(409, '素材尚未采用，或版本、区域、用途不符');
    const next = { ...fields, site, revokedAt: null };
    if (!figure || !matchesFigure(figure, selected.asset) ||
        checkRights(next, figure, { ...fields, site: releaseSite }, 'web', new Date(asOf)).length)
      throw new GeoProblem(422, '请核对授权原件、期限、区域和网页用途');
    const expired = old?.expiresAt && Date.parse(old.expiresAt) <= Date.parse(asOf);
    if (old && (old.revokedAt ? old.rightsId === fields.rightsId : !expired || old.evidenceSha256 === fields.evidenceSha256))
      throw new GeoProblem(409, '已有有效授权或编号已撤销，请先核实原件');
    await audit(actor, 'studio.figure.rights', target, fields.evidenceRef, old, next, { db: tx });
    return { recorded: true };
  });
}
