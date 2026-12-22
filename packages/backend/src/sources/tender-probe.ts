import { load } from 'cheerio';
import { z } from 'zod';
import { noticeClauses, parseNoticeClauses, tenderPortals, type NoticeClauses } from '@aihot/contracts/tender-notice';
import { guardedFetch, requireOk } from '../lib/http-fetch.ts';
import { assertCollectEnabled } from './valve.ts';

const lotInput = z.string().trim().min(1).max(100).optional();
const inputSchema = z.discriminatedUnion('mode', [
  z.object({mode:z.literal('offline'), text:z.string().min(1).max(250_000), lot:lotInput}).strict(),
  z.object({mode:z.literal('online'), portal:z.enum(tenderPortals), url:z.url().max(2000), confirmed:z.literal(true), lot:lotInput}).strict(),
]);
const origins = {
  'TED':['https://ted.europa.eu'], 'Find a Tender':['https://www.find-tender.service.gov.uk'],
  'SAM.gov':['https://sam.gov'], 'Oregon Metro':['https://www.oregonmetro.gov','https://bidlocker.us'],
  'CanadaBuys':['https://canadabuys.canada.ca'],
};

const pasteHint = '请粘贴公告正文里的采购范围、截标时间、原始时区和标段，逐项核对。';
const clean = (value:string) => value.replace(/\s+/g,' ').trim();
const field = (value:unknown) => typeof value === 'string' ? clean(value) || undefined : undefined;
const timezoneOf = (value?:string) => value?.match(/(Z|[+-]\d{2}:?\d{2})$/i)?.[1]
  ?? value?.match(/\b(Pacific Standard Time|Pacific Daylight Time|Eastern Standard Time|Eastern Daylight Time|GMT|BST|UTC|CET|CEST|PST|PDT|EST|EDT|CST|CDT|MST|MDT)\)?$/i)?.[1];

class TenderParseError extends Error {
  readonly statusCode = 422;
}

function requireLot<T extends {id:string}>(lots: T[], selected?:string): T | undefined {
  if (selected) {
    const matches = lots.filter(lot => lot.id === selected);
    if (matches.length === 1) return matches[0];
  } else {
    if (lots.length === 1) return lots[0];
    if (!lots.length) return;
  }
  const available = [...new Set(lots.map(lot => lot.id))].slice(0,8).join('、');
  throw new TenderParseError(available
    ? '请选择公告里的单一标段编号（'+available+'）后再核对，也可只粘贴该标段的条款。'
    : '这份内容里未找到所填标段编号。'+pasteHint);
}

type TenderFields = {title?:string; description?:string; tenderPeriod?:{endDate?:string}};
type TenderLot = TenderFields & {id:string};
type TenderDocument = TenderFields & {lots?:TenderLot[]};

function nativeClauses(scope?:string, deadline?:string, timezone?:string, lot?:string): NoticeClauses {
  return noticeClauses.parse({
    ...(scope && {scope}),
    ...(deadline && {deadline}),
    ...(timezone && {timezone}),
    ...(lot && {lot}),
  });
}

function fromFindATender(tender: TenderDocument, selected?:string) {
  const lot = requireLot(tender.lots ?? [], selected);
  const deadline = field(lot?.tenderPeriod?.endDate) ?? field(tender.tenderPeriod?.endDate);
  const scope = field(lot?.description) ?? field(lot?.title) ?? field(tender.description) ?? field(tender.title);
  return nativeClauses(scope,deadline,timezoneOf(deadline),lot?.id);
}

function fromTedSearch(notice: Record<string,unknown>, selected?:string) {
  const values = (key:string): (string | undefined)[] => {
    const value = notice[key];
    return Array.isArray(value) ? value.map(field) : [field(value)];
  };
  const english = (value:unknown) => {
    if (value && typeof value === 'object' && 'eng' in value) return field(value.eng);
    return field(value);
  };
  const ids = values('lot-identifier').filter((id): id is string => !!id);
  const dates = values('deadline-receipt-tender-date-lot');
  const times = values('deadline-receipt-tender-time-lot');
  const scope = english(notice['description-proc']) ?? english(notice['notice-title']);
  if (ids.length > 1 || dates.length > 1 || times.length > 1) {
    throw new TenderParseError('公告数据含多个标段或截标时间，无法对应到单一标段。'+pasteHint);
  }
  const lot = requireLot(ids.map(id => ({id})),selected);
  const deadline = [dates[0],times[0]].filter(Boolean).join(' ') || undefined;
  return nativeClauses(scope,deadline,timezoneOf(deadline),lot?.id);
}

