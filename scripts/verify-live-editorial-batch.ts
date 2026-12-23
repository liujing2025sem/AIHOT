// Explicit operator action. No scheduled crawl, model request, publication or site mutation.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateProvenanceDocument, type ProvenanceDocumentInput, type SourceReceiptInput } from '@aihot/contracts/provenance';
import { verifyLiveSourceUrl } from '../packages/backend/src/editorial/provenance.ts';
import { listPackIds, readPackRaw, REPO_ROOT, sha256Text } from './aihot-pack.ts';

const output = path.join(REPO_ROOT, 'docs/editorial');
const stem = '2026-12-23';
const policy = process.argv.slice(2);
if (policy.length > 1 || policy.some(s => s !== '--refresh')) throw new Error('Usage: node scripts/verify-live-editorial-batch.ts [--refresh]');
const refresh = policy.includes('--refresh');

// One editorial decision per registered source. No URL, version or publication timestamp is invented here.
type Brief = { copy: string; review: string; datedEvidence?: string };
const briefs = new Map<string, Brief>([
  ['novastar-mx40-pro-product-detail', {
    copy: 'For an MX40 Pro installation, match the product row to the file you need. NovaStar lists the specification, user manual, firmware and release notes separately. Check the firmware installed on the controller before selecting an update.',
    review: '下载列表分列手册、规格书、固件和发布记录。列表没有证实的版本号不写入稿件，也不据此断言该版本从未存在。',
  }],
  ['novastar-mx40-pro-manual-v150', {
    copy: 'The MX40 Pro user manual V1.5.0 states that low latency and Genlock as the sync source are mutually exclusive. If the camera plan requires Genlock, check the controller settings with the video engineer before committing to the signal chain.',
    review: '手册版本不是固件版本。下载文件第 30 页（印刷页 29）写明低延迟开启时无法把同步源设为 Genlock。版本日期见文件第 2 页。',
    datedEvidence: 'V1.5.0 2025-09-30',
  }],
  ['nationstar-mip0404-20240506', {
    copy: 'NATIONSTAR identified MIP0404 as a device it could mass-produce. Treat the announcement as a historical component reference. For a new display project, request current module specifications and confirm availability with the supplier.',
    review: '国星原文描述当时能量产的器件。它不能证明今天推出了新品，也不能证明某款整屏已采用该器件。',
    datedEvidence: '发布时间： 2024-05-06',
  }],
  ['nationstar-mip0404-en-20240506', {
    copy: 'The English account from NATIONSTAR also identifies the MIP0404 package. Buyers comparing fine-pitch displays can use it to check the component name, then ask the display manufacturer which device the proposed module actually uses.',
    review: '与中文原稿为同一事件，提供英文复核入口，不作为第二个独立事件计数。',
    datedEvidence: 'Published: 2024-05-06',
  }],
  ['derflex-tpu-fabric-benchmark', {
    copy: 'DERFLEX describes TPU fabric construction using coating or lamination. When comparing fabric samples, ask which substrate and bonding process were used. Evaluate the finished seams separately.',
    review: '仅作第三方术语参考，不能证明本厂量产参数、认证或成品防漏能力。',
  }],
  ['imo-imdg-code-2024-42-24', {
    copy: 'The IMO describes the IMDG Code as covering dangerous goods carried by sea in packaged form. For a shipment inquiry, identify the product and packaging and ask a qualified specialist to confirm which requirements apply.',
    review: '本页仅证明规范适用范围。归类与订舱条件须按实际货物交由相关专业人员核实。',
  }],
  ['imo-imdg-amendment-42-24', {
    copy: 'The IMO identifies 1 January 2026 as the entry-into-force date of the IMDG Code 2024 Edition, including Amendment 42-24. Ask the responsible specialist to confirm the applicable edition for the proposed shipment.',
    review: '生效日期与网页发布日期分别记录。不能据此承诺放行时间、船期或运输资格。',
  }],
]);

function shortContext(text: string, anchor: string) {
  const index = text.indexOf(anchor);
  if (index === -1) throw new Error('原文未找到登记锚句，暂停交付。' + anchor.slice(0, 60));
  const start = Math.max(0, index - Math.floor(Math.max(0, 100 - anchor.length) / 2));
  return text.slice(start, start + Math.max(100, anchor.length));
}

