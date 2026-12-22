import {readFileSync} from 'node:fs';
import {isIP} from 'node:net';
import {load} from 'cheerio';
import {XMLParser} from 'fast-xml-parser';
import type { z } from 'zod';
import type { pitchPlanSchema, pitchType, OperatorFact, EditorialChoices } from '@aihot/contracts/studio-pitch';
import { audit } from '../audit.ts';
import { sql } from '../db.ts';
import { upsertMaterial } from '../content/materials.ts';
import { fetchDetail } from '../sources/web-list.ts';
import { assertCollectEnabled } from '../sources/valve.ts';
import type { SourceRow } from '../sources/types.ts';
import { extractStudioMaterial, studioMaterial } from './studio.ts';
import { config } from '../config.ts';
import {guardedFetch,requireOk,type GuardedFetchOptions,type GuardedResponse} from '../lib/http-fetch.ts';
import {identityKeyForUrl,isBlockedAddress,normalizeUrl} from '../lib/url.ts';
import { redactPitch, type searchPitchMaterials } from './studio-pitch-evidence.ts';
import {SITE} from '@aihot/site';

type Question={id:string;zh:string;en:string;terms:string[]};
type ResearchSource={name:string;url:string;terms:string[]};
export type ResearchReport={state:'complete'|'partial'|'unavailable';queries:string[];imported:number;failures:{url:string;reason:string}[]};
export type ResearchResult={article_ids:string[];report:ResearchReport};

export type Material=Awaited<ReturnType<typeof searchPitchMaterials>>[number]&{existing_page?:boolean};
export type Prep=Omit<Partial<z.infer<typeof pitchPlanSchema>>,'output_type'>&{
  workflow_version?:2;
  model_outcome?:'unknown';pending_receipt_id?:number|null;
  version:number;status:'preparing'|'ready'|'insufficient'|'failed'|'confirmed';question:string;output_type:z.infer<typeof pitchType>;existing_url:string;links:string[];
  started_at:string;finished_at?:string;question_en?:string;keywords?:string[];entities?:string[];materials?:Material[];
  related_pages?:{title:string;url:string}[];blacklist?:{configured:boolean;blocked:number;pending:number};
  research?:ResearchReport;editorial_choices?:EditorialChoices;
  operator_facts?:OperatorFact[];
  scope_options?:{id:string;question:string;includes:string[];omits:string[];subquestion_ids:string[]}[];
  scope?:{original_question:string;question:string;omitted_questions:string[]};
  error?:string;link_errors?:{url:string;reason:string}[];metrics?:{preparation_ms:number|null;replayed?:boolean;replay_ms?:number;confirmation_elapsed_ms?:number;receipts:{id:number;usage:unknown;model:string}[]};
};

type FetchPage=(url:string,options?:GuardedFetchOptions)=>Promise<GuardedResponse>;
type ImportPage=(url:string)=>Promise<string>;
const references=JSON.parse(readFileSync(new URL('../../../../industry/reference-pages.json',import.meta.url),'utf8')) as {topic:string;name:string;url:string;scope:string}[];
const sources=JSON.parse(readFileSync(new URL('../../../../industry/research-sources.json',import.meta.url),'utf8')) as ResearchSource[];
const escape=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

function candidateUrl(value:unknown,base?:string):string|null{
  if(typeof value!=='string')return null;
  const url = URL.parse(value, base);
  if (!url || !normalizeUrl(url.href)) return null;
  const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();
  if(url.username||url.password||host==='localhost'||/\.(?:localhost|internal|local)$/.test(host)||isIP(host)&&isBlockedAddress(host))return null;
  if(/\.(?:pdf|zip|jpg|png|mp4)$/i.test(url.pathname))return null;
  return url.href;
}

function robots(text:string){
  type Rule={pattern:RegExp;length:number;allow:boolean};
  const groups:{agents:string[];rules:Rule[]}[]=[],sitemaps:string[]=[];
  let group:typeof groups[number]|undefined,previousAgent=false;
  for(const line of text.split(/\r?\n/)){
    const match=/^\s*([\w-]+)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(line);if(!match)continue;
    const key=match[1].toLowerCase(),value=match[2];
    if(key==='sitemap'){sitemaps.push(value);continue;}
    if(key==='user-agent'){
      if(!previousAgent){group={agents:[],rules:[]};groups.push(group);}
      group!.agents.push(value.toLowerCase());previousAgent=true;continue;
    }
    previousAgent=false;
    if(group&&value&&['allow','disallow'].includes(key))group.rules.push({pattern:new RegExp('^'+value.split('*').map(escape).join('.*').replace(/\\\$$/,'$')),length:value.length,allow:key==='allow'});
  }
  const crawler=SITE.crawlerName.toLowerCase();
  const ranked=groups.map(group=>({...group,specificity:Math.max(...group.agents.map(agent=>agent==='*'?0:agent&&crawler.includes(agent)?agent.length:-1))}));
  const best=Math.max(-1,...ranked.map(group=>group.specificity));
  const rules=ranked.filter(group=>best>=0&&group.specificity===best).flatMap(group=>group.rules);
  return {sitemaps,allows:(url:string)=>{
    const u=new URL(url),matches=rules.filter(r=>r.pattern.test(u.pathname+u.search)).sort((a,b)=>b.length-a.length||Number(b.allow)-Number(a.allow));
    return matches[0]?.allow??true;
  }};
}

