import { readFile } from 'node:fs/promises';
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
    figure:'Exploded CAD schematic · Steel sub-frame, die-cast chassis opening, rail-mounted PSU/receiver assembly and axial front-service module. Verify exact member positions against project CAD.', labels:['Frame','Opening','Rail'], basis:'Use the cabinet revision and frame drawing approved for the installation.'},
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

function regionalDiagram(site:'US'|'EU') {
  const cable = site === 'US';
  const title = cable ? 'Cable identification schedule' : 'Cabinet traceability register';
  const columns = cable ? ['Identifier','Origin','Destination'] : ['Record','Revision','Cabinet ID'];
  const rows = cable ? [['D-01','A · DATA OUT','B · DATA IN'],['D-02','B · DATA OUT','C · DATA IN'],['P-01','Supply branch','Cabinet A']]
    : [['Sample','Rev B','S-018'],['Batch 07','Rev B','S-018'],['Packing list','Rev B','S-018']];
  const headers = columns.map((c,i)=>`<text x="${22+i*160}" y="81" font-weight="bold">${c}</text>`).join('');
  const grid = rows.map((row,r)=>row.map((value,c)=>`<g><rect x="${14+c*160}" y="${92+r*32}" width="160" height="32" fill="${r%2?'#F7F8FA':'white'}" stroke="#CBD5E1"/><text x="${22+c*160}" y="${113+r*32}">${value}</text></g>`).join('')).join('');
  const marks = Array.from({length:3},(_,r)=>Array.from({length:3},(_,c)=>{
    const x=16+c*160,y=94+r*32;
    return `<path d="M${x} ${y+4}v-4h4" fill="none" stroke="#64748B"/>`;
  }).join('')).join('');
  const registration = [14,94,174,254,334,414,494].map(x=>`<line x1="${x}" x2="${x}" y1="58" y2="66" stroke="#475569"/>`).join('');
  const baselines = [58,88,191,227].map(y=>`<line x1="14" x2="494" y1="${y}" y2="${y}" stroke="#94A3B8"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="240" viewBox="0 0 512 240" data-visual-route="R2"><title>${title}</title><rect width="512" height="240" fill="white"/><g font-family="Arial" fill="#111827" font-size="16"><text x="14" y="38" font-size="24">${title}</text>${baselines}${registration}${headers}${grid}${marks}<text x="16" y="216" fill="#4B5563">Example entries · match against project records</text></g></svg>`;
}

export function guideUrl(site:Site) {
  return 'https://'+siteRouting[site].canonicalHost+'/guides/'+examples[site].slug+'/';
}
export const frozenSnapshotSha256 = '333177a88c80464e9a4cca54b5f6c4fed5fef726cd853744b247f725ab8f5caf';

export async function exampleDraft(site:Site, hreflangPages?:LocalizedPage[], overrides?:Partial<Record<'questionId'|'slug'|'answer'|'title'|'description'|'lead'|'question',string>> & {additionalClaims?:string[]}) {
  const spec = {...examples[site],...overrides}, questionId = spec.questionId;
  const url = 'https://'+siteRouting[site].canonicalHost+'/guides/'+spec.slug+'/';
  const input = {draftId:'draft-'+questionId, draftVersion:2};
  const recordId = 'record-'+questionId, claimId = 'claim-'+questionId;
  const original = site === 'GLOBAL'
    ? await readFile(new URL('../packages/backend/src/studio/visual-assets/t01-steel-frame-exploded-cad.jpg',import.meta.url))
    : Buffer.from(regionalDiagram(site));
  const [jpg,webp] = await Promise.all([site === 'GLOBAL' ? original : sharp(original).jpeg().toBuffer(), sharp(original).webp().toBuffer()]);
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
  const figureSpec = {template:'signal-flow', params:{}, alt_en:spec.figure, caption_en:site === 'GLOBAL' ? spec.figure : spec.figure+'.'};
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
  return {site, input, draft, review, topic, media, binding, original, jpg, claim, recordId, doc, copy, pack, files};
}
