import { ACTIVE_PACK } from '@aihot/site/pack';
import { escapeUTF8 as escape } from 'entities';
import { visionTemplate, visualTemplates, type VisionSelection, type VisionContext } from '@aihot/contracts/geo-v5';
import type { Site } from '@aihot/contracts/geo-v4';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
import type { Sql, Tx } from '../db.ts';
import { approvedFigureBindings } from './studio-figure-lineage.ts';
import { readBoundClaims } from '../geo-gate/bindings.ts';
import { mediaLineageFailures } from '../geo-gate/media.ts';
import { sha256, stableJson } from '../lib/ids.ts';
import { readPreflight } from '../interlock/release.ts';
import { checkRights, currentRights, matchesFigure } from './studio-figure-auth.ts';
import { readDraftContext, GeoProblem } from './geo-v4-store.ts';
import { geoFacts } from './geo-evidence.ts';
import { finalizeReceipt, zipDraftFiles } from './draft-pack-assembler.ts';
import { rasterizeDeterministicFigure } from './studio-figures-render.ts';

type Template = VisionSelection['template'];
type Ref = Pick<VisionSelection, 'draftId' | 'draftVersion'>;
const invalid = (msg: string) => new GeoProblem(422, msg);
const pair = (text: string, pattern: RegExp) => {
  const match = pattern.exec(text);
  if (!match) throw invalid('缺少带单位的尺寸、分辨率或箱数，请核对所选事实');
  const values = [Number(match[1]), Number(match[2])];
  if (values.some(v => v <= 0 || v > 100000)) throw invalid('工程尺寸必须为有效正数');
  return values;
};
const value = (text: string, pattern: RegExp) => {
  const match = pattern.exec(text);
  if (!match || !Number.isSafeInteger(Number(match[1])) || Number(match[1]) < 1) throw invalid('缺少明确的版本、容量、位深或刷新条件');
  return Number(match[1]);
};
const result = (title: string, alt: string, caption: string, rows: string[][], diagram: string) =>
  ({ title, alt, caption, rows, diagram });

function fit(values: string[]) {
  const [w,h] = pair(values[0], /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*m$/i);
  const [cw,ch] = pair(values[1], /^(\d+)\s*[x×]\s*(\d+)(?:\s*[x×]\s*\d+)?\s*mm$/i);
  const cols = w * 1000 / cw, rows = h * 1000 / ch;
  if (Math.min(cols,rows) < 1 || Math.max(cols,rows) > 64 || Math.ceil(cols) * Math.ceil(rows) > 1024)
    throw invalid('请核对开口与箱体尺寸，网格超出单图范围');
  const scale = Math.min(540 / (cw * Math.ceil(cols)), 250 / (ch * Math.ceil(rows)));
  const x = cw * scale, y = ch * scale;
  const cases = [Math.floor, Math.ceil].map((round, i) => {
    const nx = round(cols), ny = round(rows);
    const label = i ? 'Cover opening' : 'Fit inside';
    const cells = Array.from({ length: nx * ny }, (_, n) =>
      '<rect x="' + (n % nx) * x + '" y="' + Math.floor(n / nx) * y + '" width="' + x + '" height="' + y +
      '" stroke="#fff" stroke-width="2" fill="' + (i ? '#2d6774' : '#188376') + '"/>').join('');
    const left = 430 + 740 * i - nx * x / 2;
    const top = 311 - ny * y / 2;
    const diagram = '<g transform="translate(' + left + ' ' + top + ')">' + cells +
      '<rect x="' + (nx - cols) * x / 2 + '" y="' + (ny - rows) * y / 2 + '" width="' + cols * x + '" height="' + rows * y +
      '" fill="none" stroke="#182d36" stroke-dasharray="9 5" stroke-width="3"/></g>';
    return { diagram, label, count: nx * ny, detail: nx + ' × ' + ny + ' = ' + nx * ny + ' cabinets, ' +
      nx * cw / 1000 + ' × ' + ny * ch / 1000 + ' m' };
  });
  return result('Whole cabinets in a fixed opening', 'Two cabinet layouts compare fitting inside and covering the same opening.',
    'Fit inside uses ' + cases[0].count + ' cabinets. Covering the opening uses ' + cases[1].count + ' cabinets.',
    [['Opening', values[0] + '  /  Cabinet ' + values[1]], ...cases.map(c => [c.label, c.detail])], cases.map(c => c.diagram).join(''));
}