export async function discoverPitchEvidence(questions:readonly Question[],importPage:ImportPage,fetchPage:FetchPage=guardedFetch):Promise<ResearchResult>{
  const report:ResearchReport={state:'unavailable',queries:[],imported:0,failures:[]};
  if(!questions.length)return {article_ids:[],report};
  if (!config.collectEnabled) {
    report.failures.push({url:'',reason:'自动采集尚未启用，已保留命题和现有资料。'});
    return {article_ids:[],report};
  }
  report.queries=[...new Set(questions.map(q=>redactPitch(`${q.en} ${q.terms.join(' ')}`).text.replace(/\[[A-Z]+\]/g,'').trim().slice(0,360)))].slice(0,6);
  const terms=[...new Set(questions.flatMap(q=>q.terms.flatMap(term=>[term.toLowerCase(),...(term.toLowerCase().match(/[a-z]{4,}/g)??[])])))].filter(term=>!['display','displays','screen','screens','with','from','which','what','when'].includes(term));
  const patterns=terms.map(term=>new RegExp((/^[a-z]/.test(term)?'\\b':'')+escape(term)+(/[a-z]$/.test(term)?'(?:s|es)?\\b':''),'i'));
  const score=(text:string)=>patterns.filter(pattern=>pattern.test(text)).length;
  const selected=[...sources].sort((a,b)=>score(b.terms.join(' '))-score(a.terms.join(' '))).slice(0,3);
  const referenceSeeds=references.filter(r=>score(`${r.topic} ${r.name} ${r.scope}`)>0).slice(0,2).map(r=>({name:r.name,url:r.url,terms:[r.topic,r.scope]}));
  const candidates=new Map<string,{url:string;score:number;order:number}>();
  const deadline=Date.now()+26000;
  const fetch=async(url:string)=>{
    const remaining=deadline-Date.now();if(remaining<=0)throw new Error('本轮公开资料检索已到时间上限。');
    return fetchPage(url,{timeoutMs:Math.min(6000,remaining),maxBytes:256*1024,redirectPolicy:'same-origin',maxRedirects:0});
  };
  await Promise.all([...referenceSeeds,...selected].slice(0,4).map(async(source,order)=>{
    const seed=candidateUrl(source.url);if(!seed)return;
    try{
      const origin=new URL(seed).origin,robotUrl=new URL('/robots.txt',origin).href;
      const response=await fetch(robotUrl);
      if(![200,404].includes(response.status))throw new Error(`robots.txt 返回 ${response.status}，已停止该来源采集。`);
      if(response.status===200&&/<(?:!doctype\s+html|html|head|body)\b/i.test(response.text()))throw new Error('robots.txt 返回了网页，未确认采集规则，已停止该来源。');
      const policy=robots(response.status===200?response.text():'');
      if(!policy.allows(seed))throw new Error('该来源的采集规则不允许读取此入口。');
      const page=requireOk(await fetch(seed)),base=page.url;
      if(new URL(base).hostname.replace(/^www\./,'')!==new URL(seed).hostname.replace(/^www\./,''))throw new Error('入口跳转到不同来源，未继续抓取。');
      const add=(value:unknown,label:string)=>{
        const url=candidateUrl(typeof value==='string'?value.replace(/&amp;/g,'&'):value,base);if(!url||new URL(url).origin!==new URL(base).origin||!policy.allows(url))return;
        let pathname:string;try{pathname=decodeURIComponent(new URL(url).pathname);}catch{return;}
        const relevance=score(`${label} ${pathname}`);if(!relevance)return;
        const key=normalizeUrl(url)!,old=candidates.get(key);
        if(!old||relevance>old.score)candidates.set(key,{url,score:relevance,order});
      };
      const $=load(page.text());
      $('a[href]').each((_i,node)=>add($(node).attr('href'),$(node).text()));
      if(referenceSeeds.some(r=>r.url===source.url))add(base,`${source.name} ${source.terms.join(' ')}`);
      if([...candidates.values()].filter(c=>c.order===order).length>=2)return;
      const sitemap=policy.sitemaps.map(url=>candidateUrl(url,base)).find(url=>url&&new URL(url).origin===new URL(base).origin)??new URL('/sitemap.xml',base).href;
      if(!policy.allows(sitemap))return;
      const xml=requireOk(await fetch(sitemap));
      const parser=new XMLParser({ignoreAttributes:true,processEntities:false});
      const parsed=parser.parse(xml.text());
      const items=parsed?.urlset?.url;
      if(items)for(const item of (Array.isArray(items)?items:[items]).slice(0,500))add(item?.loc,'');
      const children=parsed?.sitemapindex?.sitemap;
      if(children){
        const priority=(url:string)=>/pages?(?:[-_.\/]|$)/i.test(new URL(url).pathname)?3:/posts?(?:[-_.\/]|$)/i.test(new URL(url).pathname)?2:/products?(?:[-_.\/]|$)/i.test(new URL(url).pathname)?1:0;
        const childUrls=[...new Set((Array.isArray(children)?children:[children]).slice(0,500).map(item=>candidateUrl(item?.loc,base)).filter((url):url is string=>!!url&&new URL(url).origin===new URL(base).origin&&policy.allows(url)&&!/(?:users?|authors?|tags?|categor(?:y|ies))(?:[-_.\/]|$)/i.test(new URL(url).pathname)))];
        for(const child of childUrls.sort((a,b)=>priority(b)-priority(a)).slice(0,2)){
          const detail=parser.parse(requireOk(await fetch(child)).text());
          for(const item of (Array.isArray(detail?.urlset?.url)?detail.urlset.url:[detail?.urlset?.url]).slice(0,500))add(item?.loc,'');
        }
      }
    }catch(error){report.failures.push({url:seed,reason:error instanceof Error?error.message.slice(0,180):'公开目录读取未完成'});}
  }));
  const results=await Promise.all([...candidates.values()].sort((a,b)=>b.score-a.score||a.order-b.order||a.url.localeCompare(b.url)).slice(0,4).map(async({url})=>{
    try{return await importPage(url);}
    catch(error){report.failures.push({url,reason:error instanceof Error?error.message.slice(0,180):'资料正文未取得'});return null;}
  }));
  const article_ids=[...new Set(results.filter((id):id is string=>!!id))];
  report.imported=article_ids.length;report.state=report.imported?(report.failures.length?'partial':'complete'):'unavailable';
  if(!report.imported&&!report.failures.length)report.failures.push({url:'',reason:'已检查公开目录，暂未找到与这道买家问题相关的可读资料。'});
  return {article_ids,report};
}

