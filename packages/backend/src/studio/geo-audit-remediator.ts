import { ACTIVE_PACK } from '@aihot/site/pack';
import { z } from 'zod';
import { load } from 'cheerio';
import { publicHtmlText } from './studio-reviewed-html.ts';
import { publicCopyIssue } from '@aihot/site/editorial';
import { richResultNodes } from '../geo-gate/schema.ts';
import { gscPreflightWrite, type GscPreflightResponse } from '@aihot/contracts/geo-v5';
import { chipshowSiteForHostname, CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
import { belongsToSite, checkState, geoSite, ruleIds, type RuleId } from '@aihot/contracts/geo-v4';

const ruleResult = z.strictObject({
  id: z.enum(ruleIds),
  title: z.string().min(1),
  state: checkState,
  evidence: z.string().max(420),
  order: z.strictObject({
    symptom: z.string(), evidence: z.string(), repair: z.string(), acceptance: z.string(),
  }).nullable(),
});

export const fourPartRemediationsInputSchema = z.strictObject({
  site: geoSite,
  targetUrl: z.httpUrl({ abort: true }).max(2048),
  ruleResults: z.array(ruleResult).max(ruleIds.length).refine(
    rows => new Set(rows.map(r => r.id)).size === rows.length, 'Duplicate audit rule'),
}).refine(({ site, targetUrl }) => {
  if (!belongsToSite(targetUrl, site)) return false;
  const url = new URL(targetUrl);
  return !url.search && !url.hash;
}, 'Audit target must be a clean URL on the selected English site, outside CSM');

const category = (id: RuleId) => id.startsWith('D') ? 'findability' : id.startsWith('U') ? 'understandability' : 'trustworthiness';
const market = {
  global: '全球站只写通用选型与可复算参数，地区规范、许可及库存交对应站点。',
  us: '美国站按 120/208/240/277V 60Hz 区分场地供电与型号输入，逐项核对 UL 48、FCC 证据。',
  eu: '欧盟商显 DOOH 按 230/400V 50Hz 核对 CE、EN 55032，排除道路 VMS 标准。UK 单列。',
};

// Snippets are previews. The audit evidence and suggested copy are never executable template input.
type Remedy = [priority: 'P0' | 'P1' | 'P2', point: string, snippet: string, verify: string];
const remedies: Record<RuleId, Remedy> = {
  D1: ['P0', '按目标路径复核搜索与用户访问，保留独立训练策略。',
    'User-agent: OAI-SearchBot\nAllow: {path}', '用原 robots 规则和目标路径逐个复算访问许可。'],
  D2: ['P2', '仅登记已核实的本站导航。',
    `${ACTIVE_PACK.slot4Editorial.llmsTitlePrefix}\n\n## Engineering\n- [Engineering guide]({url})`, '核对 llms.txt 中每个链接的归属及发布回执。'],
  D3: ['P0', '替换冲突的规范链接，禁止叠加第二条。',
    '<link rel="canonical" href="{url}">', '核对唯一自指 canonical 及地区语言页回链。'],
  D4: ['P0', '先确认允许索引，只修改已批准的公开页面。',
    '<url><loc>{url}</loc></url>', '交叉检查 sitemap、meta robots 与 X-Robots-Tag，预览稿继续禁止索引。'],
  D5: ['P1', '采购答案应随首个 HTML 响应返回。',
    '<main><p>{{reviewedAnswer}}</p></main>', '关闭脚本后检查首段与规格数据是否仍可读取。'],
  D6: ['P0', '确认实际响应和跳转链，不能以草稿冒充线上成功。',
    'GET {path} HTTP/1.1\nHost: {host}', '核对最终本站响应 200、HTML 类型、正文、大小和跳转次数。'],
  U1: ['P1', '标题与唯一 H1 标识同一实体。',
    '<title>{{pageTitle}}</title>\n<h1>{{entityName}}</h1>', '核标题非空且正文只有一个 H1。'],
  U2: ['P2', '首段说明采购用途和适用边界。',
    '<p>Designed for {{application}}. {{verifiedLimit}}</p>', '检查首段是否回答买家的第一问。'],
  U3: ['P1', '按实际页型选择结构化数据，名称与可见内容一致。',
    '{"@context":"https://schema.org","@type":"{{pageType}}","name":"{{visibleName}}","url":"{url}"}',
    '解析 JSON-LD，核对类型、名称和可见字段。'],
  U4: ['P1', '产品规格标出字段、单位和测试条件。',
    '<table><caption>{{model}}</caption><tr><th scope="row">{{field}}</th><td>{{valueWithUnit}}</td></tr></table>',
    '逐行比对规格表与当前型号的批准版本。'],
  U5: ['P0', '地区声明必须绑定同型号同市场的批签。',
    '<span data-fact-id="{{factId}}" data-entity="{{model}}" data-field="{{field}}">{{verifiedValue}}</span>',
    '按目标法域重验型号、电压、证书与来源。'],
  U6: ['P1', '采购咨询入口应指向本站已核实的询盘地址。',
    '<a href="{{approvedContactUrl}}">Request a quote</a>', '验证链接归属与参数保留，不提交表单。'],
  T1: ['P0', '每条产品断言关联有效的公开事实。',
    '<!-- Remove the claim until its model, field and value match the signed record. -->',
    '对照当前事实 ID、公开许可和原文数值。'],
  T2: ['P0', '撤下过期或无日期的库存、价格、交期和质保承诺。',
    '<!-- Omit availability and terms until a dated approval is supplied. -->',
    '核对仓别、SKU、适用范围和有效期。'],
  T3: ['P0', '整机资质必须有同版型号的可追溯凭证。',
    '<!-- Remove unsupported certification claims and badges. -->', '核验证书主体、型号、标准及有效期。'],
  T4: ['P0', ACTIVE_PACK.slot4Editorial.auditIdentityTitleZh,
    ACTIVE_PACK.slot4Editorial.auditOgSiteNameMeta, '核对站点名称、页脚主体及联系方式。'],
  T5: ['P0', '未授权图片撤下，示意图不得冒充实拍。',
    '<figure><img src="{{licensedImage}}" alt="{{alt}}"><figcaption>{{provenance}}</figcaption></figure>',
    '核对来源、授权地域、用途、图注与替代文本。'],
  T6: ['P1', '分开标配、选配和按单定制。',
    '<dl><dt>Standard</dt><dd>{{standard}}</dd><dt>Optional</dt><dd>{{options}}</dd></dl>',
    '按当前配置清单检查每个选项与限制。'],
};

export function buildFourPartRemediations(input: z.input<typeof fourPartRemediationsInputSchema>) {
  const { site, targetUrl, ruleResults } = fourPartRemediationsInputSchema.parse(input);
  const page = new URL(targetUrl);
  page.protocol = 'https:';
  page.host = Object.values(CHIPSHOW_SITES).find(s => s.geoKey === site)!.canonicalHost;
  return ruleResults.filter(r => r.state === 'FAIL' || r.state === 'PENDING_PM').map(r => {
    const [priority, point, snippet, verify] = remedies[r.id];
    const pending = r.state === 'PENDING_PM';
    return {
      ruleId: r.id,
      category: category(r.id),
      priority,
      techKeyPoints: [point, market[site]],
      currentState: `${r.state} · ${r.title} · ${r.evidence}`,
      fixCodeSnippet: pending
        ? '<!-- PENDING_PM: withhold this claim until the current model and market are approved. -->'
        : snippet.replace('{url}', () => page.href.replaceAll('&', '&amp;'))
          .replace('{path}', () => page.pathname).replace('{host}', page.hostname),
      deploymentVerification: [
        pending ? '先取产品经理批签，未批准前禁止部署。' : '先在离线副本预览差异，保留原始版本。',
        `仅核对 ${page.href}，隔离 4edaa026、csm-sitemap.xml 与独立语言目录。`,
        verify,
        `获准后复检 ${r.id}，失败恢复原版本并复验。`,
      ],
    };
  }).sort((a, b) => a.priority.localeCompare(b.priority) || a.ruleId.localeCompare(b.ruleId));
}

export const gscPreflightGateInputSchema = gscPreflightWrite.extend({ site: geoSite });
type Blocker = GscPreflightResponse['blockers'][number];
const guidance: Record<Blocker['code'], [RuleId, string, string, string]> = {
  DATASET_LICENSE_INVALID: ['U3', '数据集许可地址缺失或无效', '核实授权后填写 license，例如 https://creativecommons.org/licenses/by/4.0/', '每个 Dataset 都有不含凭据的 HTTPS 许可地址。'],
  JSON_LD_SYNTAX_INVALID: ['U3', 'JSON-LD 语法错误', '修复引号、逗号和括号。', '每个 JSON-LD 脚本都能单独解析。'],
  VIDEO_UPLOAD_DATE_TIMEZONE: ['U3', '上传日期缺少有效时间或时区', '按原始时区填写，例如 2026-12-12T00:00:00+08:00。', 'uploadDate 为带时区的有效时间。'],
  VIDEO_DURATION_FRACTIONAL_OR_INVALID: ['U3', '视频时长格式错误', '按实际整数时长填写，例如 PT13S。', 'duration 有单位且不含小数。'],
  VIDEO_BODY_ORPHAN: ['U3', '正文缺少对应视频', '恢复可见播放器与对应锚点，或移除 VideoObject。', '正文能定位到视频。'],
  IMAGE_OBJECT_LICENSE_MISSING: ['T5', '图片授权信息不完整', '核实并补齐 license、acquireLicensePage 和 copyrightNotice。', '两个授权地址均为 HTTPS，版权声明非空。'],
  HEAD_MARKDOWN_ALTERNATE_TRAP: ['D4', '页头暴露 Markdown 替代页', '移除 Markdown link。', '页头无 Markdown 替代页。'],
  RESERVED_WP_PAGE_QUERY_TRAP: ['D6', '询盘路径或分页参数冲突', '来源用 from_page=<slug>，美欧配置入口用 /contact-us/?studio_cfg=…', 'page 仅用于数字分页，配置入口正确。'],
  CORE_PRODUCT_DOM_MUTATION: ['D5', '产品正文被改动', '恢复原 body，撤除注入标记。', '正文与基线一致且没有注入组件。'],
  DISCONTINUED_OR_RETIRED_SKU: ['T1', '出现停产型号或推广旧款', ACTIVE_PACK.slot4Editorial.auditDiscontinuedSkuGuidanceZh, '仅保留明确标注的历史替代说明。'],
  CROSS_MARKET_OR_STANDARD_LEAK: ['U5', '品牌、语言或地区标准冲突', '移除内部品牌，核对语言、供电、亮度单位和道路标准适用范围。', '只保留当前市场与用途适用的声明。'],
};

const excludedRoad = /(?:\bnon[- ]|\b(?:not covered by|does not require|excludes?|excluding|excluded from|exempt from|outside the scope of)\s+)EN[ -]*12966\b|\bEN[ -]*12966\s+(?:(?:is|does)\s+)?(?:not (?:applicable|required|apply|cover)|excluded|out of scope|applies to road VMS only)\b/gi;
const marketLeaks = {
  eu: /\b(?:(?:120|208|240|277)\s*V(?:AC|DC)?|60\s*Hz|UL\s*(?:48|1433)|NFPA\s*70|NEC|FCC\s*Part\s*15|nits)\b/i,
  us: /\b(?:(?:230|400)\s*V(?:AC|DC)?|50\s*Hz|CE|EN\s*(?:55032|12966)|UKCA)\b/i,
};

export function evaluateGscRichResultPreflight(input: z.input<typeof gscPreflightGateInputSchema>): GscPreflightResponse {
  const { site, targetUrl, html, baselineBodyHtml, locale, isVmsTopic } = gscPreflightGateInputSchema.parse(input);
  const $ = load(html);
  const body = $('body');
  const findings = new Map<Blocker['code'], Blocker>();
  function fail(code: Blocker['code'], evidence: string) {
    if (findings.has(code)) return;
    const [ruleId, symptom, repair, acceptance] = guidance[code];
    findings.set(code, { code, ruleId, priority: 'P0', symptom, evidence: evidence.slice(0, 300), repair, acceptance });
  }

  $('head link').each((_, el) => {
    const { type, rel, href } = el.attribs;
    if (/^text\/markdown\b/i.test(type) || (/(?:^|\s)alternate(?:\s|$)/i.test(rel) && /\.md(?:[?#]|$)/i.test(href)))
      fail('HEAD_MARKDOWN_ALTERNATE_TRAP', $.html(el));
  });
  $('a[href], form[action]').each((_, el) => {
    const raw = el.name === 'a' ? el.attribs.href : el.attribs.action;
    const url = URL.parse(raw, targetUrl);
    if (!url || !chipshowSiteForHostname(url.hostname)) return;
    if (url.searchParams.getAll('page').some(v => !/^\d+$/.test(v)) ||
      (site !== 'global' && /^\/contact\/?$/i.test(url.pathname) && url.searchParams.has('studio_cfg')))
      fail('RESERVED_WP_PAGE_QUERY_TRAP', raw);
  });
  const product = /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?(?:products?|product-category)(?:\/|$)/i.test(new URL(targetUrl).pathname);
  const marker = ACTIVE_PACK.slot1Identity.domInjectSelector;
  if (product && ((baselineBodyHtml !== undefined && body.html() !== baselineBodyHtml) || body.is(marker) || body.find(marker).length))
    fail('CORE_PRODUCT_DOM_MUTATION', targetUrl);

  const scripts = $('script[type]').filter((_, el) => /^application\/ld\+json(?:\s*;|$)/i.test(el.attribs.type.trim()))
    .map((_, el) => $(el).text()).get();
  $('script,style,template,noscript,[hidden],[aria-hidden="true"]').remove();
  $('[style]').filter((_, el) => /(?:display\s*:\s*none|visibility\s*:\s*hidden)\b/i.test(el.attribs.style)).remove();
  const player = body.find('video').length || body.find('iframe[src]').toArray().some(el => /youtube|youtu\.be|vimeo|video/i.test(el.attribs.src));
  const media = player || body.find('source[type],embed[src]').toArray().some(el => el.name === 'source'
    ? /^video\//i.test(el.attribs.type) : /youtube|youtu\.be|vimeo|video/i.test(el.attribs.src));
  const ids = new Set(body.find('[id]').map((_, el) => el.attribs.id).get());
  const fields = [$('title').text(), ...$('meta[content]').map((_, el) => el.attribs.content).get(),
    ...$('[alt]').map((_, el) => el.attribs.alt).get()];
  $('br,p,li,h1,h2,h3,div,section,tr').each((_, el) => { $(el).before('\n').after('\n'); });
  fields.push(body.text());
  for (const [i, raw] of scripts.entries()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      fail('JSON_LD_SYNTAX_INVALID', 'JSON-LD #' + (i + 1) + ' · ' + error.message);
      continue;
    }
    for (const node of richResultNodes(parsed, fields)) {
      const ref = 'JSON-LD #' + (i + 1) + ' ' + node.id;
      if (node.datasetLicense) fail('DATASET_LICENSE_INVALID', ref + ' Dataset.license');
      if (node.videoDate) fail('VIDEO_UPLOAD_DATE_TIMEZONE', ref + ' VideoObject.uploadDate');
      if (node.videoDuration) fail('VIDEO_DURATION_FRACTIONAL_OR_INVALID', ref + ' VideoObject.duration');
      if (node.imageLicense) fail('IMAGE_OBJECT_LICENSE_MISSING', ref + ' ImageObject');
      const fragment = node.id.split('#')[1];
      if (node.video && (!media || (fragment && !ids.has(fragment) && !player))) fail('VIDEO_BODY_ORPHAN', ref);
    }
  }
  const copy = fields.join('\n');
  const leak = publicCopyIssue(publicHtmlText($) + '\n' + copy, locale) ||
    copy.match(/\b110[\s-–]*v(?:ac|dc|olts?)?\b/i)?.[0] ||
    (site !== 'global' && copy.match(marketLeaks[site])?.[0]);
  if (leak) fail('CROSS_MARKET_OR_STANDARD_LEAK', leak);
  for (const sentence of copy.split(/\n+|[;!?。]|\.(?=\s|$)|\s+(?:but|however)\s+/i)) {
    if (/\bc[- ]?beetle\b/i.test(sentence) || (/\bc[- ]?lite(?:-plus|\s+plus)?\b/i.test(sentence) &&
      !/\b(?:retired|legacy|replaced by C-(?:Carbon|Slim))\b/i.test(sentence)))
      fail('DISCONTINUED_OR_RETIRED_SKU', sentence);
    if (!isVmsTopic && !/\bC-TRA-VMS\b/i.test(sentence) && /\bEN[ -]*12966\b/i.test(sentence.replace(excludedRoad, '')))
      fail('CROSS_MARKET_OR_STANDARD_LEAK', sentence);
  }
  const blockers = [...findings.values()];
  const packets = blockers.map(({ ruleId, priority, symptom, evidence, repair, acceptance }) => ({
    ruleId, priority, category: category(ruleId), techKeyPoints: [symptom, market[site]],
    currentState: evidence, fixCodeSnippet: repair, deploymentVerification: [acceptance],
  }));
  return { status: blockers.length ? 'FAIL' : 'PASS', site, targetUrl, blockers, packets };
}
