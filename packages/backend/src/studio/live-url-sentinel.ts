import { ACTIVE_PACK } from '@aihot/site/pack';
import { load } from 'cheerio';
import { z } from 'zod';
import { guardedFetch } from '../lib/http-fetch.ts';
import { belongsToSite, type Site } from '@aihot/contracts/geo-v4';

const markets = new Map<string, string>(ACTIVE_PACK.slot1Identity.ownedSites.map(s => [
  s.canonicalHost,
  s.releaseKey === 'GLOBAL' ? 'MAIN' : s.releaseKey,
]));
export const targetSchema = z.object({
  url:z.url().refine(raw => {
    const u=new URL(raw);
    return u.protocol==='https:' && markets.has(u.hostname) && !u.username && !u.password && !u.port &&
      !/^\/(?:[a-z]{2}(?:[-_][a-z]{2,4})?|csm-sitemap\.xml|4edaa026)(?:\/|$)/i.test(decodeURIComponent(u.pathname));
  }, ACTIVE_PACK.slot4Editorial.liveSentinelSiteErrorEn),
  state:z.enum(['live','planned','discovery']), expectIndex:z.boolean().optional(), expectSchema:z.boolean().optional(),
}).strict();
export type Target=z.infer<typeof targetSchema>;

export async function captureAuditPage(site:Site,url:string,read=guardedFetch) {
  const check=(u:URL)=>{
    if(u.protocol!=='https:' || !belongsToSite(u.href,site))throw new RangeError('网址不在本站采集范围');
  };
  check(new URL(url));
  let redirects=0;
  const r=await read(url,{maxBytes:2097152,timeoutMs:20000,maxRedirects:1,redirectPolicy:'same-origin',
    validateRedirect:next=>{check(next);redirects++;}});
  return {html:r.text(),capture:{status:r.status,finalUrl:r.url,redirects,robots:r.headers.get('x-robots-tag'),contentType:r.headers.get('content-type')}};
}

function isSchema(value:unknown):boolean {
  if (Array.isArray(value)) return value.some(isSchema);
  if (!value || typeof value!=='object') return false;
  return ('@type' in value && !!value['@type']) || ('@graph' in value && isSchema(value['@graph']));
}
export async function probe(target:Target, get:typeof fetch=fetch) {
  const issues:string[]=[];
  const {url,state}=target;
  let status:number|null=null, canonical:string|null=null, title:string|null=null;
  const observedAt=new Date().toISOString();
  try {
    const res=await get(url,{redirect:'manual',signal:AbortSignal.timeout(20000)});
    status=res.status;
    if (status!==200) {
      issues.push('HTTP_'+status);
      await res.body?.cancel();
    } else {
      const html=await res.text();
      if (state==='discovery') {
        if (!res.headers.get('content-type')?.includes('text/plain') || !html.trim() || /^\s*</.test(html)) issues.push('DISCOVERY_CONTENT');
      } else {
        const $=load(html);
        const links=$('link[rel~="canonical" i]');
        canonical=links.first().attr('href') ?? null;
        if (links.length!==1 || canonical!==url) issues.push('CANONICAL');
        title=$('title').first().text().trim();
        const robots=[res.headers.get('x-robots-tag'),...$('meta[name="robots" i],meta[name="googlebot" i]').map((_,e)=>$(e).attr('content')??'').get()].join(' ');
        if ((target.expectIndex??true)===/\b(noindex|none)\b/i.test(robots)) issues.push('ROBOTS');
        const schemas=$('script[type="application/ld+json"]').map((_,e)=>$(e).text()).get();
        if ((target.expectSchema??true) && !schemas.some(raw=>{
          try { return isSchema(JSON.parse(raw)); } catch (error) { if (error instanceof SyntaxError) return false; throw error; }
        })) issues.push('SCHEMA');
        $('script,style,template,noscript,svg,[hidden]').remove();
        const visible=title+' '+$('body').text().replace(/\s+/g,' ');
        if (/\p{Script=Han}/u.test(visible)) issues.push('CJK');
        const market=markets.get(new URL(url).hostname);
        // Public articles can cite a PSU's 240 V laboratory test, and EMC can mean electronic message center.
        const foreign=market==='US' ? /\b(?:CE|EN\s*55032|UKCA|230\s*(?:\/\s*400\s*)?V|400\s*V|50\s*Hz)\b/i :
          market==='EU' ? /\b(?:UL\s*48|FCC|(?:120|208|277)\s*V|60\s*Hz)\b/i : null;
        if (foreign?.test(visible)) issues.push('REGION');
      }
    }
  } catch (error) {
    if (error instanceof Error && ['TimeoutError','AbortError'].includes(error.name)) issues.push('TIMEOUT');
    else if (error instanceof TypeError) issues.push('NETWORK_ERROR');
    else throw error;
  }
  return {url,state,status,observedAt,canonical,title,issues};
}
