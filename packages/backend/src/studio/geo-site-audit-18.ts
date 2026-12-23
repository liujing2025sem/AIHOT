import { sha256 } from '../lib/ids.ts';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { load } from 'cheerio';
import {
  belongsToSite,
  ruleIds,
  type Audit,
  type CheckState,
  type PageFacts,
  type PageKind,
  type RawEvidence,
  type Rule,
} from '@aihot/contracts/geo-v4';
import { geoPageKey } from '@aihot/contracts/geo-url';

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const excerpt = (s: string) =>
  clean(s)
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[联系邮箱]')
    .slice(0, 420);
export function extractPageFacts(html: string): PageFacts {
  const $ = load(html),
    schemaTypes: string[] = [],
    schemaNames: string[] = [];
  let schemaInvalid = false;
  function inspect(node: unknown) {
    if (Array.isArray(node)) {
      node.forEach(inspect);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    for (const t of [obj['@type']].flat()) if (typeof t === 'string') schemaTypes.push(t);
    for (const n of [obj.name, obj.headline]) if (typeof n === 'string') schemaNames.push(clean(n));
    if (obj['@graph']) inspect(obj['@graph']);
  }
  $('script[type="application/ld+json" i]').each((_, el) => {
    try {
      inspect(JSON.parse($(el).text()));
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      schemaInvalid = true;
    }
  });
  $('script,style,template,noscript,svg,[hidden],[aria-hidden="true"]').remove();
  $('[style]').each((_, e) => {
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test($(e).attr('style') ?? '')) $(e).remove();
  });
  const main = $('main,article,[role=main]').first();
  const body = main.length ? main : $('body').clone().find('nav,header,footer,aside').remove().end();
  const reading = body.clone();
  reading.find('p,div,h1,h2,h3,li,br,td,dt,dd,section').each((_, e) => {
    $(e).before(' ');
    $(e).after(' ');
  });
  return {
    contentHash: sha256(html),
    bytes: Buffer.byteLength(html),
    title: clean($('title').first().text()),
    headings: body
      .find('h1')
      .map((_, e) => clean($(e).text()))
      .get(),
    mainText: clean(reading.text()).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[联系邮箱]'),
    lead: clean(body.find('p').first().text()),
    canonical: $('link[rel~="canonical" i]')
      .map((_, e) => $(e).attr('href') ?? '')
      .get(),
    alternates: $('link[hreflang]')
      .map((_, e) => ({ lang: $(e).attr('hreflang') ?? '', url: $(e).attr('href') ?? '' }))
      .get(),
    metaRobots: $('meta[name="robots" i],meta[name="googlebot" i]')
      .map((_, e) => $(e).attr('content') ?? '')
      .get(),
    links: body
      .find('a[href],form[action]')
      .map((_, e) => ({ label: excerpt($(e).text()), href: $(e).attr('href') ?? $(e).attr('action') ?? '' }))
      .get(),
    schemaTypes,
    schemaNames,
    schemaInvalid,
    specText: clean(body.find('table,dl,[data-spec]').text()),
    identities: [
      $('meta[property="og:site_name"]').attr('content') ?? '',
      ...(new RegExp(ACTIVE_PACK.brandName, 'i').test($('footer').text()) ? [ACTIVE_PACK.brandName] : []),
    ].filter(Boolean),
    images: body
      .find('img')
      .map((_, e) => ({
        src: $(e).attr('src') ?? '',
        alt: $(e).attr('alt') ?? null,
        decorative: $(e).is('[role="presentation"],[role="none"]'),
        caption: excerpt($(e).closest('figure').find('figcaption').text()),
      }))
      .get(),
    claims: body
      .find('[data-fact-id]')
      .map((_, e) => ({
        id: $(e).attr('data-fact-id')!,
        entity: $(e).attr('data-entity') ?? '',
        field: $(e).attr('data-field') ?? '',
        value: clean($(e).text()),
        scope: $(e).is('[data-scope=comparison]')
          ? ('comparison' as const)
          : $(e).is('[data-scope=region]')
            ? ('region' as const)
            : ('product' as const),
      }))
      .get(),
  };
}

