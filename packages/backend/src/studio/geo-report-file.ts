import { z } from 'zod';
import { load } from 'cheerio';
import { unzipSync } from 'fflate';
import { observation, geoId } from '@aihot/contracts/geo-v4';
import { reportColumns, reportModels, workspaceIdentity, workspace255, type ReportImport } from '@aihot/contracts/geo-v5';
import { CsvParseError, readCsv } from './studio-demand-csv.ts';
import { GeoProblem } from './geo-v4-store.ts';

const invalid = (message: string) => new GeoProblem(422, message);
const decoder = new TextDecoder('utf-8', { fatal: true });
function utf8(bytes: Uint8Array) {
  try {
    return decoder.decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) throw invalid('文件编码错误，请导出 UTF-8 文件');
    throw error;
  }
}

function table({ headers, rows }: ReturnType<typeof readCsv>) {
  const expected = new Set<string>(reportColumns);
  if (new Set(headers).size !== headers.length || headers.some(h => !expected.has(h)) ||
      reportColumns.slice(0, 12).some(h => !headers.includes(h)))
    throw invalid('列名不匹配或重复，请按当前计划下载模板并保留表头');
  return rows.map(({ line, values }) => {
    if (values.length !== headers.length) throw invalid('第 ' + line + ' 行列数与表头不一致');
    return { line, value: Object.fromEntries(headers.map((key, i) => [key, values[i]])) };
  });
}

function workbook(bytes: Uint8Array) {
  let size = 0, entries = 0;
  const seen = new Set<string>();
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter(file) {
      size += file.originalSize;
      if (size > 12 * 1024 * 1024 || ++entries > 128) throw new GeoProblem(413, '工作簿解压后超过限制');
      if (seen.has(file.name) || /(?:^|\/)\.\.(?:\/|$)|\\|\.bin$|externalLinks|macrosheets|embeddings/i.test(file.name))
        throw invalid('请移除宏、外部链接和嵌入对象');
      seen.add(file.name);
      return /\.(?:xml|rels)$/i.test(file.name);
    } });
  } catch (error) {
    if (error instanceof GeoProblem) throw error;
    throw invalid('无法打开工作簿，请导出未加密的 XLSX 文件');
  }
  const xml = new Map<string, string>();
  for (const [name, data] of Object.entries(files)) {
    const text = utf8(data);
    if (/<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External|macroEnabled|<(?:\w+:)?(?:f|formula|hyperlink)\b/i.test(text))
      throw invalid('请将工作簿另存为纯值，移除公式、宏和外部链接');
    xml.set(name, text);
  }
  const pages = [...xml.keys()].filter(name => /^xl\/worksheets\/sheet\d+\.xml$/.test(name));
  if (pages.length !== 1 || !xml.has('xl/workbook.xml') || !xml.has('[Content_Types].xml'))
    throw invalid('请使用只有一张明细表的 XLSX 文件');
  const shared: string[] = [];
  if (xml.has('xl/sharedStrings.xml')) {
    const strings = load(xml.get('xl/sharedStrings.xml')!, { xml: true });
    strings('si').each((_, el) => { shared.push(strings(el).find('t').text()); });
  }
  const $ = load(xml.get(pages[0]!)!, { xml: true });
  const rows: ReturnType<typeof readCsv>['rows'] = [];
  $('sheetData > row').each((i, el) => {
    const values: string[] = [];
    const line = Number($(el).attr('r') ?? i + 1);
    $(el).children('c').each((_, cell) => {
      const c = $(cell), ref = c.attr('r');
      if (ref && !/^[A-Z]\d+$/.test(ref)) throw invalid('工作簿存在模板外的列');
      const index = ref ? ref.charCodeAt(0) - 65 : values.length;
      if (index < values.length || index >= reportColumns.length) throw invalid('工作簿的列位置无效');
      const value = c.children('v').text();
      const type = c.attr('t');
      if (type === 'e') throw invalid('第 ' + line + ' 行含 Excel 错误值');
      const raw = type === 'inlineStr' ? c.find('is t').text() : type === 's' ? shared[Number(value)] : value;
      if (raw === undefined) throw invalid('第 ' + line + ' 行的文本索引无效');
      while (values.length < index) values.push('');
      values.push(raw);
    });
    if (values.some(Boolean)) rows.push({ line, values });
  });
  const headers = rows.shift()?.values ?? [];
  for (const row of rows) while (row.values.length < headers.length) row.values.push('');
  return table({ headers, rows });
}

function parseJson(text: string, line?: number): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw invalid((line ? '第 ' + line + ' 行' : '') + ' JSON 格式错误');
    throw error;
  }
}

const engines = new Map(Object.entries(reportModels).flatMap(([id, label]) => [[id, id], [label, id]] as const));
const rowSchema = z.strictObject({
  workspaceId: z.coerce.string().pipe(z.literal(String(workspaceIdentity.workspaceId))), domain: workspace255.shape.domain, samplingMarket: workspace255.shape.samplingMarket,
  planVersion: z.coerce.number().int().positive(), conceptId: geoId, topic: z.string().min(1), track: z.enum(['NC', 'BC']),
  prompt: z.string().min(1), engineId: z.string().refine(id => engines.has(id)).transform(id => engines.get(id)!),
  status: z.enum(['OK','FAILED','MISSING']), observedAt: z.string(), text: z.string(),
  rank: z.union([observation.shape.rank, z.literal('')]).optional(),
  recommendation: z.enum(['YES', 'NO', '']).optional(),
  claims: observation.shape.claims, citations: observation.shape.citations,
  links: z.array(observation.shape.citations.unwrap().element.shape.url).max(80).default([]),
});
export function parseReportFile(format: ReportImport['format'], bytes: Uint8Array) {
  if (bytes.byteLength > 2097152) throw new GeoProblem(413, '文件超过 2 MiB');
  const rows = readRows(format, bytes);
  if (!rows.length || rows.length > 1200) throw invalid('报告需有 1 至 1200 条明细');
  return rows.map(({ line, value }) => {
    for (const key of ['claims', 'citations', 'links']) {
      const field = value[key];
      if (typeof field === 'string') value[key] = field ? parseJson(field, line) : [];
    }
    const parsed = rowSchema.safeParse(value);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      throw invalid('第 ' + line + ' 行的' + (field ? String(field) : '列名') + '不符合模板或含敏感信息');
    }
    const row = parsed.data;
    if (row.status !== 'OK' && (row.text || row.observedAt || row.rank || row.recommendation ||
        row.claims.length || row.citations.length || row.links.length))
      throw invalid('第 ' + line + ' 行未完成，请清空回答、时间、排名和引用');
    return { ...row, line };
  });
}

function readRows(format: ReportImport['format'], bytes: Uint8Array): { line: number; value: Record<string, unknown> }[] {
  if (format === 'xlsx') return workbook(bytes);
  const text = utf8(bytes);
  if (format === 'json') {
    const rows = z.array(z.record(z.string(), z.unknown())).parse(parseJson(text));
    return rows.map((value, i) => ({ line: i + 1, value }));
  }
  try {
    return table(readCsv(text));
  } catch (error) {
    if (error instanceof CsvParseError) throw invalid('第 ' + error.line + ' 行的 CSV 引号或分隔符错误');
    throw error;
  }
}
