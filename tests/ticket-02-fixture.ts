import assert from 'node:assert/strict';
import sharp from 'sharp';
import { siteRouting, type StudioInterlockReview, type LocalizedPage } from '@aihot/contracts/studio-interlock';
import { artifactHash, evaluateRelease, type BoundClaim } from '@aihot/backend/geo-gate/index';
import { projectSiteCopy } from '@aihot/backend/interlock/site-copy';
import { wave12InterlockPreset, type Site } from '@aihot/backend/kb-ingest/policy';
import { sha256, stableJson } from '@aihot/backend/lib/ids';
import { studioReleaseDocument } from '@aihot/backend/studio/studio-interlock-document';
import { renderLocalSiteDraftPack } from '@aihot/backend/studio/site-draft-pack';

export const examples = {
  GLOBAL:{questionId:'CS-GEO-041', slug:'front-service-clearance', title:'How to Check Front Service Access on a Steel Frame',
    description:'Check cabinet access against the steel frame, trace the service path on the installation drawing and identify the component that needs a clearance review.',
    lead:'Check the service path for the power supply and receiving card against the cabinet drawing and the installed steel frame. Mark the opening, support rails and cable routes on the same drawing. Request a CAD layout for the installation under review so the project team can compare available access with the cabinet service instructions.',
    question:'Which drawing should the installer bring?', answer:'Mark the cabinet opening and frame members on the same drawing.',
    figure:'Cabinet opening and frame rails', labels:['Frame','Opening','Rail'], basis:'Use the cabinet revision and frame drawing approved for the installation.'},
  US:{questionId:'CS-GEO-064', slug:'power-data-cable-labels', title:'How to Label Power and Data Cables on an LED Wall',
    description:'Trace each cable between cabinet positions, label both ends and match the cable schedule to the layout before the crew closes the back of the display.',
    lead:'Give each power and data cable a label that identifies its function, origin and destination. Repeat the identifier at both ends and on the cable schedule. Walk the installation with the crew according to the latest cabinet layout, then record any changes before the connectors disappear behind the finished wall.',
    question:'What should the crew record at each end?', answer:'Record the cable identifier and the cabinet position at both ends.',
    figure:'Matching identifiers at the two ends of a data cable', labels:['Cabinet A','D-01','Cabinet B'], basis:'Confirm whether the approved project supply is 120V, 208V, 240V or 277V at 60Hz. Check the electrical design against NFPA 70.'},
  EU:{questionId:'CS-GEO-059', slug:'cabinet-sample-shipment-traceability', title:'How to Trace an Approved LED Cabinet Sample to Shipment',
    description:'Link the approved cabinet revision to the production batch, compare serial numbers with the packing list and identify substitutions before shipment.',
    lead:'Record the serial number and revision under the approved sample entry. Use those identifiers to check the production register, then match the shipped cabinets to the packing list by batch and serial number. Keep dated photographs with the inspection record so the receiving team can resolve differences before installation.',
    question:'Which records connect the sample to the shipment?', answer:'Match the approved sample revision to the batch register and the serial numbers on the packing list.',
    figure:'Sample revision linked to the production batch and packing list', labels:['Sample','Batch','Shipment'], basis:'For projects designed for 230V or 400V at 50Hz, check the specified supply against the equipment documentation. Retain the applicable EU declaration of conformity.'},
} as const;

export function guideUrl(site:Site) {
  return 'https://'+siteRouting[site].canonicalHost+'/guides/'+examples[site].slug+'/';
}
export const frozenSnapshotSha256 = '333177a88c80464e9a4cca54b5f6c4fed5fef726cd853744b247f725ab8f5caf';