const agents = {
  search: ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Googlebot'],
  user: ['ChatGPT-User', 'Claude-User', 'Perplexity-User'],
  training: ['GPTBot', 'ClaudeBot', 'Google-Extended'],
};
export function robotsAccess(source: string, path: string) {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[] }[] = [];
  let selected: (typeof groups)[number] | undefined,
    seenRule = false;
  for (const line of source.split(/\r?\n/)) {
    const parsed = /^\s*([\w-]+)\s*:\s*(.*?)\s*$/.exec(line.split('#')[0]!);
    if (!parsed) continue;
    const field = parsed[1]!.toLowerCase(),
      val = parsed[2]!;
    if (field === 'user-agent') {
      if (!selected || seenRule) {
        selected = { agents: [], rules: [] };
        groups.push(selected);
        seenRule = false;
      }
      selected.agents.push(val.toLowerCase());
    } else if (selected && (field === 'allow' || field === 'disallow')) {
      seenRule = true;
      if (val) selected.rules.push({ allow: field === 'allow', pattern: val });
    }
  }
  function allowed(agent: string) {
    const exact = groups.filter((g) => g.agents.includes(agent.toLowerCase()));
    let length = -1,
      permit = true;
    for (const g of exact.length ? exact : groups.filter((g) => g.agents.includes('*')))
      for (const r of g.rules) {
        const end = r.pattern.endsWith('$'),
          p = end ? r.pattern.slice(0, -1) : r.pattern;
        const expression = p
          .split('*')
          .map((x) => x.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&'))
          .join('.*');
        if (!new RegExp('^' + expression + (end ? '$' : '')).test(path)) continue;
        const size = Buffer.byteLength(p.replaceAll('*', ''));
        if (size > length || (size === length && r.allow)) {
          length = size;
          permit = r.allow;
        }
      }
    return permit;
  }
  return {
    search: agents.search.filter((a) => !allowed(a)),
    user: agents.user.filter((a) => !allowed(a)),
    training: agents.training.filter((a) => !allowed(a)),
  };
}
export type AuditContext = RawEvidence &
  Pick<Audit, 'targetUrl' | 'site' | 'evidence' | 'capture' | 'origin'> & {
    asOf: string;
    reciprocal?: ReadonlySet<string>;
    assets?: ReadonlyMap<string, { authorized: boolean; real: boolean }>;
  };
