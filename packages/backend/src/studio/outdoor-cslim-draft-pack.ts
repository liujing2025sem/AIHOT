import type postgres from 'postgres';
import sharp from 'sharp';
import { escapeUTF8 as escape } from 'entities';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
import { marketSupply } from '@aihot/contracts/studio-4k-configurator';
import { electricalBasis, evaluateOutdoorBrightnessOption, outdoorArtifacts, outdoorCatalog,
  type OutdoorMarket } from '@aihot/contracts/studio-outdoor-eval';
import type { InterlockDraftRequest, StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import { dryRunInterlockPreflight } from '../interlock/release.ts';
import { assertDraftTargets, csmSovereigntyFailures } from '../interlock/three-site-routing.ts';
import { hygieneFailures } from '../geo-gate/hygiene.ts';
import { draftDocument, finalizeReceipt, zipDraftFiles } from './draft-pack-assembler.ts';
import { articleGraph, attachmentMetadata, type AdoptedFigure, type DraftDates } from './studio-interlock-document.ts';
import { dimensionsSvg, energySvg, rearSealing, salesPdf, tonalSamples } from './outdoor-cslim-artwork.ts';

const [high, normal] = outdoorCatalog.cabinets;
const {catalogVersion} = outdoorCatalog;
const range = (nits:readonly number[]) => nits.map(n => n.toLocaleString('en-US')).join('–')+' nit';
const highRange = range(high.lamps[0].nitsRange), normalRange = range(normal.lamps[0].nitsRange);
export const outdoorCatalogClaim = `The C-Slim P6.67 ${high.wMm}×${high.hMm}×${high.dMm} mm cabinet has separate ${normalRange} and ${highRange} catalog configurations.`;
const local = {externalWrites:0, releaseWritten:false} as const;
export const outdoorGlobalHold = {siteKey:'GLOBAL', host:CHIPSHOW_SITES.GLOBAL.canonicalHost, status:'HOLD_REGIONAL_SPLIT',
  note:'Select the US or EU project jurisdiction before evaluating the site supply and electricity costs.',
  destinations:{US:CHIPSHOW_SITES.US.canonicalHost,EU:CHIPSHOW_SITES.EU.canonicalHost}, ...local} as const;

const style = `*{box-sizing:border-box}html{background:#fbfaf6;color:#203c3e;font:17px/1.55 "Source Sans 3",Arial,sans-serif}
body{max-width:58rem;margin:auto;padding:1.3rem clamp(1rem,5vw,4rem) 3rem}header{padding:.6rem 0;border-bottom:2px solid #365957;font-size:.84rem;letter-spacing:.09em}
h1{font:normal clamp(2.1rem,5vw,3.4rem)/1.06 Georgia,serif;max-width:22ch;margin:1.5rem 0 1rem}h2{font-size:1.45rem;margin:1.8rem 0 .5rem}h3{font-size:1.08rem}
#direct-answer{max-width:65ch}table{width:100%;border-collapse:collapse;table-layout:fixed}td,th{text-align:left;vertical-align:top;border-bottom:1px solid #bdc9c5;padding:.55rem .3rem}
fieldset{min-width:0;margin:1rem 0;border:1px solid #a0b2a9;padding:1rem}label{cursor:pointer}fieldset input{accent-color:#315e54}
.choice{display:none}.choice a,.download{display:inline-block;background:#21584e;color:white;padding:.55rem .85rem;border-radius:3px}
#std:checked~.normal,#high-bright:checked~.bright{display:block}.badge{display:inline-block;color:#733512;background:#fae4ce;padding:.15rem .45rem;font-size:.9rem}
img{display:block;max-width:100%;height:auto}figure{margin:1.4rem 0}figcaption,footer{font-size:.88rem}footer{margin-top:2rem;padding-top:.7rem;border-top:1px solid #a5b5b0}a{color:#15554c}
.rfq-option{display:none}.rfq-option:target{display:block}textarea{display:block;width:100%;min-height:6rem;font:inherit}
@media(max-width:430px){body{font-size:1rem}td,th{overflow-wrap:anywhere}fieldset label{margin-right:.2rem}}
@media print{body{max-width:none}button,.download,nav{display:none}}`;
const script = `for (const input of document.querySelectorAll('[name="brightness"]')) {
  input.addEventListener('change', () => { document.getElementById('selection').textContent = input.dataset.summary; });
}
for (const label of document.querySelectorAll('[data-js-notes]')) {
  label.hidden = false;
}
for (const button of document.querySelectorAll('[data-save]')) {
  button.hidden = false;
  button.addEventListener('click', () => {
    const panel = button.closest('section');
    const text = panel.querySelector('pre').textContent + '\\nProject requirements\\n' + panel.querySelector('textarea').value;
    const url = URL.createObjectURL(new Blob([text], {type:'text/plain'}));
    const a = document.createElement('a');
    a.href = url; a.download = panel.id + '-project-request.txt'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}`;
const json = (value:unknown) => JSON.stringify(value,null,2);
type Binding = Pick<StudioInterlockReview,'workItemId'|'artifactId'|'canonicalUrl'|'csmManagedPaths'> & {draftId:string; contentHash:string};
type Economics = Pick<Parameters<typeof evaluateOutdoorBrightnessOption>[0],'asOf'|'avgPowerW'|'tariffSample'>;
type ReviewedOverlay = {articleHtml:string; figures:readonly AdoptedFigure[]};

export async function renderOutdoorCslimPack(market:OutdoorMarket, draftVersion:number, binding?:Binding, dates?:DraftDates, highEconomics:Economics = {}, reviewed?:ReviewedOverlay) {
  const host = CHIPSHOW_SITES[market].canonicalHost;
  const canonical = binding?.canonicalUrl ?? `https://${host}/guides/c-slim-outdoor-brightness/`;
  assertDraftTargets(market,canonical,[],binding?.csmManagedPaths);
  const questionId = 'CS-GEO-051-'+market;
  const {hz,volts} = marketSupply[market], {standards,currency} = electricalBasis[market];
  const basis = `Project service ${volts.map(v => v+'V').join(' / ')} at ${hz}Hz. Review against ${standards.join(' / ')}. Use the project tariff in ${currency} per kWh.`;
  const title = market === 'US' ? 'Which brightness fits a US outdoor sign?' : 'Which brightness fits an EU outdoor display?';
  const lead = `Compare the two C-Slim P6.67 cabinets against the sunlight at your ${market} site and the hours the display will run. The ${highRange} option requires a power supply review before a formal quote. Bring the site voltage, phase arrangement and electricity tariff so engineering can assess the installation and estimate its running cost.`;
  const faqs = [{q:'What should I bring to the power review?', a:'Bring a supply drawing, photos of the viewing direction and a daily operating schedule. Identify how the site feed will supply the cabinet input.'},
    {q:'How is annual electricity cost calculated?', a:'Multiply average cabinet power in kilowatts by operating hours per year and the local energy rate. Use a dated bill for the project site.'},
    {q:'Which records confirm availability and approvals?', a:'Request a dated C-Slim local warehouse inventory record for the exact cabinet revision. Ask for the matching conformity documents when preparing the project submittal.'}];
  const header = `<header>CHIPSHOW &nbsp; / &nbsp; ${market} PROJECT ENGINEERING</header>`;
  const html = (name:string, description:string, body:string) => draftDocument({...attachmentMetadata(name,description,canonical,title,dates),
    style, engineeringBasis:basis, scriptSrc:'brightness.js', body:header+'<main><h1>'+escape(name)+'</h1>'+body+'</main>'});
  const options = ([{variantId:normal.id,lamp:'std'},{variantId:high.id,lamp:'high-bright'}] as const).map(selection => {
    const result = evaluateOutdoorBrightnessOption({market, siteV:volts[0], phases:1, ...selection, ...(selection.lamp === 'high-bright' && highEconomics)});
    if (!result.ok) throw Error(result.gates.join(', '));
    const intent = {siteKey:market,...selection,psuReviewRequired:result.psuReviewRequired,catalogVersion,draftVersion};
    return {result,intent,label:range(result.option.nitsRange),name:selection.lamp === 'std' ? 'Standard' : 'High-bright'};
  });
  const [std,bright] = options;
  const costLine = bright.result.tco.currencyAmountHidden ? 'Awaiting measured power and a current site tariff.'
    : `${currency} ${bright.result.tco.tcoAmount!.toFixed(2)} per cabinet per year.`;
  const table = `<table><thead><tr><th>Cabinet option</th><th>Whole-screen brightness</th><th>Power review</th></tr></thead><tbody>${options.map(o =>
    `<tr><th scope="row">${o.name}</th><td>${o.label}</td><td>${o.result.psuReviewRequired ? '<span class="badge">PSU engineering review required</span>' : 'Standard power supply'}</td></tr>`).join('')}</tbody></table>`;
  const worksheet = (o:typeof std) => Object.entries(o.intent).map(([key,value]) => key+' = '+value).join('\n')+
    '\nBrightness = '+o.label+'\nReview = '+(o.result.psuReviewReason ?? 'Standard cabinet')+'\n';
  const toggle = `<fieldset><legend>Choose a cabinet for your inquiry</legend>${options.map((o,i) =>
    `<input type="radio" name="brightness" id="${o.intent.lamp}" data-summary="${o.name} selected." ${i===0?'checked':''}><label for="${o.intent.lamp}">${o.name}</label> `).join('')}
    <output aria-live="polite" id="selection"></output>${options.map(o => `<div class="choice ${o.intent.lamp==='std'?'normal':'bright'}"><p>${o.label}. ${o.result.psuReviewReason ?? 'Record the daytime viewing conditions for this option.'}</p><a href="project-rfq.html#${o.intent.lamp}">Prepare ${market} project inquiry</a></div>`).join('')}</fieldset>`;
  const reviewedFigures = (reviewed?.figures ?? []).map(f => ({file:`figures/${f.media.derivedJpgSha256}.jpg`, alt:f.alt, caption:f.caption, jpg:f.jpg, evidenceLevel:f.media.evidenceLevel}));
  const reviewedNotesHtml = reviewed
    ? `<section id="approved-project-notes"><h2>Project review guidance</h2>${reviewed.articleHtml.replace(/\s+id="direct-answer"/g, '')}${reviewedFigures.map(f =>
      `<figure${f.evidenceLevel === 'schematic' ? ' data-evidence-kind="schematic"' : ''}><img src="${escape(f.file)}" alt="${escape(f.alt)}"><figcaption>${escape(f.caption)}</figcaption></figure>`).join('')}</section>`
    : '';
  const index = draftDocument({title,description:lead,canonical,graph:articleGraph(title,lead,canonical,faqs,dates),style,engineeringBasis:basis,scriptSrc:'brightness.js',
    body:header+`<main><h1>${title}</h1><p id="direct-answer">${lead}</p><h2>Compare cabinet options</h2>${table}${toggle}
    <h2>Inspect the rear seal</h2><figure data-evidence-kind="schematic"><img src="rear-sealing-r4.svg" width="540" height="224" alt="Rear cover separated from its seal and cabinet cavity"><figcaption>Rear sealing schematic. Request spray-test footage for the selected cabinet revision.</figcaption></figure>
    <h2>Cabinet dimensions</h2><img src="geometry-r5.svg" width="520" height="190" alt="960 by 960 millimetre face and 90 millimetre depth">
    <h2>High-bright annual electricity cost</h2><p id="annual-cost">${costLine}</p>${reviewedNotesHtml}<section id="faq"><h2>Project questions</h2>${faqs.map(f=>'<h3>'+f.q+'</h3><p>'+f.a+'</p>').join('')}</section></main>`});
  const rfq = html(market+' outdoor project inquiry','Prepare a project request for the selected cabinet.',
    '<nav aria-label="Cabinet option">'+options.map(o=>`<a href="#${o.intent.lamp}">${o.name}</a>`).join(' · ')+'</nav>'+
    options.map(o=>`<section id="${o.intent.lamp}" class="rfq-option"><h2>${o.name} · ${o.label}</h2><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escape(worksheet(o))}</pre>
    <label data-js-notes hidden>Site supply, operating hours and viewing conditions<textarea></textarea></label><button type="button" data-save hidden>Save completed request</button>
    <noscript><p>JavaScript is disabled. Download the editable project worksheet below and add your site details before sending it.</p></noscript>
    <p><a class="download" download href="${o.intent.lamp}-worksheet.txt">Download editable project worksheet</a></p></section>`).join('')+'<a href="index.html">Return to brightness comparison</a>');
  const sections = [{heading:'Brightness by cabinet',lines:options.map(o=>o.name+'   /   '+o.label+'   /   '+o.intent.variantId)},
    {heading:'High-bright engineering review',lines:['Confirm the power supply and project feed before a formal quote.',
      'Bring the service drawing, viewing direction and operating hours.']},
    {heading:'Annual electricity estimate',lines:[costLine,'Use measured average cabinet power and a dated local energy tariff.']},
    {heading:'Project basis',lines:[volts.join(' / ')+' V at '+hz+' Hz. '+standards.join(' / ')+'.',currency+' per kWh. Catalog '+catalogVersion+' / draft '+draftVersion]}];
  const facts = {siteKey:market,questionId,catalogVersion,draftVersion,options:options.map(o=>o.intent)};
  const files:Record<string,Buffer> = {};
  const outputs = {'index.html':index,'project-rfq.html':rfq,'brightness.js':script,'rear-sealing-r4.svg':rearSealing,
    'geometry-r5.svg':dimensionsSvg(high.wMm,high.hMm,high.dMm),'tco-chart-r2.svg':energySvg(costLine),
    'llms-entry.txt':title+'\n'+canonical+'\n'+lead+'\n'+basis,
    'sales-one-pager.html':html(market+' outdoor cabinet sales brief',lead,table+'<p>'+costLine+'</p><p>'+faqs[0].a+'</p>'),
    'linkedin-engineering-post.md':`# Selecting a cabinet for ${market === 'EU' ? 'an EU' : 'a US'} outdoor display\n\n${lead}\n\n${normalRange} is the standard option. ${bright.result.psuReviewReason} Bring the site supply drawing to your project review.\n${canonical}\n`,
    'video-storyboard-16x9-9x16.json':json({...facts,formats:[{ratio:'16:9',layout:'Place the cabinet and captions side by side.'},{ratio:'9:16',layout:'Place captions below the cabinet.'}],
      shots:[{template:'T4',caption:market+' outdoor display · '+normalRange+' or '+highRange},{template:'T5',visual:'rear-sealing-r4.svg',caption:'Rear seal schematic',liveFootage:'NEED_SPRAY_FOOTAGE'},
        {template:'T10',caption:bright.result.psuReviewReason},{template:'T10',caption:costLine}],electricalBasis:basis})};
  for (const [name,data] of Object.entries(outputs)) files[name]=Buffer.from(data);
  for (const o of options) files[o.intent.lamp+'-worksheet.txt']=Buffer.from(worksheet(o)+'\nSite voltage and phases:\nOperating hours:\nTariff and bill date:\nViewing direction:\n');
  files['sales-card.pdf']=salesPdf(market+' outdoor cabinet evaluation',sections);
  files['tco-chart-r2@2x.png']=await sharp(files['tco-chart-r2.svg'],{density:144}).png().toBuffer();
  for (const figure of reviewedFigures) files[figure.file]=figure.jpg;
  const targets = Object.keys(files);
  assertDraftTargets(market,canonical,targets,binding?.csmManagedPaths);
  const pathFailures = csmSovereigntyFailures([],canonical,binding?.csmManagedPaths,false,targets);
  if (pathFailures.length) throw Error(pathFailures[0]);
  for (const [name,bytes] of Object.entries(files)) {
    if (/\.(?:png|jpe?g|webp)$/i.test(name)) continue;
    const failures = hygieneFailures(bytes.toString(),market);
    if (failures.length) throw Error(name+' '+failures.join(', '));
  }
  const artifact = (id:keyof typeof outdoorArtifacts, file:string) => ({id,file,dependsOn:[outdoorArtifacts[id]],
    version:outdoorArtifacts[id]==='geometry' ? bright.result.tco.geometryHash : bright.result.tco.tcoTariffHash});
  const manifest = {
    web:{...facts,files:['index.html','llms-entry.txt','geometry-r5.svg','rear-sealing-r4.svg','tco-chart-r2.svg','tco-chart-r2@2x.png',...reviewedFigures.map(f=>f.file)],
      artifacts:[artifact('geometry_r5','geometry-r5.svg'),artifact('rear_sealing_r4','rear-sealing-r4.svg'),artifact('body_tco_numbers','index.html#annual-cost'),
        artifact('tco_chart_r2','tco-chart-r2.svg'),artifact('tco_chart_r2','tco-chart-r2@2x.png')],tonalSamples,liveSprayTest:'NEED_SPRAY_FOOTAGE'},
    studio_configurator:{...facts,files:['project-rfq.html','brightness.js',...options.map(o=>o.intent.lamp+'-worksheet.txt')],dependsOn:['geometry']},
    linkedin_sales_pdf:{...facts,files:['linkedin-engineering-post.md','sales-one-pager.html','sales-card.pdf'],
      artifacts:[artifact('sales_card_pdf','sales-card.pdf'),artifact('body_tco_numbers','sales-one-pager.html')]},
    video_16x9_9x16:{...facts,files:['video-storyboard-16x9-9x16.json'],artifacts:[artifact('video_tco_captions','video-storyboard-16x9-9x16.json')],status:'STORYBOARD'}};
  files['four-channel-manifest.json']=Buffer.from(json(manifest));
  const receipt = finalizeReceipt(files,{...binding,...facts,canonicalUrl:canonical,ownerSite:market,deliveryMode:'manual',global:outdoorGlobalHold,
    status:binding ? 'REVIEWED_LOCAL_DRAFT' : 'LOCAL_PREVIEW',preflight:options.map(o=>({intent:o.intent,gaps:o.result.gaps,gates:o.result.gates})),...local});
  return {files,manifest,receipt,archive:zipDraftFiles(files)};
}

export async function compileOutdoorCslimPack(db:postgres.Sql,input:InterlockDraftRequest, requestedMarket?:OutdoorMarket) {
  const {page,verdict,topicBridge,downgradedClaims} = await dryRunInterlockPreflight(db,input);
  if (!page) return {ok:false,errorCode:verdict.failures[0],verdict,...local} as const;
  const review = page.studio.review, market = review.site;
  if (market === 'GLOBAL' || (requestedMarket && market !== requestedMarket) || review.projectJurisdiction !== market
    || review.contentScope !== market || topicBridge?.questionId !== 'CS-GEO-051-'+market)
    return {ok:false,errorCode:'OUTDOOR_TOPIC_MISMATCH',...local} as const;
  const verified = new Set(page.claims.map(c=>c.text));
  if (downgradedClaims.length || !review.proposedClaims.includes(outdoorCatalogClaim) || review.proposedClaims.some(c=>!verified.has(c))
    || !review.structuredEvidenceRefs.some(r=>r.claim===outdoorCatalogClaim && r.identity==='SPEC_CATALOG_BOUND' && r.verificationStatus==='verified_primary'))
    return {ok:false,errorCode:'UNVERIFIED_SKU_CLAIM',...local} as const;
  const pack = await renderOutdoorCslimPack(market,input.draftVersion,{draftId:input.draftId,artifactId:review.artifactId,workItemId:review.workItemId,
    canonicalUrl:review.canonicalUrl,contentHash:page.contentHash,csmManagedPaths:review.csmManagedPaths},page.studio.dates,{},{
    articleHtml:page.articleHtml, figures:page.figures,
  });
  return {ok:true,pack,...local} as const;
}