// Only the operator path may repair an incomplete cached article via studio extraction.
// Automated research keeps the original source and never reuses empty content as evidence.
export async function importLink(url: string, actor: string, mode: 'operator' | 'discovery' = 'operator') {
  const automatic = mode === 'discovery';
  const target = normalizeUrl(url);
  if (!target) throw new Error('资料链接须为有效的网页地址。');
  // Release feeds can bind one section per article. Prefer that exact identity over the whole page.
  const section = identityKeyForUrl(url, { keepFragment: true });
  const page = identityKeyForUrl(url);
  const alternate = new URL(target);
  if (!alternate.pathname.endsWith('/')) alternate.pathname += '/';
  const aliases = new Set([url, target, alternate.href]);
  const [existing] = await sql<{ id: string; title: string; source_id: string }[]>`
    SELECT id,title,source_id FROM articles
    WHERE identity_key IN (${section},${page}) OR url=ANY(${[...aliases]})
    ORDER BY (identity_key=${section}) DESC,(url=${url}) DESC,(identity_key=${page}) DESC,discovered_at,id
    LIMIT 1`;
  const hostname = new URL(url).hostname;
  if (existing && (automatic || existing.title !== hostname)) {
    let material = await studioMaterial(existing.id);
    if (!automatic && !material?.body_text) {
      assertCollectEnabled();
      await extractStudioMaterial(existing.id, actor);
      material = await studioMaterial(existing.id);
    }
    if (material?.body_text?.trim()) return existing.id;
    if (!automatic) throw new Error('该资料正文暂未取得，未记为可用证据。');
  }

  assertCollectEnabled();
  const reuse = automatic && existing;
  const sourceId = reuse ? reuse.source_id : automatic ? 'studio-reference-pages' : 'studio-operator-links';
  if (!reuse) await sql`
    INSERT INTO sources(id,name,kind,config,tier,participation_mode,first_party,enabled)
    VALUES(${sourceId},${automatic ? '参考资料' : '运营提供'},'web_list',${sql.json({detail:{titleSelector:'h1'}})},'T2','isolated',false,false)
    ON CONFLICT(id) DO UPDATE SET config=sources.config||EXCLUDED.config`;
  const [source] = await sql<SourceRow[]>`SELECT * FROM sources WHERE id=${sourceId}`;
  const result = await fetchDetail(url, automatic ? { ...source, config: { ...source.config, url: undefined } } : source,
    { title: true, date: true, body: true, summary: false }, automatic ? 0 : undefined);
  if (!result.body?.text) throw new Error(automatic
    ? '已发现链接，但本轮未取得可读正文。可以继续自动查找其他资料。'
    : '当前抽取器没有取得可读正文，请补充可访问的网页版资料。');
  const saved = await upsertMaterial({
    sourceId, url, title: reuse ? reuse.title : result.title || hostname, bodyText: result.body.text,
    bodyHtml: result.body.html, bodyStatus: 'ok', publishedAt: result.publishedAt,
    publicationTime: result.publicationTime, via: 'studio-pitch', backfill: 'operator-reference',
  });
  await audit(actor, 'studio.material.extract', `content:${saved.articleId}`,
    automatic ? '自动发现公开链接，复用正文抽取' : '运营提供链接，复用正文抽取', null, { state: 'ok', via: 'studio-pitch' });
  return saved.articleId;
}