const controllerVersionRe = new RegExp(ACTIVE_PACK.slot4Editorial.controllerVersionCheck.pattern, 'i');
function ports(values: string[]) {
  if (!controllerVersionRe.test(values[0])) throw invalid(ACTIVE_PACK.slot4Editorial.controllerVersionCheck.errorZh);
  const [w,h] = pair(values[1], /^(\d+)\s*[x×]\s*(\d+)\s*px$/i);
  const [cols,rows] = pair(values[2], /^(\d+)\s*[x×]\s*(\d+)\s*cabinets?$/i);
  const capacity = value(values[3], /^(\d+)\s*px(?:\/port)?$/i);
  const depth = value(values[4], /^(\d+)\s*[- ]?bit$/i), rate = value(values[5], /^(\d+)\s*Hz$/i);
  const load = w * h, perPort = Math.floor(capacity / load);
  if (!perPort) throw invalid('单箱像素数超过所选端口容量');
  const total = rows * cols, count = Math.ceil(total / perPort);
  if (count > 48) throw invalid('端口数超出单图展示范围');
  const block = Math.min(180, 1400 / count);
  const diagram = Array.from({length: count}, (_, i) => {
    const n = Math.min(total - perPort * i, perPort);
    return '<rect x="' + (100 + i * block) + '" y="204" width="' + (block - 9) + '" height="216" fill="#d6e6e6"/>' +
      '<rect x="' + (100 + i * block) + '" y="' + (420 - 216 * n * load / capacity) + '" width="' + (block - 9) +
      '" height="' + (216 * n * load / capacity) + '" fill="#176b75"/>';
  }).join('');
  return result('Pixel load by output port', 'Port loads allocate complete LED cabinets at the stated depth and frame rate.',
    total + ' cabinets require at least ' + count + ' outputs by pixel capacity. Verify the mapped signal path.',
    [['Profile', values[0] + ' / ' + depth + ' bit / ' + rate + ' Hz'], ['Per output', capacity + ' px ÷ ' + load + ' px = ' + perPort + ' whole cabinets'],
      ['Output count', total + ' cabinets ÷ ' + perPort + ' per port, rounded up to ' + count]], diagram);
}

function scope(template: 'us_power' | 'eu_scope', values: string[]) {
  if (values.some(v => !/^[\x20-\x7e]{1,67}$/.test(v))) throw invalid('请使用短英文批签条目，原值不得截断');
  const us = template === 'us_power';
  if (us && (!/^(?:120|208|240|277)(?:\/(?:208|240|277|480))? V(?:AC)? 60 Hz$/i.test(values[0]) ||
      !/^\d{2,3}(?:-\d{2,3})? V(?:AC)?(?: (?:50\/)?60 Hz)?$/i.test(values[1]) || /\b110\b/.test(values[1])))
    throw invalid('场地供电与设备输入需分别提供美国站已核准的电压条件');
  if (!us && (!/\b(?:commercial|advertising|retail|DOOH)\b/i.test(values[0]) ||
      !/\b(?:EU|European Union)\b/.test(values[1]) || /\b(?:VMS|traffic|roadway|UK|stock|EN ?12966)\b/i.test(values.join(' '))))
    throw invalid('欧盟商业项目不能套用道路、英国或库存声明');
  const labels = us ? ['Site supply','Rated cabinet input'] : ['Commercial use','EU project scope'];
  const diagram = labels.map((label,i) => '<g transform="translate(' + (94 + 734 * i) + ' 200)">' +
    '<rect width="670" height="220" rx="8" fill="' + (i ? '#204453' : '#176b75') + '"/>' +
    '<text x="36" y="90" fill="#fff" font-size="24">0' + (i + 1) + '</text>' +
    '<text x="36" y="150" fill="#fff" font-size="41">' + label + '</text></g>').join('');
  return result(us ? 'Site supply and rated input' : 'Commercial display scope',
    us ? 'The site supply and cabinet input are shown as separate electrical specifications.' :
      'Commercial application and project scope are shown separately for the European Union.',
    us ? 'Check the site supply against the exact cabinet rating before specifying equipment.' :
      'The stated scope applies to this commercial application in the European Union.',
    labels.map((label,i) => [label, values[i]]), diagram);
}