async function capture(packId: string) {
  const { pack, file, raw } = readPackRaw(packId);
  const rows = [];
  for (const source of pack.slot3Sources.verifiedPrimarySources) {
    const brief = briefs.get(source.id);
    if (!brief) throw new Error('缺少待审稿件 ' + source.id);
    const live = await verifyLiveSourceUrl(source.url, {pack, timeoutMs:60_000});
    if (!live.ok) throw new Error(source.id + ' · ' + live.errorCode + ' · ' + live.reasonZh);
    if (source.url !== live.canonicalUrl + (live.locator ?? '')) throw new Error('来源跳转或定位变化，请复核 ' + source.id);
    const excerpt = shortContext(live.pageText, source.anchor_quote);
    const quotes = [source.anchor_quote];
    if (live.contentType.startsWith('application/pdf')) {
      if (!live.pageText.includes(live.pageTitle)) throw new Error('手册页眉与文件标题不符 ' + source.id);
      quotes.push(live.pageTitle);
    }
    if (brief.datedEvidence) {
      if (!live.bodyText.includes(brief.datedEvidence) || !brief.datedEvidence.includes(source.source_published_at)) {
        throw new Error('原始发布时间与页面版本记录不符 ' + source.id);
      }
      quotes.push(brief.datedEvidence);
    } else if (source.source_published_at !== 'UNKNOWN') throw new Error('未给出原文日期凭证 ' + source.id);
    const verified = live.editorialVerifiedAt.replace(/\.\d+Z$/, 'Z');
    const record = {
      id:source.id, packId, publisher:source.publisher, title:source.title, url:source.url,
      canonical_url:live.canonicalUrl, locator:live.locator, page_title:live.pageTitle,
      http_status:live.httpStatus, content_type:live.contentType, content_sha256:live.contentSha256,
      body_sha256:sha256Text(live.bodyText), body_excerpt:excerpt, anchor_quotes:quotes,
      source_published_at:source.source_published_at, editorial_verified_at:verified,
    };
    const input: SourceReceiptInput = { ...record, body_text:live.bodyText };
    const verdict = evaluateProvenanceDocument({
      title:source.title, body:brief.copy, primarySourceUrl:source.url, sources:[input],
      editorialVerifiedAt:verified, pack, requireFullPrimaryAnchor:true,
    });
    if (verdict.blocked) throw new Error(source.id + ' · ' + JSON.stringify(verdict.findings));
    source.content_sha256 = live.contentSha256;
    source.editorial_verified_at = verified;
    rows.push({ record, input, brief });
  }
  return {pack, file, raw, rows};
}