function fromSamCsv(text:string, selected?:string) {
  // SAM's public file can have commas, double quotes and newlines inside a quoted field.
  const pattern = /("(?:[^"]|"")*"|[^",\r\n]*)(,|\r?\n)/y;
  const csv = text+'\n';
  const rows: string[][] = [];
  let row: string[] = [];
  let offset = 0;
  for (let cell = pattern.exec(csv); cell; cell = pattern.exec(csv)) {
    offset = pattern.lastIndex;
    const value = cell[1];
    row.push(value.startsWith('"') ? value.slice(1,-1).replace(/""/g,'"') : value);
    if (cell[2] !== ',') {
      rows.push(row);
      row = [];
    }
  }
  if (offset !== csv.length || rows.length !== 2 || rows[0].length !== rows[1].length) {
    throw new TenderParseError('请只粘贴 SAM.gov 文件的表头和一条完整公告记录。');
  }
  const record = Object.fromEntries(rows[0].map((name,i) => [name,rows[1][i]]));
  if (!field(record.NoticeId)) throw new TenderParseError('未找到 SAM.gov 公告编号。'+pasteHint);
  requireLot([],selected);
  const deadline = field(record.ResponseDeadLine);
  return nativeClauses(field(record.Description) ?? field(record.Title),deadline,timezoneOf(deadline));
}

function fromFindATenderArchive(text:string, selected?:string) {
  const $ = load(text,{xml:true});
  const tender = $('TED_EXPORT > FORM_SECTION > * > tender');
  if (tender.length !== 1) throw new TenderParseError('未找到单一 Find a Tender 公告。'+pasteHint);
  const read = (node:typeof tender):TenderFields => {
    const description = node.children('description');
    description.find('p,li').append(' ');
    return {
      title:node.children('title').text(),
      description:description.text(),
      tenderPeriod:{endDate:node.children('tenderPeriod').children('endDate').text()},
    };
  };
  return fromFindATender({...read(tender),lots:tender.children('lots').toArray().map(el => ({
    ...read($(el)), id:clean($(el).children('id').text()),
  }))},selected);
}

function labelledText(text:string, selected?:string):NoticeClauses {
  const names: Record<string,string> = {
    'bids due date':'deadline', 'tender submission deadline':'deadline',
    'deadline for receipt of tenders':'deadline', 'original date offers due':'deadline',
    'response deadline':'deadline', 'scope':'scope', 'description':'scope',
  };
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const headings = lines.flatMap((line,index) => {
    const match = /^(?:\d+(?:\.\d+)+\.?\s+)?lot(?:\s+identifier)?(?:\s*:\s*([\w-]+)(?=\s|$)|\s+(\d+)\.)/i.exec(line);
    return match ? [{id:match[1] ?? match[2],index}] : [];
  });
  const lot = requireLot(headings,selected);
  const local = lot && headings.length > 1
    ? lines.slice(lot.index,headings.find(other => other.index > lot.index)?.index)
    : lines;
  const normalize = (line:string) => {
    const copy = /^(?:Bids Due Date|Closing date and time|Tender submission deadline|Date Offers Due|Response Date)\s+(\d.*|[A-Z][a-z]{2}\s+\d.*)$/i.exec(line);
    if (copy) return 'deadline: '+copy[1];
    const match = /^(?:\d+(?:\.\d+)+\.?\s+)?([^:：]+?)(?:\s*[:：]\s*(.*))?$/.exec(line);
    const name = match ? names[match[1].toLowerCase()] : undefined;
    return name && match ? name + (match[2] ? ': '+match[2] : '') : line;
  };
  const normalized = local.map(normalize);
  // Find a Tender prints one submission deadline below all lot sections.
  if (lot && headings.length > 1 && !normalized.some(line => /^deadline\b/i.test(line))) {
    const shared = lines.findIndex(line => /^tender submission deadline\s*[:：]?$/i.test(line));
    if (shared >= 0 && lines[shared+1]) normalized.push('deadline: '+lines[shared+1]);
  }
  const clauses = parseNoticeClauses(normalized.join('\n'));
  const timezone = timezoneOf(clauses.deadline ?? undefined);
  return noticeClauses.parse({...clauses,...(lot && {lot:lot.id}),...(!clauses.timezone && timezone && {timezone})});
}

