import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHIPSHOW_DEFAULT_GEO_PERSONAS, evaluatePersonaSsrIntent, geoPersonaSchema, SSR_B2B_ANCHOR_SETS, classifyChipshowLane, chipshowPageOwnership, evaluateSeoGeoReadiness, formatMicros, parseMicros,
  summarizeGlobalStudioReceipts, type GlobalReceiptAttemptInput, type GlobalReceiptLinks, type SeoGeoDraftAuditInput } from '@aihot/contracts/studio-seo-geo';

test('strategic lanes prioritize tutorials, then operating conditions, then lead defense and component selection', () => {
  for (const text of ['NTCIP variable message sign','交通诱导屏','DOOH']) assert.equal(classifyChipshowLane(text),'defend_lead');
  assert.equal(classifyChipshowLane('digital billboard annual operating costs breakdown'),'blue_ocean');
  assert.equal(classifyChipshowLane('led billboard cost'),'defend_lead');
  assert.equal(classifyChipshowLane('HDPlayer for VMS'),'direct_tutorial');
  for (const text of ['NovaStar VX1000','实机教程']) assert.equal(classifyChipshowLane(text),'direct_tutorial');
  for (const text of ['电费','night dimming','40HQ','water damage','IP67','wide voltage']) assert.equal(classifyChipshowLane(text),'blue_ocean');
  for (const text of ['COB vs MiP','driver IC','general question']) assert.equal(classifyChipshowLane(text),'component_selection');
  for (const domain of ['www.chipshow.com','us.chipshowledusa.com','chipshow.eu']) assert.equal(chipshowPageOwnership('https://'+domain),'own');
  for (const domain of ['unishineled.com','linsnled.com','chipshow.com.example.org','fakechipshow.eu']) assert.equal(chipshowPageOwnership('http://'+domain),'competitor');
  for (const url of ['', 'invalid', 'ftp://chipshow.com','https://private@chipshow.com']) assert.equal(chipshowPageOwnership(url),'unknown');
});

