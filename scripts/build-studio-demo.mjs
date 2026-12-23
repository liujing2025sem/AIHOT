#!/usr/bin/env node
// Compile the production gate and the public, hash-checked inputs into one offline document.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { rolldown } from 'rolldown';
import * as contract from '@aihot/contracts/provenance';
import {
  REPO_ROOT,
  assertVerifiedSourceReceipt,
  readPackRaw,
  sourceQuotation,
  verifiedSourcesReceiptSchema,
  verifyStudioBundleSync,
} from './aihot-pack.ts';

const studio = path.join(REPO_ROOT, 'docs/studio');
const editorial = path.join(REPO_ROOT, 'docs/editorial');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const safeJson = value => JSON.stringify(value).replaceAll('<', '\\u003c');

function loadDemo(bundleFile) {
  const bundle = verifyStudioBundleSync(readFileSync(bundleFile, 'utf8'));
  const proof = verifiedSourcesReceiptSchema.parse(read(path.join(editorial, 'verified-sources.json')));
  const batch = read(path.join(editorial, '2026-12-23-poison-samples-receipt.json'));
  const sources = [];
  for (const packSummary of Object.values(bundle.packs)) {
    const { pack } = readPackRaw(packSummary.packId);
    for (const source of pack.slot3Sources.verifiedPrimarySources) {
      const r = assertVerifiedSourceReceipt(source, pack, proof.sources);
      // The PDF collector verifies the document heading against the selected page. Include that
      // heading as a second passage only when captured. Never add a requested quote to the text.
      const pdfHeader = r.content_type.startsWith('application/pdf') && r.anchor_quotes.includes(r.page_title);
      const body_text = pdfHeader ? r.page_title + '\n' + r.body_excerpt : r.body_excerpt;
      sources.push({ id:r.id, packId:r.packId, page_title:r.page_title, content_type:r.content_type, quotation:sourceQuotation(source),
        body_text, anchor_quotes:r.anchor_quotes.filter(q => body_text.includes(q)) });
    }
  }
  if (sources.length !== proof.sources.length) throw new Error('核验回执包含行业包之外的来源。');
  const samples = batch.cases.map(({ id, name, packId, sampleText, sampleUrl, expectedCodes }) => {
    if (!bundle.packs[packId]?.aiStudioDemo.poisonDemoIds.includes(id)) throw new Error('反例行业不匹配 ' + id);
    return { id, name, packId, sampleText: id === 'P-09' ? '' : sampleText, sampleUrl, expectedCodes };
  });
  if (new Set(samples.map(s => s.id)).size !== 10 || samples.length !== 10) throw new Error('必须完整提供 P-01 至 P-10。');
  const data = { bundle, sources, samples, checkedAt: batch.verifiedAt };
  if (contract.scanDecodedPii(JSON.stringify(data)).length) throw new Error('演示包包含未脱敏信息。');
  return data;
}

