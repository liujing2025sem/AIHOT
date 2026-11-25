import type { FastifyInstance } from 'fastify';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  COMMERCIAL_KB_PAGE_SIZE, commercialKbQuery, httpUrl, seoGeoBoardOptions, type CommercialKbQuery,
  type CommercialKbResult, type KnowledgeCard, type KnowledgeCardSummary, type KnowledgeEvidence, type KnowledgeLink,
} from '@aihot/contracts/studio-seo-geo';
import { actorOf } from '@aihot/backend/admin/auth';
import { REPO_ROOT } from '@aihot/backend/config';
import {
  createSignalRecommendationCard, getSeoGeoCommandBoard, listPublishedGeoOutcomes, promoteSearchSignalToQuestion,
  recordStudioPersonaPreflight, removeStudioGeoOutcome, saveStudioAiCitationCheck, saveStudioGeoOutcome,
  saveStudioGeoPersonas, seedChipshowSeoGeoBaseline, withdrawChipshowSeoGeoBaseline,
} from '@aihot/backend/studio/studio-seo-geo';
import { adminHandler } from './admin-auth.ts';
import { body, orNotFound, param } from './admin.ts';

export function registerAdminStudioSeoGeo(app: FastifyInstance, readKnowledge = createCommercialKbReader(path.join(REPO_ROOT, '.data', 'commercial-kb'))) {
  const base = '/api/admin/studio/seo-geo';
  app.get(base, adminHandler(async req => getSeoGeoCommandBoard(seoGeoBoardOptions.parse(req.query))));
  app.get(base + '/commercial-kb', adminHandler(async req => readKnowledge(commercialKbQuery.parse(req.query))));
  app.get(base + '/outcomes', adminHandler(async () => listPublishedGeoOutcomes()));
  app.post(base + '/outcomes', adminHandler(async (req, _reply, admin) => saveStudioGeoOutcome(body(req), actorOf(admin))));
  app.post(base + '/outcomes/:id/citation', adminHandler(async (req, reply, admin) => {
    const idempotencyKey = typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key'].trim().slice(0, 200)
      : undefined;
    return orNotFound(req, reply, await saveStudioAiCitationCheck(param(req, 'id'), body(req), actorOf(admin), { idempotencyKey }));
  }));
  app.delete(base + '/outcomes/:id', adminHandler(async (req, reply, admin) =>
    orNotFound(req, reply, await removeStudioGeoOutcome(param(req, 'id'), actorOf(admin)))));
  app.post(base + '/persona-preflight', adminHandler(async (req, _reply, admin) => recordStudioPersonaPreflight(body(req), actorOf(admin))));
  app.post(base + '/personas', adminHandler(async (req, _reply, admin) => saveStudioGeoPersonas(body(req), actorOf(admin))));
  app.post(base + '/seed-baseline', adminHandler(async (_req, _reply, admin) => seedChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/withdraw-baseline', adminHandler(async (_req, _reply, admin) => withdrawChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/promote-signal', adminHandler(async (req, _reply, admin) => promoteSearchSignalToQuestion(body(req), actorOf(admin))));
  app.post(base + '/create-upgrade-card', adminHandler(async (req, _reply, admin) => createSignalRecommendationCard(body(req), actorOf(admin))));
}

const snapshotPath = z.string().regex(/^snapshots\/[\w-]+\/[^/\\:*?"<>|\x00-\x1f]*[^/\\:*?"<>|. \x00-\x1f]$/);
const manifestSchema = z.object({
  schemaVersion: z.literal(1), release: z.string().trim().min(1).max(200), asOf: z.iso.date(),
  recordCount: z.int().nonnegative(), externalCount: z.int().nonnegative(),
  batchFiles: z.array(snapshotPath), externalFiles: z.array(snapshotPath), cardFile: snapshotPath,
});
type Manifest = z.infer<typeof manifestSchema>;
const id = z.string().trim().min(1).max(200);
const field = z.union([z.string(), z.number(), z.boolean()]).nullish().transform(value => String(value ?? '').trim());
const factSchema = z.object({
  record_id: id, cfg_id: field, record_type: field, display_title: field, item_label: field, source_value: field,
  commercial_copy: field, record_status: field, use_permission: field, scope_text: field, source_family: field,
  requested_family: field, source_locator: field, source_doc_ref: field, source_snapshot_ref: field, source_url: field,
});
const externalSchema = z.object({
  id, kind: z.enum(['competitor', 'source']), organization: z.string(), topic: z.string(), url: z.string(),
  title: z.string(), summary: z.string(), excerpt: z.string(), accessedAt: z.string(),
  status: z.enum(['verified', 'archive_only', 'unavailable']), sourceLocator: field, observation: field,
});
const cardSchema = z.object({
  id, kind: z.enum(['reply', 'replacement']), title: z.string(), topic: z.string(), body: z.string().min(1).max(64_000),
  referenceIds: z.array(id), attachments: z.array(z.object({ label: z.string(), url: z.string() })),
  nextStep: z.string(), sourceUrl: field, location: field, originalText: field, reason: field,
});
type PackageCard = z.infer<typeof cardSchema>;
type SearchEntry<T> = { value: T; terms: string };
type Ready = Extract<CommercialKbResult, { state: 'ready' }>;
type Snapshot = {
  evidence: SearchEntry<KnowledgeEvidence>[]; cards: SearchEntry<PackageCard>[]; counts: Ready['counts'];
  references: Map<string, KnowledgeEvidence[]>;
};
const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const clip = (value: string, limit = 1000) => value.length > limit ? value.slice(0, limit) + '…' : value;
function safeUrl(value: string) {
  const url = value.trim();
  return url.length <= 4096 && !/[\s\x00-\x1f\\]/.test(url) ? httpUrl(url)?.href ?? '' : '';
}
function linksFrom(values: KnowledgeLink[]) {
  const links: KnowledgeLink[] = [];
  for (const item of values) {
    const url = safeUrl(item.url);
    if (url && !links.some(link => link.url === url)) links.push({ label: clip(item.label, 200), url });
  }
  return links;
}
const webAddress = /https?:\/\/[^\s<>"'）)]+/gi;
function sourceLinks(values: KnowledgeLink[]) {
  return linksFrom(values.flatMap(({label, url}) => {
    const urls = url.split(/\r?\n/).flatMap(line => {
      if (safeUrl(line)) return [line];
      if (/^\s*(?:javascript:|data:|file:|[a-z]:[\\/]|\/\/)/i.test(line)) return [];
      return line.match(webAddress) ?? [];
    });
    return urls.slice(0, 8).map((url, i) => ({ label: i ? label + ' ' + (i + 1) : label, url }));
  }));
}
function locatorText(value: string) {
  const line = value.trim();
  if (/^(?:[a-z][\w+.-]*:\/|[a-z]:\\|[/\\]|javascript:|data:)/i.test(line)) return '';
  return clip(line.replace(webAddress, '').replace(/\(\s*\)|（\s*）/g, '').trim(), 400);
}
function projectFact(input: unknown): SearchEntry<KnowledgeEvidence> {
  const f = factSchema.parse(input);
  const value: KnowledgeEvidence = {
    kind: 'fact', id: f.record_id, cfgId: clip(f.cfg_id, 200), recordType: clip(f.record_type, 160),
    title: clip(f.display_title || f.item_label || f.record_id, 300), item: clip(f.item_label, 300),
    family: clip(f.source_family, 200), requestedFamily: clip(f.requested_family, 200), status: clip(f.record_status, 160),
    permission: clip(f.use_permission), scope: clip(f.scope_text), excerpt: clip(f.source_value), commercialCopy: clip(f.commercial_copy, 2000),
    locator: clip([...new Set([f.source_locator, f.source_doc_ref, f.source_snapshot_ref].flatMap(value => value.split(/\r?\n/)).map(locatorText).filter(Boolean))].join(' · ')),
    links: sourceLinks([
      { label: '原始出处', url: f.source_url }, { label: '原文位置', url: f.source_locator },
      { label: '来源文档', url: f.source_doc_ref }, { label: '来源快照', url: f.source_snapshot_ref },
    ]),
  };
  return { value, terms: fold([f.record_id, f.cfg_id, f.record_type, f.display_title, f.item_label, f.source_value,
    f.commercial_copy, f.scope_text, f.source_family, f.requested_family, f.record_status, f.use_permission].join(' ')) };
}
function projectExternal(input: unknown): SearchEntry<KnowledgeEvidence> {
  const e = externalSchema.parse(input);
  const value: KnowledgeEvidence = { id: e.id, kind: e.kind, status: e.status, title: clip(e.title, 300),
    organization: clip(e.organization, 300), topic: clip(e.topic), summary: clip(e.summary), excerpt: clip(e.excerpt),
    accessedAt: clip(e.accessedAt, 100), observation: clip(e.observation, 400), locator: locatorText(e.sourceLocator), links: sourceLinks([
      { label: '原始出处', url: e.url }, { label: '原文位置', url: e.sourceLocator },
    ]) };
  return { value, terms: fold([e.id, e.organization, e.title, e.topic, e.summary, e.excerpt, e.status].join(' ')) };
}

async function packageFile(root: string, relative: string) {
  const file = await realpath(path.join(root, relative));
  const inside = path.relative(root, file);
  if (!inside || inside === '..' || inside.startsWith('..' + path.sep) || path.isAbsolute(inside)) throw Error('Outside package');
  const info = await stat(file);
  if (!info.isFile()) throw Error('Expected file');
  return { file, size: info.size, mtime: info.mtimeMs };
}
const readJson = async (file: string): Promise<unknown> => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
async function loadSnapshot(manifest: Manifest, paths: Map<string, string>): Promise<Snapshot> {
  const evidence: Snapshot['evidence'] = [];
  async function loadRows(files: string[], project: typeof projectFact, maxLines?: number) {
    for (const file of files) {
      const lines = (await readFile(paths.get(file)!, 'utf8')).trim().split(/\r?\n/).filter(line => line.trim());
      if (maxLines && lines.length > maxLines) throw Error('Batch too large');
      for (const line of lines) evidence.push(project(JSON.parse(line)));
    }
  }
  await loadRows(manifest.batchFiles, projectFact, 50);
  if (evidence.length !== manifest.recordCount) throw Error('Fact count mismatch');
  await loadRows(manifest.externalFiles, projectExternal);
  if (evidence.length !== manifest.recordCount + manifest.externalCount) throw Error('External count mismatch');
  const emptyCount = () => ({ total: 0, verified: 0, archiveOnly: 0, unavailable: 0 });
  const counts = { fact: emptyCount(), competitor: emptyCount(), source: emptyCount() };
  const references: Snapshot['references'] = new Map();
  for (const { value } of evidence) {
    if (references.has(value.id)) throw Error('Duplicate evidence ID');
    references.set(value.id, [value]);
    const count = counts[value.kind];
    count.total++;
    if (value.status === 'verified') count.verified++;
    if (value.status === 'archive_only') count.archiveOnly++;
    if (value.status === 'unavailable') count.unavailable++;
  }
  const recordIds = new Set(references.keys());
  for (const { value } of evidence) {
    if (value.kind !== 'fact' || !value.cfgId || recordIds.has(value.cfgId)) continue;
    const group = references.get(value.cfgId);
    if (group) group.push(value);
    else references.set(value.cfgId, [value]);
  }
  const cards = z.array(cardSchema).parse(await readJson(paths.get(manifest.cardFile)!))
    .map(value => ({ value, terms: fold([value.id, value.title, value.topic, value.sourceUrl, value.location].join(' ')) }));
  if (new Set(cards.map(c => c.value.id)).size !== cards.length) throw Error('Duplicate card ID');
  return { evidence, cards, counts, references };
}

function ranked<T extends { id: string; cfgId?: string; status?: string }>(entries: SearchEntry<T>[], query: CommercialKbQuery) {
  const phrase = fold(query.q);
  const words = phrase.split(' ').filter(Boolean);
  const exact = (id: string) => !!id && (fold(id) === phrase || words.includes(fold(id)));
  const rank = (value: T) => exact(value.id) ? 0 : value.cfgId && exact(value.cfgId) ? 1 : 2;
  const hits = entries.filter(entry => words.every(word => entry.terms.includes(word))).map(entry => entry.value);
  hits.sort((a, b) => rank(a) - rank(b) || Number(b.status === 'verified') - Number(a.status === 'verified')
    || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const start = (query.page - 1) * COMMERCIAL_KB_PAGE_SIZE;
  return { total: hits.length, values: hits.slice(start, start + COMMERCIAL_KB_PAGE_SIZE) };
}
function cardSummary(card: PackageCard): KnowledgeCardSummary {
  return { id: card.id, kind: card.kind, title: clip(card.title, 300), topic: clip(card.topic) };
}
function cardDetail(card: PackageCard, snapshot: Snapshot): KnowledgeCard {
  const references = [...new Set(card.referenceIds)].flatMap(id => {
    const rows = snapshot.references.get(id) ?? [null];
    return rows.map(evidence => ({ id, evidence }));
  });
  const body = fold(card.body);
  // Competitors may appear among the internal references. Only the separately authored body is copyable.
  const competitorCopy = snapshot.evidence.some(({value}) => value.kind === 'competitor' && [
    value.organization, ...value.links.map(link => new URL(link.url).hostname), value.excerpt, value.summary,
  ].some(mark => fold(mark) && body.includes(fold(mark))));
  const attachments = linksFrom(card.attachments);
  return { ...cardSummary(card), body: competitorCopy ? '' : card.body,
    copyIssue: competitorCopy ? '正文包含竞对资料，仅供内部核对。' : '',
    referenceCount: references.length, references: references.slice(0, 40),
    attachmentCount: attachments.length, attachments: attachments.slice(0, 30), nextStep: clip(card.nextStep),
    sourceUrl: safeUrl(card.sourceUrl), location: clip(card.location, 500), originalText: clip(card.originalText, 8000), reason: clip(card.reason, 2000) };
}

/** Immutable snapshots are parsed once per manifest. Check its files still exist before reusing the projection. */
export function createCommercialKbReader(directory: string) {
  let cached: { key: string; snapshot: Promise<Snapshot> } | undefined;
  return async (query: CommercialKbQuery): Promise<CommercialKbResult> => {
    let foundManifest = false;
    try {
      const root = await realpath(directory);
      const file = await packageFile(root, 'manifest.json');
      foundManifest = true;
      const manifest = manifestSchema.parse(await readJson(file.file));
      const names = [...manifest.batchFiles, ...manifest.externalFiles, manifest.cardFile];
      const files = await Promise.all(names.map(name => packageFile(root, name)));
      const key = JSON.stringify([manifest, files]);
      if (cached?.key !== key) {
        const paths = new Map(names.map((name, i) => [name, files[i].file]));
        cached = { key, snapshot: loadSnapshot(manifest, paths) };
      }
      const snapshot = await cached.snapshot;
      const result: Ready = { state: 'ready', release: manifest.release, asOf: manifest.asOf, counts: snapshot.counts,
        total: 0, rows: [], cards: [], card: null };
      if (query.scope === 'reply' || query.scope === 'replacement') {
        const scope = snapshot.cards.filter(entry => entry.value.kind === query.scope);
        const hits = ranked(scope, query);
        const selected = hits.values.find(card => card.id === query.cardId);
        return { ...result, total: hits.total, cards: hits.values.map(cardSummary), card: selected ? cardDetail(selected, snapshot) : null };
      }
      const hits = ranked(snapshot.evidence.filter(entry => query.scope === 'all' || entry.value.kind === query.scope), query);
      return { ...result, total: hits.total, rows: hits.values };
    } catch (error) {
      cached = undefined;
      return { state: !foundManifest && (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'invalid' };
    }
  };
}
