import { ACTIVE_PACK } from '@aihot/site/pack';
import type {
  Answer,
  Audit,
  Config,
  Dimension,
  FlowResult,
  Measure,
  PageOutcome,
  Plan,
  RawEvidence,
  Rule,
  Run,
} from '@aihot/contracts/geo-v4';
import { belongsToSite, dimensions, FLOW_WEIGHTS, SI_MATURE_DAYS, SI_MIN_PAGES } from '@aihot/contracts/geo-v4';
import { canonicalUrl, geoPageKey } from '@aihot/contracts/geo-url';
import { beijingMidnight } from '@aihot/contracts/time';

export const slot = (concept: string, engine: string) => concept + '\0' + engine;
const measured = (n: number, d: number, reason = ''): Measure => ({
  score: (100 * n) / d,
  numerator: n,
  denominator: d,
  reason,
});
const gray = (reason: string): Measure => ({ score: null, numerator: null, denominator: null, reason });
export function validatePanel(plan: Plan, brand: Config['brand'], answers: Answer[]) {
  const aliases = [ACTIVE_PACK.brandName, ...brand.aliases],
    competitors = brand.competitors.flatMap((c) => [c.name, ...c.aliases]);
  const includes = (s: string, terms: string[]) => terms.some(term => containsName(s, term));
  for (const c of plan.concepts) {
    if (
      (c.track === 'NC' && includes(c.prompt, [...aliases, ...competitors])) ||
      (c.track === 'BC' && !includes(c.prompt, aliases))
    )
      return '问题提及的品牌与监测分组不符';
  }
  if (
    answers.some((a) => !plan.engines.includes(a.engineId) || !plan.concepts.some((c) => c.conceptId === a.conceptId))
  )
    return '回答没有对应的计划槽位';
  if (answers.some(a => a.recommendation && plan.concepts.find(c => c.conceptId === a.conceptId)?.track !== 'BC'))
    return '推荐标注只适用于含品牌问题';
  return null;
}
function containsName(text: string, alias: string) {
  const name = alias.toLowerCase(), value = text.toLowerCase();
  if (!/^[a-z0-9].*[a-z0-9]$|^[a-z0-9]$/.test(name)) return value.includes(name);
  for (let i = value.indexOf(name); i !== -1; i = value.indexOf(name, i + name.length)) {
    if (!/[a-z0-9]/.test(value.charAt(i - 1) + value.charAt(i + name.length))) return true;
  }
  return false;
}
// Keep link labels and balance brackets within an address. A trailing ')' ends the Markdown
// link, but the brackets in search?brand[0]=Chipshow are part of the address.
const address = /(?:\b(?:https?:\/\/|www\.)|(?<![\w.-])(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?[/?#])(?:[^\s<>"\[\]()。，；！？：、）]|\([^\s()]*\)|\[[^\s\[\]]*\])*/gi;
const hostName = /(?<![\w.-])(?:[a-z0-9-]+\.)+([a-z]{2}|com|org|net|edu|gov|info|biz|tech|store|shop|online|test)\b/gi;
export function mentions(answer: Pick<Answer, 'text'>, aliases: string[]) {
  const prose = answer.text.replace(address, ' ').replace(hostName, (host, suffix: string, index: number, text: string) => {
    // An adjacent sentence or country qualifier can look like a suffix ("Brand.It ships", "Brand.US office").
    const qualifier = /^(?:It|US|UK)$/.test(suffix) && /^\s+\p{Ll}/u.test(text.slice(index + host.length));
    return qualifier ? host : ' ';
  });
  return aliases.some(a => containsName(prose, a));
}
export function claimResults(answer: Answer, evidence: RawEvidence) {
  const pending: string[] = [],
    contradicted: string[] = [],
    supported = new Set<string>();
  for (const c of answer.claims) {
    const fact = evidence.facts.get(c.factId);
    if (!fact?.approved || !fact.publicAllowed) pending.push(c.factId);
    else if (fact.value.trim() !== c.value.trim()) contradicted.push(c.factId);
    else if (
      answer.text.toLowerCase().includes(c.value.toLowerCase()) &&
      answer.text.toLowerCase().includes(fact.entity.toLowerCase())
    )
      supported.add(c.factId);
  }
  return { pending, contradicted, supported };
}
export function citationCredit(answer: Answer, evidence: RawEvidence, aliases: string[]) {
  const review = claimResults(answer, evidence);
  let credit = 0;
  if (mentions(answer, aliases) && !review.contradicted.length)
    for (const cite of answer.citations) {
      const fact = evidence.facts.get(cite.factId);
      if (!fact || !review.supported.has(fact.id) || cite.quote.trim() !== fact.value.trim()) continue;
      const at = canonicalUrl(cite.url);
      if (fact.sourceUrl && at === canonicalUrl(fact.sourceUrl))
        credit = Math.max(credit, belongsToSite(cite.url, fact.site) ? 1 : 0.5);
      else if (evidence.independent.has(slot(at, fact.id))) credit = Math.max(credit, 0.5);
    }
  return { credit, ...review };
}
export function matureCohort(pages: PageOutcome[], plan: Plan | null, asOf: string) {
  const cutoff = Date.parse(asOf),
    day = 86400000;
  const published = (value: string) => (value.length === 10 ? beijingMidnight(value).getTime() : Date.parse(value));
  const byUrl = new Map<string, PageOutcome>();
  for (const p of pages) {
    if (
      !p.verified ||
      !p.conceptId ||
      !plan?.concepts.some((c) => c.conceptId === p.conceptId) ||
      published(p.publishedAt) > cutoff
    )
      continue;
    const key = geoPageKey(p.url),
      previous = byUrl.get(key);
    if (!previous || Date.parse(p.publishedAt) > Date.parse(previous.publishedAt)) byUrl.set(key, p);
  }
  const dates = [...byUrl.values()].map((p) => published(p.publishedAt) + SI_MATURE_DAYS * day).sort((a, b) => a - b);
  const mature = [...byUrl.values()].filter((p) => published(p.publishedAt) + SI_MATURE_DAYS * day <= cutoff);
  return {
    mature,
    expectedAt:
      dates.length >= SI_MIN_PAGES && mature.length < SI_MIN_PAGES
        ? new Date(dates[SI_MIN_PAGES - 1]!).toISOString()
        : null,
  };
}
export type ScoredAudit = { audit: Audit; rules: Rule[] };
export function scoreFlows(
  run: Run | null,
  evidence: RawEvidence,
  audits: ScoredAudit[],
  pages: PageOutcome[],
  asOf: string,
): FlowResult {
  const plan = run?.plan,
    answers = run?.input.answers ?? [],
    observed = answers.length,
    planned = plan ? plan.concepts.length * plan.engines.length : 0;
  const concepts = new Map(plan?.concepts.map((c) => [c.conceptId, c])),
    nc = plan?.concepts.filter((c) => c.track === 'NC') ?? [],
    bc = plan?.concepts.filter((c) => c.track === 'BC') ?? [];
  const required =
    nc.length >= 10 &&
    bc.length >= 5 &&
    nc.length >= bc.length &&
    nc.filter((c) => c.rankEligible).length >= 5 &&
    (plan?.engines.length ?? 0) >= 2;
  const counts = new Map<string, number>();
  const rankedCounts = new Map<string, number>();
  for (const a of answers) {
    const key = slot(concepts.get(a.conceptId)!.track, a.engineId);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const c = concepts.get(a.conceptId)!;
    if (c.track === 'NC' && c.rankEligible) rankedCounts.set(a.engineId, (rankedCounts.get(a.engineId) ?? 0) + 1);
  }
  const ncMissing = plan?.engines.some(e => (counts.get(slot('NC', e)) ?? 0) * 10 < nc.length * 9);
  const bcMissing = plan?.engines.some(e => (counts.get(slot('BC', e)) ?? 0) * 10 < bc.length * 9);
  const reason = !run
    ? '请先导入首期监测'
    : !required
      ? '计划样本不足'
      : !planned || observed * 10 < planned * 9
        ? '已观测槽位不足计划的九成'
        : '';
  const scores: Record<Dimension, Measure> = {
    FI: gray(reason),
    LO: gray(reason),
    OV: gray(reason),
    WS: gray(reason),
    SI: gray(reason),
  };
  const pending = new Set<string>(),
    risks = new Set<string>(),
    cohort = matureCohort(pages, plan ?? null, asOf);
  const reviews = answers.map(a => citationCredit(a, evidence, run!.aliases));
  for (const reviewed of reviews) {
    reviewed.pending.forEach(id => pending.add(id));
    reviewed.contradicted.forEach(id => risks.add(id));
  }
  if (run && plan && !reason) {
    let seen = 0,
      ranked = 0,
      rankScore = 0,
      verified = 0,
      bcCount = 0,
      credit = 0,
      ncCount = 0;
    for (const [index, a] of answers.entries()) {
      const c = concepts.get(a.conceptId)!,
        mention = mentions(a, run.aliases);
      const reviewed = reviews[index]!;
      credit += reviewed.credit;
      if (c.track === 'NC') {
        ncCount++;
        if (mention) seen++;
        if (c.rankEligible) {
          ranked++;
          if (mention) rankScore += a.rank === 'FIRST' ? 1 : a.rank === 'SECOND_THIRD' ? 0.6 : 0;
        }
      } else {
        bcCount++;
        if (
          mention &&
          !reviewed.contradicted.length &&
          c.factIds.length &&
          c.factIds.every((id) => reviewed.supported.has(id))
        )
          verified++;
      }
    }
    scores.FI = ncCount ? measured(seen, ncCount) : gray('缺少无品牌回答');
    scores.LO =
      ranked && bcCount
        ? measured((0.65 * rankScore) / ranked + (0.35 * verified) / bcCount, 1)
        : gray('缺少选型或含品牌回答');
    scores.OV = measured(credit, observed);
    if (ncMissing) scores.FI = gray('部分模型的无品牌实答不足九成');
    if (ncMissing || bcMissing) scores.LO = scores.OV = gray('部分模型的无品牌或含品牌实答不足九成');
    const expectedRanked = nc.filter(c => c.rankEligible).length;
    if (plan.engines.some(e => (rankedCounts.get(e) ?? 0) * 10 < expectedRanked * 9))
      scores.LO = gray('部分模型的选型实答不足九成');
    const byPage = new Map<string, Rule[]>();
    for (const { audit, rules } of audits.toSorted((a,b) => Date.parse(a.audit.observedAt) - Date.parse(b.audit.observedAt))) {
      if (run.input.auditIds.includes(audit.id)) byPage.set(geoPageKey(audit.targetUrl), rules);
    }
    const urls = new Set(plan.targets.map(target => geoPageKey(target.url)));
    const sample = [...urls].map(url => byPage.get(url)?.filter(r => r.state !== 'NA'));
    for (const rules of sample) rules?.filter((r) => r.state === 'PENDING_PM').forEach((r) => pending.add(r.id));
    scores.WS =
      sample.length && sample.every((r) => r?.length && r.every((x) => x.state !== 'GRAY'))
        ? measured(
            sample.reduce((n, r) => n + r!.filter((x) => x.state === 'PASS').length / r!.length, 0),
            sample.length,
          )
        : gray('重点页面或体检证据未齐');
    const mature = cohort.mature;
    scores.SI =
      mature.length < SI_MIN_PAGES
        ? gray('成熟登记页不足五页')
        : mature.some((p) => p.citation === null || p.qualified === null)
          ? gray('成果证据尚未齐全')
          : measured(
              0.6 * mature.filter((p) => p.citation).length + 0.4 * mature.filter((p) => p.qualified).length,
              mature.length,
            );
  }
  const total = dimensions.every((d) => scores[d].score !== null)
    ? dimensions.reduce((sum, d) => sum + (scores[d].score! * FLOW_WEIGHTS[d]) / 100, 0)
    : null;
  return {
    scores,
    total,
    planned,
    observed,
    nc: nc.length,
    bc: bc.length,
    pending: [...pending],
    risks: [...risks],
    mature: cohort.mature.length,
    expectedAt: cohort.expectedAt,
  };
}