// This adapter runs unchanged in the build checks and browser. An unknown URL never inherits
// another document's verification, publication date, body or anchor.
function sandbox(gate, data) {
  const { bundle, sources, samples, checkedAt } = data;
  function preset(id, sampleId) {
    const p = bundle.packs[id];
    const sample = samples.find(s => s.id === sampleId);
    if (sampleId !== 'CLEAN' && (!sample || !p.aiStudioDemo.poisonDemoIds.includes(sampleId))) {
      throw new Error('当前行业未启用该反例。');
    }
    const primary = p.verifiedPrimarySources[0];
    const url = sample && sample.packId === id ? sample.sampleUrl : primary?.url ?? '';
    const source = p.verifiedPrimarySources.find(s => s.url === url);
    return {
      url,
      date: sampleId === 'P-05' ? checkedAt.slice(0, 10) : source?.source_published_at ?? 'UNKNOWN',
      body: sampleId === 'P-09' ? ['demo', 'example.invalid'].join('@') : sample?.sampleText ?? p.aiStudioDemo.geoBeforeAfter.answerFirstSnippet,
      condition: sampleId === 'P-04' ? 'missing' : sampleId === 'P-07' ? 'drift' : 'normal',
    };
  }

  function check(id, input) {
    const p = bundle.packs[id];
    const pack = {
      packId: id,
      slot1Identity: { ownedSites:p.ownedSites, independentWritingSites:p.independentWritingSites },
      slot2Strategy: { l2EvidenceAndRedlines: p },
      slot3Sources: { registeredCmsQueryKeys: p.registeredCmsQueryKeys },
    };
    const url = input.url.trim();
    const hit = p.verifiedPrimarySources.find(s => s.url === url);
    const proof = hit && sources.find(r => r.packId === id && r.id === hit.id);
    const receipt = hit ? {
      url, page_title:proof.page_title, http_status:hit.http_status, content_type:proof.content_type,
      body_text:proof.body_text, anchor_quotes:proof.anchor_quotes, content_sha256:hit.content_sha256,
      source_published_at:hit.source_published_at, editorial_verified_at:hit.editorial_verified_at,
    } : {url};
    if (input.condition === 'missing') Object.assign(receipt, {
      http_status:200, page_title:'404 Not Found', body_text:'Page not found.', anchor_quotes:[],
    });
    const verdict = gate.evaluateProvenanceDocument({
      pack, title:p.aiStudioDemo.geoBeforeAfter.pageTitle, body:input.body,
      sources:url ? [receipt] : [], primarySourceUrl:url || null,
      editorialVerifiedAt:hit ? hit.editorial_verified_at : null, evaluationAt:checkedAt,
      claimedSourcePublishedAt:input.date.trim() || 'UNKNOWN',
      requireFullPrimaryAnchor:Boolean(hit) && input.condition !== 'missing',
      ...(input.condition === 'drift' ? { structuredEndpoints:[], requireStructuredEndpoints:true } : {}),
    });
    const needsReview = !hit || !input.body.trim();
    const failed = verdict.findings.some(f => f.severity === 'BLOCK' && (url || f.field !== 'sources'));
    return { ...verdict, status: failed ? 'BLOCK' : needsReview ? 'HOLD' : 'PASS' };
  }

  function score(id, page) {
    const result = check(id, page);
    const json = page.structured;
    const tests = [
      ['正文未触发拦截规则', Boolean(page.body.trim()) && result.findings.every(f => f.severity !== 'BLOCK' || f.field === 'sources')],
      ['来源与摘录通过核对', result.status === 'PASS'],
      ['结构块与可见正文一致', Boolean(json?.['@type'] && json.headline === page.title && json.description === page.body)],
      ['给出项目询价问题', Boolean(page.inquiry?.trim())],
    ];
    return { tests, passed:tests.filter(([,ok]) => ok).length, status:result.status };
  }

  function compare(id) {
    const pack = bundle.packs[id];
    const a = pack.aiStudioDemo.geoBeforeAfter;
    const before = { title:a.pageTitle, body:a.beforeSnippet, url:'', date:'UNKNOWN' };
    const source = pack.verifiedPrimarySources[0];
    const structured = { ...a.structuredBlockJson, description:a.answerFirstSnippet };
    if (source) structured.hasPart = sources.filter(r => r.packId === id && r.id === source.id).map(r => r.quotation);
    const after = { ...preset(id, 'CLEAN'), title:a.pageTitle, structured, inquiry:a.inquiryPrompt };
    return { before:score(id,before), after:score(id,after), structured };
  }
  return { check, preset, compare, score };
}

