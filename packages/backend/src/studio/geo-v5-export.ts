import { ACTIVE_PACK } from '@aihot/site/pack';
import { zipSync, strToU8 } from 'fflate';
import type { FlowResult, Overview, Run, Site } from '@aihot/contracts/geo-v4';
import { reportColumns, reportSite, workspaceIdentity, type GeoCopilotQuery, type GeoCopilotResult, type GeoCopilotCard, type GeoExportDataset, type GeoExportQuery } from '@aihot/contracts/geo-v5';
import { GeoProblem, readDraftContext } from './geo-v4-store.ts';
import { readConfig, readReport } from './geo-v4-service.ts';
import type { Sql } from '../db.ts';

export type ExportCell = string | number | boolean | null;
export type ExportSheet = { name: GeoExportDataset; columns: string[]; rows: ExportCell[][] };
export type GeoExportResult = { filename: string; contentType: string; body: Buffer; sheets: ExportSheet[] };
function cleanText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function safeText(value: string): string {
  const text = cleanText(value);
  return /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(text) ? "'" + text : text;
}

function sheetsFor(run: Run, flow: FlowResult, board: Overview, query: GeoExportQuery): ExportSheet[] {
  const since = query.since ? Date.parse(query.since) : -Infinity;
  const until = query.until ? Date.parse(query.until) : Infinity;
  const selected = new Set<GeoExportDataset>(query.datasets);
  const filtered = !!(query.conceptId || query.engineId || query.since || query.until);
  if (filtered && (selected.has('scores') || selected.has('priorities')))
    throw new GeoProblem(422, '五维评分和优先项按整期核算，请清除筛选或只导出问题和回答');
  const answers = run.input.answers.filter(a => (!query.conceptId || a.conceptId === query.conceptId) &&
    (!query.engineId || a.engineId === query.engineId) && Date.parse(a.observedAt) >= since && Date.parse(a.observedAt) <= until);
  const concepts = new Set(answers.map(a => a.conceptId));
  const sheets: ExportSheet[] = [];
  if (selected.has('topics')) {
    sheets.push({
      name: 'topics',
      columns: ['runId', 'conceptId', 'topic', 'track', 'prompt', 'rankEligible', 'factIds', 'planVersion', 'stage', 'role', 'scenario', 'source', 'reference'],
      rows: run.plan.concepts.filter(c => (!query.conceptId || c.conceptId === query.conceptId) &&
        (!(query.engineId || query.since || query.until) || concepts.has(c.conceptId)))
        .map(c => [run.id, c.conceptId, c.topic, c.track, c.prompt, c.rankEligible, c.factIds.join('|'), run.plan.version,
          c.buyer?.stage ?? null, c.buyer?.role ?? null, c.buyer?.scenario ?? null, c.buyer?.source ?? null, c.buyer?.reference ?? null]),
    });
  }
  if (selected.has('answers')) {
    sheets.push({
      name: 'answers',
      columns: ['runId', 'conceptId', 'engineId', 'observedAt', 'rank', 'text', 'claimCount', 'citationCount',
        'citationUrls', 'recommendation', 'modelVersion', 'track', 'prompt', 'unverifiedLinks'],
      rows: answers.map(a => {
        const question = run.plan.concepts.find(c => c.conceptId === a.conceptId)!;
        return [run.id, a.conceptId, a.engineId, a.observedAt, a.rank, a.text, a.claims.length, a.citations.length,
          a.citations.map(c => c.url).join('|'), a.recommendation ?? null, run.input.sampling?.versions[a.engineId] ?? null,
          question.track, question.prompt, a.links ? JSON.stringify(a.links) : null];
      }),
    });
  }
  if (selected.has('scores')) {
    sheets.push({
      name: 'scores',
      columns: ['runId', 'asOf', 'dimension', 'score', 'numerator', 'denominator', 'reason'],
      rows: Object.entries(flow.scores).map(([dimension, score]) =>
        [run.id, board.asOf, dimension, score.score, score.numerator, score.denominator, score.reason]),
    });
  }
  if (selected.has('priorities')) {
    const decisions = board.allDecisions;
    const rows = decisions.map((decision, index) =>
      [run.id, index + 1, decision.title, decision.evidence, decision.action, decision.pane, decision.drawer ?? null]);
    sheets.push({
      name: 'priorities',
      columns: ['runId', 'rank', 'title', 'evidence', 'action', 'pane', 'drawer'],
      rows,
    });
  }
  const context = ['site','sourceBatch','windowStart','windowEnd','samplingMarket','language','round','selectedConcept','selectedEngine','since','until'];
  const { sampling, windowStart, windowEnd } = run.input;
  const meta = [board.site, run.report?.sourceBatchId ?? 'local', windowStart, windowEnd, sampling?.market ?? null,
    sampling?.language ?? null, sampling?.round ?? null, query.conceptId ?? null, query.engineId ?? null,
    query.since ?? null, query.until ?? null];
  for (const sheet of sheets) {
    sheet.columns.push(...context);
    for (const row of sheet.rows) row.push(...meta);
  }
  return sheets;
}

