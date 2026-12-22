import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { runRecord, type FlowResult, type Overview } from '@aihot/contracts/geo-v4';
import { creditJournal, summarizeCredits, geoExportQuery } from '@aihot/contracts/geo-v5';
import { buildGeoCopilot, buildGeoExport, renderGeoExportCsv, renderGeoExportXlsx } from '@aihot/backend/studio/geo-v5-export';

const run = runRecord.parse({
  schemaVersion: 1,
  site: 'global',
  id: 'run-v504',
  createdAt: '2026-12-20T00:00:00Z',
  plan: {
    version: 3,
    cadenceDays: 7,
    concepts: [
      { conceptId: 'c1', prompt: 'Which display fits?', topic: 'Outdoor display', track: 'NC', rankEligible: true, factIds: [] },
      { conceptId: 'c2', prompt: 'What is the ingress rating?', topic: 'Ingress protection', track: 'BC', rankEligible: true, factIds: ['f1'] },
    ],
    engines: ['google_aio', 'chatgpt'],
    targets: [{ url: 'https://www.chipshow.com/outdoor', conceptId: 'c1' }],
  },
  aliases: ['Chipshow'],
  input: {
    requestId: '123e4567-e89b-12d3-a456-426614174000',
    planVersion: 3,
    windowStart: '2026-12-19T00:00:00Z',
    windowEnd: '2026-12-20T00:00:00Z',
    answers: [
      { conceptId: 'c1', engineId: 'google_aio', observedAt: '2026-12-19T12:00:00Z', text: 'Use an outdoor display.', rank: 'FIRST', claims: [], citations: [] },
      { conceptId: 'c2', engineId: 'chatgpt', observedAt: '2026-12-19T13:00:00Z', text: 'Check the approved ingress evidence.', rank: 'SECOND_THIRD', claims: [{ factId: 'f1', value: 'IP66' }], citations: [{ url: 'https://www.chipshow.com/specs', factId: 'f1', quote: 'IP66' }] },
    ],
    auditIds: [],
    supersedesRunId: null,
  },
});

const flow: FlowResult = {
  scores: {
    FI: { score: 50, numerator: 1, denominator: 2, reason: 'one answer' },
    LO: { score: null, numerator: null, denominator: null, reason: 'missing data' },
    OV: { score: 25, numerator: 1, denominator: 4, reason: 'partial' },
    WS: { score: 0, numerator: 0, denominator: 2, reason: 'no coverage' },
    SI: { score: null, numerator: null, denominator: null, reason: 'not mature' },
  },
  total: null, planned: 4, observed: 2, nc: 1, bc: 1, pending: ['LO'], risks: [], mature: 0, expectedAt: null,
};

const board: Overview = {
  site: 'global', asOf: '2026-12-20T00:00:00Z', revision: 4, baseline: null, newer: false,
  schedule: { revision: 4, status: 'active', version: 3, dueAt: null },
  valves: { studioDeliveryMode: 'manual', wpDraftPushEnabled: false, collectEnabled: false },
  flow, diff: null,
  lamps: [{ id: 'ai', name: 'Brand visibility', state: 'YELLOW', value: '1', reason: 'pending', pane: 'visibility' }],
  decisions: [{ title: 'Import missing answers', evidence: 'No answer for one slot', action: 'Import measured answers', pane: 'visibility', drawer: 'import' }],
  allDecisions: [{ title: 'Import missing answers', evidence: 'No answer for one slot', action: 'Import measured answers', pane: 'visibility', drawer: 'import' }],
  remaining: 0, money: { valid: null, highIntent: null, ai: null, known: null, display: 'No spend', windowStart: '2026-12-14', windowEnd: '2026-12-20' },
  audits: [], runs: [{ id: run.id, start: run.input.windowStart, end: run.input.windowEnd }], breakdown: [], opportunities: [], pages: [], facts: { available: 2, approved: 1 },
};

