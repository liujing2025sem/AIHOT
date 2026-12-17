import { isChipshowReleaseHost } from '@aihot/contracts/chipshow-sites';
import { createHash } from 'node:crypto';
import { httpUrl, evaluateSeoGeoReadiness, type SeoGeoDraftAuditInput } from '@aihot/contracts/studio-seo-geo';
import { evaluateCommercialConversionReadiness, type StructuredEvidenceRef } from '@aihot/contracts/studio-geo-revenue';
import { regionCompatible, strictPolicy, type GateConfig, type Region, type Site } from '../kb-ingest/policy.ts';
import { hygieneFailures } from './hygiene.ts';
import { mediaLineageFailures, type BoundMediaAsset } from './media.ts';
import { extractSchema, publicBody, schemaFailures } from './schema.ts';

export const sha256 = (text:string) => createHash('sha256').update(text,'utf8').digest('hex');
const SHA256_HEX = /^[0-9a-f]{64}$/;

export interface BoundRecord {
  record_id:string; publishable:boolean; normalized_state:string; record_type:string; region_scope:Region;
  source_url:string; neutral_physical_spec:boolean;
  signed_physical_text?:string | null;
  signed_document_sha256?:string | null;
}
export interface BoundClaim {
  claim_id:string; text:string; text_sha256:string; site:Site; records:BoundRecord[];
}
export interface TopicBridgeBinding {
  question_id: string;
  slug: string;
  owner_site: Site;
  source_sqlite_sha256: string;
  bridge_mode: string;
  topic_status: string;
  is_vms_topic: boolean;
  community_signal_scope: string;
}
export interface ReleaseDocument {
  artifactId:string; site:Site; titleEn:string; metaDescriptionEn:string; markdown:string; url:string;
  sidecarJson?:string;
}
export function artifactHash(doc:ReleaseDocument) {
  return sha256(JSON.stringify([doc.artifactId,doc.site,doc.url,doc.titleEn,doc.metaDescriptionEn,doc.markdown,doc.sidecarJson ?? null]));
}
export interface ReleaseCandidate extends ReleaseDocument {
  expectedFaqs:number;
  // The reviewed inventory binds all outward assertions to this exact public artifact.
  inventory?:{artifactHash:string; claimIds:readonly string[]};
  claims:readonly BoundClaim[];
  sourceUrl:string; evidence:SeoGeoDraftAuditInput['evidence']; structuredEvidenceRefs:readonly StructuredEvidenceRef[];
  kbHealth?:'PASS'|'FAIL';
  readability?:{bodyHash:string; exitCode:number; candidates:number; bareLists:number};
  llms?:Readonly<Partial<Record<Site,string>>>;
  /** Wave-12 v2.2 additions */
  isVmsTopic?:boolean;
  mediaAssets?:readonly BoundMediaAsset[];
  topicBridge?:Readonly<TopicBridgeBinding>;
}
export interface GateVerdict {
  status:'PASS'|'FAIL'; artifactId:string; contentHash:string; site:Site;
  failures:string[]; seoScore:number; conversion:{passed:number; applicable:number};
}
function citation(record:BoundRecord, site:Site, config:GateConfig) {
  if (record.source_url.trim()) return httpUrl(record.source_url) ? record.source_url : undefined;
  if (config.emptySourceUrlCitationPolicy !== 'reviewed_owned_canonical') return;
  const audited = config.canonicalCitations?.get(record.record_id);
  const url = audited && httpUrl(audited);
  if (url && url.protocol === 'https:' && !url.port && url.pathname !== '/' && isChipshowReleaseHost(site, url.hostname)) return audited;
}