// Generated educational diagrams and records are local fixtures. No factory measurements or translations are implied.
export async function exampleDraft(site:Site, hreflangPages?:LocalizedPage[], overrides?:Partial<Record<'questionId'|'slug'|'answer'|'title'|'description'|'lead'|'question',string>> & {additionalClaims?:string[]}) {
  const spec = {...examples[site],...overrides}, questionId = spec.questionId;
  const url = 'https://'+siteRouting[site].canonicalHost+'/guides/'+spec.slug+'/';
  const input = {draftId:'draft-'+questionId, draftVersion:2};
  const recordId = 'record-'+questionId, claimId = 'claim-'+questionId;
  const labels = spec.labels.map((label,i) => `<g transform="translate(${18+i*180},25)"><rect width="150" height="64" rx="4" fill="#e2eeee" stroke="#34716f"/><text x="75" y="38" fill="#173c40" text-anchor="middle" font-size="19" font-family="Arial">${label}</text></g>`).join('');
  const original = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="550" height="114"><rect width="550" height="114" fill="white"/><path d="M40 57H510" stroke="#34716f" stroke-width="3"/>${labels}</svg>`);
  const [jpg,webp] = await Promise.all([sharp(original).jpeg().toBuffer(), sharp(original).webp().toBuffer()]);
  const mediaUrl = 'https://'+siteRouting[site].canonicalHost+'/media/figures/'+spec.slug;
  const figure = {slot:0, assetId:'figure-'+questionId, sourceSha256:sha256(original), derivedJpgSha256:sha256(jpg),
    webpPath:mediaUrl+'.webp', webpSha256:sha256(webp), evidenceLevel:'schematic', licenseScope:'GLOBAL_WEB'} as const;
  const faq = {q:spec.question, a:spec.answer};
  const body = [spec.lead, '## What should the installer check?', '| Project input | What to check |\n| --- | --- |\n| '+spec.labels[0]+' | '+spec.answer+' |',
    'For an 18 sqm installation, request a CAD layout with the cabinet positions marked.', spec.answer, '[Project guide]('+url+')',
    '## Frequently Asked Questions', '**1. '+faq.q+'**\n\n'+faq.a].join('\n\n');
  const review:StudioInterlockReview = {site, questionId, contentScope:site, projectJurisdiction:site, canonicalUrl:url,
    workItemId:'work-'+questionId, artifactId:'artifact-'+questionId, draftVersion:2, faqs:[faq], figures:[figure],
    claimIds:[claimId], proposedClaims:[spec.answer,...(overrides?.additionalClaims ?? [])], engineeringBasis:spec.basis, intentKey:spec.slug, hreflangPages,
    relatedLinks:(['GLOBAL','US','EU'] as const).filter(peer => peer !== site).map(peer => ({label:examples[peer].title, url:guideUrl(peer)})),
    kbHealth:'PASS', readability:{bodyHash:sha256(body), exitCode:0, candidates:0, bareLists:0},
    llms:{GLOBAL:'Cabinet access guide',US:'Cable label guide',EU:'Cabinet traceability guide'},
    structuredEvidenceRefs:[{id:recordId, claim:spec.answer, quote:spec.answer, sourceUrl:url, identity:'SPEC_CATALOG_BOUND',
      verificationStatus:'verified_primary', reuseMode:'link_and_summary'}]};
  const figureSpec = {template:'signal-flow', params:{}, alt_en:spec.figure, caption_en:spec.figure+'.'};
  const draft = {source:{url}, title_en:spec.title, meta_description_en:spec.description, body_en:body,
    figures:[figureSpec], evidence:[{claim:spec.answer, quote:spec.answer}], interlock:review};
  const doc = studioReleaseDocument(input.draftId, draft, review);
  const claim:BoundClaim = {claim_id:claimId, site, text:spec.answer, text_sha256:sha256(spec.answer),
    records:[{record_id:recordId, publishable:true, normalized_state:'VERIFIED', record_type:'ANSWER', region_scope:site,
      source_url:url, neutral_physical_spec:false}]};
  const media = {asset_id:figure.assetId, source_origin:'LOCAL_E_FACTORY', source_sha256:figure.sourceSha256,
    derivative_sha256:figure.derivedJpgSha256, webp_sha256:figure.webpSha256, region_scope:site, vms_roadway_only:false,
    ocr_pixel_cjk_clean:true, exif_stripped:true, quarantine_state:'APPROVED', publishable:true} as const;
  const binding = {artifact_id:review.artifactId, asset_id:figure.assetId, article_is_vms:false,
    public_jpg_url:mediaUrl+'.jpg', public_webp_url:figure.webpPath, jsonld_sha256:sha256(stableJson(figure))};
  const topic = {question_id:questionId, slug:spec.slug, owner_site:site, work_item_id:review.workItemId,
    source_sqlite_sha256:frozenSnapshotSha256, bridge_mode:'READ_ONLY_MIRROR', community_signal_scope:'TOPIC_ONLY',
    topic_status:'READY_FOR_REVIEW', is_vms_topic:false} as const;
  const copy = projectSiteCopy(doc, review, [{media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt:figureSpec.alt_en, caption:figureSpec.caption_en}], [claim], wave12InterlockPreset);
  const verdict = evaluateRelease({...copy.candidate, claims:copy.claims, mediaAssets:[{...media,...binding}], topicBridge:topic}, wave12InterlockPreset);
  assert.deepEqual([...copy.failures,...verdict.failures], [], questionId+' '+JSON.stringify(verdict));
  const {pack,files} = renderLocalSiteDraftPack(input, review, doc, artifactHash(copy.candidate), copy);
  return {site, input, draft, review, topic, media, binding, jpg, claim, recordId, pack, files};
}
