import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempDisposableSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { load } from 'cheerio';
import { z } from 'zod';
import { CHIPSHOW_SITES, CHIPSHOW_SITE_CODES, chipshowSiteForHostname, inferChipshowSiteFromUrl,
  isChipshowReleaseHost, site, siteRouting } from '@aihot/contracts/studio-interlock';
import { geoOutcomesFilter } from '@aihot/contracts/studio-geo-revenue';
import { artifactHash } from '@aihot/backend/geo-gate/index';
import { projectSiteCopy } from '@aihot/backend/interlock/site-copy';
import { csmSovereigntyFailures } from '@aihot/backend/interlock/three-site-routing';
import { wave12InterlockPreset } from '@aihot/backend/kb-ingest/policy';
import { sha256 } from '@aihot/backend/lib/ids';
import { renderCmax4kPack } from '@aihot/backend/studio/cmax-4k-draft-pack';
import { renderOutdoorCslimPack } from '@aihot/backend/studio/outdoor-cslim-draft-pack';
import { renderLocalSiteDraftPack } from '@aihot/backend/studio/site-draft-pack';
import { studioReleaseDocument } from '@aihot/backend/studio/studio-interlock-document';
import { checkProductionSize } from '../scripts/check-production-size.ts';
import { b014Fixture, proposed } from './ticket-01-fixture.ts';
import { exampleDraft, guideUrl } from './ticket-02-fixture.ts';

const protectedTargets = ['https://www.chipshow.com/de/guide/', '//de/', '/csm-sitemap.xml', '/wp-content/themes/shared/header.php'];
const disclaimers = /for reference only|non[- ]binding|not a guarantee|subject to actual (?:conditions|circumstances)|disclaimer|仅供参考|不构成承诺|具体以实际为准/i;
const retiredTheme = /#(?:fbfaf6|f3f4ee|183d45|18575a|27656a|21584e|203c3e|265866)\b|\bGeorgia\b/i;

function checkArtwork(source:string, name:string) {
  assert.doesNotMatch(source, retiredTheme, name);
  const $ = load(source, {xml:name.endsWith('.svg')});
  $('svg').each((_,node)=>{
    const svg=$(node), width=svg.attr('width')?.match(/^(\d+(?:\.\d+)?)(?:px)?$/);
    if (width && Number(width[1])<=24) return;
    const count=svg.find('path,polygon,rect,circle,line').length;
    assert.ok(count>=25,'SLOP_PRIMITIVE_SVG_FORBIDDEN '+name+' '+count);
    const route=svg.attr('data-visual-route');
    if (route==='R3') {
      assert.equal(svg.attr('data-generator'),'anatomy-iso-kit',name);
      assert.ok(count>=45,name);
    } else {
      assert.equal(route,'R2',name);
      assert.ok(count>=30,name);
    }
  });
  $('img[src^="data:image/svg+xml"]').each((_,node)=>{
    const src=$(node).attr('src')!, comma=src.indexOf(',');
    const svg=src.slice(0,comma).includes(';base64') ? Buffer.from(src.slice(comma+1),'base64').toString() : decodeURIComponent(src.slice(comma+1));
    checkArtwork(svg,name+'.svg');
  });
}

test('Studio sources and visual masters use the current industrial palette', () => {
  const root=fileURLToPath(new URL('../packages/backend/src/studio/',import.meta.url));
  for (const name of readdirSync(root,{recursive:true,encoding:'utf8'})) {
    if (/\.(ts|html|svg)$/.test(name)) assert.doesNotMatch(readFileSync(path.join(root,name),'utf8'),retiredTheme,name);
  }
});

test('diagram guard rejects primitive standalone and inline drawings and checks regional raster sources', async () => {
  const primitive='<svg width="310"><rect/><rect/><path/></svg>';
  for (const source of [primitive,'<html><body>'+primitive+'</body></html>']) {
    assert.throws(()=>checkArtwork(source,'sample'),/SLOP_PRIMITIVE_SVG_FORBIDDEN/);
  }
  for (const market of ['US','EU'] as const) checkArtwork((await exampleDraft(market)).original.toString(),market+'.svg');
});
const pageNode = z.object({
  publisher:z.object({'@type':z.literal('Organization'), name:z.literal('Chipshow')}),
  author:z.object({'@type':z.literal('Organization'), name:z.literal('Chipshow')}),
  datePublished:z.iso.datetime(),
  dateModified:z.iso.datetime(),
});
const breadcrumbs = z.object({'@type':z.literal('BreadcrumbList'), itemListElement:z.array(z.object({name:z.string().min(1)})).min(2)});

