import { addDays, beijingMidnight, isoWeekLabel, isoWeekRange, beijingDate, beijingStamp } from '@aihot/contracts/time';
import { citationHost, geoPageKey } from '@aihot/contracts/geo-url';
import {
  SI_MATURE_DAYS,
  type OutcomeHistory,
  dimensions,
  type AuditView,
  type Decision,
  type Diff,
  type Dimension,
  type FlowResult,
  type Lamp,
  type Money,
  type ObservationGroup,
  type PageOutcome,
  type RawEvidence,
  type Run,
  type Site,
} from '@aihot/contracts/geo-v4';
import { claimResults, mentions, scoreFlows, slot, type ScoredAudit } from './geo-flows-engine.ts';
import { pageClickEvidence, sameGscScope, type GscPageClickObservation } from '@aihot/contracts/studio-geo-revenue';

export function weekWindow(asOf: string) {
  return isoWeekRange(isoWeekLabel(beijingDate(asOf)))!;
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
function matchingEngines(a: Run, b: Run) {
  const left = a.input.sampling, right = b.input.sampling;
  if (!left || !right || left.market !== right.market || left.language !== right.language ||
      left.round !== right.round || a.site !== b.site ||
      a.aliases.toSorted().join('\0') !== b.aliases.toSorted().join('\0')) return [];
  return a.plan.engines.filter(e => b.plan.engines.includes(e) &&
    Object.hasOwn(left.versions, e) && left.versions[e] === right.versions[e]);
}

export function compareRuns(
  previous: Run,
  current: Run,
  evidence: RawEvidence,
  auditsAt: (asOf: string) => ScoredAudit[],
  history: OutcomeHistory[],
): Diff {
  const engines = matchingEngines(previous, current);
  const old = new Map(previous.plan.concepts.map(c => [c.conceptId, c]));
  const concepts = current.plan.concepts.filter(c => {
    const p = old.get(c.conceptId);
    return p && p.prompt === c.prompt && p.track === c.track && p.rankEligible === c.rankEligible &&
      p.factIds.toSorted().join('\0') === c.factIds.toSorted().join('\0');
  });
  const ids = new Set(concepts.map(c => c.conceptId));
  const targets = current.plan.targets.filter(t => ids.has(t.conceptId) && previous.plan.targets.some(p =>
    geoPageKey(p.url) === geoPageKey(t.url) && p.conceptId === t.conceptId));
  const slots = engines.length * concepts.length;
  const shared = (r: Run) => r.input.answers.filter(a => ids.has(a.conceptId) && engines.includes(a.engineId));
  const key = (a: Run['input']['answers'][number]) => slot(a.conceptId, a.engineId);
  const leftKeys = new Set(shared(previous).map(key)), rightKeys = new Set(shared(current).map(key));
  const paired = new Set([...leftKeys].filter(key => rightKeys.has(key)));
  const project = (r: Run): Run => ({
    ...r, plan: { ...r.plan, concepts, engines, targets },
    input: { ...r.input, answers: r.input.answers.filter(a => paired.has(key(a))) },
  });
  const before = project(previous), after = project(current);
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
  const changedPlan = previous.plan.version !== current.plan.version ||
    slots !== previous.plan.concepts.length * previous.plan.engines.length ||
    slots !== current.plan.concepts.length * current.plan.engines.length;
  const reason = !engines.length ? '缺少相同的站点、市场、语言、轮次或模型版本'
    : Date.parse(previous.input.windowEnd) > Date.parse(current.input.windowStart) ? '两期时间重叠或先后顺序有误'
    : !slots ? '未找到问法与事实要求相同的问题'
    : !paired.size ? '两期没有共同实答' : '';
  const comparable = !reason;
  const deltas = {} as Record<Dimension, number | null>;
  for (const d of dimensions) {
    const a = left.scores[d].score,
      b = right.scores[d].score;
    deltas[d] = comparable && a !== null && b !== null ? b - a : null;
  }
  const changes = {} as Record<Dimension, string>;
  for (const d of dimensions) {
    const delta = deltas[d];
    changes[d] = delta === null ? '' : delta === 0 ? '持平' : (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(1);
  }
  const ncIds = new Set(concepts.filter(c => c.track === 'NC').map(c => c.conceptId));
  const ncAnswers = (r: Run) => r.input.answers.filter(a => ncIds.has(a.conceptId));
  const ncMentions = (r: Run) => ncAnswers(r).filter(a => mentions(a, r.aliases)).length;
  const total = ncAnswers(before).length;
  const citations = (r: Run) => new Set(ncAnswers(r).flatMap(a => a.citations.map(c => geoPageKey(c.url))));
  const a = citations(before), b = citations(after);
  const complete = comparable && total > 0;
  return {
    comparable, changedPlan,
    reason: reason || (changedPlan || paired.size !== slots ? '仅比较同口径的共同实答' : '同一监测口径'),
    slots, paired: paired.size, coverage: { before: leftKeys.size, after: rightKeys.size },
    nc: complete ? { before: ncMentions(before), after: ncMentions(after), total } : null,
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
    matchingEngines(baseline, run).length !== run.plan.engines.length ||
    Date.parse(baseline.input.windowEnd) > Date.parse(run.input.windowStart) ||
    Date.parse(asOf) - Date.parse(run.input.windowEnd) > 2 * run.plan.cadenceDays * 86400000
  )
    return;
  const previous = runs.find(
    (r) =>
      r.id !== baseline.id &&
      r.plan.version === run.plan.version &&
      matchingEngines(r, run).length === run.plan.engines.length &&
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
  function observations(r: Run) {
    const first = beijingDate(r.input.windowStart), last = beijingDate(Date.parse(r.input.windowEnd) - 1);
    const rows = clicks.filter(c => c.windowStart === first && c.windowEnd === last && Date.parse(c.observedAt) <= Date.parse(asOf));
    return Map.groupBy(rows, c => geoPageKey(c.canonicalUrl));
  }
  const targets = new Set(run.plan.targets.map(t => geoPageKey(t.url)));
  if (!targets.size) return;
  const before = observations(baseline), after = observations(run);
  let from = 0, to = 0;
  let reference: GscPageClickObservation | undefined;
  for (const key of targets) {
    const left = pageClickEvidence(before.get(key) ?? []), right = pageClickEvidence(after.get(key) ?? []);
    const expected = reference ?? left.total;
    if (left.conflict || right.conflict || (expected && [left.total, right.total].some(c => c && !sameGscScope(expected, c)))) {
      lamps[1]!.reason = 'GSC 资源或时区不一致，请核对两期来源';
      return;
    }
    if (!left.total || !right.total) return;
    reference ??= left.total;
    from += left.total.clicks;
    to += right.total.clicks;
  }
  const down = from >= 30 && from - to >= 10 && to <= 0.8 * from;
  Object.assign(lamps[1]!, {
    state: down ? 'YELLOW' : 'GREEN',
    value: to + ' 次',
    reason: down ? '同范围监测页点击下降' : '完整监测页窗口 · 搜索点击',
  });
}
export function opportunities(run: Run | null) {
  if (!run) return [];
  const answers = Map.groupBy(run.input.answers, a => a.conceptId);
  const targets = Map.groupBy(run.plan.targets, t => t.conceptId);
  return run.plan.concepts.filter(c => c.track === 'NC').flatMap(c => {
    const rows = answers.get(c.conceptId);
    if (!rows) return [];
    const named = rows.filter(a => mentions(a, run.aliases));
    const common = { conceptId: c.conceptId, topic: c.topic, prompt: c.prompt, observed: rows.length,
      mentions: named.length, first: named.filter(a => a.rank === 'FIRST').length, missing: run.plan.engines.length - rows.length };
    const distinct = new Map(targets.get(c.conceptId)?.map(t => [geoPageKey(t.url), t.url]));
    const urls = distinct.size ? [...distinct.values()] : [null];
    return urls.flatMap(target => {
      const page = target && geoPageKey(target);
      const quoted = page ? rows.filter(a => a.citations.some(r => geoPageKey(r.url) === page)).length : 0;
      if (named.length === rows.length && (!target || quoted === rows.length)) return [];
      return [{ ...common, target, quoted }];
    });
  }).sort((a,b) => (b.observed - b.mentions) - (a.observed - a.mentions) || a.missing - b.missing ||
    a.quoted - b.quoted || a.conceptId.localeCompare(b.conceptId, 'en', { numeric: true }) ||
    String(a.target).localeCompare(String(b.target), 'en'));
}

export function breakdown(run: Run | null): ObservationGroup[] {
  if (!run) return [];
  const entries = new Map<string, ObservationGroup>();
  const answers = new Map(run.input.answers.map(a => [slot(a.conceptId, a.engineId), a]));
  for (const c of run.plan.concepts) for (const engine of run.plan.engines) {
    const a = answers.get(slot(c.conceptId, engine));
    const mentioned = c.track === 'NC' && a && mentions(a, run.aliases);
    const groups: [string, string][] = [['引擎', engine], ['主题', c.topic], ['问题类型', c.track === 'NC' ? '无品牌问题' : '含品牌问题']];
    if (c.buyer) groups.push(['采购阶段', c.buyer.stage], ['采购角色', c.buyer.role], ['需求来源', c.buyer.source]);
    if (a) for (const host of new Set(a.citations.map(v => citationHost(new URL(v.url).hostname)))) groups.push(['引用来源', host]);
    for (const [group, label] of groups) {
      const key = slot(group, label);
      const row = entries.get(key) ?? { group, label, planned: 0, observed: 0, nc: 0, mentions: 0, bc: 0, evaluated: 0, recommended: 0, first: 0 };
      entries.set(key, row);
      row.planned++;
      if (!a) continue;
      row.observed++;
      if (c.track === 'NC') {
        row.nc++;
        if (mentioned) {
          row.mentions++;
          if (a.rank === 'FIRST') row.first++;
        }
      } else {
        row.bc++;
        if (a.recommendation) row.evaluated++;
        if (a.recommendation === 'YES') row.recommended++;
      }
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
  const byUrl = Map.groupBy(liveAudits, (a) => geoPageKey(a.audit.targetUrl));
  const monitored = new Set(run?.plan.targets.map((t) => geoPageKey(t.url)));
  const checks = [
    ...(input.reachHistory ?? []),
    ...liveAudits.map((a) => ({
      url: a.audit.targetUrl,
      observedAt: a.audit.observedAt,
      status: a.audit.capture?.status ?? null,
    })),
  ]
    .filter(
      (a) => Date.parse(a.observedAt) <= Date.parse(asOf) && (!monitored.size || monitored.has(geoPageKey(a.url))),
    )
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  const groups = Map.groupBy(checks, (a) => geoPageKey(a.url)),
    recent = [...groups.values()]
      .map((g) => g[0]!)
      .filter((a) => Date.parse(asOf) - Date.parse(a.observedAt) <= 86400000);
  const bad = recent.filter((a) => a.status !== null && a.status !== 200),
    knownTargets = run?.plan.targets ?? [];
  if (bad.length) {
    const twice = bad.some((a) => {
      const prev = groups.get(geoPageKey(a.url))?.find((r) => r.observedAt !== a.observedAt);
      return prev?.status != null && prev.status !== 200;
    });
    Object.assign(lamps[0]!, {
      state: twice ? 'RED' : 'YELLOW',
      value: bad.length + ' 页异常',
      reason: twice ? '同页连续两次响应异常' : '首次确认响应异常',
    });
  } else if (
    knownTargets.length &&
    knownTargets.every((t) => recent.some((a) => a.status === 200 && geoPageKey(a.url) === geoPageKey(t.url)))
  )
    Object.assign(lamps[0]!, { state: 'GREEN', value: '已响应', reason: '重点页 24 小时内可达' });
  const score = flow.scores.FI.score, paired = diff?.after.FI.score,
    drop = diff?.deltas.FI;
  if (flow.risks.length)
    Object.assign(lamps[2]!, { state: 'YELLOW', value: flow.risks.length + ' 项', reason: '回答与批准事实冲突' });
  else if (
    score !== null &&
    run &&
    Date.parse(asOf) - Date.parse(run.input.windowEnd) <= 2 * run.plan.cadenceDays * 86400000 &&
    drop != null && paired != null
  )
    Object.assign(lamps[2]!, {
      state: drop <= -10 ? 'YELLOW' : 'GREEN',
      value: paired.toFixed(1) + '%',
      reason: drop <= -10 ? '同题自然提及明显下降' : '配对回答的自然提及率',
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
      if (first) card(action, first.title + ' · ' + stamp(latest.observedAt), '处理工单', 'audit');
    }
  if (run && flow.observed === 0)
    card('补录监测回答', '本期尚无引擎回答 · ' + stamp(run.createdAt), '导入实测回答', 'visibility', 'import');
  if (!audits.length) card('粘贴首页做体检', '尚缺本地源代码 · ' + stamp(asOf), '体检一页', 'audit', 'audit');
  if (!run) card('导入首期监测', '固定问题尚无首期回答 · ' + stamp(asOf), '下载模板并导入', 'visibility', 'import');
  if (!pages.length)
    card('登记已发布页面', '本法域尚无成果登记 · ' + stamp(asOf), '登记页面', 'impact', 'registration');
  return {
    lamps,
    decisions: cards.slice(0, 3),
    allDecisions: cards,
    remaining: Math.max(0, cards.length - 3),
    money,
  };
}
