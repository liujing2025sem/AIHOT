import type { z } from 'zod';
import {
  belongsToSite,
  type Config,
  type checkWrite,
  type generateWrite,
  type Generated,
  type PolicyResult,
  type RawEvidence,
  type Site,
} from '@aihot/contracts/geo-v4';

export function checkContent(
  input: z.infer<typeof checkWrite>,
  evidence: RawEvidence,
  assets: ReadonlyMap<string, boolean>,
  narratives: Config['brand']['narratives'] = [],
): PolicyResult & { bindingStates: ('PASS' | 'FAIL' | 'PENDING_PM')[] } {
  const issues: string[] = [],
    pending: string[] = [],
    source = input.source.split(/\r?\n/),
    candidate = input.candidate.split(/\r?\n/);
  const verified = new Set<string>();
  if (input.mode === 'BRAND_RESTRUCTURE') {
    for (const rule of narratives) {
      if (rule.locked && input.source.includes(rule.expression) && !input.candidate.includes(rule.expression))
        issues.push(rule.entityId + ' 的已锁定品牌表达被改动');
    }
  }
  const bindingStates = input.bindings.map(b => {
    const a = source[b.sourceLine - 1] ?? '',
      c = candidate[b.candidateLine - 1] ?? '',
      fact = evidence.facts.get(b.factId);
    const intact = a.includes(b.value) && c.includes(b.value) && a.includes(b.entityId) && c.includes(b.entityId);
    if (!intact) issues.push(b.entityId + ' 的受保护字段发生变化：' + b.value);
    if (!fact?.approved || !fact.publicAllowed) {
      pending.push(b.factId);
      return intact ? 'PENDING_PM' : 'FAIL';
    }
    if (fact.entity !== b.entityId || fact.value !== b.value) {
      issues.push(b.entityId + ' 与批签记录不符');
      return 'FAIL';
    }
    if (!intact) return 'FAIL';
    verified.add(fact.id);
    return 'PASS';
  });
  const tokens = (s: string) =>
    [
      ...s.matchAll(
        /\b(?:[A-Z][A-Z\d]*[-/][A-Z\d-]+|UL\s*\d+|EN\s*\d+|FCC|CE|EU|US|maximum|minimum|typical|up to|at least|\d+(?:\.\d+)?(?:\s*[-–/]\s*\d+(?:\.\d+)?)?\s*(?:kW|W|V|Hz|mm|m²|kg|%|nits)?)\b/gi,
      ),
    ]
      .map((m) => m[0].toLowerCase())
      .sort()
      .join('\0');
  if (tokens(input.source) !== tokens(input.candidate)) issues.push('数值、型号、限定词或适用地区发生变化');
  if (input.mode === 'FAITHFUL_TRANSLATION')
    for (const b of input.bindings) {
      const before = source[b.sourceLine - 1] ?? '',
        after = candidate[b.candidateLine - 1] ?? '';
      if (tokens(before) !== tokens(after)) issues.push(b.entityId + ' 对应段落的数值、单位或限定词发生变化');
    }
  const visuals = input.assets.map((a) => {
    if ((a.kind === 'RENDER' && /实拍|real photo|on.site photo/i.test(a.label)) || /AI\s*模特|假实拍/i.test(a.label))
      return 'FAIL';
    const verified = assets.get(a.provenanceId + '\0' + a.rightsId);
    if (a.kind === 'UNKNOWN' || verified === undefined) return 'GRAY';
    if (a.placement !== 'PRODUCT' && (a.kind !== 'PHOTO' || !verified)) return 'FAIL';
    if (a.kind === 'PHOTO' && !verified) return 'FAIL';
    return 'PASS';
  });
  if (visuals.includes('FAIL')) issues.push('展示标签与素材来源冲突');
  const checks: PolicyResult['checks'] = [
    {
      title: '实际经验',
      state: visuals.includes('FAIL') ? 'FAIL' : visuals.length && visuals.every((s) => s === 'PASS') ? 'PASS' : 'GRAY',
      detail: '核对项目素材来源和使用授权',
    },
    {
      title: '专业能力',
      state: pending.length ? 'PENDING_PM' : verified.size ? 'PASS' : 'GRAY',
      detail: verified.size + ' 项工程事实已匹配',
    },
    {
      title: '企业背书',
      state: [...verified].some((id) => /certif|standard|identity|认证|身份/i.test(evidence.facts.get(id)!.field))
        ? 'PASS'
        : 'GRAY',
      detail: '需要本型号与法域的身份或资质依据',
    },
    {
      title: '信息可信',
      state: issues.length ? 'FAIL' : pending.length ? 'PENDING_PM' : 'GRAY',
      detail: issues[0] ?? '请人工核对当前版本的完整语义',
    },
  ];
  return {
    checks,
    bindingStates,
    issues,
    pending: [...new Set(pending)],
    status: issues.length ? '需要修复' : pending.length ? '待产品经理批签' : '待核对证据',
  };
}
export function generateContent(
  input: z.infer<typeof generateWrite>,
  site: Site,
  evidence: RawEvidence,
  approvedPages: { url: string; title: string }[],
): Generated {
  const requested = input.factIds.length
    ? input.factIds
    : [...evidence.facts.values()].filter((f) => input.entityId && f.entity === input.entityId).map((f) => f.id);
  const pending: string[] = [],
    sources: string[] = [],
    facts = [];
  for (const id of new Set(requested)) {
    const f = evidence.facts.get(id);
    if (
      !f ||
      !f.approved ||
      !f.publicAllowed ||
      f.site !== site ||
      (input.entityId && f.entity !== input.entityId) ||
      !f.sourceUrl
    ) {
      pending.push(id);
      continue;
    }
    facts.push(f);
    sources.push(f.sourceUrl);
  }
  let content = '';
  if (input.kind === 'LLMS_TXT') {
    const urls = new Map(approvedPages.filter((p) => belongsToSite(p.url, site)).map((p) => [p.url, p.title]));
    if (urls.size)
      content =
        '# Chipshow\n\n## Pages\n\n' +
        [...urls].map(([u, t]) => '- [' + t.replace(/[[\]\r\n]/g, ' ') + '](' + u + ')').join('\n');
    sources.push(...urls.keys());
  } else if (input.kind === 'FAQ') {
    content = facts
      .map((f) => 'Q: What is the documented ' + f.field + ' for ' + f.entity + '?\nA: ' + f.value + '\n' + f.sourceUrl)
      .join('\n\n');
  } else if (facts.length) {
    const nodes = [...Map.groupBy(facts, (f) => f.entity)].map(([name, items]) => ({
      '@type': 'Product',
      name,
      additionalProperty: items.map((f) => ({ '@type': 'PropertyValue', name: f.field, value: f.value })),
    }));
    content = JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes }, null, 2);
  }
  return { content, pending, sources: [...new Set(sources)] };
}