test('both renderers reject CSM targets at the render boundary', async () => {
  const {input, review, doc, copy, pack} = await exampleDraft('GLOBAL');
  const binding = {draftId:input.draftId, artifactId:review.artifactId, workItemId:review.workItemId, contentHash:pack.contentHash};
  for (const target of protectedTargets) {
    assert.throws(() => renderLocalSiteDraftPack(input, {...review, canonicalUrl:target}, doc, pack.contentHash, copy), /CSM_SOVEREIGNTY_BLOCKED/);
    assert.throws(() => renderLocalSiteDraftPack(input, review, doc, pack.contentHash,
      {...copy, articleHtml:`<a href="${target}">Drawing</a>`}), /CSM_SOVEREIGNTY_BLOCKED/);
    assert.throws(() => renderLocalSiteDraftPack(input, review, doc, pack.contentHash,
      {...copy, candidates:[{locale:'de', url:target}]}), /CSM_SOVEREIGNTY_BLOCKED/);
    await assert.rejects(renderCmax4kPack(2, {...binding, canonicalUrl:target}), /CSM_SOVEREIGNTY_BLOCKED/);
    await assert.rejects(renderOutdoorCslimPack('EU',2,{...binding,canonicalUrl:target}), /CSM_SOVEREIGNTY_BLOCKED/);
  }
});

test('release, GEO and site inference agree for every owned domain', () => {
  const expected = {
    GLOBAL:['global', 'chipshow.com', 'www.chipshow.com'],
    US:['us', 'chipshowledusa.com', 'www.chipshowledusa.com'],
    EU:['eu', 'chipshow.eu', 'chipshow.eu'],
  } as const;
  assert.deepEqual(new Set(site.options), new Set(Object.keys(expected)));
  assert.deepEqual(new Set(CHIPSHOW_SITE_CODES), new Set(Object.values(expected).map(([geo]) => geo)));
  for (const key of site.options) {
    const [geo, domain, canonical] = expected[key];
    assert.equal(siteRouting[key].canonicalHost, canonical);
    assert.equal(CHIPSHOW_SITES[key].geoKey, geo);
    for (const host of [canonical, domain, 'docs.'+domain]) {
      assert.equal(chipshowSiteForHostname(host)?.releaseKey, key);
      const canonicalUrl = 'https://'+host+'/guides/test';
      const filter = geoOutcomesFilter.parse({site:inferChipshowSiteFromUrl(canonicalUrl), canonicalUrl});
      assert.equal(filter.site, geo);
    }
    assert.ok(isChipshowReleaseHost(key, canonical));
    assert.ok(isChipshowReleaseHost(key, domain));
    assert.equal(inferChipshowSiteFromUrl('https://'+domain+'.example.org/'), null);
  }
  assert.equal(inferChipshowSiteFromUrl('https://chipshow.eu/guides/chipshowledusa.com'), 'eu');
});

test('two C-MAX renders compile the real browser codec once and return identical files', async t => {
  const realModule = import.meta.resolve('rolldown');
  const counted = 'data:text/javascript,'+encodeURIComponent(`
    import { rolldown as compile } from ${JSON.stringify(realModule)};
    export let calls = 0;
    export function rolldown(...args) { calls++; return compile(...args); }
  `);
  const fresh = import.meta.resolve('@aihot/backend/studio/cmax-4k-draft-pack')+'?count-compilations';
  const hook = registerHooks({resolve(specifier, context, next) {
    if (specifier === 'rolldown' && context.parentURL === fresh) return {url:counted, shortCircuit:true};
    return next(specifier, context);
  }});
  t.after(() => hook.deregister());
  const renderer:typeof import('@aihot/backend/studio/cmax-4k-draft-pack') = await import(fresh);
  const compiler = await import(counted);
  const first = await renderer.renderCmax4kPack(2);
  assert.equal(compiler.calls, 1);
  const second = await renderer.renderCmax4kPack(2);
  assert.equal(compiler.calls, 1);
  assert.deepEqual(second.files, first.files);
});

