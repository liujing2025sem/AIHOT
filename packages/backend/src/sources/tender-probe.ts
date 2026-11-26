import { load } from 'cheerio';
import { z } from 'zod';
import { parseNoticeClauses, tenderPortals } from '@aihot/contracts/tender-notice';
import { guardedFetch, requireOk } from '../lib/http-fetch.ts';
import { assertCollectEnabled } from './valve.ts';

const inputSchema = z.discriminatedUnion('mode', [
  z.object({mode:z.literal('offline'), text:z.string().min(1).max(250_000)}).strict(),
  z.object({mode:z.literal('online'), portal:z.enum(tenderPortals), url:z.url().max(2000), confirmed:z.literal(true)}).strict(),
]);
const origins = {
  'TED':['https://ted.europa.eu'], 'Find a Tender':['https://www.find-tender.service.gov.uk'],
  'SAM.gov':['https://sam.gov'], 'Oregon Metro':['https://www.oregonmetro.gov','https://bidlocker.us'],
  'CanadaBuys':['https://canadabuys.canada.ca'],
};

function parsePage(raw: string) {
  let text=raw;
  if (raw.trimStart().startsWith('<')) {
    const $=load(raw);
    $('script,style,nav,footer,header,noscript').remove();
    $('br').replaceWith('\n');
    $('p,div,tr,td,th,dt,dd,li,h1,h2,h3,h4,section').append('\n');
    text=$('body').text();
  }
  try { return parseNoticeClauses(text); }
  catch { throw Object.assign(Error('未能确认单一标段的公告条款，请按页面原文逐项粘贴核对。'),{statusCode:422}); }
}

export async function verifyTenderNotice(input: unknown, fetchOne=guardedFetch) {
  const request=inputSchema.parse(input);
  if (request.mode==='offline') return {mode:request.mode,clauses:parsePage(request.text)};
  assertCollectEnabled();
  const url=new URL(request.url);
  const allowed = origins[request.portal].includes(url.origin) && !url.username && !url.password
    && (url.hostname!=='bidlocker.us' || /^\/a\/oregonmetro\/[a-z0-9_./~-]*$/i.test(url.pathname));
  if (!allowed) throw Object.assign(Error('网址须属于所选官方门户和采购单位。'),{statusCode:400});
  const response=requireOk(await fetchOne(url.href,{maxRedirects:0,maxBytes:2_000_000,timeoutMs:12_000}));
  return {mode:request.mode,portal:request.portal,url:request.url,clauses:parsePage(response.text())};
}
