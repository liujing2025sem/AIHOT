#!/usr/bin/env node
// A private, multi-pack source release and two client-only static sites. The clients never receive a filtered server.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { load } from 'cheerio';
import { escapeUTF8 as escape } from 'entities';
import { unzipSync, zipSync } from 'fflate';
import { marked } from 'marked';
import { z } from 'zod';
import { evaluateProvenanceDocument, scanDecodedPii } from '@aihot/contracts/provenance';
import {
  assertVerifiedSourceReceipt,
  computeKernelHash,
  listPackIds,
  readPackRaw,
  renderSelectedPackModule,
  scanPackSafety,
  sourceQuotation,
  verifiedSourcesReceiptSchema,
  verifyStudioBundleSync,
} from './aihot-pack.ts';
import { buildDemo } from './build-studio-demo.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const clients = {
  hemao: { opt: 'hemao', key: 'hemao', file: 'predeploy-geo-sample.json', zip: 'AIHOT_v6_Hemao_Predeploy_GEO.zip' },
  'zhufu-logistics': { opt: 'zhufu', key: 'zhufuLogistics', file: 'route-geo-sample.json', zip: 'AIHOT_v6_Zhufu_Website_GEO.zip' },
};
const docs = [
  'docs/editorial/2026-12-23-live-verified-editorial-batch.md',
  'docs/editorial/2026-12-23-poison-samples-receipt.json',
  'docs/editorial/verified-sources.json',
  'docs/studio/aihot-v6-studio-bundle.json',
  'docs/studio/aihot-v6-boss-demo.html',
  'docs/prd/wayfinder-charter-20261223.md',
  'docs/operations-v6.md', 'docs/adr/0003-source-verification-and-industry-boundaries.md',
];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const utf8 = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const check = (condition, error) => { if (!condition) throw new Error(error); };

function git(root, ...args) {
  return execFileSync('git', ['--no-optional-locks', ...args], { cwd: root, maxBuffer: 256 * 1024 * 1024 });
}

export function checkDestination(target, roots) {
  const out = path.resolve(target);
  for (let dir = out; ; dir = path.dirname(dir)) {
    const st = lstatSync(dir, { throwIfNoEntry: false });
    check(dir !== out || !st, 'UNSAFE_RELEASE_DIR: choose a new, nonexistent destination');
    check(!st || st.isDirectory(), 'UNSAFE_RELEASE_DIR: symlink, junction or file in output path');
    if (dir === path.dirname(dir)) break;
  }
  for (const root of roots) {
    const rel = path.relative(root, out);
    const external = path.isAbsolute(rel) || rel.startsWith('..' + path.sep);
    check(external || (root === ROOT && ['dist', '.release'].includes(rel)), 'UNSAFE_RELEASE_DIR: output inside a source tree');
  }
  return out;
}

function assertPath(name, seen) {
  const parts = name.split('/');
  const key = name.normalize('NFC').toLowerCase();
  check(!seen.has(key) && !/[\x00-\x1f\\:*?"<>|%]/.test(name) && !parts.some(part => !part ||
    /[. ]$|^(?:con|nul|aux|prn|com\d|lpt\d)(?:\.|$)|^(?:\.git|\.data|\.ssh|node_modules|runtime|credentials|secrets|\.env(?:\..*)?)$/i.test(part)
      && part !== '.env.example'), 'Unsafe or duplicate archive path');
  seen.add(key);
}

function revision(root, ref, { pack, sha256 }) {
  const id = pack.packId;
  const text = (...args) => utf8(git(root, ...args)).trim();
  const commit = text('rev-parse', '--verify', '--end-of-options', ref + '^{commit}');
  const branch = text('branch', '--show-current');
  check(commit === text('rev-parse', 'HEAD'), 'Selected ref must be checked out');
  check(!text('status', '--porcelain', '--untracked-files=normal'), 'Worktree must be clean before packaging (' + id + ')');
  const generated = text('show', commit + ':site/selected-pack.ts');
  check(generated === renderSelectedPackModule(pack, sha256).trim(), 'Selected pack projection mismatch for ' + id);
  return { branch, commit, kernel: computeKernelHash(root), epoch: Number(text('show', '-s', '--format=%ct', commit)) };
}

