import type postgres from 'postgres';
import type { InterlockDraftRequest, StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import type { projectSiteCopy } from '../interlock/site-copy.ts';
import { stableJson } from '../lib/ids.ts';
import { escapeUTF8 } from 'entities';
import { load } from 'cheerio';
import { assertDraftTargets } from '../interlock/three-site-routing.ts';
import { draftDocument, finalizeReceipt } from './draft-pack-assembler.ts';
import { articleGraph, attachmentMetadata, type DraftDates } from './studio-interlock-document.ts';
import { dryRunInterlockPreflight } from '../interlock/release.ts';

const css = `*{box-sizing:border-box}html{overflow-x:clip}body{margin:0 auto;max-width:52rem;padding:clamp(1rem,4vw,3rem);overflow-wrap:anywhere;color:#173039;background:#fff;font:1rem/1.6 system-ui,sans-serif}
h1,h2,h3{line-height:1.2}h1{font-size:clamp(2rem,5vw,3rem)}h2,fieldset{margin-top:2rem}figure{margin:2rem 0}img{display:block;max-width:100%;height:auto}
figcaption,footer{font-size:.9rem}table{width:100%;table-layout:fixed;border-collapse:collapse}th,td{padding:.4rem;text-align:left;border-bottom:1px solid #cad4d5}
fieldset{min-width:0;border:1px solid #cad4d5}button,select{font:inherit;max-width:100%;margin:.35rem;padding:.35rem}a{color:#125867}.eng-spec-note{margin-top:2rem;border-top:1px solid #cad4d5;padding-top:1rem}
.receipt-option{display:none}.receipt-option:target{display:block}`;
const escape = escapeUTF8;
const inquiry = {
  GLOBAL:{title:'Project clearance review', prompt:'Identify the component and the drawing available for your steel frame.',
    attachment:'Frame drawing', legend:'Which component needs a service review?',
    options:[['power-supply','Power supply'],['receiving-card','Receiving card'],['both','Both components']],
    basis:'Use the cabinet revision and steel-frame drawing for the installation under review.'},
  US:{title:'Cable label review', prompt:'Bring your cable schedule and identify the connections that need labels.',
    attachment:'Cable schedule', legend:'Which cable labels need review?',
    options:[['power','Power cables'],['data','Data cables'],['both','Power and data cables']],
    basis:'Match the project supply and frequency to the approved electrical drawings and equipment nameplates.'},
  EU:{title:'Cabinet traceability review', prompt:'Bring the approved sample record and identify the shipment records to compare.',
    attachment:'Sample record', legend:'Which record needs review?',
    options:[['sample','Approved sample'],['shipment','Shipment register'],['both','Sample and shipment records']],
    basis:'Match the cabinet revision and batch identifiers to the approved sample and shipment documents.'},
} as const;

export async function compileLocalSiteDraftPack(db: postgres.Sql, input: InterlockDraftRequest, srcMode:FigureSrcMode = 'data-uri') {
  const {page, ...preflight} = await dryRunInterlockPreflight(db, input);
  if (preflight.verdict.status !== 'PASS') return {...preflight, ok:false, errorCode:preflight.verdict.failures[0], pack:null} as const;
  if (!page) throw Error('A passing Studio draft must have a reviewed page');
  const rendered = renderLocalSiteDraftPack(input, page.studio.review, page.studio.doc, page.contentHash, page, srcMode, page.studio.dates);
  return {...preflight, ok:true, ...rendered} as const;
}

type FigureSrcMode = 'data-uri' | 'archive';
type PageCopy = Pick<ReturnType<typeof projectSiteCopy>,'titleEn'|'metaDescriptionEn'|'articleHtml'|'faqs'|'figures'|'routing'|'candidates'|'relatedLinks'|'engineeringBasis'>;

export function renderLocalSiteDraftPack(input:InterlockDraftRequest, review:StudioInterlockReview,
  _doc:{titleEn:string; metaDescriptionEn:string}, contentHash:string, page:PageCopy, srcMode:FigureSrcMode = 'data-uri', dates?:DraftDates) {
  const {articleHtml, faqs, figures, titleEn, metaDescriptionEn} = page;
  if (typeof titleEn !== 'string' || !titleEn.trim() || typeof metaDescriptionEn !== 'string' || !metaDescriptionEn.trim()) {
    throw RangeError('PROJECTED_HEADLINE_REQUIRED');
  }
  const {workItemId, questionId, site, canonicalUrl, artifactId} = review;
  const {draftId, draftVersion} = input;
  const {routing, candidates} = page;
  const article = load(articleHtml, {}, false);
  const links = article('[href]').toArray().map(el => article(el).attr('href')!);
  assertDraftTargets(site, canonicalUrl, [...links, ...(review.relatedLinks ?? []).map(link => link.url),
    ...candidates.map(link => link.url), ...figures.map(f => f.media.webpPath)],
    review.csmManagedPaths, review.touchesSharedTemplate, review.changedPaths);
  const local = inquiry[site];
  const components = local.options;
  const context = {site, siteKey:site, projectJurisdiction:routing.projectJurisdiction, questionId, draftId, draftVersion:String(draftVersion), artifactId};
  const replay = new URLSearchParams(context).toString();
  const hidden = Object.entries(context).map(([name,value]) => `<input type="hidden" name="${name}" value="${escape(value)}">`).join('');
  const drawings = [['available',local.attachment+' available'],['pending','Awaiting '+local.attachment.toLowerCase()]] as const;
  const form = drawings.map(([drawing,label]) => `<details><summary>${label}</summary><form method="get" action="project-rfq.html">${hidden}
    <input type="hidden" name="drawing" value="${drawing}"><fieldset><legend>${local.legend}</legend>${components.map(([key,name]) =>
      `<button type="submit" name="component" value="${key}" formaction="project-rfq.html#${drawing}-${key}">${name}</button>`).join(' ')}</fieldset></form></details>`).join('');
  const figurePath = (sha:string) => 'figures/' + sha + '.jpg';
  const figureHtml = (mode:FigureSrcMode) => figures.map(({media, jpg, alt, caption}) =>
    `<figure id="figure-${media.slot}" data-asset-id="${escape(media.assetId)}" data-source-sha256="${media.sourceSha256}" data-jpg-sha256="${media.derivedJpgSha256}"><img src="${mode === 'archive' ? figurePath(media.derivedJpgSha256) : 'data:image/jpeg;base64,'+jpg.toString('base64')}" alt="${escape(alt)}"><figcaption>${escape(caption)}</figcaption>
<details><summary>Figure source and permitted use</summary><dl><dt>Asset</dt><dd>${escape(media.assetId)} · ${media.evidenceLevel}</dd><dt>Web license</dt><dd>${media.licenseScope}</dd>
<dt>Source SHA-256</dt><dd>${media.sourceSha256}</dd><dt>Adopted JPG SHA-256</dt><dd>${media.derivedJpgSha256}</dd></dl></details></figure>`).join('\n');
  const faqHtml = faqs.map(({q,a}) => `<h3>${escape(q)}</h3><p>${escape(a)}</p>`).join('\n');
  const graph = articleGraph(titleEn,metaDescriptionEn,canonicalUrl,faqs,dates);
  const relatedLinks = page.relatedLinks;
  const related = relatedLinks.length ? '<nav aria-label="Related buyer guides"><h2>Related buyer guides</h2><ul>'+
    relatedLinks.map(l => '<li><a href="'+escape(l.url)+'">'+escape(l.label)+'</a></li>').join('')+'</ul></nav>' : '';
  const html = (mode:FigureSrcMode) => draftDocument({title:titleEn, description:metaDescriptionEn, canonical:canonicalUrl, graph,
    style:css, engineeringBasis:page.engineeringBasis ?? local.basis, body:`<main><article><h1>${escape(titleEn)}</h1>${articleHtml}${figureHtml(mode)}<section id="faq"><h2>Frequently asked questions</h2>${faqHtml}</section></article>${related}
<p><a href="#project-rfq">Request a ${local.title.toLowerCase()}</a></p><section id="project-rfq"><h2>${local.title}</h2>
<p>${local.prompt}</p>${form}<a href="project-rfq.html?${escape(replay)}#project-rfq">Open project inquiry draft</a></section></main>`});
  const rfqMeta = attachmentMetadata(local.title+' inquiry', local.prompt, canonicalUrl, titleEn, dates);
  const rfqDraftHtml = draftDocument({...rfqMeta, style:css, body:`<main id="project-rfq"><h1>${local.title} inquiry</h1>
<p>${escape(titleEn)}</p><p>Owner ${site} · Project jurisdiction ${routing.projectJurisdiction} · Question ${escape(questionId)} · Draft v${draftVersion} · Artifact ${escape(artifactId)}</p>
${drawings.flatMap(([drawing,label]) => components.map(([key,name]) => `<p class="receipt-option" id="${drawing}-${key}">${name} · ${label}</p>`)).join('')}
<p>Keep this local URL to replay the project conditions.</p>${form}<a href="index.html?${escape(replay)}#project-rfq">Return to the guide</a></main>`});
  const planned = {status:'PLANNED_TICKET_05', source:site === 'GLOBAL' && questionId === 'CS-GEO-041' ? 'B014 / A01' : questionId+' / '+artifactId, draftVersion, footage:'NEED_FOOTAGE', physicalSignOff:'PENDING'} as const;
  const identity = {siteManifest:{...routing, canonicalUrl, questionId, relatedLinks}, hreflangCandidates:candidates, site, canonicalUrl, draftId, draftVersion, workItemId, artifactId, contentHash, questionId, adoptedMedia:figures.map(f => f.media), rfqDraftHtml,
    fourChannelManifest:{web:{status:'READY_LOCAL_DRAFT', file:'index.html', draftVersion},
      studio_configurator:{...planned, owner:'Studio'}, linkedin_sales_pdf:{...planned, owner:'Sales editorial'}, video_16x9_9x16:{...planned, owner:'Video production'}}} as const;
  const archiveHtml = html('archive');
  const files:Record<string,Buffer> = {'index.html':Buffer.from(archiveHtml), 'project-rfq.html':Buffer.from(rfqDraftHtml)};
  for (const [name,value] of Object.entries({'media-lineage':identity.adoptedMedia, 'four-channel-manifest':identity.fourChannelManifest,
    'site-manifest':identity.siteManifest, 'hreflang-candidates':candidates})) files[name+'.json'] = Buffer.from(stableJson(value));
  for (const {media,jpg} of figures) files[figurePath(media.derivedJpgSha256)] = jpg;
  const receipt = finalizeReceipt(files,{siteKey:site, templateSlot:routing.templateSlot, projectJurisdiction:routing.projectJurisdiction, sourceQuestionId:questionId, ownerSite:site, draftId, draftVersion, artifactId, contentHash, verdict:'PASS', releaseWritten:false, externalWrites:0, deliveryMode:'manual'} as const);
  return {pack:{...identity, receipt, html:srcMode === 'archive' ? archiveHtml : html(srcMode)}, files};
}