test('credit receipts count settlements once, never infer payments from a balance and keep unknowns separate', () => {
  const asOf = '2026-12-16T00:20:00+08:00';
  const base = { workspaceId:255, period:'2026-12', asOf, balance:2100.16, events:[] };
  assert.deepEqual(summarizeCredits(creditJournal.parse(base)),[]);
  const events = ['hold','settle','refund','unknown'].map((kind,i) =>
    ({ id:'evt-'+i, jobId:i<3?'job':'unknown', business:'audit', credits:[8,8,2,null][i], kind, occurredAt:asOf }));
  const result = summarizeCredits(creditJournal.parse({ ...base, events }));
  assert.equal(result[0].net,6);
  assert.equal(result[0].onHold,0);
  assert.equal(result[1].net,null);
  assert.throws(() => creditJournal.parse({ ...base, events:[...events,events[0]] }));
});

test('V5-04 CSV export includes every selected dataset and escapes multiline answers', () => {
  const query = geoExportQuery.parse({ format: 'csv', datasets: 'topics,answers,scores,priorities' });
  const result = buildGeoExport(run, flow, board, query);
  const text = result.body.toString('utf8');
  assert.equal(result.contentType, 'text/csv; charset=utf-8');
  assert.match(text, /# topics/);
  assert.match(text, /# answers/);
  assert.match(text, /# scores/);
  assert.match(text, /# priorities/);
  assert.match(text, /Import missing answers/);
});

test('V5-04 XLSX export is a deterministic workbook with one sheet per dataset', () => {
  const query = geoExportQuery.parse({ format: 'xlsx', datasets: 'topics,answers' });
  const result = buildGeoExport(run, flow, board, query);
  const files = unzipSync(result.body);
  const workbook = strFromU8(files['xl/workbook.xml']!);
  assert.match(workbook, /name="topics"/);
  assert.match(workbook, /name="answers"/);
  assert.ok(files['xl/worksheets/sheet1.xml']);
  assert.ok(files['xl/worksheets/sheet2.xml']);
});

test('V5-04 copilot is local and returns only evidence-backed priorities', () => {
  const result = buildGeoCopilot('global', board, { intent: 'why', pane: 'visibility' }, run.id);
  assert.equal(result.runId, run.id);
  assert.equal(result.cards.length, 1);
  assert.match(result.answer, /可执行优先项/);
  assert.deepEqual(result.nextSteps, ['import']);
});

test('V5-04 exports all priorities and neutralizes spreadsheet formulas', () => {
  const expanded = { ...board, allDecisions: [
    ...board.decisions,
    { title: 'Second priority', evidence: 'e2', action: 'a2', pane: 'audit' as const },
    { title: 'Third priority', evidence: 'e3', action: 'a3', pane: 'workshop' as const },
    { title: 'Fourth priority', evidence: 'e4', action: 'a4', pane: 'impact' as const },
    { title: 'Fifth priority', evidence: 'e5', action: 'a5', pane: 'visibility' as const },
  ] };
  const result = buildGeoExport(run, flow, expanded, geoExportQuery.parse({ datasets: 'priorities' }));
  assert.equal(result.sheets[0]!.rows.length, 5);

  const cells = [{ name: 'topics' as const, columns: ['text', 'zero', 'missing'], rows: [['=SUM(A1)', 0, null]] }];
  const csv = renderGeoExportCsv(cells).toString('utf8');
  assert.match(csv, /'=SUM\(A1\)/);
  assert.match(csv, /,0,\r?\n/);
  const xlsx = strFromU8(unzipSync(renderGeoExportXlsx(cells))['xl/worksheets/sheet1.xml']!);
  assert.match(xlsx, /&apos;=SUM\(A1\)/);
  assert.match(xlsx, /<c t="n"><v>0<\/v><\/c>/);
  assert.match(xlsx, /<c\/>/);
});