// Only tracked, committed inputs. Neither the working directory nor previous outputs are enumerable release sources.
const rootFiles = new Set(['.env.example', '.dockerignore', '.gitattributes', '.gitignore', 'Dockerfile', 'docker-compose.yml',
  'scripts/build-studio-demo.mjs', 'scripts/verify-live-editorial-batch.ts',
  'LICENSE', 'NOTICE', 'package.json', 'package-lock.json', 'tsconfig.base.json', 'deploy/Caddyfile']);
const binaryAsset = /^(?:site\/brand\/(?:brief-backgrounds\/)?[\w-]+\.(?:png|ico)|apps\/web\/app\/components\/shell\/police-badge\.png|assets\/og-fonts\/noto-sans-sc-(?:400|700)\.ttf|packages\/backend\/src\/studio\/(?:visual-assets\/[\w-]+\.(?:jpg|png)|cmax-assets\/cabinet_640x480_wall\.glb))$/;

export function platformPaths(name) {
  if (/(?:^|\/)(?:tests?|fixtures|build|dist|node_modules|\.react-router|\.data|\.cache|private|credentials|secrets|runtime|crm|\.git)(?:\/|$)|\.test\.|(?:^|\/)(?:company-facts\.json|first-run-credentials\.txt)$/i.test(name)) return false;
  if (rootFiles.has(name) || docs.includes(name) || binaryAsset.test(name)) return true;
  if (/^packs\/[\w-]+\/(?:pack\.json|deliverables\/[\w-]+\.json)$/.test(name)) return true;
  if (/^scripts\/(?:aihot-pack|migrate|seed|init-env|smoke|mcp-check|check-migrations|migration-safety|check-production-size)\.ts$/.test(name)) return true;
  if (/^database\/(?:migrations\/[\w.-]+\.sql|profiles\/portable-v1\.json)$/.test(name)) return true;
  if (/^assets\/og-fonts\/LICENSE$/.test(name)) return true;
  return /^(?:apps|packages|industry|site|modules|packs\/[\w-]+\/industry)\//.test(name)
    && /(?:\.(?:m?[jt]sx?|json|md|txt|css|svg|webmanifest)|\/LICENSE)$/.test(name);
}