function csvValue(value: ExportCell): string {
  const text = value === null ? '' : typeof value === 'string' ? safeText(value) : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function renderGeoExportCsv(sheets: ExportSheet[]): Buffer {
  const lines: string[] = [];
  for (const sheet of sheets) {
    if (lines.length) lines.push('');
    lines.push('# ' + sheet.name);
    lines.push(sheet.columns.map(csvValue).join(','));
    for (const row of sheet.rows) lines.push(row.map(csvValue).join(','));
  }
  return Buffer.from('\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8');
}

function xmlEscape(value: string): string {
  return safeText(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function xlsxCell(value: ExportCell): string {
  if (value === null) return '<c/>';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new GeoProblem(422, '导出数据含非有限数值');
    return `<c t="n"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') return `<c t="b"><v>${value ? 1 : 0}</v></c>`;
  if (value.length > 32767) throw new GeoProblem(413, '单元格超过 Excel 字数上限，请改用 CSV');
  return `<c t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
}

export function renderGeoExportXlsx(sheets: ExportSheet[]): Buffer {
  const worksheetFiles: Record<string, Uint8Array> = {};
  const workbookSheets = sheets.map((sheet, index) =>
    `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  const relationships = sheets.map((_, index) =>
    `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('');
  const overrides = sheets.map((_, index) =>
    `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  for (const [index, sheet] of sheets.entries()) {
    const rows = [sheet.columns, ...sheet.rows].map((row, rowIndex) =>
      `<row r="${rowIndex + 1}">${row.map(xlsxCell).join('')}</row>`).join('');
    worksheetFiles[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`,
    );
  }
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships}</Relationships>`),
    ...worksheetFiles,
  };
  return Buffer.from(zipSync(files, { level: 0, mtime: new Date(1980, 0, 1) }));
}

export function buildGeoExport(run: Run, flow: FlowResult, board: Overview, query: GeoExportQuery): GeoExportResult {
  const sheets = sheetsFor(run, flow, board, query);
  const body = query.format === 'csv' ? renderGeoExportCsv(sheets) : renderGeoExportXlsx(sheets);
  return {
    filename: `${ACTIVE_PACK.slot1Identity.organization.exportPrefix}${board.site}-${run.id}.${query.format}`,
    contentType: query.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    body,
    sheets,
  };
}

export async function reportTemplate(db: Sql, site: Site, format: 'csv' | 'xlsx' | 'json') {
  const { workspaceId, domain, samplingMarket } = workspaceIdentity;
  if (site !== reportSite) throw new GeoProblem(422, '该站点未绑定单一采样国家的监测工作间');
  const { plan } = await readConfig(db, site);
  if (!plan?.concepts.length || !plan.engines.length) throw new GeoProblem(409, '请先保存问题和监测模型');
  const rows = plan.concepts.flatMap(c => plan.engines.map(engine =>
    [workspaceId,domain,samplingMarket,plan.version,c.conceptId,c.topic,c.track,c.prompt,engine,'MISSING','','','','','','','']));
  const sheet: ExportSheet = { name: 'answers', columns: [...reportColumns], rows };
  if (format === 'json') return Buffer.from(JSON.stringify(rows.map(row =>
    Object.fromEntries(reportColumns.map((key, i) => [key, row[i]]))), null, 2));
  if (format === 'xlsx') return renderGeoExportXlsx([sheet]);
  return Buffer.from('\uFEFF' + [sheet.columns, ...rows].map(row => row.map(csvValue).join(',')).join('\r\n'), 'utf8');
}

export async function readGeoExport(db: Sql, site: Site, query: GeoExportQuery): Promise<GeoExportResult> {
  const { board, run } = await readReport(db, site, new Date().toISOString(), query.runId);
  if (!run) throw new GeoProblem(422, '请先导入监测记录');
  return buildGeoExport(run, board.flow, board, query);
}

function copilotCards(board: Overview, pane?: string): GeoCopilotCard[] {
  return board.allDecisions.filter(card => !pane || card.pane === pane).map(card => ({
    title: card.title,
    conclusion: card.action,
    evidence: card.evidence,
    observedAt: board.asOf,
    action: card.drawer ?? card.action,
    pane: card.pane,
  }));
}

export function buildGeoCopilot(site: Site, board: Overview, query: GeoCopilotQuery, runId: string | null): GeoCopilotResult {
  const cards = copilotCards(board, query.pane);
  const nextSteps = cards.slice(0, 3).map(card => card.action);
  const answer = board.runs.length === 0
    ? '当前站点还没有可解释的监测期，先导入一组完整回答。'
    : cards.length
      ? `当前有 ${cards.length} 个可执行优先项，结论来自已保存的监测与审计证据。`
      : '当前筛选范围没有可执行优先项，保留现有监测结果。';
  return { site, runId, asOf: board.asOf, intent: query.intent, answer, cards, nextSteps };
}

export async function readGeoCopilot(db: Sql, site: Site, query: GeoCopilotQuery): Promise<GeoCopilotResult> {
  const { board, run } = await readReport(db, site, new Date().toISOString(), query.runId);
  const result = buildGeoCopilot(site, board, query, run?.id ?? null);
  if (query.auditId) {
    const audit = board.audits.find(row => row.id === query.auditId);
    if (!audit) throw new GeoProblem(404, '当前站点与时点没有该体检记录');
    result.cards = audit.rules.filter(r => r.state !== 'PASS' && r.state !== 'NA').map(r => ({
      title: r.id + ' · ' + r.title, evidence: r.evidence, conclusion: r.order?.repair ?? '请补充证据再判定',
      pane: 'audit', action: 'rule:' + r.id, observedAt: audit.observedAt,
    }));
    result.answer = audit.targetUrl + ' 有 ' + audit.counts.FAIL + ' 项待修、' + audit.counts.GRAY + ' 项待补证据。';
  } else if (query.draftId) {
    const draft = await db.begin('read only', tx => readDraftContext(tx, site, query.draftId!, query.draftVersion!));
    result.answer = '第 ' + draft.version + ' 版' + (draft.status === 'approved' ? '已批准，交付前核对当前版本。' : '尚未批准，先回原稿审阅。');
    result.cards = [{ title: '核对英文原稿', conclusion: result.answer, evidence: draft.id + ' · v' + draft.version,
      pane: 'workshop', action: 'draft:' + draft.id, observedAt: board.asOf }];
  } else if (query.intent === 'why') {
    result.answer = '已收 ' + board.flow.observed + '/' + board.flow.planned + ' 份回答。五维齐全后才显示本地总分。';
    result.cards = Object.entries(board.flow.scores).map(([key, m]) => ({
      title: key, conclusion: m.score === null ? m.reason : m.score.toFixed(1) + ' 分',
      evidence: m.score === null ? m.reason : m.numerator + ' / ' + m.denominator,
      pane: key === 'WS' ? 'audit' : key === 'SI' ? 'impact' : 'visibility',
      action: key === 'WS' ? 'audit' : key === 'SI' ? 'registration' : 'compare', observedAt: board.asOf,
    }));
  } else if (query.intent === 'citations') {
    const answers = run?.input.answers.filter(a => (!query.conceptId || query.conceptId === a.conceptId) &&
      (!query.engineId || query.engineId === a.engineId)) ?? [];
    result.cards = answers.flatMap(a => a.citations.map(c => ({
      title: a.engineId + ' · ' + a.conceptId, evidence: c.url, conclusion: c.quote,
      pane: 'visibility', action: 'answer:' + a.conceptId + '/' + a.engineId, observedAt: a.observedAt,
    })));
    result.answer = answers.length ? '当前 ' + answers.length + ' 份原答有 ' + result.cards.length + ' 条引文，逐条核对事实。' : '当前范围尚无原答。';
  } else if (query.intent === 'risks') {
    const { risks, pending } = board.flow;
    result.cards = [...risks, ...pending].map(id => ({ title: id, evidence: run!.id, observedAt: board.asOf,
      conclusion: risks.includes(id) ? '与当前获批事实冲突' : '尚未批签', pane: 'visibility', action: 'compare' }));
    result.answer = '检出 ' + risks.length + ' 项冲突、' + pending.length + ' 项待批签。' +
      (board.flow.observed ? '' : '尚无原答，无法评估风险。');
  }
  result.nextSteps = result.cards.slice(0, 3).map(card => card.action);
  return result;
}