const lead = 'Choose a cabinet rated for the measured load under the installation conditions. Check the mounting surface, the access route and the clearance needed for the receiving card. The drawing specifies 50 mm between the enclosure and the wall to allow service from the side without removing the cabinet.';
const draft: SeoGeoDraftAuditInput = {
  draftId:'d',taskId:'t',version:3,status:'approved',updatedAt:'2026-10-22T08:00:00Z',
  titleEn:'How to specify service clearance for an LED cabinet',titleZh:'检修空间',
  bodyEn:'# Installation\n\n![Cabinet](https://example.org/image)\n\n---\n\n<table><tr><td>spec</td></tr></table>\n\n'+lead.replace('cabinet','[cabinet](https://example.org/guide)')
    +'\n\n## How much clearance is needed?\n\n| Dimension | Clearance |\n|---|---|\n| Rear | 50 mm |\n| Side | 80 mm |',
  metaDescriptionEn:'Check cabinet service clearance against the installation drawing before choosing a wall mount or routing power and data cables.',
  sourceUrl:'https://example.org/guide',sourcePublishedAt:'2026-10-17',existingUrl:'https://www.chipshow.com/guide/',
  keywordHypothesis:'service clearance', evidence:[{claim:'Clearance',quote:'50 mm'},{claim:'Access',quote:'from the side'}],
  figures:[{alt_en:'Side view showing the clearance between the cabinet and the mounting wall',caption_en:'Installation drawing'}],
};
test('answer-first audit produces five transparent scores and exportable source-bound schema', () => {
  const result = evaluateSeoGeoReadiness(draft);
  assert.equal(result.leadWordCount,lead.match(/[a-z]+/gi)!.length);
  assert.deepEqual([result.answerFirst,result.citabilityBlocks,result.onPageHygiene,result.guardrails,result.schemaReadiness],[25,25,20,20,10]);
  assert.equal(result.total,100);
  assert.deepEqual(result.actionItems,[]);
  assert.equal(result.jsonLd['@type'],'TechArticle');
  assert.equal(result.jsonLd.url,draft.existingUrl);
  assert.equal(result.jsonLd.datePublished,draft.sourcePublishedAt);
  assert.equal(result.jsonLd.citation,draft.sourceUrl);
  assert.doesNotMatch(JSON.stringify(result.jsonLd),/AggregateRating|FAQPage|Review/);
  const news = evaluateSeoGeoReadiness({...draft,isNewsBrief:true,sourcePublishedAt:null,existingUrl:'https://example.org/external'});
  assert.equal(news.jsonLd['@type'],'NewsArticle');
  assert.equal(news.jsonLd.dateModified,draft.updatedAt);
  assert.ok(!('datePublished' in news.jsonLd) && !('url' in news.jsonLd));
  const invalid = evaluateSeoGeoReadiness({...draft,sourceUrl:'ftp://example.com',updatedAt:'yesterday',sourcePublishedAt:'2025-02-30',existingUrl:'http://chipshow.com'});
  for (const field of ['url','citation','dateModified','datePublished']) assert.ok(!(field in invalid.jsonLd));
});
test('English hygiene ignores CJK in URLs and blocks schema disclosure for polluted prose', () => {
  for (const [text, flag] of [['Unishine','brandLeak'],['Hemao','brandLeak'],['AIHOT','brandLeak'],['禾茂','brandLeak'],['图纸','cjkLeak']] as const) {
    const result = evaluateSeoGeoReadiness({...draft,bodyEn:lead+' '+text});
    assert.ok(result[flag]);
    assert.ok(result.guardrails < 20);
    assert.equal(result.schemaReadiness,0);
    assert.equal(result.schemaCopyable,false);
    assert.deepEqual(result.jsonLd,{});
  }
  const clean = evaluateSeoGeoReadiness({...draft,bodyEn:lead+' https://example.com/中文路径'});
  assert.ok(clean.schemaCopyable && !clean.cjkLeak);
});
test('audit explains weak prose, missing evidence, and partial marks for structured content', () => {
  const poor = evaluateSeoGeoReadiness({...draft,bodyEn:"In today's fast-paced world everything seems to be changing faster than anyone can reasonably expect.",figures:[],evidence:[]});
  assert.equal(poor.answerFirst,0);
  assert.equal(poor.citabilityBlocks,0);
  assert.ok(poor.actionItems.some(s => s.includes('套话')) && poor.actionItems.some(s => s.includes('引证')));
  for (const [body, structured] of [['1. Inspect\n2. Record',7],['- Power\n- Signals\n- Mount',7],
    ['1. Inspect\n2. Record\n\n- Power\n- Signals\n- Mount',10]] as const) {
    assert.equal(evaluateSeoGeoReadiness({...draft,bodyEn:body,evidence:draft.evidence.slice(1),figures:[]}).citabilityBlocks,structured+6);
  }
});
const links: GlobalReceiptLinks = {draftIds:new Set(['draft']),tasks:new Map([['multi',{state:'received',draftCount:2}],
  ['empty',{state:'waiting',draftCount:0}],['block',{state:'blocked',draftCount:0}]]),
  recommendations:new Map([['made',{taskId:'multi',draftCount:2}],['pitch',{taskId:null,draftCount:0}]])};
