import { z } from 'zod';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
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
  return !url.search && !url.hash && !/\/\/|%2f|%5c|%25|4edaa026|csm-sitemap\.xml/i.test(url.pathname);
}, 'Audit target must be a clean URL on the selected English site, outside CSM');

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
    '# Chipshow\n\n## Engineering\n- [Engineering guide]({url})', '核对 llms.txt 中每个链接的归属及发布回执。'],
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
  T4: ['P0', '仅使用已确认的 Chipshow 身份。',
    '<meta property="og:site_name" content="Chipshow">', '核对站点名称、页脚主体及联系方式。'],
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
      category: r.id.startsWith('D') ? 'findability' : r.id.startsWith('U') ? 'understandability' : 'trustworthiness',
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
