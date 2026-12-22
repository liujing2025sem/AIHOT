import { observation, runWrite, type Answer, type ImportedReport, type Site } from '@aihot/contracts/geo-v4';
import { type ReportImport, type ReportPreview } from '@aihot/contracts/geo-v5';
import type { Sql } from '../db.ts';
import { sha256 } from '../lib/ids.ts';
import { slot } from './geo-flows-engine.ts';
import { parseReportFile } from './geo-report-file.ts';
import { GeoProblem, prepareRun, readSiteState, RUN_MAX_BYTES, saveRun } from './geo-v4-store.ts';

export async function importReport(db: Sql, site: Site, input: ReportImport, actor: string, asOf: string, commit: boolean) {
  if (site !== input.identity.market) throw new GeoProblem(422, '工作间 255 的美国采样只归全球站');
  const bytes = Buffer.from(input.file, 'base64');
  const rows = parseReportFile(input.format, bytes);
  const state = await db.begin('read only', tx => readSiteState(tx, site));
  const existing = state.runs.find(r => r.id === input.requestId);
  const plan = existing?.plan ?? state.config.plan;
  if (!plan?.engines.length || !plan.concepts.length || input.planVersion !== plan.version)
    throw new GeoProblem(409, '请先核对并单独保存对应版本的问题与模型');
  const concepts = new Map(plan.concepts.map(c => [c.conceptId, c]));
  const seen = new Set<string>(), links = new Set<string>();
  const answers: Answer[] = [], failures: ImportedReport['failures'] = [];
  let nc = 0;
  for (const row of rows) {
    const { engineId, conceptId, line, status } = row;
    const concept = concepts.get(conceptId);
    if (!concept || !plan.engines.includes(engineId) || plan.version !== row.planVersion ||
        concept.prompt !== row.prompt || concept.track !== row.track || concept.topic !== row.topic)
      throw new GeoProblem(422, '第 ' + line + ' 行的问题、主题、模型或版本与已保存计划不符');
    const key = slot(conceptId, engineId);
    if (seen.has(key)) throw new GeoProblem(422, '第 ' + line + ' 行的问题与模型重复');
    seen.add(key);
    if (status !== 'OK') {
      failures.push({ conceptId, engineId, status });
      continue;
    }
    const answer = observation.safeParse({
      // V1 signed the original file digest, but its per-answer payload did not contain links.
      ...(row.links.length && existing?.schemaVersion !== 1 && { links: row.links }),
      conceptId, engineId, text: row.text, observedAt: row.observedAt, rank: row.rank || 'NONE',
      ...(row.recommendation ? { recommendation: row.recommendation } : {}), claims: row.claims, citations: row.citations,
    });
    if (!answer.success) throw new GeoProblem(422, '第 ' + line + ' 行需核对脱敏原答及观测时间');
    const time = Date.parse(answer.data.observedAt);
    if (time < Date.parse(input.windowStart) || time > Date.parse(input.windowEnd) || time > Date.parse(asOf))
      throw new GeoProblem(422, '第 ' + line + ' 行的观测时间在窗口外或晚于当前时间');
    answers.push(answer.data);
    if (concept.track === 'NC') nc++;
    for (const link of row.links) links.add(link);
  }
  for (const { conceptId } of plan.concepts) for (const engineId of plan.engines) {
    if (!seen.has(slot(conceptId, engineId))) failures.push({ conceptId, engineId, status: 'MISSING' });
  }
  const { requestId, planVersion, sampling, windowStart, windowEnd, supersedesRunId } = input;
  const data = runWrite.parse({ requestId, planVersion, sampling, windowStart, windowEnd, supersedesRunId, answers });
  const report: ImportedReport = {
    sourceBatchId: input.sourceBatchId, sourceSha256: sha256(bytes), workspaceId: input.identity.workspaceId, failures,
    ...(input.scores && { scores: input.scores }), ...(input.audit && { audit: input.audit }),
  };
  const { run, replayed } = prepareRun(state, site, data, asOf, undefined, report);
  const size = Buffer.byteLength(JSON.stringify(run));
  const blocked = input.status === 'SCORING' ? '报告仍在评分，请等完整导出后再导入'
    : !answers.length ? '尚未取得原答，不能把进度写成监测结果'
    : size > RUN_MAX_BYTES ? '整期快照超过 256 KiB，未截断或写入，请核对报告范围' : null;
  const failed = failures.filter(f => f.status === 'FAILED').length;
  const preview: ReportPreview = {
    batch: report.sourceBatchId, runId: requestId, planned: plan.engines.length * concepts.size,
    observed: answers.length, missing: failures.length - failed, failed, nc, bc: answers.length - nc,
    links: [...links], linkedCitations: answers.reduce((n, a) => n + a.citations.length, 0),
    bytes: size, maxBytes: RUN_MAX_BYTES, replayed, blocked, exceptions: failures,
    sample: answers.slice(0, 3).map(({ conceptId, engineId, text }) => ({ conceptId, engineId, text })),
  };
  if (!commit) return preview;
  if (blocked) throw new GeoProblem(size > RUN_MAX_BYTES ? 413 : 422, blocked);
  return saveRun(db, site, data, actor, asOf, undefined, report);
}
