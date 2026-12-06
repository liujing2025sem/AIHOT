import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import type postgres from 'postgres';
import type { InterlockDraftRequest } from '@aihot/contracts/studio-interlock';
import { cmaxCatalog, encodeStudioIntentV1, mappingModes, planUhd4kWall, replayCmaxInquiry, type StudioIntentV1 } from '@aihot/contracts/studio-4k-configurator';
import { dryRunInterlockPreflight } from '../interlock/release.ts';
import { draftDocument, finalizeReceipt } from './draft-pack-assembler.ts';
import { articleGraph, attachmentMetadata, type DraftDates } from './studio-interlock-document.ts';
import { assertDraftTargets } from '../interlock/three-site-routing.ts';

const model = cmaxCatalog.cabinets[0];
const catalogVersion = cmaxCatalog.catalogVersion;
const title = 'How many C-MAX-A cabinets cover a 4K UHD picture?';
const previewUrl = 'https://www.chipshow.com/guides/c-max-a-4k-cabinet-layout/';
export const cmaxCatalogClaim = `${model.publicModelName} uses a ${model.wMm}×${model.hMm} mm cabinet at ${model.pitchUm[0]} µm pitch.`;
const json = (value:unknown) => JSON.stringify(value,null,2);
const local = {externalWrites:0, releaseWritten:false} as const;

const style = `
*{box-sizing:border-box}body{max-width:920px;margin:auto;padding:28px clamp(16px,5vw,56px) 48px;color:#142c31;background:#fbfaf6;font:17px/1.55 "Source Sans 3",Arial,sans-serif}
header{color:#27656a;font-size:.82rem;font-weight:700;letter-spacing:.08em;border-bottom:2px solid #25595f;padding-bottom:12px}
h1,h2{line-height:1.12;letter-spacing:-.025em}h1{font:500 clamp(32px,6vw,58px)/1.06 Georgia,serif;max-width:22ch;margin:32px 0 18px}h2{font-size:1.5rem;margin:32px 0 12px}
p{max-width:72ch}figure{margin:24px 0}svg,canvas{width:100%;height:auto;display:block}canvas{aspect-ratio:16/9;touch-action:none}
figcaption,footer{color:#455e60;font-size:.9rem}table{width:100%;border-collapse:collapse}th,td{padding:8px;text-align:left;border-bottom:1px solid #bbc9c7}th{width:40%}
fieldset{margin:16px 0;border:1px solid #a9bcb8;padding:12px;min-width:0}label{display:inline-grid;gap:3px;margin:4px 8px 8px 0;font-weight:bold}
button,select,textarea,.action{font:inherit;padding:8px;border:1px solid #39676a;border-radius:3px}button,.action{display:inline-block;color:white;background:#18575a;cursor:pointer;margin:4px 4px 4px 0}.action{text-decoration:none}button:disabled{opacity:.55;cursor:default}textarea{width:100%}
#notice,#copy-status{white-space:pre-line;overflow-wrap:anywhere}footer{margin-top:32px;padding-top:12px;border-top:1px solid #a9bcb8}[hidden]{display:none!important}
@media print{body{background:white;padding:0;font-size:11pt}h1{font-size:24pt;margin:8pt 0}h2{margin:10pt 0}figure{max-width:15cm;margin:8pt 0}footer{margin-top:12pt}tr,figure{break-inside:avoid}@page{margin:15mm}}`;

let browserAssets:Promise<Record<string,Buffer>> | undefined;
async function buildBrowserAssets() {
  const bundle = await rolldown({input:fileURLToPath(import.meta.resolve('@aihot/contracts/studio-4k-configurator')),platform:'browser'});
  const engine = await bundle.generate({format:'es',minify:true}).finally(()=>bundle.close());
  const names = ['stage-loader.js','stage-3d.js','cabinet_640x480_wall.glb'];
  const assets:Record<string,Buffer> = Object.fromEntries(await Promise.all(names.map(async name =>
    ['assets/'+name, await readFile(new URL('./cmax-assets/'+name,import.meta.url))])));
  assets['assets/intent-engine.js'] = Buffer.from(engine.output[0].code);
  return assets;
}