const names = [
  '搜索与访问许可',
  '机器可读导航',
  '规范链接与地区版本',
  '索引政策',
  '静态采购信息',
  '页面响应',
  '页面实体',
  '采购摘要',
  '结构化数据',
  '规格结构',
  '法域工程声明',
  '采购咨询入口',
  '事实批签',
  '商业承诺时效',
  '认证溯源',
  '品牌身份',
  '图片来源与授权',
  '标准与定制边界',
];
const fixes = [
  '调整目标路径的搜索和用户访问规则，保留独立的训练策略。',
  '补上站点身份、导航分类和已核准的本站网址。',
  '校准规范网址并补齐对应语言页的回链证据。',
  '核对页面索引声明、响应头和站点地图记录。',
  '将必要采购信息写入服务器返回的正文。',
  '核实最终响应、页面类型和跳转次数。',
  '用静态标题和唯一主标题说明同一个实体。',
  '在首段写明用途、适用场景及限制条件。',
  '按页面实体修正结构化数据，并与可见正文逐项核对。',
  '用表格、定义列表或可解析的文本列出规格。',
  '将声明绑定至本型号、本法域的有效批签事实。',
  '补充本站可解析的询盘入口并复核目的地。',
  '核对型号、参数值及公开授权。',
  '给时效性承诺补充有效日期和已批签的适用条件。',
  '补充每项认证的型号、范围及证据记录。',
  '核对批准的品牌名称及联系方式。',
  '补充图片来源、权利凭证和准确的展示标签。',
  '逐项注明标配、选配与定制条件并核对批准配置。',
];
export function evaluate18(f: PageFacts, kind: PageKind, ctx: AuditContext): Rule[] {
  const results: Rule[] = [],
    at = new URL(ctx.targetUrl),
    proof = ctx.evidence,
    product = kind === 'PRODUCT',
    commercial = product || kind === 'SOLUTION';
  const absolute = (u: string) => URL.parse(u, at)?.href;
  const same = (u: string) => {
    const full = URL.parse(u, at);
    return !!full && !full.hash && geoPageKey(full.href) === geoPageKey(at.href);
  };
  const decide = (state: CheckState, evidence: string) => {
    const i = results.length,
      id = ruleIds[i]!,
      title = names[i]!,
      repair = fixes[i]!;
    results.push({
      id,
      title,
      state,
      evidence: excerpt(evidence),
      order:
        state === 'PASS' || state === 'NA'
          ? null
          : {
              symptom:
                title + ' · ' + ({ FAIL: '待修', GRAY: '缺少证据', PENDING_PM: '待产品经理批签' } as const)[state],
              evidence: excerpt(evidence),
              repair,
              acceptance: '在同一网址和法域复检「' + title + '」，保留对应证据。',
            },
    });
  };
  if (proof.robotsText === undefined) decide('GRAY', '请补充 robots.txt 文本');
  else {
    const r = robotsAccess(proof.robotsText, at.pathname + at.search),
      blocked = [...r.search, ...r.user];
    decide(
      blocked.length ? 'FAIL' : 'PASS',
      (blocked.length ? '被阻止的访问方 ' + blocked.join('、') : '提供的路径规则允许搜索与用户访问') +
        (r.training.length ? '。训练策略限制 ' + r.training.join('、') : ''),
    );
  }
  const llms = proof.llmsText,
    urls = llms?.match(/https?:\/\/[^\s)>\]]+/g) ?? [];
  const llmsHeadingRe = new RegExp(ACTIVE_PACK.slot4Editorial.auditTitleHeadingPattern, 'im');
  const ownedDomainSet: readonly string[] = ACTIVE_PACK.slot1Identity.ownedSites.map(s => s.ownedDomain);
  decide(
    llms === undefined
      ? 'GRAY'
      : llmsHeadingRe.test(llms) &&
          /^##\s/m.test(llms) &&
          urls.length > 0 &&
          urls.every((u) => belongsToSite(u, ctx.site))
        ? 'PASS'
        : 'FAIL',
    llms === undefined ? '请补充本站 llms.txt 导航清单' : '已提供清单，含 ' + urls.length + ' 个入口',
  );
  const altWrong = f.alternates.some((a) => {
    const target = URL.parse(a.url, at);
    return (
      !target || !ownedDomainSet.includes(target.hostname.replace(/^www\./, ''))
    );
  });
  decide(
    f.canonical.length !== 1 || !same(f.canonical[0]!) || altWrong
      ? 'FAIL'
      : f.alternates.some((a) => !same(a.url) && !ctx.reciprocal?.has(absolute(a.url)!))
        ? 'GRAY'
        : 'PASS',
    (f.canonical.join('、') || '缺少规范网址') + (f.alternates.length ? ' · 需核对地区对应页' : ''),
  );
  const noIndex = /\b(noindex|none)\b/i.test([...f.metaRobots, ctx.capture?.robots ?? ''].join(' '));
  decide(
    noIndex || (proof.sitemapUrls && !proof.sitemapUrls.some(same))
      ? 'FAIL'
      : !ctx.capture || !proof.sitemapUrls
        ? 'GRAY'
        : 'PASS',
    noIndex
      ? '页面声明禁止索引'
      : !ctx.capture
        ? '缺少响应头'
        : !proof.sitemapUrls
          ? '请补充完整站点地图'
          : '已核对响应头和站点地图',
  );
  decide(!f.mainText || (!f.lead && !f.specText) ? 'FAIL' : 'PASS', f.lead || f.specText || '源代码未提供静态正文');
  const http = ctx.capture;
  decide(
    !http
      ? 'GRAY'
      : http.status === 200 &&
          http.redirects <= 1 &&
          belongsToSite(http.finalUrl, ctx.site) &&
          /text\/html|application\/xhtml/i.test(http.contentType ?? '') &&
          f.bytes <= 1572864 &&
          !!f.mainText
        ? 'PASS'
        : 'FAIL',
    http ? '响应 ' + http.status + ' · ' + http.finalUrl : '离线源代码没有线上响应记录',
  );
  decide(
    f.title && f.headings.length === 1 && f.headings[0] ? 'PASS' : 'FAIL',
    [f.title, ...f.headings].join(' · ') || '标题及主标题缺失',
  );
  decide(
    !f.lead
      ? 'FAIL'
      : commercial && !/for|used|designed|suitable|application|用于|适用/i.test(f.lead)
        ? 'GRAY'
        : 'PASS',
    f.lead || '首段没有可读取文字',
  );
  const required: Partial<Record<PageKind, string[]>> = {
    PRODUCT: ['Product'],
    ARTICLE: ['Article', 'TechArticle', 'NewsArticle'],
    FAQ: ['FAQPage'],
    ABOUT: ['Organization', 'AboutPage'],
  };
  const types = required[kind];
  decide(
    f.schemaInvalid
      ? 'FAIL'
      : !types
        ? 'NA'
        : !types.some((t) => f.schemaTypes.includes(t))
          ? 'FAIL'
          : !f.schemaNames.length
            ? 'GRAY'
            : f.schemaNames.some((s) => [f.title, ...f.headings, f.mainText].some((x) => x.includes(s)))
              ? 'PASS'
              : 'FAIL',
    f.schemaInvalid ? '结构化数据语法错误' : f.schemaTypes.join('、') || '未发现适用结构化数据',
  );
  decide(!product ? 'NA' : f.specText ? 'PASS' : 'FAIL', f.specText || '未读取到需要的规格表');
  const productClaims = f.claims.filter((c) => c.scope === 'product');
  function verify(claims: typeof f.claims): CheckState {
    if (!claims.length) return 'GRAY';
    const states = claims.map((c) => {
      const rec = ctx.facts.get(c.id);
      if (!rec) return 'GRAY';
      if (rec.entity !== c.entity || rec.field !== c.field || rec.site !== ctx.site || rec.value !== c.value)
        return 'FAIL';
      if (!rec.approved || !rec.publicAllowed) return ctx.origin === 'CONTROLLED_FETCH' ? 'FAIL' : 'PENDING_PM';
      return 'PASS';
    });
    return states.includes('FAIL')
      ? 'FAIL'
      : states.includes('PENDING_PM')
        ? 'PENDING_PM'
        : states.includes('GRAY')
          ? 'GRAY'
          : 'PASS';
  }
  const regional = /\b(?:UL\s*48|FCC|CE|EN\s*55032|\d{2,3}\s*(?:[–/-]\s*\d{2,3}\s*)?V)\b/i;
  const engineering = productClaims.filter((c) => regional.test(c.value) || /volt|certif|电压|认证/i.test(c.field));
  decide(
    !commercial && !engineering.length ? 'NA' : verify(engineering),
    engineering.map((c) => c.entity + ' ' + c.value).join('、') || '缺少可核验的本地型号与法域绑定',
  );
  const paths = f.links.filter((l) => /contact|quote|inquiry|rfq|询盘/i.test(l.label + ' ' + l.href));
  decide(
    !commercial
      ? 'NA'
      : paths.some((l) => {
            const link = absolute(l.href);
            return link && belongsToSite(link, ctx.site);
          })
        ? 'PASS'
        : 'FAIL',
    paths.map((l) => l.href).join('、') || '未找到本站采购咨询入口',
  );
  decide(
    verify(productClaims),
    productClaims.map((c) => c.entity + ' ' + c.field + ' ' + c.value).join('、') || '未提供命题与批签记录的关联',
  );
  const promise = /\b(?:stock|lead time|price|deliver(?:y|ed) in|warranty)\b/i.test(f.mainText);
  const dated = productClaims.filter((c) => /expiry|valid until|有效期/i.test(c.field));
  const expiry = dated.map((c) => Date.parse(c.value));
  decide(
    !promise
      ? 'NA'
      : expiry.some((t) => Number.isFinite(t) && t < Date.parse(ctx.asOf))
        ? 'FAIL'
        : !expiry.length || expiry.some((t) => !Number.isFinite(t))
          ? 'GRAY'
          : verify(dated),
    promise ? dated.map((c) => c.value).join('、') || '商业承诺缺少有效期限' : '页面未涉及价格、交期或库存承诺',
  );
  const cert = productClaims.filter((c) => /certif|standard|认证|标准/i.test(c.field));
  decide(
    !cert.length && !/\b(?:CE|FCC|UL\s*48|EN\s*55032)\b/i.test(f.mainText) ? 'NA' : verify(cert),
    cert.map((c) => c.value).join('、') || '缺少认证与型号证据',
  );
  decide(
    !f.identities.length ? 'GRAY' : f.identities.some((x) => new RegExp(ACTIVE_PACK.brandName, 'i').test(x)) ? 'PASS' : 'FAIL',
    f.identities.join(' · ') || '请提供品牌身份依据',
  );
  const imgs = f.images.filter((i) => !i.decorative);
  const assets = imgs.map((i) => ctx.assets?.get(absolute(i.src) ?? i.src));
  decide(
    !imgs.length
      ? 'NA'
      : imgs.some((i) => !i.alt?.trim()) ||
          assets.some((a) => a && !a.authorized) ||
          imgs.some((i, n) => assets[n]?.real === false && /photo|实拍/i.test(i.caption))
        ? 'FAIL'
        : assets.every((a) => a?.authorized)
          ? 'PASS'
          : 'GRAY',
    !imgs.length
      ? '没有信息性图片'
      : imgs.length + ' 张信息性图片，' + assets.filter(Boolean).length + ' 张具备来源材料',
  );
  const options = productClaims.filter((c) =>
    /option|standard configuration|configuration|标配|选配|定制/i.test(c.field),
  );
  decide(
    !product && !options.length ? 'NA' : verify(options),
    options.map((c) => c.value).join('、') || '缺少标配、选配与定制依据',
  );
  return results;
}