function platformSource(commit) {
  const paths = new Set();
  const files = Object.create(null);
  const source = unzipSync(git(ROOT, '-c', 'core.autocrlf=false', 'archive', '--format=zip', '-0', commit));
  for (const line of utf8(git(ROOT, 'ls-tree', '-rz', commit)).split('\0').filter(Boolean)) {
    const tab = line.indexOf('\t');
    const meta = line.slice(0, tab), name = line.slice(tab + 1);
    if (!platformPaths(name)) continue;
    assertPath(name, paths);
    check(/^100(?:644|755) blob /.test(meta) && Object.hasOwn(source, name), 'Expected tracked regular file ' + name);
    files[name] = source[name];
  }
  for (const name of [...rootFiles, ...docs, 'site/selected-pack.ts', 'industry/taxonomy.ts', 'industry/profile.ts',
    'packs/chipshow/industry/profile.ts', 'packs/chipshow/industry/topics.json', 'packs/chipshow/industry/sources.json',
    'site/brand/Logo.tsx', 'database/profiles/portable-v1.json', 'scripts/aihot-pack.ts', 'scripts/seed.ts', 'scripts/migrate.ts']) {
    check(Object.hasOwn(files, name), 'Missing required platform file ' + name);
  }
  const env = utf8(files['.env.example']);
  check(!/^(?:[A-Z_]+_ENABLED[ \t]*=[ \t]*true|[A-Z_]*(?:SECRET|TOKEN|PASSWORD|API_KEY)[ \t]*=[ \t]*[^#\s])/mi.test(env)
    && /^STUDIO_DELIVERY_MODE=manual$/m.test(env), 'Unsafe .env.example');
  check(JSON.parse(utf8(files['database/profiles/portable-v1.json'])).profileId === 'portable-v1', 'Unsupported portable database profile');
  return files;
}

const secret = /(?:[a-z]:[\\/]+users[\\/]|\/Users\/[^/]+\/Desktop\/|-----BEGIN (?:\w+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-proj-|sk-live-|AIza)[\w-]{20,}|Bearer\s+[\w.-]{18,}|(?:postgres(?:ql)?|https?):\/\/[^\s\/:]+:[^\s\/@]+@)/i;
function inspectText(name, text, pack) {
  const content = name === 'docker-compose.yml' ? text.replaceAll(':${POSTGRES_PASSWORD:-aihot}@', '@') : text;
  check(!secret.test(content), 'Private path or secret in ' + name);
  // The source code refers to official publishing accounts and retina image filenames.
  const hits = scanDecodedPii(text);
  for (const { kind, match } of hits) {
    if (!pack && /\.tsx?$/.test(name) && (/^WeChat (?:official(?:-account)?|accounts?|articles|turning|answers)$/i.test(match)
      || /@2x\.png$/i.test(match))) continue;
    throw new Error('PII_LEAKAGE_DETECTED ' + kind + ' in ' + name);
  }
  if (!pack) return;
  const pattern = pack.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern;
  const foreign = new RegExp(pattern.source, pattern.flags);
  check(!foreign.test(text) && !/\bLED\b|显示屏|\.example\b/i.test(text), 'CROSS_BRAND_CONTAMINATION or placeholder in ' + name);
}

const required = z.string().trim().min(1);
const page = z.object({
  path: z.string().regex(/^\/(?:[a-z0-9-]+\/)+$/),
  title: required, metaDescription: required, bodyMarkdown: required,
});
const deliverable = z.discriminatedUnion('packId', [
  z.object({
    packId: z.literal('hemao'),
    page: page.extend({ answerFirstLead: required }),
  }),
  z.object({
    packId: z.literal('zhufu-logistics'), routeGuide: page,
    hero: z.object({ headline: required, subheadline: required, primaryCta: required, primaryTarget: required, secondaryCta: required, secondaryTarget: required }),
  }),
].map(schema => schema.extend({
  deliveryMode: required,
  sourceIds: z.array(required).min(1),
  syncVerificationChecks: z.array(z.object({
    key: required, expectedValue: required, forbiddenStaleValues: z.array(required),
  })).min(1),
  structuredEndpoints: z.array(z.object({
    path: z.string().regex(/^\/(?:llms\.txt|api\/geo\/[a-z0-9-]+\.json)$/), content: required,
  })).min(1),
})));

function inquirySheet(sample, pack, endpoints) {
  const { inquiryPrompt, targetUrl } = pack.slot5Delivery.aiStudioDemo.geoBeforeAfter;
  check(targetUrl === (sample.page ?? sample.routeGuide).path, 'Inquiry prompt belongs to another page');
  const lines = [pack.brandName + ' • Offline inquiry checklist', 'Nothing has been sent. This preview has no submission form.',
    '', inquiryPrompt, 'Copy this list into your notes. Mark unknown details as pending.', ''];
  const labels = z.array(required).min(1);
  const blanks = fields => fields.map(label => label + ': ______');
  if (sample.page) {
    const fields = z.object({ requiredFields: labels, materialSaleFields: labels, contractProcessingFields: labels })
      .parse(endpoints.get('/api/geo/inquiry-fields.json'));
    const { zones } = z.object({ zones: labels }).parse(endpoints.get('/api/geo/decision-tree.json'));
    const extra = list => blanks(list.filter(k => !fields.requiredFields.includes(k))
      .map(k => k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/^./, c => c.toUpperCase())
        .replace(/^Dwr /, 'DWR ').replace(/ limit c$/, ' limit (°C)')));
    lines.push('Contact details', ...blanks(fields.requiredFields), '',
      'Trial details (' + zones.join(' / ') + ')', ...blanks(['Contact faces', 'Sample color']), '',
      'For material purchases', ...extra(fields.materialSaleFields), '',
      'For contract lamination', ...extra(fields.contractProcessingFields));
  } else {
    const route = z.object({ guide: required, p0Corridor: required, quoteBasis: labels, reviewFields: labels,
      requiredDocuments: labels, nonSummingCurrencyRule: required }).parse(endpoints.get('/api/geo/corridors.json'));
    check(route.guide === targetUrl, 'Inquiry route mismatch');
    lines.push(route.p0Corridor, ...blanks(['Pickup city', 'Delivery point and scope', 'Cargo and quantity', 'Ready date']), '',
      'Charges by stage', route.nonSummingCurrencyRule, 'Record for each stage: ' + route.reviewFields.join(', '),
      ...blanks(route.quoteBasis), '', 'Document status (available / pending / needs review)', ...blanks(route.requiredDocuments));
  }
  return lines.join('\n');
}

function htmlDocument(title, description, brand, content, quotations = []) {
  const data = quotations.length ? { '@context': 'https://schema.org', '@type': 'Article',
    headline: title, description, hasPart: quotations } : null;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta property="og:site_name" content="${escape(brand)}"><title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
${data ? '<script type="application/ld+json">' + JSON.stringify(data).replaceAll('<', '\\u003c') + '</script>' : ''}
<style>
*{box-sizing:border-box}body{margin:0;color:#152d37;background:#fcfcf9;font:17px/1.65 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:830px;margin:auto;padding:clamp(18px,5vw,56px)}header{border-top:5px solid #087466;border-bottom:1px solid #bdcecd;padding:14px 0;font-weight:700;letter-spacing:.06em;color:#095b53}
h1,h2,h3{line-height:1.17;letter-spacing:-.025em}h1{font-size:clamp(30px,5vw,49px);margin:36px 0 20px}h2{margin:36px 0 12px;font-size:1.45em;scroll-margin:20px}
h1+p{color:#245058;font-size:1.14em}ul,ol{padding-inline-start:1.4em}li{margin-block:9px}
a{color:#05685e;text-underline-offset:.2em}nav{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}nav a{padding:12px 17px;border-radius:6px;border:1px solid #085b55;text-decoration:none}
nav a:first-child{background:#085b55;color:white}table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:.91em}td,th{border:1px solid #bdcecd;text-align:left;vertical-align:top;padding:6px}
footer{margin-top:36px;border-top:1px solid #bdcecd;font-size:.89em}blockquote{border-left:3px solid #087466;padding-left:15px;margin:12px 0}code{font-size:.85em}aside{padding-top:16px}
pre{white-space:pre-wrap;font:inherit;line-height:1.55;background:#edf4f1;padding:18px;border-radius:6px;user-select:all;overflow-wrap:anywhere}
</style></head><body><main><header>${escape(brand)}</header>${content}</main></body></html>\n`;
}

// Browser-facing copy and CTA targets come from the approved client material. Links only come from verified receipts.
export function staticSite(pack, input, receipts) {
  const sample = deliverable.parse(input);
  check(sample.packId === pack.packId && sample.deliveryMode === pack.slot5Delivery.deliveryMode, 'Wrong customer or delivery mode');
  const page = sample.page ?? sample.routeGuide;
  const link = page.path.slice(1) + 'index.html';
  check(new Set(sample.sourceIds).size === sample.sourceIds.length, 'Duplicate citation');
  const selected = sample.sourceIds.map(id => {
    const source = pack.slot3Sources.verifiedPrimarySources.find(s => s.id === id);
    check(source, 'Unregistered source: ' + id);
    return source;
  });
  const sources = selected.map(source => assertVerifiedSourceReceipt(source, pack, receipts));
  const html = marked.parse(page.bodyMarkdown, { async: false, walkTokens(token) {
    check(!['html', 'link', 'image'].includes(token.type), 'Unregistered HTML or external reference in Markdown');
  } });
  const $ = load(html, null, false);
  check($('h1').length === 1 && $('h1+p').length === 1, 'Missing guide title or introduction');
  if (sample.page) check($('h1+p').text().trim() === sample.page.answerFirstLead, 'Answer-first text drift');
  const headings = new Map();
  $('h2').each((i, h) => {
    const label = $(h).text().trim();
    check(!headings.has(label), 'Duplicate heading');
    headings.set(label, 'section-' + (i + 1));
    $(h).attr('id', headings.get(label));
  });
  const hero = sample.hero;
  const files = Object.create(null);
  const endpoints = new Map();
  const requiredEndpoints = new Set(pack.slot2Strategy.l2EvidenceAndRedlines.structuredSyncEndpoints.map(ep => ep.path));
  for (const ep of sample.structuredEndpoints) {
    check(requiredEndpoints.has(ep.path), 'Unexpected endpoint: ' + ep.path);
    if (ep.path === '/llms.txt') check(ep.content.includes(page.path), 'llms.txt missing guide path: ' + page.path);
    if (ep.path.endsWith('.json')) endpoints.set(ep.path, JSON.parse(ep.content));
    files['site' + ep.path] = Buffer.from(ep.content + '\n');
  }
  const inquiry = inquirySheet(sample, pack, endpoints);
  const visible = [$.root().text(), ...(hero ? Object.values(hero) : []), inquiry].join('\n');
  const verdict = evaluateProvenanceDocument({
    title: page.title, body: visible, metaDescription: page.metaDescription, pack,
    sources: sources.map(r => ({ ...r, body_text: r.body_excerpt, anchor_quotes: [r.anchor_quotes[0]] })),
    editorialVerifiedAt: sources.map(r => r.editorial_verified_at).sort().at(-1),
    requireFullPrimaryAnchor: true, requireStructuredEndpoints: true,
    structuredEndpoints: sample.structuredEndpoints, structuredSyncChecks: sample.syncVerificationChecks,
  });
  check(!verdict.blocked, 'Blocked customer material: ' + verdict.findings.map(f => f.code).join(', '));
  const quotations = selected.map((source, i) => ({...sourceQuotation(source), '@id': '#source-' + (i + 1)}));
  const citations = sources.map((r, i) => `<aside id="${quotations[i]['@id'].slice(1)}"><strong>${escape(r.publisher)}</strong> · <a href="${escape(r.url)}">${escape(r.page_title)}</a>
<p>${escape(quotations[i].description)}</p><blockquote cite="${escape(r.url)}">${escape(quotations[i].text)}</blockquote>
Source published: ${escape(r.source_published_at)} · Editorial verification: ${escape(r.editorial_verified_at)}
<details><summary>Source content SHA-256</summary><code>${r.content_sha256}</code></details></aside>`).join('\n');
  const brand = pack.brandName;
  const back = path.posix.relative(path.posix.dirname(link), 'index.html');
  const prompt = 'Prepare an inquiry';
  files['site' + page.path + 'inquiry.txt'] = Buffer.from(inquiry);
  const guide = htmlDocument(page.title, page.metaDescription, brand,
    `<nav><a href="#inquiry">${prompt}</a><a href="${back}">Back to preview</a></nav>
<article>${$.html()}</article><section><h2 id="inquiry">${prompt}</h2>
<p>Select the text below to copy it, or <a href="inquiry.txt" download>download the checklist (.txt)</a>.</p>
<pre>${escape(inquiry)}</pre></section><footer><h2>Source records</h2>${citations}<p><a href="${back}">Back to preview</a></p></footer>`, quotations);
  files['site/' + link] = Buffer.from(guide);
  const open = (label, id = '') => `<a href="${link}${id}">${escape(label)}</a>`;
  const prepare = open(prompt, '#inquiry');
  if (hero) {
    check(headings.has(hero.primaryTarget) && headings.has(hero.secondaryTarget), 'Missing CTA target');
    const actions = open(hero.primaryCta, '#' + headings.get(hero.primaryTarget)) + open(hero.secondaryCta, '#' + headings.get(hero.secondaryTarget));
    files['site/index.html'] = Buffer.from(htmlDocument(hero.headline, hero.subheadline, brand,
      `<h1>${escape(hero.headline)}</h1><p>${escape(hero.subheadline)}</p><nav>${actions}${prepare}</nav><footer><p>${open(page.title)}</p></footer>`));
  } else {
    files['site/index.html'] = Buffer.from(htmlDocument(brand, page.metaDescription, brand,
      `<h1>${escape(page.title)}</h1><p>${escape(page.answerFirstLead)}</p><nav>${open('Read the selection guide')}${prepare}</nav>`));
  }
  return files;
}

function checksums(files, customer = false) {
  const inventory = [];
  for (const file of Object.keys(files).sort()) {
    inventory.push({ file, bytes: files[file].length, sha256: sha(files[file]) });
  }
  const manifest = Buffer.from(json({ schema: customer ? 'site-release-manifest/1' : 'aihot-release-manifest/1', files: inventory }));
  const list = [...inventory, { file: 'MANIFEST.json', sha256: sha(manifest) }];
  return { 'MANIFEST.json': manifest, 'SHA256SUMS.txt': Buffer.from(list.map(r => r.sha256 + '  ' + r.file + '\n').join('')) };
}

function assetText(name, bytes) {
  const buf = Buffer.from(bytes);
  // In a TrueType file the name table contains author, contact and licence strings. Glyph data is not text.
  if (name.endsWith('.ttf')) {
    for (let i = 0; i < buf.readUInt16BE(4); i++) {
      const pos = 12 + i * 16;
      if (buf.toString('ascii', pos, pos + 4) !== 'name') continue;
      const offset = buf.readUInt32BE(pos + 8);
      const end = offset + buf.readUInt32BE(pos + 12);
      check(offset < end && end <= buf.length, 'Invalid font metadata');
      return buf.toString('latin1', offset, end).replaceAll('\0', '');
    }
    throw new Error('Missing font metadata: ' + name);
  }
  return buf.toString('latin1').replaceAll('\0', '');
}

export function createArchive(files, pack) {
  const complete = { ...files, ...checksums(files, Boolean(pack)) };
  const seen = new Set();
  const entries = Object.create(null);
  for (const file of Object.keys(complete).sort()) {
    assertPath(file, seen);
    entries[file] = [complete[file], { os: 3, attrs: 0o100644 << 16 }];
  }
  // fflate encodes local wall-clock components. Use a constant local timestamp in every zone.
  const zip = zipSync(entries, { mtime: new Date(2001, 0, 1), level: 6 });
  const actual = unzipSync(zip);
  check(Object.keys(actual).length === seen.size, 'ZIP inventory mismatch');
  for (const [name, bytes] of Object.entries(actual)) {
    check(Object.hasOwn(complete, name) && sha(complete[name]) === sha(bytes), 'ZIP file changed: ' + name);
    const binary = !pack && binaryAsset.test(name);
    const text = binary ? assetText(name, bytes) : utf8(bytes);
    check(binary || !text.includes('\0'), 'Unexpected binary file: ' + name);
    inspectText(name, name + '\n' + text, pack);
    if (pack && name.endsWith('.html')) inspectText(name, load(text)('body').text(), pack);
    if (pack && name.endsWith('.json')) inspectText(name, JSON.stringify(JSON.parse(text)), pack);
  }
  return { zip, bytes: zip.length, sha256: sha(zip), fileCount: seen.size };
}

export function assembleReleaseArchive(files, rev, catalog, pack) {
  const index = pack ? [
    '# ' + pack.displayName,
    '打开 site/index.html 预览。将 site 目录内容作为站点根目录，仅部署到预览环境。无需安装后端或数据库。',
    '核对正文、原文链接、发布日和核验日。检查网站根目录的 llms.txt 和 api/geo 端点是否与正文同步。',
    '页面默认 noindex。正式域名、询盘接收方式与发布授权仍需确认。本包未连接任何在线表单。',
    '交接给复核者时先校验 SHA256SUMS.txt，再核对 MANIFEST.json 和 RELEASE.json。仅 site 目录用于网站。',
  ] : [
    '# 齐普采编平台 · 内部源码',
    '本包只供内部团队使用。对外发送前请使用各客户独立静态包。',
    '在空目录解压，校验 SHA256SUMS.txt，使用 Node 24 依次执行 npm ci、node scripts/aihot-pack.ts verify-sync、npm run typecheck:app 和 npm run build -w @aihot/web。',
    '仅使用全新测试数据库。根据 .env.example 配置私有环境，保持采集、付费请求和推送关闭，执行 npm run db:migrate 后分别启动 API 和网页。',
    '交付包不含开发用测试集。全量测试和架构检查在完整仓库执行。打包过程不执行部署。',
  ];
  const profile = {
    edition: pack ? 'enterprise' : 'platform', format: pack ? 'static-preview' : 'internal-source',
    sourceCommit: rev.commit, sourceDateEpoch: rev.epoch, kernelSha256: rev.kernel.sha256,
    activePack: catalog[0], externalCallsDefault: false, deployed: false,
  };
  return createArchive({
    ...files,
    '00_A2A_INDEX.md': Buffer.from(index.join('\n\n') + '\n'),
    'RELEASE.json': Buffer.from(json(profile)),
    'PACK_CATALOG.json': Buffer.from(json({ schema: pack ? 'site-pack-catalog/1' : 'aihot-pack-catalog/1', packs: catalog })),
  }, pack);
}

async function createRelease(opts) {
  const ref = opts.ref ?? 'HEAD';
  const edition = opts.edition ?? 'all';
  const selected = opts.pack === 'hemao-coated-textiles' ? 'hemao' : opts.pack;
  check(['all', 'enterprise', 'platform'].includes(edition), 'Unknown --edition');
  check(edition === 'enterprise' ? Object.hasOwn(clients, selected) : !selected, 'Only enterprise releases need --pack hemao|zhufu-logistics');
  const roots = Object.fromEntries(Object.entries(clients).map(([id, c]) => [id,
    path.resolve(opts[c.opt] ?? path.join(ROOT, '..', 'aihot_branch_' + c.opt))]));
  const out = checkDestination(opts.out ?? path.join(ROOT, '.release'), [ROOT, ...Object.values(roots)]);
  const ids = ['chipshow', 'hemao', 'zhufu-logistics', 'b2b-universal'];
  check(listPackIds().join() === ids.toSorted().join(), 'Four approved pack IDs are required');
  const records = Object.fromEntries(ids.map(id => [id, readPackRaw(id)]));
  const main = revision(ROOT, ref, records.chipshow);
  const catalog = ids.map(id => {
    const { raw, pack, sha256 } = records[id];
    const errors = scanPackSafety(pack, raw);
    check(!errors.length, 'Unsafe industry configuration: ' + id + ' (' + errors.length + ')');
    return { packId: id, displayName: pack.displayName, packSha256: sha256,
      deliveryMode: pack.slot5Delivery.deliveryMode, verifiedPrimarySourceCount: pack.slot3Sources.verifiedPrimarySources.length };
  });
  const source = platformSource(main.commit);
  const { sources: receipts } = verifiedSourcesReceiptSchema.parse(JSON.parse(utf8(source['docs/editorial/verified-sources.json'])));
  for (const id of ids) {
    const { pack, sha256 } = records[id];
    check(sha(utf8(source['packs/' + id + '/pack.json']).replace(/\r\n/g, '\n')) === sha256, 'Pack differs from commit: ' + id);
    for (const entry of pack.slot3Sources.verifiedPrimarySources) assertVerifiedSourceReceipt(entry, pack, receipts);
  }
  const poison = JSON.parse(utf8(source['docs/editorial/2026-12-23-poison-samples-receipt.json']));
  const expected = Array.from({ length: 10 }, (_, i) => 'P-' + String(i + 1).padStart(2, '0'));
  check(poison.schema === 'aihot-poison-samples-receipt/1' && poison.blockedCount === expected.length
    && poison.cases.length === expected.length && expected.every(id =>
    poison.cases.some(c => c.id === id && c.blocked && c.expectedCodes.length && c.expectedCodes.every(code => c.actualCodes.includes(code)))),
  'Incomplete poison-test receipts');
  verifyStudioBundleSync(utf8(source['docs/studio/aihot-v6-studio-bundle.json']));
  const expectedDemoHtml = await buildDemo(path.join(ROOT, 'docs/studio/aihot-v6-studio-bundle.json'));
  check(utf8(source['docs/studio/aihot-v6-boss-demo.html']).replace(/\r\n/g, '\n') === expectedDemoHtml, 'Stale or tampered Studio demo HTML');

  const outputs = Object.create(null);
  const archives = {}, branches = {}, enterpriseScans = {};
  function include(key, file, rev, result) {
    const { zip, ...summary } = result;
    outputs[file] = zip;
    outputs[file + '.sha256'] = Buffer.from(summary.sha256 + '  ' + path.basename(file) + '\n');
    archives[key] = { file, ...summary };
    branches[key] = { branch: rev.branch, commit: rev.commit, kernelSha256: rev.kernel.sha256 };
  }
  if (edition !== 'enterprise') {
    include('platform', 'platform/AIHOT_v6_Platform_Chipshow_Universal.zip', main, assembleReleaseArchive(source, main, catalog));
    for (const file of docs) outputs['reports/' + path.basename(file)] = source[file];
  }
  const requested = edition === 'platform' ? [] : selected ? [selected] : Object.keys(clients);
  for (const id of requested) {
    const c = clients[id];
    const branch = revision(roots[id], 'HEAD', records[id]);
    check(branch.kernel.sha256 === main.kernel.sha256, 'KERNEL_FORK_DETECTED: ' + id);
    const delta = utf8(git(ROOT, 'diff', '--no-ext-diff', '--name-only', main.commit, branch.commit, '--')).trim();
    check(delta === 'site/selected-pack.ts', 'Only the selected-pack projection may differ: ' + id);
    const { pack } = records[id];
    const sample = JSON.parse(utf8(source['packs/' + id + '/deliverables/' + c.file]));
    const files = staticSite(pack, sample, receipts);
    const customer = assembleReleaseArchive(files, branch, catalog.filter(p => p.packId === id), pack);
    include(c.key, 'enterprise/' + id + '/' + c.zip, branch, customer);
    enterpriseScans[c.key] = { fileCount: customer.fileCount, violations: [] };
  }
  const meta = {
    schema: 'aihot-v6-release/1', builtAt: new Date().toISOString(), kernelHash: main.kernel,
    zeroKernelForkVerified: requested.length === Object.keys(clients).length, branches, enterpriseScans, archives,
  };
  outputs['RELEASE.json'] = Buffer.from(json(meta));
  outputs['PACK_CATALOG.json'] = Buffer.from(json({ schema: 'aihot-pack-catalog/1', packs: selected ? catalog.filter(p => p.packId === selected) : catalog }));
  outputs['00_A2A_INDEX.md'] = Buffer.from('# 交付检查\n\n先核对 SHA256SUMS.txt，再解压对应文件，按包内 00_A2A_INDEX.md 检查。只向对应客户交付其静态预览压缩包。源码及复核材料仅供内部团队使用。\n\n'
    + Object.values(archives).map(a => '- ' + a.file + '  ' + a.sha256).join('\n') + '\n');
  Object.assign(outputs, checksums(outputs));

  // Check every input again before writing. An interrupted run never grants permission to clear the directory.
  check(revision(ROOT, ref, records.chipshow).commit === main.commit, 'Platform changed during packaging');
  for (const id of requested) check(revision(roots[id], 'HEAD', records[id]).commit === branches[clients[id].key].commit, 'Client changed: ' + id);
  checkDestination(out, [ROOT, ...Object.values(roots)]);
  mkdirSync(path.dirname(out), { recursive: true });
  mkdirSync(out);
  for (const [name, bytes] of Object.entries(outputs)) {
    const dest = path.join(out, name);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, bytes, { flag: 'wx' });
    check(sha(readFileSync(dest)) === sha(bytes), 'Write verification failed: ' + name);
  }
  return { ok: true, releaseDir: out, kernelSha256: main.kernel.sha256, archives, enterpriseScans };
}

if (import.meta.main) {
  const options = Object.fromEntries(['out', 'ref', 'edition', 'pack', 'hemao', 'zhufu'].map(k => [k, { type: 'string' }]));
  const { values } = parseArgs({ options });
  console.log(json(await createRelease(values)));
}