type Binding = {draftId:string; artifactId:string; workItemId:string; contentHash:string; canonicalUrl:string};
export async function renderCmax4kPack(draftVersion:number, binding?:Binding, dates?:DraftDates) {
  const wall = planUhd4kWall(model,model.pitchUm[0]);
  if (!wall.ok) throw Error('Catalog lacks an integer cabinet matrix');
  const grid = `${wall.columns}×${wall.rows}`, physical = `${wall.wallWMm}×${wall.wallHMm} mm`;
  const native = `${wall.nativeWidthPx}×${wall.nativeHeightPx} px`, target = `${wall.targetWidthPx}×${wall.targetHeightPx}`;
  const size = `${model.wMm}×${model.hMm} mm`, matrix = `${wall.cabinetWidthPx}×${wall.cabinetHeightPx} px`;
  const summary = `${model.publicModelName} · ${size} · ${matrix}/cabinet · ${grid} = ${wall.totalCabinets} cabinets · ${native} · ${physical}`;
  const intentBase = {v:1,catalogVersion,draftVersion,productId:model.productId,pitchUm:model.pitchUm[0],
    wMm:wall.wallWMm,hMm:wall.wallHMm,controller:'novastar',fps:60,bitDepth:8} as const;
  const facts = {product:model.publicModelName, catalogVersion, draftVersion, cabinetWMm:model.wMm,cabinetHMm:model.hMm,
    wall,summary,intentBase};
  const example:StudioIntentV1 = {...intentBase,market:'US',siteV:120,phases:1,mappingMode:mappingModes[0]};
  const encoded = encodeStudioIntentV1(example), inquiry = replayCmaxInquiry(encoded);
  if (!inquiry.ok || inquiry.submittalAllowed) throw Error('Expected a replayable inquiry with an engineering hold');
  const lead = `Each ${size} C-MAX-A P1.25 cabinet carries ${matrix} at a pitch of 1.25 mm. Covering a ${target} UHD picture takes ${wall.columns} columns and ${wall.rows} rows, or ${wall.totalCabinets} cabinets. The assembled wall has ${native}. Center the original picture at native resolution or scale it to fill the display.`;
  const faqs = [{q:'Can I show every UHD source pixel?',a:`Yes. Center the ${target} picture at 1:1 and leave ${wall.cropLeftPx} pixels on each side and ${wall.cropTopPx} above and below it unused.`},
    {q:'What changes when the processor scales to fill?',a:`The processor resamples the entire UHD picture to ${native}, filling the wall while preserving the 16:9 aspect ratio.`},
    {q:'What should I include in a project inquiry?',a:'Choose the project market, supply and mapping mode. Add the available mounting space and playback requirements to your inquiry draft.'}];
  const canonical = binding?.canonicalUrl ?? previewUrl;
  assertDraftTargets('GLOBAL', canonical, []);
  const graph = articleGraph(title,lead,canonical,faqs,dates);
  const diagram = `<figure><svg xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="elevation" width="800" height="450" viewBox="0 0 ${wall.nativeWidthPx} ${wall.nativeHeightPx}"><title id="elevation">${grid} cabinet elevation with centered UHD window</title>
  <defs><pattern id="cells" patternUnits="userSpaceOnUse" width="${wall.cabinetWidthPx}" height="${wall.cabinetHeightPx}"><rect width="100%" height="100%" fill="#183d45"/><path d="M${wall.cabinetWidthPx} 0H0V${wall.cabinetHeightPx}" fill="none" stroke="#9ec5c2" stroke-width="10"/></pattern></defs>
  <rect width="100%" height="100%" fill="url(#cells)"/><rect x="${wall.cropLeftPx}" y="${wall.cropTopPx}" width="${wall.targetWidthPx}" height="${wall.targetHeightPx}" fill="none" stroke="#ffd077" stroke-width="12" stroke-dasharray="36 18"/></svg><figcaption>Front elevation · ${grid} cabinet grid. The gold outline marks the active ${target} UHD window at 1:1.</figcaption></figure>`;
  const rows = [['Target UHD',target+' px'],['Cabinet',size+' · '+matrix],['Actual wall',grid+' = '+wall.totalCabinets+' cabinets'],
    ['Installed dimensions',physical],['Native wall raster',native],['Excess width / height',`+${wall.excessWidthPx} px / +${wall.excessHeightPx} px`],
    ['1:1 center crop / letterbox',`Keep the source intact. Mask ${wall.cropLeftPx} px left and right, ${wall.cropTopPx} px top and bottom.`],
    ['Controller scale to fill','Resample the source to the full native raster.']];
  const table = '<table><caption>4K integer cabinet snap</caption><tbody>'+rows.map(([k,v])=>`<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('')+'</tbody></table>';
  const engineeringBasis = `${model.publicModelName}, catalog ${catalogVersion}, draft ${draftVersion}. Dimensions describe the cabinet array. Confirm mounting clearances and the project supply separately. Cabinet power and weight await verified data.`;
  const html = (heading:string,body:string,options:{scriptSrc?:string; canonical?:string; description?:string; graph?:typeof graph} = {}) =>
    draftDocument({...(options.graph ? {title:heading} : attachmentMetadata(heading, summary, canonical, title, dates)),
      style, engineeringBasis, ...options,
      body:`<header>CHIPSHOW / INDOOR LED ENGINEERING</header><main><h1>${heading}</h1>${body}</main>`});
  const controls = (rfq:boolean) => `<script type="application/json" id="wall-facts">${JSON.stringify(facts)}</script><fieldset id="config" hidden><legend>Project configuration</legend>
  <label>Project market<select id="market"><option value="">Choose a market</option><option>US</option><option>EU</option></select></label>
  <label>Site voltage<select id="siteV"></select></label><label>Phases<select id="phases"></select></label>
  <label>Pixel mapping<select id="mapping"><option value="${mappingModes[0]}">1:1 centered window</option><option value="${mappingModes[1]}">Controller scale to fill</option></select></label>
  ${rfq ? '<p><label for="config-link">Engineering config link</label><input id="config-link" type="url"> <button id="restore">Restore configuration</button></p><p><label for="requirement">Project requirements</label><textarea id="requirement" rows="3"></textarea></p><button id="save" disabled>Save local inquiry draft</button>' : ''}
  <button id="copy" disabled>Copy Engineering Config Link</button><a id="send" class="action" hidden>Send Config to Project Inquiry</a></fieldset>
  <p id="notice" role="status"></p><p id="copy-status" role="status"></p>`;
  const scriptSrc = 'assets/stage-loader.js';
  const index = html(title,`<p id="direct-answer">${lead}</p>${diagram}${table}<h2>Configure the wall</h2>
  <button hidden data-stage-trigger="lazy-3d" aria-controls="stage" aria-expanded="false">Launch 3D Wall Stage (On Demand)</button>
  <div id="stage" hidden><p id="stage-note" role="status">Opening cabinet geometry…</p></div>${controls(false)}
  <a class="action" href="project-rfq.html">Start a project inquiry</a><section id="faq"><h2>Project questions</h2>
  ${faqs.map(f=>`<h3>${f.q}</h3><p>${f.a}</p>`).join('')}</section>`,
    {canonical, description:lead, graph, scriptSrc});
  const rfq = html('Your 4K wall project inquiry',`<p>${summary}</p>${controls(true)}<noscript><p>Download the worksheet and enter your project market, supply and available wall space.</p><a href="project-worksheet.txt" download>Save project inquiry worksheet</a></noscript><a href="index.html">Return to the cabinet guide</a>`,{scriptSrc});
  const assets = await (browserAssets ??= buildBrowserAssets().catch(error => {
    browserAssets = undefined;
    throw error;
  }));
  // Downloads own their bytes so one caller cannot modify subsequent archives.
  const files:Record<string,Buffer> = Object.fromEntries(Object.entries(assets).map(([name,bytes]) => [name,Buffer.from(bytes)]));
  const channels = {
    web:['index.html','project-rfq.html','project-worksheet.txt',...Object.keys(files)],
    studio_configurator:['intent-config.json'],linkedin_sales_pdf:['linkedin-engineering-post.md','sales-one-pager.html'],
    video_16x9_9x16:['video-storyboard-16x9-9x16.json'],
  };
  const manifest = Object.fromEntries(Object.entries(channels).map(([channel,paths])=>[channel,{
    files:paths,facts,status:'LOCAL_DRAFT',evidence:{catalogVersion, cabinetId:model.id,kitId:model.kitId},
  }]));
  const identity = {questionId:'CS-GEO-072',ownerSite:'GLOBAL',canonicalUrl:canonical,deliveryMode:'manual',draftVersion,catalogVersion,
    ...binding, status:binding ? 'REVIEWED_LOCAL_DRAFT':'LOCAL_PREVIEW',
    sites:{GLOBAL:{canonicalUrl:canonical},US:{status:'HOLD',reason:'No US-owned page reviewed for this question.'},
      EU:{status:'HOLD',reason:'No EU-owned page reviewed for this question.'}}, ...local};
  const outputs = {'index.html':index,'project-rfq.html':rfq,'project-worksheet.txt':summary+'\nCatalog '+catalogVersion+' · draft '+draftVersion+'\nMarket:\nSite voltage and phases:\nMapping choice:\nAvailable space:\nPlayback requirements:\n',
    'intent-config.json':json({facts,link:'project-rfq.html?intent='+encoded,...inquiry}),
    'linkedin-engineering-post.md':`# Planning a 4K indoor wall\n\n${lead}\n\n${summary}.\n\n${faqs[0].a} ${faqs[1].a}\n\nCatalog ${catalogVersion} · draft ${draftVersion}. Bring the wall dimensions and mapping choice to your project review.\n`,
    'sales-one-pager.html':html('C-MAX-A P1.25 · 4K wall specification',`<p>${summary}</p>${diagram}${table}`),
    'video-storyboard-16x9-9x16.json':json({facts,formats:[{ratio:'16:9',composition:'Elevation on left, native and target dimensions on right.'},
      {ratio:'9:16',composition:'Keep the full elevation centered above stacked dimension labels.'}],
      shots:[{template:'T7',seconds:[0,8],visual:summary,narration:lead},{template:'T10',seconds:[8,16],visual:'Overlay the centered UHD window, then expand to fill.',narration:faqs[0].a+' '+faqs[1].a}]}),
    'four-channel-manifest.json':json(manifest)};
  for (const [name,content] of Object.entries(outputs)) files[name]=Buffer.from(content);
  const receipt = finalizeReceipt(files,identity);
  return {files,receipt,manifest};
}