function checkPack(label:string, base:string, files:Record<string,Buffer>) {
  function checkTarget(target:string) {
    if (target.startsWith('data:image/')) return;
    assert.deepEqual(csmSovereigntyFailures([target], base), [], label+' '+target);
  }
  function checkText(text:string) {
    for (const url of text.match(/https?:\/\/[^\s<>"'()\]]+/gi) ?? []) checkTarget(url);
  }
  function checkJson(text:string) {
    return JSON.parse(text, (_key, value:unknown) => {
      if (typeof value === 'string') {
        if (/^[^\s]*[\/\\][^\s]*$/.test(value)) checkTarget(value);
        else checkText(value);
      }
      return value;
    });
  }
  assert.ok(files['index.html'], label);
  for (const [name, bytes] of Object.entries(files)) {
    if (/\.(?:html|svg)$/.test(name)) checkArtwork(bytes.toString(),label+'/'+name);
    if (name.endsWith('.json')) checkJson(bytes.toString());
    if (!name.endsWith('.html')) continue;
    const $ = load(bytes.toString()), context = label+'/'+name;
    assert.equal($('meta[name="robots"]').attr('content'), 'noindex, nofollow', context);
    assert.equal($('meta[property="og:title"]').attr('content'), $('h1').text(), context);
    assert.ok($('meta[name="twitter:card"]').attr('content'), context);
    const graphs = $('script[type="application/ld+json"]').toArray().flatMap(el =>
      z.object({'@graph':z.array(z.unknown())}).parse(checkJson($(el).text()))['@graph']);
    assert.ok(graphs.some(node => pageNode.safeParse(node).success), context+' publisher and modified date');
    assert.ok(graphs.some(node => breadcrumbs.safeParse(node).success), context+' breadcrumbs');
    $('script[type="application/json"]').each((_, el) => { checkJson($(el).text()); });
    for (const attr of ['href', 'src', 'action', 'formaction', 'poster']) {
      $('['+attr+']').each((_, el) => checkTarget($(el).attr(attr)!));
    }
    $('meta[property="og:url"]').each((_, el) => checkTarget($(el).attr('content')!));
    $('script, style').remove();
    checkText($('body').text());
    const surfaces = 'header, .hero, [data-hero], h1, h2, h1 + p, #direct-answer, a, button, [role="button"], input[type="submit"]';
    $(surfaces).each((_, el) => assert.doesNotMatch([$(el).text(), $(el).attr('value'), $(el).attr('aria-label')].join(' '), disclaimers, context));
  }
}

test('all T01 through T04 outward files respect CSM ownership and each HTML page carries draft metadata', async () => {
  const {draft, review, figure, jpg} = await b014Fixture();
  const input = {draftId:'B014-local', draftVersion:review.draftVersion};
  const doc = studioReleaseDocument(input.draftId, draft, review);
  const copy = projectSiteCopy(doc, review, [{media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en}],
    [{claim_id:'B014-extraction', site:'GLOBAL', text:proposed[3], text_sha256:sha256(proposed[3]), records:[]}], wave12InterlockPreset);
  assert.deepEqual(copy.failures, []);
  const b014 = renderLocalSiteDraftPack(input, review, doc, artifactHash(copy.candidate), copy);
  checkPack('T01', review.canonicalUrl, {...b014.files, 'preview.html':Buffer.from(b014.pack.html)});
  for (const key of site.options) {
    const candidate = await exampleDraft(key);
    checkPack('T02 '+key, guideUrl(key), {...candidate.files, 'preview.html':Buffer.from(candidate.pack.html)});
  }
  const cmax = await renderCmax4kPack(2);
  checkPack('T03', cmax.receipt.canonicalUrl, cmax.files);
  for (const market of ['US','EU'] as const) {
    const pack = await renderOutdoorCslimPack(market,2);
    checkPack('T04 '+market,pack.receipt.canonicalUrl,pack.files);
  }
});

test('production size CLI passes on the repository', () => {
  execFileSync(process.execPath, ['scripts/check-production-size.ts'], {cwd:new URL('../', import.meta.url), stdio:'inherit'});
});

test('the size ratchet distinguishes growth, new files and the absolute ceiling', () => {
  using repo = mkdtempDisposableSync(path.join(tmpdir(), 'size-ratchet-'));
  const at = (name:string) => path.join(repo.path, name);
  const writeLines = (name:string, lines:number) => writeFileSync(at(name), Array(lines).fill('line').join('\r\n'));
  const git = (...args:string[]) => execFileSync('git', args, {cwd:repo.path, stdio:'inherit'});
  mkdirSync(at('apps/web/tests'), {recursive:true});
  mkdirSync(at('packages/core/build'), {recursive:true});
  writeFileSync(at('.gitignore'), 'build/\n');
  git('init', '--quiet');
  writeLines('apps/web/legacy.ts', 900);
  writeLines('packages/core/limit.ts', 800);
  git('add', '.');
  const fd = openSync(at('tree'), 'w');
  try { execFileSync('git', ['write-tree'], {cwd:repo.path, stdio:['ignore', fd, 'inherit']}); }
  finally { closeSync(fd); }
  const base = readFileSync(at('tree'), 'utf8').trim();

  writeLines('apps/web/new.tsx', 800);
  for (const excluded of ['apps/web/tests/fixture.ts', 'apps/web/view.test.tsx', 'packages/core/build/generated.ts']) writeLines(excluded, 1001);
  assert.deepEqual(checkProductionSize(repo.path, base), []);
  writeLines('apps/web/new.tsx', 801);
  writeLines('packages/core/limit.ts', 801);
  writeLines('apps/web/legacy.ts', 901);
  const violations = checkProductionSize(repo.path, base);
  assert.equal(violations.length, 3);
  assert.ok(violations.some(problem => problem.includes('new production file')));
  assert.ok(violations.some(problem => problem.includes('grew from 800 to 801')));
  assert.ok(violations.some(problem => problem.includes('grew from 900 to 901')));
  writeLines('apps/web/legacy.ts', 1001);
  assert.ok(checkProductionSize(repo.path, base).some(problem => problem.includes('1000-line limit')));
});
