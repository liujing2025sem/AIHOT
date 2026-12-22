/** User decisions, 2026-11-01. Publishing placement is separate from product fact ownership. */
import { independentWritingSite } from './editorial-ownership.ts';

export const editorialDirection = {
  version: 'chipshow-blog/2026-11-03',
  publication_site: 'chipshow.com', placement: 'blog', public_language: 'en', review_language: 'zh',
  directions: ['driver IC', 'LED packages', 'display cabinets', 'power supplies', 'control systems', 'display applications', 'standards and industry data'],
  daily_digest: true, allow_unconfirmed: true, canonical_path: null,
} as const;

/** A review routing hint, not an exclusion rule or semantic industry classifier. */
export function editorialTopic(text: string): string | null {
  const topics: [string, RegExp][] = [
    ['ic', /驱动|\b(?:driver IC|driver chip|MBI\d|MBS\d)/i],
    ['cabinet', /箱体|维护结构|\b(?:cabinet|front maintenance|rear maintenance|chassis)\b/i],
    ['led-package', /灯珠|封装|\b(?:LED packag\w*|MiP|COB|SMD)\b/i],
    ['power', /电源|\bpower suppl\w*/i], ['control', /控制系统|\b(?:controller|control system|receiving card)\b/i],
    ['standards', /法规|标准|\b(?:regulation|standard|directive)\b/i],
    ['application', /商显|显示|\b(?:display|signage)\b/i],
  ];
  return topics.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

export const chipshowInternalBrand = /\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i;
const unishineInternalBrand = /\b(?:aihot|hemao|chipshow|chipshowledusa)\b|禾茂|齐普/i;

// Include paired path parentheses, but leave Markdown's closing delimiter outside the URL.
const urlPath = String.raw`(?:[^\s<>()"']|\([^\s<>()"']*\))+`;
export const sourceUrlPattern = new RegExp('https?://' + urlPath, 'gi');
export const schemeUrlPattern = new RegExp('\\b[a-z][a-z0-9+.-]*://' + urlPath, 'gi');
export const eastAsianScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/u;

// Keep offsets in UTF-16 code units for the editor, including emoji before the match.
// A source path may use the publisher's alphabet. Never mask its label or following text.
export function englishScriptMatch(text: string) {
  const visible = text.replace(sourceUrlPattern, url => ' '.repeat(url.length));
  return eastAsianScript.exec(visible);
}

function copyProblem(text: string, locale: string, site?: string) {
  const brand = (site === independentWritingSite ? unishineInternalBrand : chipshowInternalBrand).exec(text);
  if (brand) return { code: 'PUBLIC_BRAND_LEAK', hit: brand };
  if (!/^en(?:-|$)/i.test(locale)) return;
  const script = englishScriptMatch(text);
  if (script) return { code: 'CJK', hit: script };
}

export function publicCopyIssue(text: string, locale: string, site?: string) {
  return copyProblem(text, locale, site)?.code;
}

type PublicEnglish = { title_en: string; body_en: string; meta_description_en: string };

export function publicEnglishFindings(draft: PublicEnglish, site?: string, render?: (source: string) => string | undefined) {
  return (['title_en', 'body_en', 'meta_description_en'] as const).flatMap(field => {
    const raw = copyProblem(draft[field], 'en', site);
    const visible = !raw && render?.(draft[field]);
    const problem = raw ?? (visible && copyProblem(visible, 'en', site));
    if (!problem) return [];
    const { hit, code } = problem;
    const reason = code === 'CJK' ? '含中文、日文或韩文，请改为英文' : '含内部或其他站点品牌，请核实目标站';
    if (!raw) {
      // The editor requires an exact source span. Point to the original Markdown line,
      // or the whole field if only the combined blocks reproduce the rendered token.
      const line = [...draft[field].matchAll(/[^\r\n]+/g)].find(m => render?.(m[0])?.includes(hit[0]));
      const start = line?.index ?? 0, quote = line?.[0] ?? draft[field];
      return [{ field, start, end: start + quote.length, quote, reason: '渲染后的文字“' + hit[0] + '”' + reason }];
    }
    return [{ field, start: hit.index, end: hit.index + hit[0].length, quote: hit[0], reason }];
  });
}

export function assertPublicEnglish(draft: PublicEnglish, site?: string, render?: (source: string) => string | undefined) {
  const issue = publicEnglishFindings(draft, site, render)[0];
  if (!issue) return;
  const { field, start, end, reason, quote } = issue;
  const location = `的字符 ${start}–${end} “${quote.slice(0, 100)}”`;
  throw Object.assign(new Error(`公开英文稿 ${field} ${location}${reason}。`), { statusCode: 400 });
}

export function editorialDirectionText() {
  return `# 当前有效编辑方向（用户决定：2026-11-01）
发布在 chipshow.com 的 Blog 内容体系；具体栏目和永久链接待当前CMS映射，不编造canonical或另建资讯域名。
Blog英文对外，中文Blog稿仅内部审稿；两版绑定同一原文版本。中文社媒和中文视频可公开，但须在独立字段、独立状态中另审另导出，不能混进Blog。P0只增加社媒，视频和下载中心P1。行业资讯覆盖IC、灯珠/封装、箱体/维护结构、电源、控制系统、应用与行业数据；户外用电只是首个试产专题，不能限制其他方向。
行业资讯可因自身阅读价值入选；未匹配既有采购问题不能单独作为淘汰理由，不强加采购追问、产品入口或CTA。
保留独立资讯、每日合并页、事件更新、专题、比较和追踪表。事件追踪变化，稿件可组合多个事件与长期资料；无固定每日八条或仅三类索引的限制。
尚未证实的消息允许报道：news_status写unconfirmed，标题、摘要、正文均保留Unconfirmed report / Reportedly等限定，列原信源与原日期；日期未知如实标明，发现日期不是发布日期。后续确认、否认或更正保留原记录。
厂商自述写According to [source]；参数属于原厂及其条件，不迁移成Chipshow产品事实。同行短讯只报事实、不评价；技术文和教程不点名比较同行，上游部件品牌可点名。标据传不能豁免BLOCK或未经授权的图片、客户资料与商务承诺。
控制软件教程必须以工程实机截图、软件版本、实际步骤和报错处理为依据；缺工程资料HOLD，模型只能整理和翻译，不补写菜单、参数或操作步骤。客户画像只作为聚合的读者需求定向，不当事实来源，不给模型单条询盘。公司能力继续以已批准公司资料为准。
GEO内容按部件/技术、应用场景、读者问题和实际观察的竞争内容缺口关联；这些是可扩展线索，不是硬性准入门槛。`;
}