export async function compileCmax4kPack(db:postgres.Sql, input:InterlockDraftRequest) {
  const {page,verdict,topicBridge,downgradedClaims} = await dryRunInterlockPreflight(db,input);
  if (!page) return {ok:false,errorCode:verdict.failures[0],verdict,...local} as const;
  const review = page.studio.review;
  if (review.site !== 'GLOBAL' || topicBridge?.questionId !== 'CS-GEO-072')
    return {ok:false,errorCode:'CMAX_TOPIC_MISMATCH',...local} as const;
  const verified = new Set(page.claims.map(claim => claim.text));
  if (downgradedClaims.length || !verified.has(cmaxCatalogClaim) || !review.proposedClaims.includes(cmaxCatalogClaim)
    || review.proposedClaims.some(claim => !verified.has(claim))
    || !review.structuredEvidenceRefs.some(ref => ref.claim === cmaxCatalogClaim && ref.identity === 'SPEC_CATALOG_BOUND' && ref.verificationStatus === 'verified_primary'))
    return {ok:false,errorCode:'UNVERIFIED_SKU_CLAIM',...local} as const;
  const pack = await renderCmax4kPack(input.draftVersion,{draftId:input.draftId,artifactId:review.artifactId,
    contentHash:page.contentHash,workItemId:review.workItemId,canonicalUrl:review.canonicalUrl},page.studio.dates);
  return {ok:true,pack,...local} as const;
}