function attempt(id:number, subject:string|null, fields:Partial<GlobalReceiptAttemptInput>={}):GlobalReceiptAttemptInput {
  return {receiptId:id,attempt:1,subject,purpose:'studio_generate',service:'fixture',model:null,status:'received',
    cost:'0.100000',currency:'USD',costBasis:'actual',...fields};
}
test('receipt amounts use decimal micro-units, including seventh-digit rounding and large SQL subtotals', () => {
  for (const value of [null,undefined,'','1e2','-1','NaN']) assert.equal(parseMicros(value),null);
  assert.equal(formatMicros(parseMicros(' 99999999999999.9999995 ')!),'100000000000000.000000');
  assert.equal(formatMicros(parseMicros('0.1')!+parseMicros('0.2')!),'0.300000');
});
test('the global ledger partitions every attempt once and exposes the orphan and pipeline denominators', () => {
  const first = attempt(1,'studio-task:multi');
  const result = summarizeGlobalStudioReceipts([first,{...first,cost:'555'},attempt(1,'studio-fragment:multi:2',{attempt:2,cost:'0.2',costBasis:'estimated'}),
    attempt(2,'studio-pitch:made:2',{costBasis:null}), attempt(3,'studio-draft:draft:3'),attempt(4,'studio-revision:draft:1',{purpose:'revision'}),
    attempt(5,'studio-task:empty'),attempt(6,'studio-fragment:block:v1'),attempt(7,'studio-pitch:pitch'),
    attempt(8,'studio-recommendation:unknown'),attempt(9,null,{cost:null}),attempt(10,'studio-draft:missing'),
    attempt(-1,null,{purpose:'editorial_analyze',attemptCount:80000,cost:'2456.000200'}),attempt(-2,null,{purpose:'story_digest',attemptCount:3,cost:null}),
  ],links);
  assert.equal(result.allStudio.attemptCount,11);
  assert.equal(result.draftLinkedStudio.attemptCount,5);
  assert.deepEqual(result.draftLinkedStudio.byCurrency.USD,{actual:'0.300000',estimated:'0.200000',unspecified:'0.100000',total:'0.600000'});
  assert.deepEqual(Object.values(result.orphanStudio.byCategory).map(b=>b.attemptCount),[1,1,2,2]);
  assert.equal(result.orphanStudio.unverifiedAttempts,1);
  assert.equal(result.nonStudioPipeline.attemptCount,80003);
  assert.equal(result.nonStudioPipeline.byPurpose.story_digest.unverifiedAttempts,3);
  assert.equal(result.nonStudioPipeline.byPurpose.editorial_analyze.byCurrency.USD.total,'2456.000200');
  for (const b of [result.allStudio,result.draftLinkedStudio,result.orphanStudio,result.nonStudioPipeline]) {
    for (const a of Object.values(b.byCurrency)) assert.equal(parseMicros(a.actual)!+parseMicros(a.estimated)!+parseMicros(a.unspecified)!,parseMicros(a.total));
  }
  const many = Array.from({length:60}, (_,i)=>attempt(i,'studio-task:'+i));
  const {orphanStudio} = summarizeGlobalStudioReceipts([...many,attempt(60,'studio-task:59')],links);
  assert.equal(orphanStudio.orphanItems.length,50);
  assert.equal(orphanStudio.orphanItems[0].subject,'studio-task:59');
  assert.equal(orphanStudio.byCategory.zero_draft_task.attemptCount,61);
});
test('receipt status preserves the strongest outstanding qualification across currencies', () => {
  const rows: GlobalReceiptAttemptInput[] = [];
  const status = () => summarizeGlobalStudioReceipts(rows,links).allStudio.status;
  assert.equal(status(),'none');
  rows.push(attempt(1,null)); assert.equal(status(),'actual_only');
  rows.push(attempt(2,null,{cost:'0.000000',costBasis:'estimated',currency:'EUR'})); assert.equal(status(),'includes_estimate');
  rows.push(attempt(3,null,{cost:'0.000000',costBasis:null})); assert.equal(status(),'unspecified_basis');
  rows.push(attempt(4,null,{currency:null})); assert.equal(status(),'unverified');
});
test('board UI respects HTTP, clipboard, radius, cost wording and active-filter boundaries', () => {
  const src = ['routes/admin/studio-seo-geo.tsx','features/admin/geo-persona-ssr-card.tsx']
    .map(file => readFileSync(new URL('../apps/web/app/'+file,import.meta.url),'utf8')).join('\n');
  assert.doesNotMatch(src, /@aihot\/backend|packages\/backend|from ['"](?:postgres|pg-boss)|navigator\.clipboard|execCommand|已核对|本稿费用|单篇成本|平均|约|≈|bg-accent text-white/);
  for (const token of src.matchAll(/\brounded(?:-[\w-]+)?\b/g)) assert.match(token[0],/^rounded-(?:mark|control|tile|card|panel|sheet|full|none)$/);
});

test('grounded personas match draft conditions and produce a source-bound offline prompt', () => {
  assert.equal(CHIPSHOW_DEFAULT_GEO_PERSONAS.length, 4);
  for (const persona of CHIPSHOW_DEFAULT_GEO_PERSONAS) {
    assert.deepEqual(geoPersonaSchema.parse(persona), persona);
    assert.doesNotMatch(JSON.stringify(persona), /aihot|unishine|hemao|禾茂/i);
  }
  for (const [persona, body, covered, missing] of [
    [CHIPSHOW_DEFAULT_GEO_PERSONAS[0]!, 'W/M² with night dimming and 500 NITS.', ['power-kwh','night-dimming'], ['ul-fcc-circuit','front-service']],
    [CHIPSHOW_DEFAULT_GEO_PERSONAS[3]!, 'NTCIP controller with camera refresh.', ['vms-protocol','optical-camera'], ['cabinet-tolerance']],
  ] as const) {
    const result = evaluatePersonaSsrIntent({persona, titleEn:'Engineering submittal', bodyEn:body, buyerReactionText:'  '});
    assert.deepEqual(result.coveredConditions.map(c => c.id), covered);
    assert.deepEqual(result.missingConditions.map(c => c.id), missing);
    assert.equal(result.coverageScore, Math.round(100 * covered.length / (covered.length + missing.length)));
    assert.equal(result.ssr, null);
    for (const part of [body, persona.operatingContextEn, persona.budgetAndTariffEn, ...persona.fanOutPromptsEn, ...persona.complianceStandards])
      assert.ok(result.elicitationPrompt.includes(part));
  }
});

test('three anchor sets yield a normalized directional inquiry PMF from bilingual free text', () => {
  const evaluate = (buyerReactionText: string, epsilon = 0.02) => evaluatePersonaSsrIntent({
    persona:CHIPSHOW_DEFAULT_GEO_PERSONAS[0]!, titleEn:'', bodyEn:'', buyerReactionText, epsilon,
  }).ssr!;
  assert.deepEqual(SSR_B2B_ANCHOR_SETS.map(s => s.length), [5,5,5]);
  for (const [reaction, high] of [
    ['Complete 380 W/m2 peak and 135 W/m2 dimmed kWh breakdown with UL 48 and front-service clearance; ready to request BOM, CAD drawing, and formal quote.', true],
    ['Generic marketing fluff missing operating power specs, UL standards, and clearance; cannot submit and will not inquire.', false],
    ['证据齐全，准备索取 BOM/CAD 正式报价', true], ['营销空话，缺工况参数，不询盘', false],
  ] as const) {
    const {pmf, expectedIntent, perSetSimilarities} = evaluate(reaction);
    assert.equal(pmf.length,5);
    assert.ok(pmf.every(p => p >= 0) && Math.abs(pmf.reduce((a,b) => a+b,0)-1) < 1e-9);
    assert.ok(expectedIntent >= 1 && expectedIntent <= 5);
    assert.ok(high ? expectedIntent > 3.4 && pmf[4] > pmf[0] : expectedIntent < 2.6 && pmf[0] > pmf[4], String(expectedIntent));
    const distributions = perSetSimilarities.map(row => {
      assert.equal(row.length,5);
      const min = Math.min(...row);
      const w = row.map((v,i) => v-min+(i === row.indexOf(min) ? 0.02 : 0));
      return w.map(v => v/w.reduce((a,b) => a+b,0));
    });
    assert.equal(distributions.length,3);
    pmf.forEach((p,r) => assert.ok(Math.abs(p-distributions.reduce((s,row) => s+row[r],0)/3) < 1e-9));
  }
  assert.ok(evaluate('!?',0).pmf.every(p => Math.abs(p - 0.2) < 1e-12));
  assert.throws(() => evaluate('quote', -0.1), RangeError);
});
