/** Single-source editorial boundaries projected from packs/<active>/pack.json via ./pack.ts. */
import { ACTIVE_PACK, packRegExp } from './pack.ts';
import { independentWritingSite } from './editorial-ownership.ts';

const dir = ACTIVE_PACK.slot4Editorial.editorialDirection;
export const editorialDirection = {
  version: dir.version,
  publication_site: dir.publication_site,
  placement: dir.placement,
  public_language: dir.public_language,
  review_language: dir.review_language,
  directions: dir.directions,
  daily_digest: dir.daily_digest,
  allow_unconfirmed: dir.allow_unconfirmed,
  canonical_path: dir.canonical_path,
} as const;

const compiledTopicMatchers: readonly [string, RegExp][] = ACTIVE_PACK.slot4Editorial.topicMatchers.map(
  m => [m.key, new RegExp(m.pattern, 'i')] as const,
);

/** A review routing hint, not an exclusion rule or semantic industry classifier. */
export function editorialTopic(text: string): string | null {
  return compiledTopicMatchers.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

export const chipshowInternalBrand = packRegExp(ACTIVE_PACK.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern);
const independentInternalBrand = packRegExp(ACTIVE_PACK.slot2Strategy.l2EvidenceAndRedlines.independentBrandLeakPattern);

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
  const brand = (independentWritingSite && site === independentWritingSite ? independentInternalBrand : chipshowInternalBrand).exec(text);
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
  return dir.directionTextZh;
}