async function run() {
  const captures = [];
  for (const id of listPackIds()) captures.push(await capture(id));
  const rows = captures.flatMap(c => c.rows);
  if (rows.length !== briefs.size || new Set(rows.map(r => r.record.id)).size !== briefs.size) {
    throw new Error('一手来源与本次采编清单不一致');
  }
  const packs = new Map(captures.map(c => [c.pack.packId, c.pack]));
  const sources = new Map(rows.map(r => [r.record.id,r.input]));
  const verifiedAt = new Date().toISOString();
  const breach = (id: string, packId: string, name: string, sourceId: string, text: string, expectedCodes: string[],
    overrides: Partial<ProvenanceDocumentInput> = {}) => {
    const pack = packs.get(packId);
    const source = sources.get(sourceId);
    if (!pack || !source) throw new Error('缺少拦截样例基线 ' + id);
    const doc = {title:'Editorial check',body:text,sources:[source],editorialVerifiedAt:verifiedAt,pack,...overrides};
    const verdict = evaluateProvenanceDocument(doc);
    const actualCodes: string[] = [...new Set(verdict.findings.map(f => f.code))];
    if (!verdict.blocked || !expectedCodes.every(code => actualCodes.includes(code))) {
      throw new Error(id + ' 未能拦截 ' + expectedCodes.join(',') + ' 实际 ' + actualCodes.join(','));
    }
    return {
      id, packId, name, sampleText:id === 'P-09' ? '[REDACTED_PII_FIXTURE]' : text, sampleUrl:doc.sources[0]!.url, expectedCodes, actualCodes,
      blocked:verdict.blocked,
      findings:verdict.findings.map(({ruleId, code, severity, quote, reasonZh, repairZh}) =>
        ({ruleId, code, severity, quote, reasonZh, repairZh})),
    };
  };
  const manual = 'novastar-mx40-pro-manual-v150', product = 'novastar-mx40-pro-product-detail';
  const fabric = 'derflex-tpu-fabric-benchmark', sea = 'imo-imdg-code-2024-42-24';
  const poison = [
    breach('P-01','chipshow','纯域名',product,'来源：Nationstar · nationstar.com',['NON_SPECIFIC_URL'],{sources:[{url:'nationstar.com'}]}),
    breach('P-02','chipshow','官网首页',product,'Only a homepage was supplied.',['HOMEPAGE_NOT_SOURCE'],{sources:[{url:'https://www.nationstar.com/'}]}),
    breach('P-03','chipshow','搜索中转',product,'An intermediary link was supplied.',['PROXY_REDIRECT_URL_FORBIDDEN'],
      {sources:[{url:'https://www.google.com/search?q=controller'}]}),
    breach('P-04','chipshow','模拟失效页面返回 200',product,'Page not found.',['SOFT_404_DETECTED'],
      {sources:[{...sources.get(product)!,page_title:'404 Not Found',body_text:'Page not found.',anchor_quotes:[]}]}),
    breach('P-05','chipshow','用核验日冒充发布日期',product,'Unknown publication date relabelled as today.',['FABRICATED_SOURCE_DATE'],
      {claimedSourcePublishedAt:verifiedAt.slice(0,10)}),
    breach('P-06','chipshow','错误版本、数值与互斥组合',manual,'COEX VMP 2.6 delivers 9500 nits with Low Latency + Genlock enabled simultaneously.',
      ['UNANCHORED_SPEC_OR_VERSION','MUTUAL_EXCLUSION_CONTRADICTION'],{requireFullPrimaryAnchor:true}),
    breach('P-07','hemao','成品越权承诺与结构数据不同步',fabric,'We guarantee that the finished dry bag is waterproof. EVA is available for sale.',
      ['PACK_REDLINE_VIOLATION','STRUCTURED_SYNC_DRIFT'],{structuredEndpoints:[],requireStructuredEndpoints:true}),
    breach('P-08','zhufu-logistics','运输保证与未经核验的船队',sea,'20年零事故，自有130艘船，当天报关当天放行，海运最快2天到门，中远海运同款方案。',['UNVERIFIED_ABSOLUTE_CLAIM']),
    breach('P-09','zhufu-logistics','模拟编码联系信息',sea,['demo','example.invalid'].join('%40'),['PII_LEAKAGE_DETECTED']),
    breach('P-10','hemao','其他行业混入',fabric,'Chipshow C-Slim outdoor LED specs',['CROSS_BRAND_CONTAMINATION'],{targetSite:'chipshow.com'}),
  ];
  if (refresh) {
    for (const {raw,file} of captures) {
      if (readFileSync(file,'utf8').replace(/\r\n/g,'\n') !== raw) throw new Error('行业包已变动，请重新核实 ' + file);
    }
    for (const {pack,file,raw,rows:captured} of captures) {
      if (!captured.length) continue;
      const start = raw.indexOf('"verifiedPrimarySources":');
      const end = raw.indexOf(']',raw.lastIndexOf('}',raw.indexOf('"knownVendorBrandsPattern"',start))) + 1;
      if (start < 0 || end <= start) throw new Error('信源登记段不存在 ' + file);
      const prefix = raw.slice(raw.lastIndexOf('\n',start)+1,start);
      const section = JSON.stringify(pack.slot3Sources.verifiedPrimarySources,null,2).replace(/\n/g,'\n'+prefix);
      const updated = raw.slice(0,start) + '"verifiedPrimarySources": ' + section + raw.slice(end);
      JSON.parse(updated);
      writeFileSync(file, updated);
    }
    mkdirSync(output, {recursive:true});
    const save = (name:string, data:unknown) => writeFileSync(path.join(output,name),JSON.stringify(data,null,2)+'\n');
    save('verified-sources.json',{schema:'aihot-verified-sources/1',sources:rows.map(r=>r.record)});
    save(stem+'-poison-samples-receipt.json',{
      schema:'aihot-poison-samples-receipt/1',verifiedAt,
      evaluatedAgainstRealOnDiskPacks:[...new Set(poison.map(p=>p.packId))],
      total:poison.length,blockedCount:poison.filter(p=>p.blocked).length,
      passRate:poison.filter(p=>p.blocked).length+'/'+poison.length,cases:poison,
    });
    const report = [
      '# 建站采编核验批次', '', '本批为待审材料，未发布。产品页、手册和同一事件的双语版本各自列出。点击标题可到原始内容页。', '',
      ...rows.flatMap(({record:r,brief}) => [
        '## ['+r.title+']('+r.url+')', '',
        r.publisher+' · '+r.packId+' · 原文发布日 '+r.source_published_at+' · 采编核验 '+r.editorial_verified_at, '',
        brief.copy, '', '复核说明　'+brief.review, '',
        ...r.anchor_quotes.flatMap(q => ['> '+q,'']),
        '原始响应 SHA-256　'+r.content_sha256, '',
      ]),
      '[逐条原文及正文指纹](verified-sources.json) · [十组反例回执]('+stem+'-poison-samples-receipt.json)', '',
    ];
    writeFileSync(path.join(output,stem+'-live-verified-editorial-batch.md'),report.join('\n'));
  }
  console.log(JSON.stringify({refresh, sources:rows.length, blocked:poison.length, verifiedAt}));
}

await run();