export function evaluateRelease(candidate:ReleaseCandidate, config:GateConfig = strictPolicy): GateVerdict {
  const errors = new Set<string>();
  const hash = artifactHash(candidate);
  const body = publicBody(candidate.markdown);
  const prose = [candidate.titleEn,candidate.metaDescriptionEn,body].join('\n');
  const isVmsTopic = candidate.isVmsTopic === true || candidate.topicBridge?.is_vms_topic === true;
  let schema: unknown;
  try { schema = extractSchema(candidate.markdown,candidate.sidecarJson); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    errors.add('JSON_LD');
  }
  for (const error of schemaFailures(schema,body,candidate.expectedFaqs)) errors.add(error);
  const publicText = [prose,candidate.url,candidate.sourceUrl,JSON.stringify(schema)].join('\n');
  for (const error of hygieneFailures(publicText,candidate.site,{isVmsTopic})) errors.add(error);
  const publicLinks = new Set((body + '\n' + JSON.stringify(schema)).match(/https?:\/\/[^\s<>"'()\]]+/gi) ?? []);
  const host = httpUrl(candidate.url)?.hostname;
  if (!host || !isChipshowReleaseHost(candidate.site, host)) errors.add('SITE_URL');
  for (const site of ['GLOBAL','EU','US'] as const) {
    const text = candidate.llms?.[site];
    if (!text?.trim()) errors.add('LLMS_MISSING_' + site);
    else for (const error of hygieneFailures(text,site,{isVmsTopic:false})) errors.add('LLMS_' + site + '_' + error);
  }
  if (candidate.kbHealth !== 'PASS') errors.add('KB_HEALTH');
  const read = candidate.readability;
  if (read?.bodyHash !== sha256(body) || read.exitCode !== 0 || read.candidates !== 0 || read.bareLists !== 0) errors.add('READABILITY');

  // Wave-12 v2.2 Dual-Hash Media Lineage + F7 OCR + Quarantine + VMS Segregation Gate
  if (candidate.mediaAssets !== undefined || config.requireMediaLineage) {
    for (const error of mediaLineageFailures(
      candidate.mediaAssets ?? [],
      candidate.site,
      isVmsTopic,
      config.requireMediaLineage === true,
    )) {
      errors.add(error);
    }
  }

  // Wave-12 v2.2 322-Topic Read-Only Bridge Gate
  if (candidate.topicBridge) {
    const tb = candidate.topicBridge;
    if (tb.bridge_mode !== 'READ_ONLY_MIRROR' || !SHA256_HEX.test(tb.source_sqlite_sha256)) {
      errors.add('TOPIC_BRIDGE_READONLY');
    }
    if (tb.community_signal_scope !== 'TOPIC_ONLY') errors.add('TOPIC_BRIDGE_SIGNAL_SCOPE');
    if (tb.owner_site !== candidate.site) errors.add('TOPIC_BRIDGE_SITE');
    if (tb.topic_status !== 'READY_FOR_REVIEW') errors.add('TOPIC_BRIDGE_STATUS');
  }

  const ids = candidate.inventory?.claimIds ?? [];
  const byId = new Map(candidate.claims.map(c => [c.claim_id,c]));
  if (candidate.inventory?.artifactHash !== hash || !ids.length || new Set(ids).size !== ids.length
    || byId.size !== candidate.claims.length || ids.length !== byId.size) errors.add('CLAIM_INVENTORY');
  for (const id of ids) {
    const claim = byId.get(id);
    if (!claim || !claim.text.trim() || claim.text_sha256 !== sha256(claim.text) || !prose.includes(claim.text)) {
      errors.add('CLAIM_TEXT'); continue;
    }
    if (claim.site !== candidate.site) errors.add('CLAIM_SITE');
    const records = claim.records.filter(r => r.publishable && r.normalized_state === 'VERIFIED'
      && ['SPEC_PARAM','ANSWER'].includes(r.record_type));
    if (!records.length) { errors.add('CLAIM_BINDING'); continue; }
    const local = records.filter(r => regionCompatible(r.region_scope,candidate.site,r.record_type,r.neutral_physical_spec,config));
    if (!local.length) { errors.add('CLAIM_REGION'); continue; }
    if (!local.some(r => {
      const url = citation(r,candidate.site,config);
      return url && candidate.structuredEvidenceRefs.some(ref => ref.claim === claim.text && ref.sourceUrl === url
        && ref.quote?.trim() && (ref.verificationStatus === 'verified_primary' || ref.verificationStatus === 'verified_secondary')
        && ref.identity !== 'BENCHMARK_ONLY' && ref.reuseMode !== 'benchmark_internal_only')
        && publicLinks.has(url);
    })) errors.add('CLAIM_CITATION');
  }
  const seo = evaluateSeoGeoReadiness({draftId:candidate.artifactId,taskId:'',version:1,status:'approved',updatedAt:'',
    titleZh:'',keywordHypothesis:'',sourcePublishedAt:null,titleEn:candidate.titleEn,metaDescriptionEn:candidate.metaDescriptionEn,
    bodyEn:body,sourceUrl:candidate.sourceUrl,existingUrl:candidate.url,isNewsBrief:false,evidence:candidate.evidence,figures:[]});
  if (seo.total < 87) errors.add('SEO_SCORE');
  const conv = evaluateCommercialConversionReadiness({titleEn:candidate.titleEn,metaDescriptionEn:candidate.metaDescriptionEn,
    bodyEn:body,sourceUrl:candidate.sourceUrl,structuredEvidenceRefs:candidate.structuredEvidenceRefs});
  if (!conv.applicableCount || conv.passedCount !== conv.applicableCount) errors.add('CONVERSION');
  return {status:errors.size ? 'FAIL' : 'PASS', artifactId:candidate.artifactId,contentHash:hash,site:candidate.site,
    failures:[...errors],seoScore:seo.total,conversion:{passed:conv.passedCount,applicable:conv.applicableCount}};
}
