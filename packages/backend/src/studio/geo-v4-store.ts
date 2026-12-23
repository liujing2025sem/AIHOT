import { ACTIVE_PACK } from '@aihot/site/pack';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { config } from '../config.ts';
import { studioInterlockReview } from '@aihot/contracts/studio-interlock';
import { chipshowSiteForHostname } from '@aihot/contracts/chipshow-sites';
import { audit as recordAudit } from '../audit.ts';
import type { monitorWrite } from '@aihot/contracts/geo-v5';
import type { Sql, Tx } from '../db.ts';
import { sha256, stableJson } from '../lib/ids.ts';
import {
  auditRecord,
  geoSite,
  belongsToSite,
  configRecord,
  indexRecord,
  runRecord,
  sentinelEvidence,
  RUN_SCHEMA_VERSION,
  SCHEMA_VERSION,
  type Audit,
  type ImportedReport,
  type Config,
  type Run,
  type Site,
} from '@aihot/contracts/geo-v4';
import { validatePanel } from './geo-flows-engine.ts';
import type { configWrite } from '@aihot/contracts/geo-v4';

export const RUN_MAX_BYTES = 256 * 1024;
export const NS_GEO_V4 = 0x47454f34;
export class GeoProblem extends Error {
  readonly statusCode: number;
  constructor(status: number, message: string) {
    super(message);
    this.statusCode = status;
  }
}
export class NewerGeoVersion extends GeoProblem {
  constructor() {
    super(409, '数据版本较新，请更新工作台后再操作');
  }
}
const key = (type: string, site: Site, id?: string) => 'studio.geo.v4.' + type + '.' + site + (id ? '.' + id : '');
const emptyConfig = (): Config => ({
  schemaVersion: 1,
  revision: 0,
  plan: null,
  brand: { aliases: [ACTIVE_PACK.brandName], competitors: [], narratives: [] },
  lastRequest: null,
  updatedAt: null,
});
type Index = z.infer<typeof indexRecord>;
const emptyIndex = (): Index => ({ schemaVersion: 1, revision: 0, baseline: null, runs: [], audits: [] });
export type SiteState = { config: Config; index: Index; runs: Run[]; audits: Audit[] };
export function decode<T>(schema: z.ZodType<T>, value: unknown, latest: number = SCHEMA_VERSION): T {
  if (
    typeof value === 'object' &&
    value !== null &&
    'schemaVersion' in value &&
    typeof value.schemaVersion === 'number' &&
    value.schemaVersion > latest
  )
    throw new NewerGeoVersion();
  const data = schema.safeParse(value);
  if (!data.success) throw new GeoProblem(409, '保存的证据记录损坏，请核对原始快照');
  return data.data;
}
export async function withSiteTx<T>(db: Sql, site: Site, fn: (tx: Tx) => Promise<T>): Promise<T> {
  geoSite.parse(site);
  return db.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(${NS_GEO_V4}::integer, hashtext(${site}))`;
    return fn(tx);
  }) as Promise<T>;
}
export async function readSiteState(tx: Tx, site: Site): Promise<SiteState> {
  geoSite.parse(site);
  const configuration = key('config', site),
    indexKey = key('index', site),
    keys = [configuration, indexKey];
  const rows = await tx<{ key: string; value: unknown; snapshots: Record<string, unknown> | null }[]>`
    SELECT root.key,root.value,parts.snapshots FROM settings root
    LEFT JOIN LATERAL (
      SELECT jsonb_object_agg(s.key,s.value) AS snapshots FROM settings s
      WHERE root.key=${indexKey} AND s.key = ANY(ARRAY(
        SELECT ${key('run', site) + '.'} || (m->>'id') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(root.value->'runs')='array' THEN root.value->'runs' ELSE '[]'::jsonb END) m
        UNION ALL SELECT ${key('audit', site) + '.'} || (m->>'id') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(root.value->'audits')='array' THEN root.value->'audits' ELSE '[]'::jsonb END) m
      ))
    ) parts ON true WHERE root.key = ANY(${tx.array(keys)}::text[])`;
  const c = rows.find((r) => r.key === configuration),
    i = rows.find((r) => r.key === indexKey);
  const config = c ? decode(configRecord, c.value) : emptyConfig(),
    index = i ? decode(indexRecord, i.value) : emptyIndex();
  const runs = index.runs.map((m) => decode(runRecord, i?.snapshots?.[key('run', site, m.id)], RUN_SCHEMA_VERSION));
  const audits = index.audits.map((m) => decode(auditRecord, i?.snapshots?.[key('audit', site, m.id)]));
  if (
    runs.some((r, n) => r.site !== site || r.id !== index.runs[n]!.id) ||
    audits.some((r, n) => r.site !== site || r.id !== index.audits[n]!.id) ||
    (index.baseline && !runs.some((r) => r.id === index.baseline))
  )
    throw new GeoProblem(409, '索引引用与站点快照不一致');
  return { config, index, runs, audits };
}
const upgrade = z.object({ existing_url: z.union([z.httpUrl(), z.literal('')]).nullish() }).nullish();
const taskRequest = z.object({
  pitch: upgrade, editorial_plan: upgrade,
  writing: z.object({
    site: z.string().trim().min(1).optional(),
    target_url: z.string().url().optional(),
  }).passthrough().optional(),
}).passthrough();
export type DraftParent = { id: string; version: number; status: string; taskRequest: unknown; boundSite: string | null };

function siteFromHost(raw: string | undefined): Site | null {
  if (!raw) return null;
  const url = URL.parse(raw.includes('://') ? raw : 'https://' + raw);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  return chipshowSiteForHostname(url.hostname)?.geoKey ?? null;
}

export function assertDraftBelongsToSite(site: Site, row: DraftParent, expectedVersion?: number) {
  geoSite.parse(site);
  const request = decode(taskRequest, row.taskRequest);
  const writing = request.writing;
  const declaredSite = siteFromHost(writing?.site);
  const targetSite = siteFromHost(writing?.target_url);
  if (writing?.site && !declaredSite) throw new GeoProblem(409, ACTIVE_PACK.slot4Editorial.auditNonBrandParentErrorZh);
  if (writing?.target_url && !targetSite) throw new GeoProblem(409, ACTIVE_PACK.slot4Editorial.auditNonBrandUrlErrorZh);
  if (declaredSite && targetSite && declaredSite !== targetSite)
    throw new GeoProblem(409, '父稿站点与目标地址不一致');
  const oldPages = [writing?.target_url, request.pitch?.existing_url, request.editorial_plan?.existing_url].flatMap(raw => raw ? [raw] : []);
  if (oldPages.some(raw => !belongsToSite(raw, site))) throw new GeoProblem(409, '父稿不属于当前站点或目标语言不符');
  const bound = [declaredSite, targetSite, row.boundSite?.toLowerCase(), ...oldPages.map(() => site)].filter(Boolean);
  if (bound.some(value => value !== site) || (!bound.length && site !== 'global'))
    throw new GeoProblem(409, '父稿不属于当前站点');
  if (expectedVersion !== undefined && expectedVersion > row.version)
    throw new GeoProblem(409, '父稿版本尚未存在');
}

export async function readDraftContext(tx: Tx, site: Site, draftId: string, version: number) {
  const [row] = await tx<(DraftParent & { title: string | null; body: string | null; canonical: string | null; review: unknown })[]>`
    SELECT d.id, d.version, d.status, t.request AS "taskRequest", d.document->'interlock'->>'site' AS "boundSite",
      d.document->'interlock' AS review, d.document->>'title_en' AS title, d.document->>'body_en' AS body,
      coalesce(d.document#>>'{interlock,canonicalUrl}', t.request#>>'{writing,target_url}',
        nullif(t.request#>>'{editorial_plan,existing_url}',''), nullif(t.request#>>'{pitch,existing_url}','')) AS canonical
    FROM studio_drafts d JOIN studio_tasks t ON t.id = d.task_id
    WHERE d.id=${draftId}`;
  if (!row) throw new GeoProblem(404, '本站没有这份父稿');
  assertDraftBelongsToSite(site, row, version);
  if (row.canonical && !belongsToSite(row.canonical, site)) throw new GeoProblem(409, '原稿的规范页不属于当前站点');
  if (version !== row.version) throw new GeoProblem(409, '原稿版本已更新，请重新核对');
  return { ...row, review: row.review === null ? null : decode(studioInterlockReview, row.review) };
}

export async function put(tx: Tx, name: string, value: unknown, actor: string) {
  await tx`INSERT INTO settings(key,value,updated_by) VALUES (${name},${tx.json(value as never)},${actor})
    ON CONFLICT (key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=now()`;
}
const revision = (requested: number, actual: number) => {
  if (requested !== actual) throw new GeoProblem(409, '内容已有更新，请重新读取后保存');
};
type ConfigChange = { expectedRevision: number; requestId: string };
export async function editConfig(
  db: Sql, site: Site, input: ConfigChange, actor: string, asOf: string,
  edit: (config: Config, tx: Tx) => Promise<Pick<Config, 'plan' | 'brand' | 'monitoring'>>,
) {
  return withSiteTx(db, site, async tx => {
    const { config } = await readSiteState(tx, site);
    const hash = sha256(stableJson(input));
    if (config.lastRequest?.id === input.requestId) {
      if (config.lastRequest.hash !== hash) throw new GeoProblem(409, '请求编号已用于不同内容');
      return { config, replayed: true };
    }
    revision(input.expectedRevision, config.revision);
    const next: Config = {
      ...config, ...await edit(config, tx), revision: config.revision + 1,
      updatedAt: asOf, lastRequest: { id: input.requestId, hash },
    };
    if (Buffer.byteLength(JSON.stringify(next)) > 131072) throw new GeoProblem(413, '配置超过 128 KiB 保存上限');
    await put(tx, key('config', site), next, actor);
    return { config: next, replayed: false };
  });
}

export async function updateConfig(
  db: Sql, site: Site, input: z.infer<typeof configWrite>, actor: string, asOf: string,
) {
  if (input.plan.targets.some(t => !belongsToSite(t.url, site))) throw new GeoProblem(422, '网址不属于当前站点，或属于独立的语言站');
  const { config } = await editConfig(db, site, input, actor, asOf, async (current, tx) => {
    const { plan, brand, unlocks = [] } = input;
    const same = current.plan?.version === plan.version;
    if ((current.plan && plan.version < current.plan.version) ||
        (same && (stableJson(current.plan) !== stableJson(plan) ||
          stableJson(current.brand.aliases) !== stableJson(brand.aliases) ||
          stableJson(current.brand.competitors) !== stableJson(brand.competitors))))
      throw new GeoProblem(409, '修改监测口径需要新计划版本');
    const problem = validatePanel(plan, brand, []);
    if (problem) throw new GeoProblem(422, problem);
    const previous = new Map(current.brand.narratives.map(n => [n.entityId, n]));
    const incoming = new Map(brand.narratives.map(n => [n.entityId, n]));
    for (const row of current.brand.narratives) {
      if (!row.locked) continue;
      const next = incoming.get(row.entityId);
      if (!next || next.expression !== row.expression)
        throw new GeoProblem(409, '请先单独解锁品牌表达，再修改或删除');
      if (!next.locked && !unlocks.some(u => u.entityId === row.entityId))
        throw new GeoProblem(409, '解锁品牌表达须填写原因');
    }
    for (const { entityId, reason } of unlocks) {
      if (!previous.get(entityId)?.locked || incoming.get(entityId)?.locked !== false)
        throw new GeoProblem(422, '解锁项与当前品牌表达不一致');
      await recordAudit(actor, 'studio.geo.unlock', key('config', site), reason, { entityId, locked: true },
        { entityId, locked: false }, { db: tx, requestId: input.requestId });
    }
    const narratives = brand.narratives.map(n =>
      previous.get(n.entityId)?.expression === n.expression ? n : { ...n, locked: true });
    return { plan, brand: { ...brand, narratives }, monitoring: same ? current.monitoring : 'active' };
  });
  return config;
}

export function changeMonitoring(db: Sql, site: Site, input: z.infer<typeof monitorWrite>, actor: string, asOf: string) {
  return editConfig(db, site, input, actor, asOf, async (current, tx) => {
    if (!current.plan?.concepts.length || !current.plan.engines.length) throw new GeoProblem(409, '请先保存完整问题和模型');
    const before = current.monitoring ?? 'active';
    if (before === 'completed' || before === input.status) throw new GeoProblem(409, '请核对计划状态，已结束计划需新建版本');
    await recordAudit(actor, 'studio.geo.monitoring', key('config', site), null, { status: before },
      { status: input.status, version: current.plan.version }, { db: tx, requestId: input.requestId });
    return { plan: current.plan, brand: current.brand, monitoring: input.status };
  });
}

async function storeSnapshot(
  tx: Tx,
  site: Site,
  state: SiteState,
  item: Run | Audit,
  signature: string,
  actor: string,
) {
  const isRun = 'input' in item,
    kind = isRun ? 'run' : 'audit',
    list = isRun ? state.index.runs : state.index.audits,
    limit = isRun ? 24 : 20;
  const bytes = Buffer.byteLength(JSON.stringify(item));
  if (bytes > (isRun ? RUN_MAX_BYTES : 65536)) throw new GeoProblem(413, '快照超过保存上限，请缩小输入范围');
  if (list.length >= limit) {
    const protectedIds = isRun
      ? new Set([
          state.index.baseline,
          ...state.index.runs.slice(0, 2).map((m) => m.id),
          ...state.runs.map((r) => r.input.supersedesRunId),
        ])
      : new Set(state.runs.flatMap((r) => r.input.auditIds));
    const old = list.findLastIndex((m) => !protectedIds.has(m.id));
    if (old < 0) throw new GeoProblem(409, '历史快照均被引用，请先归档');
    const [removed] = list.splice(old, 1);
    await tx`DELETE FROM settings WHERE key=${key(kind, site, removed!.id)}`;
  }
  list.unshift({ id: item.id, requestId: item.id, createdAt: item.createdAt, bytes, hash: signature });
  state.index.revision++;
  await put(tx, key(kind, site, item.id), item, actor);
  await put(tx, key('index', site), state.index, actor);
}
function replay(state: SiteState, id: string, signature: string) {
  const existing = [...state.index.runs, ...state.index.audits].find((m) => m.requestId === id);
  if (existing && existing.hash !== signature) throw new GeoProblem(409, '请求编号已用于不同内容');
  return Boolean(existing);
}
export function prepareRun(
  state: SiteState, site: Site, input: Run['input'], asOf: string, report?: ImportedReport,
) {
  const hash = sha256(stableJson(report ? { input, report } : input));
  if (replay(state, input.requestId, hash)) {
    const run = state.runs.find(r => r.id === input.requestId);
    if (!run) throw new GeoProblem(409, '该编号不属于监测报告');
    return { run, hash, replayed: true };
  }
  const { plan, brand, monitoring } = state.config;
  if (!plan || plan.version !== input.planVersion) throw new GeoProblem(409, '请先保存对应版本的监测计划');
  if (monitoring === 'completed' || monitoring === 'paused') throw new GeoProblem(409, '当前计划未运行，不能写入新观测');
  if (input.answers.some(a => Date.parse(a.observedAt) > Date.parse(asOf)))
    throw new GeoProblem(422, '回答观测时间不能在未来');
  const invalid = validatePanel(plan, brand, input.answers);
  if (invalid) throw new GeoProblem(422, invalid);
  if (input.sampling) {
    const { versions } = input.sampling;
    if (Object.keys(versions).length !== plan.engines.length || plan.engines.some(e => !Object.hasOwn(versions, e)))
      throw new GeoProblem(422, '每个监测模型都需要对应版本');
  }
  if (input.auditIds.some(id => !state.audits.some(a => a.id === id)))
    throw new GeoProblem(422, '体检记录不属于当前站点');
  const same = state.runs.find(r => Date.parse(r.input.windowStart) === Date.parse(input.windowStart) &&
    Date.parse(r.input.windowEnd) === Date.parse(input.windowEnd));
  if ((same?.id ?? null) !== input.supersedesRunId) throw new GeoProblem(409, '同一观测窗口需要明确指定被修订的期数');
  if (report && state.runs.some(r => r.report?.sourceBatchId === report.sourceBatchId &&
      (Date.parse(r.input.windowStart) !== Date.parse(input.windowStart) || Date.parse(r.input.windowEnd) !== Date.parse(input.windowEnd))))
    throw new GeoProblem(409, '该来源批次已经导入，请使用原编号回放');
  const run: Run = {
    schemaVersion: input.answers.some(a => a.links !== undefined) ? RUN_SCHEMA_VERSION : SCHEMA_VERSION,
    id: input.requestId, site, createdAt: asOf, plan,
    aliases: [...new Set([ACTIVE_PACK.brandName, ...brand.aliases])], competitors: brand.competitors, input,
    ...(report ? { report } : {}),
  };
  return { run, hash, replayed: false };
}

async function readReachability(day: string, run: Run) {
  // Only a validated ISO date can select a local file. Keep this locked to the original observation.
  const file = join(config.supervisionRoot, 'daily', day, 'live_sentinel_snapshot.json');
  let source: unknown;
  try {
    source = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  } catch (error) {
    if (error instanceof SyntaxError) throw new GeoProblem(422, '受控访问快照无法解析，请核对当天文件');
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
      throw new GeoProblem(404, '所选日期还没有已存的受控访问快照');
    throw error;
  }
  const { results } = z.object({ origin: z.literal('production_measured'), results: z.array(sentinelEvidence) }).parse(source);
  const start = Date.parse(run.input.windowStart);
  const end = Math.min(Date.parse(run.input.windowEnd), Date.parse(run.createdAt));
  const rows = results.filter(row => {
    const time = Date.parse(row.observedAt);
    return row.state === 'live' && belongsToSite(row.url, run.site) && time >= start && time <= end;
  });
  if (!rows.length) throw new GeoProblem(422, '该快照在所选站点与监测窗口内没有线上观测');
  return rows;
}

export async function saveRun(
  db: Sql, site: Site, input: Run['input'], actor: string, asOf: string, report?: ImportedReport,
) {
  return withSiteTx(db, site, async tx => {
    const state = await readSiteState(tx, site);
    const { run, hash, replayed } = prepareRun(state, site, input, asOf, report);
    if (!replayed) {
      if (input.reachabilityDay) run.sentinel = await readReachability(input.reachabilityDay, run);
      await storeSnapshot(tx, site, state, run, hash, actor);
    }
    return { id: run.id, replayed };
  });
}
export async function saveAudit(db: Sql, site: Site, audit: Audit, signature: string, actor: string) {
  return withSiteTx(db, site, async (tx) => {
    const state = await readSiteState(tx, site);
    if (replay(state, audit.id, signature)) return { id: audit.id, replayed: true };
    await storeSnapshot(tx, site, state, audit, signature, actor);
    return { id: audit.id, replayed: false };
  });
}
export async function setBaseline(db: Sql, site: Site, id: string | null, expected: number, actor: string) {
  return withSiteTx(db, site, async (tx) => {
    const { index } = await readSiteState(tx, site);
    revision(expected, index.revision);
    if (id && !index.runs.some((r) => r.id === id)) throw new GeoProblem(404, '本站没有这期监测');
    index.baseline = id;
    index.revision++;
    await put(tx, key('index', site), index, actor);
    return { revision: index.revision, baseline: id };
  });
}
export async function deleteRun(db: Sql, site: Site, id: string, actor: string) {
  return withSiteTx(db, site, async (tx) => {
    const { index, runs } = await readSiteState(tx, site);
    if (index.baseline === id || runs.some((r) => r.input.supersedesRunId === id))
      throw new GeoProblem(409, '这期监测被基线或修订记录引用');
    if (!index.runs.some((r) => r.id === id)) throw new GeoProblem(404, '本站没有这期监测');
    index.runs = index.runs.filter((r) => r.id !== id);
    index.revision++;
    await tx`DELETE FROM settings WHERE key=${key('run', site, id)}`;
    await put(tx, key('index', site), index, actor);
    return { id };
  });
}