const layout = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>多行业建站 GEO · 选题、核验、交付</title>
<style>
  :root{--bg:#0b1020;--panel:#131a2e;--panel2:#19233d;--line:#283557;--ink:#eef3ff;--muted:#9fb0d4;--accent:#38bdf8;--good:#22c55e;--bad:#ef4444;--warn:#f59e0b}
  *{box-sizing:border-box;min-width:0} body{overflow-wrap:anywhere} button,summary{cursor:pointer} .tab{text-wrap:balance} .tab[aria-pressed=true]{border-color:var(--accent)}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  @media(max-width:760px){body .wrap{padding:10px}body .card{padding:13px}body .grid2{grid-template-columns:1fr}body .tabs{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}body .tab{padding:10px;font-size:12px}body .tab small{font-size:11px}body .score{font-size:13px;flex-wrap:wrap}}
   body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 system-ui,-apple-system,Segoe UI,Roboto,"PingFang SC","Microsoft YaHei",sans-serif}
  .wrap{max-width:1240px;margin:0 auto;padding:18px}
  .banner{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin-bottom:14px}
  .pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--line);background:var(--panel2)}
  .pill.sandbox{border-color:#f59e0b;color:#fde68a} .pill.ok{border-color:#22c55e;color:#86efac} .pill.bad{border-color:#ef4444;color:#fca5a5}
  .tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-bottom:16px}
  .tab{cursor:pointer;text-align:left;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 14px;color:var(--ink);transition:.15s}
  .tab:hover{border-color:var(--accent)} .tab[aria-pressed=true]{background:#15354a;box-shadow:inset 0 -3px var(--accent)}
  .grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px;margin-bottom:14px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}
  h1{margin:0;font-size:18px} h2{margin:0 0 8px;font-size:15px} h3{margin:0 0 6px;font-size:13.5px;color:var(--accent)}
  .muted{color:var(--muted);font-size:12.5px} .mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
  .btn{cursor:pointer;border:1px solid var(--line);background:var(--panel2);color:var(--ink);border-radius:8px;padding:6px 10px;font-size:12.5px}
  .btn:hover{border-color:var(--accent)} .btn.active{background:#3b1422;border-color:var(--bad);color:#fecaca}
  .btn.clean.active{background:#0e2a1e;border-color:var(--good);color:#86efac}
  .poison-bar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px}
  .box{background:#0f1628;border:1px solid var(--line);border-radius:8px;padding:10px 12px;margin-top:8px}
  .box.bad{border-color:#7f1d1d;background:#1f0f16} .box.good{border-color:#14532d;background:#0e2219}
  input,textarea,select{width:100%;background:#090e1c;color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:8px 10px;font:13px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace}
  textarea{min-height:134px;resize:vertical}
  label{display:block;font-size:12px;color:var(--muted);margin:8px 0 4px}
  a{color:#7dd3fc;text-decoration:none;overflow-wrap:anywhere} a:hover{text-decoration:underline}
  ul{margin:6px 0 0 18px;padding:0} li{margin:4px 0}
  pre{white-space:pre-wrap;margin:6px 0 0;overflow:auto;background:#090e1c;border:1px solid var(--line);border-radius:8px;padding:10px;font-size:11.5px;color:#cbd5e1}
  .score{display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:15px}
  .src-card{border:1px solid var(--line);border-radius:8px;padding:10px 12px;background:#0f1628;margin-top:8px}
  svg{width:100%;height:auto;border-radius:8px;border:1px solid var(--line);display:block;margin-top:8px}
  #metric-list{display:none;margin:0}
  @media(max-width:760px){
    #svg-host{display:none}
    #metric-list{display:block;font-size:15px}
    #metric-list dt{color:var(--muted)}
    #metric-list dd{margin:0}
    #metric-list strong{color:var(--accent);font-size:18px}
  }
  .steps{position:sticky;z-index:2;top:0;background:var(--bg);display:flex;flex-wrap:wrap;gap:5px 20px;align-items:center;padding:10px 0 12px}
  .steps a{color:var(--ink);font-weight:600;font-size:14px;border-bottom:2px solid var(--line);padding:5px 0}
  .steps a:hover{border-color:var(--accent);text-decoration:none}
  section{scroll-margin-top:86px}
  .tab{display:flex;gap:10px;align-items:center;font-size:14px;line-height:1.45}
  .tab small{color:var(--muted);font:600 12px ui-monospace,monospace}
  .tab[aria-pressed=true] small{color:var(--accent)}
  .src-card p{font-family:Georgia,"Microsoft YaHei",serif;font-size:16px;line-height:1.52;margin:8px 0;border-left:2px solid var(--accent);padding-left:10px}
  .src-card>div{font-variant-numeric:tabular-nums;color:var(--muted);font-size:13px}
  .src-card a{font-weight:650}
  .src-card summary{font-size:12px;color:var(--muted);margin-top:6px}
  .tabs{margin-bottom:0}
  h1{font-size:22px}h2{font-size:18px}h3{font-size:14px}
  @media(max-width:760px){.steps{justify-content:space-between;gap:5px}.steps a{font-size:12px}.banner #api-slot{display:none}.banner #bundle-sha{max-width:11ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.btn{min-height:40px}h1{font-size:19px}input,select,textarea{font-size:16px}.tab{gap:6px}.src-card p{font-size:15px}}
</style>
</head>
<body>
<div class="wrap">
  <div class="banner">
    <div>
      <h1 id="app-title">多行业建站 GEO 工作台</h1>
      <div class="muted" id="app-subtitle">选择行业，检查来源，核对改稿结果</div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px">
      <span class="pill sandbox" title="OFFLINE_SANDBOX">离线沙箱模式</span>
      <span class="pill">真实 API 接入位（未连接） <span class="mono" id="api-slot"></span></span>
      <span class="pill ok">行业包指纹 <span class="mono" id="bundle-sha"></span></span>
    </div>
  </div>

  <div class="tabs" id="pack-tabs" role="group" aria-label="行业选择"></div>
  <nav class="steps" aria-label="演示环节">
    <a href="#sec-identity">买家问题</a><a href="#sec-sources">查原文</a><a href="#sec-poison">试拦截</a><a href="#sec-before-after">看改稿</a>
  </nav>

  <div class="grid2">
    <section class="card" id="sec-identity">
      <h2 id="pack-headline"></h2>
      <p class="muted" id="pack-subline"></p>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">
        <span class="pill" id="pack-stage"></span>
        <span class="pill mono" id="pack-hash"></span>
        </div>
      <h3>买家常问</h3>
      <ul id="buyer-questions"></ul>
      <h3 style="margin-top:10px">需要核对的承诺与资料</h3>
      <ul id="redline-list"></ul>
    </section>

    <section class="card" id="sec-sources">
      <h2>核对原文和时间</h2>
      <div class="muted">点击标题打开来源。未标明发布日期时显示 UNKNOWN。下方日期和摘录来自已保存的核验批次。</div>
      <div id="sources-container"></div>
    </section>
  </div>

  <section class="card" style="margin-bottom:14px" id="sec-poison">
    <h2>试一试，哪些稿件会被拦下？</h2>
    <div class="muted">选择本行业的反例或自行编辑。这里调用正式采编规则，离线核验只覆盖当前包中的原文摘录，不访问输入的网址。</div>
    <div class="poison-bar" id="poison-buttons"></div>
    <div class="grid2" style="margin-bottom:8px">
      <div>
        <label for="live-url">引用的来源地址</label>
        <input id="live-url" type="text" />
        <label for="live-date">稿件声称的来源发布日期</label>
        <input id="live-date" type="text" />
        <label for="live-condition">资料情境</label>
        <select id="live-condition"><option value="normal">本批核验摘录</option><option value="missing">模拟 HTTP 200 但内容已失效</option><option value="drift">模拟机器可读文件缺失</option></select>
      </div>
      <div>
        <label for="live-body">待检正文</label>
        <textarea id="live-body"></textarea>
      </div>
    </div>
    <div id="poison-result" role="status" aria-live="polite" aria-atomic="true"></div>
  </section>

  <section class="card" style="margin-bottom:14px" id="sec-before-after">
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
      <h2 style="margin:0">建站页改写前后</h2>
      <div class="score" id="geo-score"></div>
    </div>
    <div class="muted" id="geo-page-meta"></div>
    <div class="muted">下方两版样稿使用相同的四项清单。这是资料完整度，不代表搜索排名或实际获客。</div>
    <div class="grid2" style="margin-top:10px;margin-bottom:0">
      <div class="box bad">
        <h3 style="color:#fca5a5">改写前</h3>
        <p id="before-text"></p><ul id="before-list"></ul><ul id="before-checks"></ul>
      </div>
      <div class="box good">
        <h3 style="color:#86efac">改写后</h3>
        <ul id="after-list"></ul><ul id="after-checks"></ul>
        <div class="box" style="margin-top:8px">
          <div class="muted">首段直答</div>
          <div id="answer-first" style="margin-top:4px"></div>
        </div>
        <div class="box"><h3>询价时补充</h3><div id="inquiry"></div></div>
        <details><summary>核对结构化信息</summary><pre id="jsonld-block"></pre></details>
      </div>
    </div>
  </section>

  <section class="card" id="sec-svg">
    <h2 id="svg-title"></h2>
    <div class="muted" id="svg-subtitle"></div>
    <div id="svg-host"></div>
    <dl id="metric-list" aria-labelledby="svg-title"></dl>
  </section>
</div>
`;

function mount(ui, data) {
  const { bundle, samples } = data;
  const byId = id => document.getElementById(id);
  const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const list = (id, lines) => { byId(id).innerHTML = lines.map(x => '<li>' + esc(x) + '</li>').join(''); };
  let current;
  byId('api-slot').textContent = bundle.apiBindingPlaceholder;
  byId('bundle-sha').textContent = bundle.bundleSha256.slice(0,16);

  function renderSvg(spec, brand){
    const boxes = spec.metrics.map((m, i) => {
      const x = 40 + (i % 2) * 770, y = 180 + Math.floor(i / 2) * 320;
      return `<g transform="translate(${x},${y})">
        <rect width="730" height="270" rx="16" fill="#131a2e" stroke="#38bdf8" stroke-width="2"/>
        <text x="28" y="54" fill="#9fb0d4" font-size="24" font-weight="600">${esc(m.label)}</text>
        <text x="28" y="138" fill="#eef3ff" font-size="44" font-weight="700">${esc(m.value)}</text>
        <text x="28" y="212" fill="#7dd3fc" font-size="24">${esc(m.note)}</text>
      </g>`;
    }).join('');
    return `<svg viewBox="0 0 1600 900" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(spec.title)}">
      <rect width="1600" height="900" fill="#0b1020"/>
      <rect x="24" y="24" width="1552" height="852" rx="20" fill="#0f172a" stroke="#283557" stroke-width="2"/>
      <text x="48" y="84" fill="#eef3ff" font-size="38" font-weight="700">${esc(brand)} · ${esc(spec.title)}</text>
      <text x="48" y="132" fill="#9fb0d4" font-size="24">${esc(spec.subtitle)}</text>
      ${boxes}
      <text x="48" y="852" fill="#64748b" font-size="20">行业包批次 ${esc(bundle.bundleSha256.slice(0,16))}</text>
    </svg>`;
  }

  function evaluate() {
    const res = ui.check(current, {
      url:byId('live-url').value, date:byId('live-date').value, body:byId('live-body').value,
      condition:byId('live-condition').value,
    });
    const host = byId('poison-result');
    host.dataset.verdict = res.status;
    if (res.status === 'HOLD') {
      host.innerHTML = '<div class="box"><strong>HOLD · 待核</strong><p>离线沙箱仅核验当前行业包已登记的一手快照，不会联网抓取输入网址。请先登记并核验该具体内容页及待审正文，未完成核对前不能交付。</p></div>';
      return;
    }
    const label = res.status === 'PASS' ? 'PASS · 本轮离线检查通过' : 'BLOCK · 暂停交付';
    host.innerHTML = '<div class="box ' + (res.status === 'PASS' ? 'good' : 'bad') + '"><strong>' + label + '</strong></div>' +
      res.findings.map(f => '<div class="box"><div class="mono">' + esc(f.ruleId + ' / ' + f.code) + '</div><p>' +
        esc(f.reasonZh) + '</p><b>建议修改</b>　' + esc(f.repairZh) + '</div>').join('');
  }

  function reset(key) {
    const input = ui.preset(current, key);
    for (const [name,value] of Object.entries(input)) byId('live-' + name).value = value;
    for (const btn of byId('poison-buttons').children) {
      btn.classList.toggle('active', btn.dataset.poison === key);
      btn.setAttribute('aria-pressed', String(btn.dataset.poison === key));
    }
    evaluate();
  }

  function select(id) {
    current = id;
    const p = bundle.packs[id], demo = p.aiStudioDemo, a = demo.geoBeforeAfter;
    for (const btn of byId('pack-tabs').children) btn.setAttribute('aria-pressed', String(btn.dataset.pack === id));
    byId('app-title').textContent = p.brandName + ' · 建站 GEO';
    byId('app-subtitle').textContent = p.industryLabel;
    byId('pack-headline').textContent = demo.headlineZh;
    byId('pack-subline').textContent = demo.sublineZh;
    byId('pack-stage').textContent = demo.stageLabelZh;
    byId('pack-hash').textContent = '配置指纹 ' + p.sourceSha256.slice(0,16);
    list('buyer-questions', p.l1BuyerPainMap.topBuyerQuestions);
    const rules = p.complianceRedlines.map(r => r.reasonZh);
    if (p.structuredSyncEndpoints.length) rules.push('需同步文件　' + p.structuredSyncEndpoints.map(e => e.path).join(' · '));
    list('redline-list', rules);

    const freshnessLabel = {
      current_news: '近期资讯',
      historical_reference: '历史资料 · 非新品',
      evergreen_spec: '常青规格',
      regulatory_standard: '法规标准',
    };
    byId('sources-container').innerHTML = p.verifiedPrimarySources.length ? p.verifiedPrimarySources.map(s =>
      '<article class="src-card"><div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:space-between"><a rel="noopener noreferrer" target="_blank" href="' + esc(s.url) + '">' +
      esc(s.publisher + ' · ' + s.title) + ' ↗</a>' +
      (s.freshness_class ? '<span class="pill">' + esc(freshnessLabel[s.freshness_class] ?? s.freshness_class) + '</span>' : '') +
      '</div><p>' + esc(s.anchor_quote) + '</p><p>依据范围　' + esc(s.evidence_scope) + '</p><div>原文发布日期　' +
      esc(s.source_published_at) + '</div><div>采编核验时间 (UTC)　' + esc(s.editorial_verified_at) +
      '</div><details><summary>核验记录 · HTTP ' + esc(s.http_status) + '</summary><span class="mono">SHA-256 ' + esc(s.content_sha256) + '</span></details></article>'
    ).join('') : '<p class="box">待核 · 通用模板尚无一手资料，请先登记所在行业的来源。</p>';
    const presets = samples.filter(s => demo.poisonDemoIds.includes(s.id));
    byId('poison-buttons').innerHTML = '<button type="button" class="btn clean" data-poison="CLEAN">恢复当前行业示例</button>' +
      presets.map(s => '<button type="button" class="btn" data-poison="' + esc(s.id) + '">' + esc(s.id + ' · ' + s.name) + '</button>').join('');
    for (const btn of byId('poison-buttons').children) btn.onclick = () => reset(btn.dataset.poison);
    reset('CLEAN');

    const { before, after, structured } = ui.compare(id);
    byId('geo-score').textContent = '改前 ' + before.passed + '/' + before.tests.length + ' → 改后 ' + after.passed + '/' + after.tests.length;
    byId('geo-page-meta').textContent = a.pageTitle + ' · 预部署路径 ' + a.targetUrl;
    byId('before-text').textContent = a.beforeSnippet;
    list('before-list', a.beforeIssues);
    list('after-list', a.afterHighlights);
    for (const [name, result] of Object.entries({ before, after })) {
      list(name + '-checks', result.tests.map(([text,ok]) => (ok ? '✓　' : '待补　') + text));
    }
    byId('answer-first').textContent = a.answerFirstSnippet;
    byId('inquiry').textContent = a.inquiryPrompt;
    byId('jsonld-block').textContent = JSON.stringify(structured, null, 2);
    byId('svg-title').textContent = demo.svgSpec.title;
    byId('svg-subtitle').textContent = demo.svgSpec.subtitle;
    byId('svg-host').innerHTML = renderSvg(demo.svgSpec, p.brandName);
    byId('metric-list').innerHTML = demo.svgSpec.metrics.map(m =>
      '<div class="box"><dt>' + esc(m.label) + '</dt><dd><strong>' + esc(m.value) +
      '</strong></dd><dd>' + esc(m.note) + '</dd></div>').join('');
  }

  const order = bundle.packOrder;
  byId('pack-tabs').innerHTML = order.map((id,index) => {
    const p = bundle.packs[id];
    return '<button type="button" class="tab" data-pack="' + esc(id) + '">' +
      '<small>0' + (index + 1) + '</small><b>' + esc(p.aiStudioDemo.stageLabelZh) + '</b></button>';
  }).join('');
  for (const btn of byId('pack-tabs').children) btn.onclick = () => select(btn.dataset.pack);
  for (const field of ['url','date','body','condition']) byId('live-' + field).addEventListener('input', evaluate);
  select(order.find(id => bundle.packs[id].deliveryMode === 'wordpress_matrix') ?? order[0]);
}

export async function buildDemo(bundleFile) {
  const data = loadDemo(bundleFile);
  const ui = sandbox(contract, data);
  for (const s of data.samples) {
    const result = ui.check(s.packId, ui.preset(s.packId, s.id));
    const codes = new Set(result.findings.map(f => f.code));
    if (result.status !== 'BLOCK' || !s.expectedCodes.every(code => codes.has(code))) {
      throw new Error('反例未被正式规则正确识别 ' + s.id + ' ' + [...codes].join(', '));
    }
  }
  for (const id of data.bundle.packOrder) {
    const p = data.bundle.packs[id], example = ui.preset(id, 'CLEAN');
    const result = ui.check(id, example);
    const expected = p.verifiedPrimarySources.length ? 'PASS' : 'HOLD';
    const { structured } = ui.compare(id);
    const primary = p.verifiedPrimarySources[0];
    if ('citation' in structured || (primary && (structured.hasPart.length !== 1 ||
        structured.hasPart[0].text !== primary.anchor_quote || structured.hasPart[0].citation.url !== primary.url))) {
      throw new Error('结构块引用范围与原文不一致 ' + id);
    }
    if (result.status !== expected) throw new Error('行业预设验证失败 ' + id + ' ' + JSON.stringify(result.findings));
  }
  const compiler = await rolldown({ input:fileURLToPath(import.meta.resolve('@aihot/contracts/provenance')), platform:'browser' });
  try {
    const { output } = await compiler.generate({ format:'iife', name:'Provenance', minify:true });
    if (output.length !== 1 || output[0].type !== 'chunk' || output[0].imports.length) throw new Error('离线规则需要独立打包。');
    const runtime = output[0].code.replace(/<\/script/gi, '<\\/script');
    return (layout + '<script id="studio-checks">\n' + runtime + '\nconst data = ' + safeJson(data) +
      ';\nconst ui = (' + sandbox.toString() + ')(Provenance, data);\n</script>\n<script>(' +
      mount.toString() + ')(ui, data);</script>\n</body></html>\n').replace(/\r\n/g, '\n');
  } finally {
    await compiler.close();
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options:{
    bundle:{ type:'string', default:path.join(studio, 'aihot-v6-studio-bundle.json') },
    out:{ type:'string', default:path.join(studio, 'aihot-v6-boss-demo.html') },
  }});
  const html = await buildDemo(values.bundle);
  writeFileSync(values.out, html);
  console.log(JSON.stringify({ outPath:values.out, bytes:Buffer.byteLength(html), gate:contract.PROVENANCE_GATE_VERSION }));
}
