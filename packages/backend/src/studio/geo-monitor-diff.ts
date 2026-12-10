import { addDays, beijingMidnight, isoWeekLabel, isoWeekRange, beijingDate, beijingStamp } from '@aihot/contracts/time';
import { SI_MATURE_DAYS, type OutcomeHistory } from '@aihot/contracts/geo-v4';
import {
  canonicalUrl,
  dimensions,
  type AuditView,
  type Decision,
  type Diff,
  type Dimension,
  type FlowResult,
  type Lamp,
  type Money,
  type PageOutcome,
  type RawEvidence,
  type Run,
  type Site,
} from '@aihot/contracts/geo-v4';
import { claimResults, mentions, scoreFlows, slot, type ScoredAudit } from './geo-flows-engine.ts';
import type { GscPageClickObservation } from '@aihot/contracts/studio-geo-revenue';

export { canonicalUrl } from '@aihot/contracts/geo-v4';
export function weekWindow(asOf: string) {
  return isoWeekRange(isoWeekLabel(beijingDate(asOf)))!;
}
const slots = (r: Run) => r.plan.concepts.flatMap((c) => r.plan.engines.map((e) => slot(c.conceptId, e)));
function intersectionRun(run: Run, allowed: Set<string>, other: Run): Run {
  return {
    ...run,
    plan: {
      ...run.plan,
      concepts: run.plan.concepts.filter((c) =>
        other.plan.concepts.some(
          (p) => p.conceptId === c.conceptId && p.track === c.track && p.rankEligible === c.rankEligible,
        ),
      ),
      engines: run.plan.engines.filter((e) => other.plan.engines.includes(e)),
      targets: run.plan.targets.filter((t) =>
        other.plan.targets.some((p) => canonicalUrl(p.url) === canonicalUrl(t.url) && p.conceptId === t.conceptId),
      ),
    },
    input: { ...run.input, answers: run.input.answers.filter((a) => allowed.has(slot(a.conceptId, a.engineId))) },
  };
}
export function pagesAt(history: OutcomeHistory[], asOf: string): PageOutcome[] {
  const cutoff = Date.parse(asOf),
    day = beijingDate(asOf);
  return history
    .filter((p) => p.publishedAt <= day)
    .map((p) => {
      const start = beijingMidnight(p.publishedAt).getTime();
      const checked = p.citations.filter((c) => {
        const observed =
          c.checkedAt.length === 10 ? beijingMidnight(addDays(c.checkedAt, 1)).getTime() - 1 : Date.parse(c.checkedAt);
        return observed >= start && observed <= cutoff;
      });
      const windows = p.inquiries.filter((w) => w.windowStart >= p.publishedAt && w.windowEnd < day);
      // A later 'unmeasured' entry withdraws coverage for that window, even if it previously had counts.
      const covered = [...Map.groupBy(windows, (w) => w.windowStart + '/' + w.windowEnd).values()]
        .filter((rows) => rows.at(-1)!.count !== null)
        .flat();
      let through = p.publishedAt;
      for (const window of covered.toSorted((a, b) => a.windowStart.localeCompare(b.windowStart))) {
        if (window.windowStart > through) break;
        if (window.windowEnd >= through) through = addDays(window.windowEnd, 1);
      }
      const fullCoverage = through >= addDays(p.publishedAt, SI_MATURE_DAYS);
      return {
        url: p.url,
        conceptId: p.conceptId,
        publishedAt: p.publishedAt,
        verified: p.verified,
        citation: checked.length ? checked.some((c) => c.cited) : null,
        qualified: fullCoverage ? covered.some((w) => w.count !== null && w.count > 0) : null,
      };
    });
}
export function compareRuns(
  previous: Run,
  current: Run,
  evidence: RawEvidence,
  auditsAt: (asOf: string) => ScoredAudit[],
  history: OutcomeHistory[],
): Diff {
  const old = new Set(slots(previous)),
    common = new Set(slots(current).filter((k) => old.has(k)));
  const matched = new Set(
    [...common].filter((k) => {
      const c = k.split('\0')[0],
        old = previous.plan.concepts.find((v) => v.conceptId === c)!,
        now = current.plan.concepts.find((v) => v.conceptId === c)!;
      return old.track === now.track && old.rankEligible === now.rankEligible;
    }),
  );
  const before = intersectionRun(previous, matched, current),
    after = intersectionRun(current, matched, previous);
  const periodScore = (r: Run) =>
    scoreFlows(
      r,
      evidence,
      auditsAt(r.input.windowEnd),
      pagesAt(history, r.input.windowEnd),
      r.input.windowEnd,
    );
  const left = periodScore(before),
    right = periodScore(after);
  const changedPlan = previous.plan.version !== current.plan.version;
  const comparable =
    previous.site === current.site &&
    Date.parse(previous.input.windowEnd) <= Date.parse(current.input.windowStart) &&
    matched.size > 0;
  const deltas = {} as Record<Dimension, number | null>;
  for (const d of dimensions) {
    const a = left.scores[d].score,
      b = right.scores[d].score;
    deltas[d] = comparable && a !== null && b !== null ? b - a : null;
  }
  const changes = {} as Record<Dimension, string>;
  for (const d of dimensions) {
    const delta = deltas[d];
    const oneSlot = 100 / Math.max(1, right.observed);
    changes[d] =
      delta === null ? '' : Math.abs(delta) < oneSlot ? '持平' : (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(1);
  }
  const citations = (r: Run) => new Set(r.input.answers.flatMap((a) => a.citations.map((c) => canonicalUrl(c.url))));
  const a = citations(before),
    b = citations(after),
    complete =
      comparable && before.input.answers.length === matched.size && after.input.answers.length === matched.size;
  return {
    comparable,
    changedPlan,
    reason: !comparable
      ? '时间窗口重叠、法域不同或缺少共同问题'
      : changedPlan
        ? '口径变更，仅比较共同槽位'
        : '同一监测口径',
    slots: matched.size,
    asOf: { before: previous.input.windowEnd, after: current.input.windowEnd },
    before: left.scores,
    after: right.scores,
    deltas,
    changes,
    added: complete ? [...b].filter((u) => !a.has(u)) : null,
    lost: complete ? [...a].filter((u) => !b.has(u)) : null,
  };
}
export function signTrend(pairs: number[], delta: number, previousConfirmed: boolean) {
  const nonzero = pairs.filter((n) => n !== 0),
    n = nonzero.length,
    minority = Math.min(nonzero.filter((v) => v > 0).length, nonzero.filter((v) => v < 0).length);
  if (n < 8) return { p: null, material: delta <= -10, alert: false };
  let term = 2 ** -n,
    sum = term;
  for (let i = 1; i <= minority; i++) {
    term *= (n - i + 1) / i;
    sum += term;
  }
  const p = Math.min(1, 2 * sum);
  return { p, material: delta <= -10, alert: delta <= -10 && p <= 0.0125 && previousConfirmed };
}
export function monitorTrends(
  lamps: Lamp[],
  run: Run | null,
  baseline: Run | undefined,
  runs: Run[],
  evidence: RawEvidence,
  clicks: GscPageClickObservation[],
  asOf: string,
) {
  if (
    !run ||
    !baseline ||
    baseline.id === run.id ||
    baseline.plan.version !== run.plan.version ||
    Date.parse(baseline.input.windowEnd) > Date.parse(run.input.windowStart) ||
    Date.parse(asOf) - Date.parse(run.input.windowEnd) > 2 * run.plan.cadenceDays * 86400000
  )
    return;
  const previous = runs.find(
    (r) =>
      r.id !== baseline.id &&
      r.plan.version === run.plan.version &&
      Date.parse(r.input.windowEnd) <= Date.parse(run.input.windowStart) &&
      Date.parse(r.input.windowStart) >= Date.parse(baseline.input.windowEnd),
  );
  function perConcept(r: Run, track: 'NC' | 'BC') {
    const groups = Map.groupBy(r.input.answers, (a) => a.conceptId),
      values = new Map<string, number>();
    for (const c of r.plan.concepts.filter((c) => c.track === track)) {
      const group = groups.get(c.conceptId);
      if (!group || group.length !== r.plan.engines.length) return null;
      let n = 0;
      for (const a of group) {
        if (!mentions(a, r.aliases)) continue;
        if (track === 'NC') n++;
        else {
          const checked = claimResults(a, evidence);
          if (!c.factIds.length || checked.pending.length) return null;
          if (!checked.contradicted.length && c.factIds.every((id) => checked.supported.has(id))) n++;
        }
      }
      values.set(c.conceptId, (100 * n) / group.length);
    }
    return values.size ? values : null;
  }
  for (const track of ['NC', 'BC'] as const) {
    const base = perConcept(baseline, track);
    function paired(r: Run) {
      const now = perConcept(r, track);
      if (!base || !now || base.size !== now.size) return null;
      const pairs = [...base].map(([k, v]) => (now.get(k) ?? NaN) - v);
      if (!pairs.every(Number.isFinite)) return null;
      return { pairs, delta: pairs.reduce((a, b) => a + b, 0) / pairs.length };
    }
    const current = paired(run),
      prior = previous && paired(previous);
    if (!current) continue;
    const confirmed = !!prior && signTrend(prior.pairs, prior.delta, true).alert,
      trend = signTrend(current.pairs, current.delta, confirmed);
    if (trend.material && lamps[2]!.state !== 'RED')
      Object.assign(lamps[2]!, {
        state: trend.alert ? 'RED' : 'YELLOW',
        reason:
          (track === 'NC' ? '无品牌提及' : '品牌回答核验') + (trend.alert ? '连续两期显著下降' : '出现实质性下降'),
      });
  }
  function total(r: Run) {
    const first = beijingDate(r.input.windowStart),
      last = beijingDate(Date.parse(r.input.windowEnd) - 1),
      targets = new Set(r.plan.targets.map((t) => canonicalUrl(t.url)));
    const rows = new Map<string, GscPageClickObservation>();
    for (const c of clicks) {
      const k = canonicalUrl(c.canonicalUrl);
      if (
        c.windowStart !== first ||
        c.windowEnd !== last ||
        !targets.has(k) ||
        Date.parse(c.observedAt) > Date.parse(asOf)
      )
        continue;
      if (!rows.has(k) || Date.parse(c.observedAt) > Date.parse(rows.get(k)!.observedAt)) rows.set(k, c);
    }
    return targets.size && rows.size === targets.size ? [...rows.values()].reduce((s, c) => s + c.clicks, 0) : null;
  }
  const from = total(baseline),
    to = total(run);
  if (from !== null && to !== null) {
    const down = from >= 30 && from - to >= 10 && to <= 0.8 * from;
    Object.assign(lamps[1]!, {
      state: down ? 'YELLOW' : 'GREEN',
      value: to + ' 次',
      reason: down ? '同范围监测页点击下降' : '完整监测页窗口 · 搜索点击',
    });
  }
}
export function breakdown(run: Run | null) {
  if (!run) return [];
  const entries = new Map<string, { group: string; label: string; observed: number; mentions: number }>();
  for (const a of run.input.answers) {
    const c = run.plan.concepts.find((c) => c.conceptId === a.conceptId)!;
    for (const [group, label] of [
      ['引擎', a.engineId],
      ['主题', c.topic],
      ['问题类型', c.track === 'NC' ? '无品牌问题' : '含品牌问题'],
      ...[...new Set(a.citations.map((v) => new URL(v.url).hostname))].map((host) => ['引用来源', host]),
    ] as [string, string][]) {
      const key = slot(group, label),
        row = entries.get(key) ?? { group, label, observed: 0, mentions: 0 };
      row.observed++;
      if (mentions(a, run.aliases)) row.mentions++;
      entries.set(key, row);
    }
  }
  return [...entries.values()].sort((a, b) => b.observed - a.observed || a.label.localeCompare(b.label));
}
export function moneyLine(
  asOf: string,
  observed: {
    valid: number;
    known: number;
    ai: number;
    highIntent: number | null;
    windowStart: string;
    windowEnd: string;
  } | null,
): Money {
  const { start, end } = weekWindow(asOf);
  if (!observed || observed.windowStart !== start || observed.windowEnd !== end)
    return {
      windowStart: start,
      windowEnd: end,
      valid: null,
      known: null,
      ai: null,
      highIntent: null,
      display: '待补本周有效询盘来源',
    };
  const { valid, known, ai } = observed;
  const display =
    valid === 0
      ? '本周已核对，尚无有效询盘'
      : valid < 10 || known < valid
        ? ai + '/' + valid + ' · 可识别下限'
        : ((100 * ai) / valid).toFixed(1) + '% · 可识别下限';
  return { ...observed, display };
}
/** Only approved site-and-week scoped CRM evidence can supply the money line. The import supplies IDs, never counts. */
export function attributedWeek(run: Run | null, evidence: RawEvidence, asOf: string) {
  const week = weekWindow(asOf),
    refs = run?.input.attributionEvidence;
  if (!refs || !run) return null;
  const fields = {
    valid: ['有效询盘', 'valid rfq'],
    known: ['已识别来源有效询盘', 'known source rfq'],
    ai: ['已核实AI来源有效询盘', 'verified ai rfq'],
    highIntent: ['高意向商机', 'high intent opportunities'],
  };
  function count(key: keyof typeof fields) {
    const id = refs![key],
      f = id ? evidence.facts.get(id) : undefined;
    if (
      !f?.approved ||
      f.site !== run!.site ||
      !f.scope?.includes(week.start) ||
      !f.scope.includes(week.end) ||
      !fields[key].some((label) => label.toLowerCase() === f.field.trim().toLowerCase()) ||
      !/^\d+$/.test(f.value)
    )
      return null;
    const n = Number(f.value);
    return Number.isSafeInteger(n) ? n : null;
  }
  const valid = count('valid'),
    known = count('known'),
    ai = count('ai');
  if (valid === null || known === null || ai === null || ai > known || known > valid) return null;
  return { valid, known, ai, highIntent: count('highIntent'), windowStart: week.start, windowEnd: week.end };
}
export function deriveOperations(input: {
  site: Site;
  asOf: string;
  run: Run | null;
  flow: FlowResult;
  audits: AuditView[];
  liveAudits: ScoredAudit[];
  reachHistory?: NonNullable<Run['sentinel']>;
  pages: PageOutcome[];
  money: Money;
  diff: Diff | null;
  trends?: { baseline: Run | undefined; runs: Run[]; evidence: RawEvidence; clicks: GscPageClickObservation[] };
}) {
  const { asOf, flow, run, audits, liveAudits, pages, money, diff } = input;
  const lamps: Lamp[] = [
    { id: 'reach', name: '网站可达', state: 'GRAY', value: '待核实', reason: '补充线上响应后可判', pane: 'audit' },
    {
      id: 'search',
      name: '搜索点击',
      state: 'GRAY',
      value: '待核实',
      reason: '补齐两期搜索窗口后可判',
      pane: 'visibility',
    },
    {
      id: 'ai',
      name: '品牌可见',
      state: 'GRAY',
      value: '待观测',
      reason: !run ? '导入首期回答后可判' : flow.scores.FI.score === null ? '补齐计划样本后可判' : '导入上期后可比较',
      pane: 'visibility',
    },
    { id: 'region', name: '法域合规', state: 'GRAY', value: '待核验', reason: '补齐声明与批签后可判', pane: 'audit' },
    { id: 'rfq', name: '询盘归因', state: 'GRAY', value: '待核对', reason: '登记本周来源后可判', pane: 'impact' },
  ];
  const byUrl = Map.groupBy(liveAudits, (a) => canonicalUrl(a.audit.targetUrl));
  const monitored = new Set(run?.plan.targets.map((t) => canonicalUrl(t.url)));
  const checks = [
    ...(input.reachHistory ?? []),
    ...liveAudits.map((a) => ({
      url: a.audit.targetUrl,
      observedAt: a.audit.observedAt,
      status: a.audit.capture?.status ?? null,
    })),
  ]
    .filter(
      (a) => Date.parse(a.observedAt) <= Date.parse(asOf) && (!monitored.size || monitored.has(canonicalUrl(a.url))),
    )
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  const groups = Map.groupBy(checks, (a) => canonicalUrl(a.url)),
    recent = [...groups.values()]
      .map((g) => g[0]!)
      .filter((a) => Date.parse(asOf) - Date.parse(a.observedAt) <= 86400000);
  const bad = recent.filter((a) => a.status !== null && a.status !== 200),
    knownTargets = run?.plan.targets ?? [];
  if (bad.length) {
    const twice = bad.some((a) => {
      const prev = groups.get(canonicalUrl(a.url))?.find((r) => r.observedAt !== a.observedAt);
      return prev?.status != null && prev.status !== 200;
    });
    Object.assign(lamps[0]!, {
      state: twice ? 'RED' : 'YELLOW',
      value: bad.length + ' 页异常',
      reason: twice ? '同页连续两次响应异常' : '首次确认响应异常',
    });
  } else if (
    knownTargets.length &&
    knownTargets.every((t) => recent.some((a) => a.status === 200 && canonicalUrl(a.url) === canonicalUrl(t.url)))
  )
    Object.assign(lamps[0]!, { state: 'GREEN', value: '已响应', reason: '重点页 24 小时内可达' });
  const score = flow.scores.FI.score,
    drop = diff?.deltas.FI;
  if (flow.risks.length)
    Object.assign(lamps[2]!, { state: 'YELLOW', value: flow.risks.length + ' 项', reason: '回答与批准事实冲突' });
  else if (
    score !== null &&
    run &&
    Date.parse(asOf) - Date.parse(run.input.windowEnd) <= 2 * run.plan.cadenceDays * 86400000 &&
    drop != null
  )
    Object.assign(lamps[2]!, {
      state: drop <= -10 ? 'YELLOW' : 'GREEN',
      value: score.toFixed(1) + ' 分',
      reason: drop <= -10 ? '品牌提及明显下降' : '无品牌问题提及率',
    });
  const regionRules = (audit: AuditView) => audit.rules.filter((r) => ['U5', 'T1', 'T3', 'T6'].includes(r.id));
  const confirmed = [...byUrl.values()].filter((g) =>
    g[0]!.rules.some((r) => ['U5', 'T1', 'T3', 'T6'].includes(r.id) && r.state === 'FAIL'),
  );
  const latest = audits[0],
    todo = latest ? regionRules(latest).filter((r) => r.state === 'FAIL' || r.state === 'PENDING_PM') : [];
  if (confirmed.length || todo.length)
    Object.assign(lamps[3]!, {
      state: confirmed.length ? 'RED' : 'YELLOW',
      value: (confirmed.length || todo.length) + ' 项',
      reason: confirmed.length ? '已确认线上声明冲突' : '草案声明需要核对',
    });
  else if (
    latest &&
    Date.parse(asOf) - Date.parse(latest.observedAt) <= 7 * 86400000 &&
    regionRules(latest).every((r) => r.state === 'PASS' || r.state === 'NA') &&
    regionRules(latest).some((r) => r.state === 'PASS')
  )
    Object.assign(lamps[3]!, { state: 'GREEN', value: '已核对', reason: '当前检查范围内已核实' });
  if (money.valid !== null && money.valid >= 20 && money.known !== null)
    Object.assign(lamps[4]!, {
      state: money.known === money.valid ? 'GREEN' : 'YELLOW',
      value: money.known + '/' + money.valid,
      reason: '本周来源已核对',
    });
  const trends = input.trends;
  if (trends) monitorTrends(lamps, run, trends.baseline, trends.runs, trends.evidence, trends.clicks, asOf);
  const cards: Decision[] = [];
  const card = (title: string, evidence: string, action: string, pane: Decision['pane'], drawer?: string) =>
    cards.push({ title, evidence, action, pane, drawer });
  const stamp = (t: string) => beijingStamp(t) + ' 北京时间';
  if (confirmed.length || todo.length)
    card('复核法域声明', lamps[3]!.reason + ' · ' + stamp(latest?.observedAt ?? asOf), '查看工单', 'audit');
  if (bad.length) card('修复页面响应', bad[0]!.url + ' · ' + stamp(bad[0]!.observedAt), '查看证据', 'audit');
  if (run && lamps[2]!.reason.includes('下降'))
    card(
      '排查品牌可见度下降',
      lamps[2]!.reason + ' · ' + stamp(run.input.windowEnd),
      '对比监测期',
      'visibility',
      'compare',
    );
  if (run && lamps[1]!.state === 'YELLOW')
    card(
      '排查搜索点击下降',
      lamps[1]!.reason + ' · ' + stamp(run.input.windowEnd),
      '核对监测窗口',
      'visibility',
      'compare',
    );
  if (flow.risks.length)
    card('核对冲突引用', flow.risks.length + ' 项回答冲突 · ' + stamp(run!.createdAt), '查看回答', 'visibility');
  if (latest)
    for (const [group, action] of [
      ['D', '修复页面发现问题'],
      ['U', '补齐采购信息'],
      ['T', '核对页面背书'],
    ] as const) {
      const first = latest.rules.find((r) => r.state === 'FAIL' && r.id.startsWith(group));
      if (first) card(action, first.title + ' · ' + stamp(latest.observedAt), '处理工单', 'workshop');
    }
  if (run && flow.observed === 0)
    card('补录监测回答', '本期尚无引擎回答 · ' + stamp(run.createdAt), '导入实测回答', 'visibility', 'import');
  if (!audits.length) card('粘贴首页做体检', '尚缺本地源代码 · ' + stamp(asOf), '体检一页', 'audit', 'audit');
  if (!run) card('导入首期监测', '固定问题尚无首期回答 · ' + stamp(asOf), '下载模板并导入', 'visibility', 'import');
  if (!pages.length)
    card('登记已发布页面', '本法域尚无成果登记 · ' + stamp(asOf), '登记页面', 'impact', 'registration');
  return { lamps, decisions: cards.slice(0, 3), remaining: Math.max(0, cards.length - 3), money };
}