export function engineeringGraphic(template: Template, values: string[]) {
  visionTemplate.parse(template);
  const view = template === 'cabinet_fit' ? fit(values) : template === 'port_load' ? ports(values) : scope(template, values);
  const { title, diagram, rows, alt, caption } = view;
  const table = rows.map(([label, body], i) => '<g transform="translate(96 ' + (509 + 83 * i) + ')">' +
    '<path d="M0 0H1408" stroke="#b7cccc"/><text y="52" font-size="27" fill="#435f68">' + label +
    '</text><text x="380" y="52" font-size="27" font-weight="600">' + escape(body) + '</text></g>').join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900" ' +
    'font-family="Segoe UI, Arial, sans-serif" fill="#172f3b" role="img"><title>' + alt + '</title>' +
    '<rect width="1600" height="900" fill="#f6faf9"/><path d="M96 64H218" stroke="#16786d" stroke-width="9"/>' +
    '<text x="94" y="137" font-size="54" font-weight="600">' + title + '</text>' + diagram + table +
    '<text x="96" y="831" font-size="24" fill="#405b62">' + caption + '</text>' +
    `<text x="1504" y="831" text-anchor="end" font-size="24" font-weight="600">${escape(ACTIVE_PACK.slot4Editorial.engineeringVisionBadge)}</text></svg>`;
  return { svg, alt, caption, rows };
}

export async function visionContext(tx: Tx, site: Site, reference: Ref): Promise<VisionContext> {
  const parent = await readDraftContext(tx, site, reference.draftId, reference.draftVersion);
  if (parent.status !== 'approved') throw new GeoProblem(409, '请选用已批准的稿件版本');
  const review = parent.review;
  if (!review || review.draftVersion !== reference.draftVersion || CHIPSHOW_SITES[review.site].geoKey !== site)
    throw invalid('当前版本缺少本站已审工程资料');
  const { artifactId } = review;
  const claims = await readBoundClaims(tx, review.claimIds);
  const ids = new Set(claims.filter(c => c.site === review.site && sha256(c.text) === c.text_sha256)
    .flatMap(c => c.records.filter(r => r.publishable).map(r => r.record_id)));
  const truth = await geoFacts(tx, site);
  const facts = [...truth.values()].filter(f => ids.has(f.id) && f.approved && f.publicAllowed && f.sourceUrl)
    .map(({ id, field, value, sourceUrl }) => ({ id, field, value, sourceUrl }));
  const media = await approvedFigureBindings(tx, review.site, reference.draftId);
  const now = new Date();
  const assets = await Promise.all(review.figures.map(async item => {
    const grant = await currentRights(tx, site, { ...reference, artifactId, assetId: item.assetId });
    const slot = media.find(m => m.slot === item.slot && m.artifact === artifactId);
    const failures = grant ? checkRights(grant, item, { ...reference, site: review.site, artifactId }, 'web', now)
      : ['MEDIA_AUTH_MISSING'];
    if (!slot) failures.push('FIGURE_ADOPTION');
    else {
      failures.push(...mediaLineageFailures([slot.asset], review.site, slot.roadway, true));
      if (!matchesFigure(item, slot.asset)) failures.push('FIGURE_LINEAGE');
    }
    if (item.evidenceLevel !== 'schematic') failures.push('MEDIA_AUTH_SCHEMATIC_ONLY');
    return { assetId: item.assetId, sourceSha256: item.sourceSha256, scope: item.licenseScope,
      provenanceId: item.provenanceId, rightsId: item.rightsId, grant, failures };
  }));
  return { draftId: reference.draftId, draftVersion: reference.draftVersion, site, artifactId, assets, facts };
}