function fromHtml(text:string, selected?:string) {
  const $ = load(text);
  if ($('app-root').length && !$('app-root').text().trim() ||
    /verify that you.re not a robot|enable javascript to continue/i.test($('body').text())) {
    throw new TenderParseError('网页只载入了显示程序或访问验证。'+pasteHint);
  }
  if ($('.detail-results table th').length) {
    requireLot([],selected);
    const due = $('.detail-results th').filter((_,el) => clean($(el).text()) === 'Bids Due Date:').next('td');
    if (due.length > 1) throw new TenderParseError('页面有多个截标时间，请只粘贴单一标段。');
    const timezone = field(due.find('span.small').text().replace(/^\s*\((.*)\)\s*$/s,'$1'));
    due.find('a,span.small').remove();
    const summary = $('.detail-results h2').filter((_,el) => clean($(el).text()) === 'Description').nextUntil('h2,h3','p');
    const description = summary.toArray().map(el => $(el).text()).join(' ');
    return nativeClauses(field(description) ?? field($('#details-header h1').text()),field(due.text()),timezone);
  }
  if ($('.closing-date-field, .tender-notice .field--name-field-tender-solicitation-number').length) {
    requireLot([],selected);
    const due = $('.closing-date-field .field--item');
    if (due.length > 1) throw new TenderParseError('页面有多个截标时间，请只粘贴单一标段。');
    const deadline = field(due.find('.dateclass, .timeclass').toArray().map(el => $(el).text()).join(' '));
    return nativeClauses(field($('.tender-detail-description').text()) ?? field($('h1').text()),deadline,timezoneOf(deadline));
  }
  $('script,style,nav,footer,header,noscript').remove();
  $('br').replaceWith('\n');
  $('p,div,tr,td,th,dt,dd,li,h1,h2,h3,h4,h5,section').append('\n');
  return labelledText($('body').text(),selected);
}

export function parseTenderNotice(raw:string, selected?:string):NoticeClauses {
  const text = raw.trim();
  try {
    if (text.startsWith('{')) {
      const doc = JSON.parse(text);
      if (Array.isArray(doc.releases)) {
        if (doc.releases.length !== 1 || !doc.releases[0]?.tender)
          throw new TenderParseError('请只粘贴一版 Find a Tender 公告的官方数据。');
        return fromFindATender(doc.releases[0].tender,selected);
      }
      if (Array.isArray(doc.notices)) {
        if (doc.notices.length !== 1) throw new TenderParseError('请只粘贴一份 TED 公告的查询结果。');
        return fromTedSearch(doc.notices[0],selected);
      }
      const clauses = noticeClauses.parse(doc);
      if (selected) requireLot(clauses.lot ? [{id:clauses.lot}] : [],selected);
      return clauses;
    }
    if (/^"?NoticeId"?,/i.test(text)) return fromSamCsv(text,selected);
    if (/<TED_EXPORT[\s>]/.test(text.slice(0,150))) return fromFindATenderArchive(text,selected);
    if (/<rdf:RDF[\s>]/.test(text.slice(0,150))) {
      throw new TenderParseError('TED 开放数据图谱仅列出公告关系，请改用 TED 单条查询结果或粘贴公告正文。');
    }
    return text.startsWith('<') ? fromHtml(text,selected) : labelledText(text,selected);
  } catch (error) {
    if (error instanceof TenderParseError) throw error;
    throw new TenderParseError('未能核对公告条款。'+pasteHint);
  }
}

export async function verifyTenderNotice(input: unknown, fetchOne=guardedFetch) {
  const request=inputSchema.parse(input);
  if (request.mode==='offline') return {mode:request.mode,clauses:parseTenderNotice(request.text,request.lot)};
  assertCollectEnabled();
  const url=new URL(request.url);
  const allowed = origins[request.portal].includes(url.origin) && !url.username && !url.password
    && (url.hostname!=='bidlocker.us' || /^\/a\/oregonmetro\/[a-z0-9_./~-]*$/i.test(url.pathname));
  if (!allowed) throw Object.assign(Error('网址须属于所选官方门户和采购单位。'),{statusCode:400});
  const response=requireOk(await fetchOne(url.href,{maxRedirects:0,maxBytes:2_000_000,timeoutMs:12_000}));
  return {mode:request.mode,portal:request.portal,url:request.url,clauses:parseTenderNotice(response.text(),request.lot)};
}
