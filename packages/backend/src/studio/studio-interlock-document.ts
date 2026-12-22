import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { CHIPSHOW_SITES, studioInterlockReview, type AdoptedMedia, type InterlockDraftRequest, type StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import type { Tx } from '../db.ts';
import { artifactHash, sha256, type ReleaseCandidate } from '../geo-gate/index.ts';
import type { BoundMediaAsset } from '../geo-gate/media.ts';
import { stableJson } from '../lib/ids.ts';
import { studioFigureLineage } from './studio-figure-lineage.ts';
import { studioDeliveryCapabilities } from './studio-delivery.ts';
import { checkRights, currentRights } from './studio-figure-auth.ts';

const draftFields = z.object({
  title_en: z.string(), meta_description_en: z.string(), body_en: z.string(), source: z.object({ url: z.url() }),
  evidence: z.array(z.object({ claim: z.string(), quote: z.string() })),
  figures: z.array(z.object({alt_en:z.string(), caption_en:z.string()})).optional(),
  interlock: studioInterlockReview.optional(),
});
export type SiteDraftFields = z.infer<typeof draftFields>;
export type CandidateDocument = Omit<ReleaseCandidate, 'claims'> & { proposedClaims?: readonly string[] };

export function reviewedArticleGraph(title: string, description: string, url: string, faqs: StudioInterlockReview['faqs']) {
  return {'@context':'https://schema.org', '@graph':[
    {'@type':'TechArticle', headline:title, description, url, inLanguage:'en'},
    {'@type':'FAQPage', mainEntity:faqs.map(({q, a}) => ({'@type':'Question', name:q, acceptedAnswer:{'@type':'Answer', text:a}}))},
  ]};
}

export type DraftDates = {datePublished:string; dateModified:string};
// Unbound local examples use the checked-in draft revision date.
const previewDates:DraftDates = {datePublished:'2026-12-05T00:00:00.000Z', dateModified:'2026-12-05T00:00:00.000Z'};

export function articleGraph(title:string, description:string, url:string, faqs:StudioInterlockReview['faqs'], meta:DraftDates = previewDates, authorName = 'Chipshow') {
  const canonical = new URL(url);
  const [article, faq] = reviewedArticleGraph(title,description,url,faqs)['@graph'];
  const segments = canonical.pathname.split('/').filter(Boolean);
  const section = segments[0];
  const crumbs = [{name:'Home', item:canonical.origin + '/'}];
  if (segments.length > 1) crumbs.push({name:section.replace(/-/g,' ').replace(/\b\w/g,c => c.toUpperCase()), item:canonical.origin + '/' + section + '/'});
  crumbs.push({name:title, item:url});
  return {'@context':'https://schema.org', '@graph':[
    {...article, publisher:{'@type':'Organization', name:'Chipshow', url:canonical.origin},
      author:{'@type':'Organization', name:authorName}, ...meta},
    faq, {'@type':'BreadcrumbList', itemListElement:crumbs.map((crumb,i) => ({'@type':'ListItem', position:i+1, ...crumb}))},
  ]};
}

export function attachmentMetadata(title:string, description:string, guideUrl:string, guideTitle:string, dates:DraftDates = previewDates, authorName = 'Chipshow') {
  return {title, description, graph:{'@context':'https://schema.org', '@graph':[
    {'@type':'WebPage', name:title, description, isPartOf:{'@id':guideUrl}, ...dates,
      publisher:{'@type':'Organization', name:'Chipshow', url:new URL(guideUrl).origin},
      author:{'@type':'Organization', name:authorName}},
    {'@type':'BreadcrumbList', itemListElement:[
      {'@type':'ListItem', position:1, name:guideTitle, item:guideUrl},
      {'@type':'ListItem', position:2, name:title},
    ]},
  ]}};
}

/** Identity for the registering producer and the reader. JSONB key order has no bearing on the hash. */
export function studioReleaseDocument(draftId: string, draft: SiteDraftFields, review: StudioInterlockReview): CandidateDocument {
  const graph = reviewedArticleGraph(draft.title_en, draft.meta_description_en, review.canonicalUrl, review.faqs);
  const doc = {artifactId:review.artifactId, site:review.site, titleEn:draft.title_en, metaDescriptionEn:draft.meta_description_en,
    markdown:draft.body_en, url:review.canonicalUrl, sourceUrl:draft.source.url, evidence:draft.evidence,
    sidecarJson:stableJson({json_ld:graph, draftId, review, figures:draft.figures?.map(({alt_en, caption_en}) => ({alt_en, caption_en})),
      evidence:draft.evidence, sourceUrl:draft.source.url}),
    expectedFaqs:review.faqs.length, kbHealth:review.kbHealth ?? undefined, readability:review.readability ?? undefined,
    structuredEvidenceRefs:review.structuredEvidenceRefs, llms:review.llms, proposedClaims:review.proposedClaims};
  return {...doc, inventory:{artifactHash:artifactHash(doc), claimIds:review.claimIds}};
}

export async function readStudioInterlockDocument(tx: Tx, request: InterlockDraftRequest) {
  const [row] = await tx<{ version:number; document:unknown; targetUrl:string|null; created:Date; modified:Date }[]>`SELECT d.version,d.document,d.created_at AS created,d.updated_at AS modified,
    coalesce(t.request#>>'{writing,target_url}',
      CASE WHEN t.request#>>'{editorial_plan,action}'='update_page' THEN nullif(t.request#>>'{editorial_plan,existing_url}','') END,
      CASE WHEN t.request#>>'{pitch,output_type}'='update' THEN nullif(t.request#>>'{pitch,existing_url}','') END) AS "targetUrl"
    FROM studio_drafts d JOIN studio_tasks t ON t.id=d.task_id
    WHERE d.id=${request.draftId}`;
  if (!row) return {error:'DRAFT_MISSING'} as const;
  const parsed = draftFields.safeParse(row.document);
  if (!parsed.success) return {error:'INVALID_DRAFT_DOCUMENT'} as const;
  const draft = parsed.data;
  if (!draft.interlock) return {error:'INTERLOCK_REVIEW_MISSING'} as const;
  const review = draft.interlock;
  const failures: string[] = [];
  if (studioDeliveryCapabilities().mode !== 'manual') failures.push('DELIVERY_MODE');
  if (request.draftVersion !== row.version || review.draftVersion !== row.version) failures.push('DRAFT_VERSION');
  if (row.targetUrl && row.targetUrl !== review.canonicalUrl) failures.push('DRAFT_SITE_URL');
  const dates = {datePublished:row.created.toISOString(), dateModified:row.modified.toISOString()};
  return {draft, review, failures, request, dates, doc:studioReleaseDocument(request.draftId, draft, review)} as const;
}
export type StudioInterlockDocument = Extract<Awaited<ReturnType<typeof readStudioInterlockDocument>>, { doc: CandidateDocument }>;
export type AdoptedFigure = { media:AdoptedMedia; jpg:Buffer; alt:string; caption:string };

export async function readAdoptedFigures(tx: Tx, studio: StudioInterlockDocument, assets: readonly BoundMediaAsset[]) {
  const {request, draft, review} = studio;
  const picks = await studioFigureLineage(request.draftId, tx);
  const figures: AdoptedFigure[] = [];
  const failures = new Set<string>();
  if (!picks.length || picks.length !== review.figures.length || new Set(review.figures.map(f => f.slot)).size !== review.figures.length)
    failures.add('FIGURE_ADOPTION');
  for (const pick of picks) {
    const sidecar = review.figures.find(f => f.slot === pick.figureIndex);
    const asset = assets.find(a => a.asset_id === pick.assetId);
    const spec = draft.figures?.[pick.figureIndex];
    if (!sidecar || !asset || !spec || pick.state !== 'bound' || !pick.ocrPixelCjkClean || pick.artifactId !== review.artifactId
      || pick.adoptedVersion > request.draftVersion || sidecar.assetId !== pick.assetId || sidecar.sourceSha256 !== pick.sourceSha256
      || sidecar.derivedJpgSha256 !== pick.derivativeSha256 || sidecar.webpPath !== asset.public_webp_url
      || sidecar.webpSha256 !== asset.webp_sha256 || sha256(stableJson(sidecar)) !== asset.jsonld_sha256) {
      failures.add('FIGURE_LINEAGE');
      continue;
    }
    if (sidecar.licenseScope !== 'GLOBAL_WEB' && sidecar.licenseScope !== review.site+'_WEB'
      && !(sidecar.licenseScope === 'US_EU_WEB' && review.site !== 'GLOBAL')) {
      failures.add('MEDIA_LICENSE_SCOPE');
      continue;
    }
    const grant = await currentRights(tx, CHIPSHOW_SITES[review.site].geoKey,
      { ...request, artifactId: review.artifactId, assetId: sidecar.assetId });
    if (grant || sidecar.deterministic || sidecar.rightsId || sidecar.provenanceId || sidecar.expiresAt || sidecar.revokedAt) {
      const issues = checkRights(grant, sidecar, { ...request, site: review.site, artifactId: review.artifactId }, 'web', new Date());
      issues.forEach(code => failures.add(code));
      if (issues.length) continue;
    }
    const jpg = await readFile(pick.localPreviewPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return 'FIGURE_JPG_MISSING' as const;
      throw error;
    });
    if (jpg === 'FIGURE_JPG_MISSING') { failures.add(jpg); continue; }
    if (createHash('sha256').update(jpg).digest('hex') !== pick.derivativeSha256) { failures.add('FIGURE_JPG_HASH'); continue; }
    figures.push({media:{...sidecar, ocrCjkHits:0, adoptedVersion:pick.adoptedVersion}, jpg, alt:spec.alt_en, caption:spec.caption_en});
  }
  return {figures, failures:[...failures]};
}