export function engineeringFiles(
  selection: VisionSelection, graphic: ReturnType<typeof engineeringGraphic>, webp: Buffer, provenance: object,
) {
  const { svg, alt, caption, rows } = graphic;
  const files: Record<string, Buffer> = {
    'figure.svg': Buffer.from(svg), 'figure.webp': webp,
    'figure.json': Buffer.from(JSON.stringify({ '@context': 'https://schema.org', '@type': 'ImageObject',
      contentUrl: 'figure.webp', width: 1600, height: 900, description: alt, caption }, null, 2)),
    'evidence.md': Buffer.from(['# ' + alt, '', caption, '', '| Input | Value |','|---|---|',
      ...rows.map(row => '| ' + row.join(' | ') + ' |')].join('\n')),
  };
  if (selection.purpose === 'storyboard') {
    files['storyboard.json'] = Buffer.from(JSON.stringify({ keyframe: 'figure.webp', start: 0, end: 6, alt, caption }, null, 2));
    files['caption.vtt'] = Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:06.000\n' + caption + '\n');
  }
  finalizeReceipt(files, { selection, provenance, offline: true });
  return zipDraftFiles(files);
}

export async function prepareVision(db: Sql, site: Site, selection: VisionSelection, signature?: string) {
  if (site !== visualTemplates[selection.template]?.site) throw invalid('工程图模板不属于当前站点');
  const { draftId, draftVersion, artifactId } = selection;
  return db.begin('isolation level repeatable read read only', async tx => {
    const context = await visionContext(tx, site, { draftId, draftVersion });
    const asset = context.assets.find(a => a.assetId === selection.assetId);
    if (artifactId !== context.artifactId || !asset?.grant || asset.failures.length ||
        !asset.grant.purposes.includes(selection.purpose)) throw invalid('素材授权、用途或成品版本不匹配');
    const selected = selection.factIds.map(id => {
      const fact = context.facts.find(f => f.id === id);
      if (!fact) throw invalid('工程输入未与当前稿件的批准事实绑定');
      return fact;
    });
    const proof = await readPreflight(tx, { draftId, draftVersion });
    if (!proof.page) throw invalid('原稿交付检查未通过 · ' + proof.verdict.failures.join('、'));
    const graphic = engineeringGraphic(selection.template, selected.map(f => f.value));
    const webp = await rasterizeDeterministicFigure(graphic.svg);
    const provenance = { site, hash: proof.page.contentHash, references: selected,
      provenanceId: asset.grant.provenanceId, rightsId: asset.grant.rightsId, evidenceRef: asset.grant.evidenceRef,
      evidenceSha256: asset.grant.evidenceSha256, sourceSha256: asset.sourceSha256 };
    const digest = sha256(stableJson({ selection, provenance, svg: sha256(graphic.svg), webp: sha256(webp) }));
    if (!signature) return { image: 'data:image/webp;base64,' + webp.toString('base64'), alt: graphic.alt, caption: graphic.caption,
      rows: graphic.rows, signature: digest };
    if (digest !== signature) throw new GeoProblem(409, '工程图或授权已更新，请重新预览');
    return engineeringFiles(selection, graphic, webp, provenance);
  });
}
