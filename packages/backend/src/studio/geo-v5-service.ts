import { load } from 'cheerio';
import { z } from 'zod';
import { canonicalUrl, geoId, type Site } from '@aihot/contracts/geo-v4';
import {
  remediationDecisionWrite, storedChannel, type AuditRemediationResponse, type CitationRadarResponse,
  type ChannelRegistryResponse, type ChannelRegistryWrite, type ChannelWithdrawWrite, type GscPreflightWrite,
  type RemediationDecisionWrite, type RewritePreviewWrite, type RewritePreviewResponse,
} from '@aihot/contracts/geo-v5';
import { normalizedGeoUrl } from '@aihot/contracts/studio-geo-revenue';
import { audit } from '../audit.ts';
import type { Sql, Tx } from '../db.ts';
import { sha256 } from '../lib/ids.ts';
import { decode, GeoProblem, put, readSiteState, withSiteTx } from './geo-v4-store.ts';
import { projection, requireSiteUrl } from './geo-v4-service.ts';
import { buildCitationRadar } from './geo-citation-radar.ts';
import { publicCopyIssue } from '../geo-gate/hygiene.ts';
import { buildFourPartRemediations, evaluateGscRichResultPreflight } from './geo-audit-remediator.ts';
import { evaluate18 } from './geo-site-audit-18.ts';
import { checkContent } from './geo-content-policy.ts';
import { compileRewritePlan, registerMultiChannelDistribution, runEeatSelfCheck } from './geo-rewriter-and-distribution.ts';
import { buildStudioDocx } from './studio-docx.ts';
import { renderReviewedBody } from './studio-reviewed-html.ts';

const readOnly = 'isolation level repeatable read read only';
const channelKey = (site: Site) => 'studio.geo.v4.channels.' + site;
const decisionKey = (site: Site) => 'studio.geo.v4.remediation.' + site;
const normalized = (url: string) => canonicalUrl(normalizedGeoUrl(url));
const storedChannels = z.array(storedChannel);
type Channels = z.infer<typeof storedChannels>;

async function readSetting<T>(tx: Tx, key: string, schema: z.ZodType<T>, initial: T) {
  const [row] = await tx<{ value: unknown }[]>`SELECT value FROM settings WHERE key=${key}`;
  return row ? decode(schema, row.value) : initial;
}

async function registry(tx: Tx, site: Site, rows: Channels, asOf: string): Promise<ChannelRegistryResponse> {
  const versions = new Map<string, number>();
  for (const group of Map.groupBy(rows, r => r.draftId).values())
    versions.set(group[0].draftId, Math.max(...group.map(r => r.draftVersion)));
  const parents = await tx<{ id: string; version: number }[]>`
    SELECT id, version FROM studio_drafts WHERE id = ANY(${tx.array([...versions.keys()])}::text[])`;
  for (const parent of parents) versions.set(parent.id, Math.max(parent.version, versions.get(parent.id)!));
  return { site, asOf, entries: rows.map(row => {
    const latestParentVersion = versions.get(row.draftId)!;
    const stale = row.withdrawnAt === null && row.draftVersion < latestParentVersion;
    return { ...row, latestParentVersion, stale, citations: null,
      status: row.withdrawnAt ? 'WITHDRAWN' : stale ? 'STALE_PARENT_REVISION' : 'ACTIVE' };
  }) };
}

export function listDistributionChannels(db: Sql, site: Site) {
  return db.begin(readOnly, async tx => registry(tx, site,
    await readSetting(tx, channelKey(site), storedChannels, []), new Date().toISOString()));
}

export function registerDistributionChannels(db: Sql, site: Site, input: ChannelRegistryWrite, actor: string) {
  const { canonicalUrl, draftId, draftVersion, entries } = registerMultiChannelDistribution({ ...input, site });
  const asOf = new Date().toISOString();
  if (entries.some(e => e.publishedAt > asOf.slice(0, 10))) throw new GeoProblem(422, '发布日期不能在未来');
  return withSiteTx(db, site, async tx => {
    const key = channelKey(site);
    const rows = await readSetting(tx, key, storedChannels, []);
    const existing = new Set(rows.map(r => r.entryId));
    const added: string[] = [];
    for (const row of entries) {
      const entryId = sha256([site, draftId, draftVersion, row.channel, normalized(row.url)].join('\0'));
      if (existing.has(entryId)) continue;
      rows.push({ ...row, entryId, canonicalUrl, draftId, draftVersion, withdrawnAt: null });
      existing.add(entryId);
      added.push(entryId);
    }
    if (added.length) {
      await put(tx, key, rows, actor);
      await audit(actor, 'studio.geo.v5.channel', key, null, null, { draftId, draftVersion, added }, { db: tx });
    }
    return registry(tx, site, rows, asOf);
  });
}

export function withdrawDistributionChannel(db: Sql, site: Site, entryId: string, input: ChannelWithdrawWrite, actor: string) {
  return withSiteTx(db, site, async tx => {
    const key = channelKey(site);
    const rows = await readSetting(tx, key, storedChannels, []);
    const row = rows.find(r => r.entryId === entryId);
    if (!row) throw new GeoProblem(404, '本站没有这条渠道回执');
    const asOf = new Date().toISOString();
    if (!row.withdrawnAt) {
      row.withdrawnAt = asOf;
      await put(tx, key, rows, actor);
      await audit(actor, 'studio.geo.v5.channel', key, input.reason ?? null, { entryId }, { withdrawnAt: asOf }, { db: tx });
    }
    return registry(tx, site, rows, asOf);
  });
}

export function readCitationRadar(db: Sql, site: Site, runId: string): Promise<CitationRadarResponse> {
  return db.begin(readOnly, async tx => {
    const { runs, config } = await readSiteState(tx, site);
    const run = runs.find(r => r.id === runId);
    if (!run) throw new GeoProblem(404, '本站没有这期监测');
    const channels = await readSetting(tx, channelKey(site), storedChannels, []);
    const seeded = new Set(channels.filter(r => !r.withdrawnAt).map(r => normalized(r.url)));
    const concepts = new Map(run.plan.concepts.map(c => [c.conceptId, c]));
    const observations = run.input.answers.map(a => {
      const { prompt, track } = concepts.get(a.conceptId)!;
      return { ...a, prompt, track };
    });
    const radar = buildCitationRadar({ site, observations, competitors: config.brand.competitors });
    const { ncAnswers, totalCitations, references, gapPrompts, seedingTargets } = radar;
    const share = (n: number) => totalCitations ? n / totalCitations : null;
    const firstPartyBySite = { global: 0, us: 0, eu: 0 };
    const competitors = new Map<string, string[]>();
    for (const ref of references) {
      if (ref.owner) firstPartyBySite[ref.owner]++;
      if (ref.rival) {
        const urls = competitors.get(ref.rival) ?? [];
        urls.push(ref.url);
        competitors.set(ref.rival, urls);
      }
    }
    const competitorCitations = Array.from(competitors, ([name, urls]) => ({ name, count: urls.length, urls: [...new Set(urls)] }));
    const domains: CitationRadarResponse['domains'] = [];
    let brand = 0;
    for (const domain of radar.domains) {
      const groups = Map.groupBy(domain.citations, c => seeded.has(normalized(c.url)));
      for (const [owned, citations] of groups) {
        const engines = [...new Set(citations.map(c => c.engineId))];
        if (owned) brand += citations.length;
        domains.push({ ...domain, citations, engines, engineCount: engines.length, citationCount: citations.length,
          promptCount: new Set(citations.map(c => c.conceptId)).size, share: share(citations.length),
          sourceClass: owned ? 'brand_seeded_offsite' : 'independent_authority' });
      }
    }
    const first = references.filter(r => r.owner).length;
    const rivals = references.filter(r => r.rival).length;
    const sourceBreakdown = { firstPartyChipshow: share(first), competitor: share(rivals),
      brandSeededOffsite: share(brand), independentAuthority: share(totalCitations - first - rivals - brand) };
    const engineBreakdown = run.plan.engines.map(engineId => {
      const answers = observations.filter(a => a.engineId === engineId);
      const refs = references.filter(r => r.engineId === engineId);
      const domains = Array.from(Map.groupBy(refs, r => r.domain), ([domain, rows]) =>
        ({ domain, count: rows.length, share: rows.length / refs.length }));
      return { engineId, plannedSlots: concepts.size, observedSlots: answers.length, missingSlots: concepts.size - answers.length,
        ncObserved: answers.filter(a => a.track === 'NC').length, totalCitations: refs.length, domains };
    });
    const topics = new Set([...gapPrompts.map(g => g.prompt), ...radar.domains.flatMap(d => d.citations.map(c => c.prompt))]);
    const brief = ['# Chipshow · Off-site topic brief', 'Backlink: https://www.chipshow.com/', '## Buyer questions',
      ...Array.from(topics, prompt => '- ' + prompt), '## Seven-day outreach',
      ...seedingTargets.map(t => '- Day ' + t.day + ' · ' + t.domain + ' — ' + t.action),
      '## Re-check', ...[24, 48, 72].map(h => '- [ ] +' + h + 'h · Re-check the answer, citation and backlink.')];
    const markdownBrief = brief.filter(line => !publicCopyIssue(line, 'en') && !/aihot/i.test(line)).join('\n');
    return { site, runId, asOf: run.input.windowEnd, awaitingAnswers: ncAnswers === 0, ncAnswers, totalCitations,
      sourceBreakdown, firstPartyBySite, competitorCitations, engineBreakdown, domains, gapPrompts, seedingTargets, markdownBrief };
  });
}

const decisionStore = z.record(geoId, z.array(remediationDecisionWrite));
async function remediation(tx: Tx, db: Sql, site: Site, auditId: string,
  change?: { input: RemediationDecisionWrite; actor: string }): Promise<AuditRemediationResponse> {
  const { audits } = await readSiteState(tx, site);
  const saved = audits.find(a => a.id === auditId);
  if (!saved) throw new GeoProblem(404, '本站没有这次体检');
  const { targetUrl, facts: { contentHash } } = saved;
  if (change && change.input.contentHash !== contentHash) throw new GeoProblem(409, '体检内容已更新，请重新读取');
  const { facts, media } = await projection(tx, db, site);
  const assets = new Map(media.flatMap(m => [m.jpg, m.webp].map(url => [url, { authorized: true, real: m.real }] as const)));
  const ruleResults = evaluate18(saved.facts, saved.pageKind, {
    ...saved, facts, assets, independent: new Set(), asOf: new Date().toISOString(),
  });
  const fixes = buildFourPartRemediations({ site, targetUrl, ruleResults });
  const key = decisionKey(site);
  const store = await readSetting(tx, key, decisionStore, {});
  const decisions = new Map(store[auditId]?.filter(d => d.contentHash === contentHash).map(d => [d.ruleId, d]));
  if (change) {
    if (!fixes.some(f => f.ruleId === change.input.ruleId)) throw new GeoProblem(422, '本次体检没有这项修复');
    decisions.set(change.input.ruleId, change.input);
    store[auditId] = [...decisions.values()];
    for (const id of Object.keys(store)) if (!audits.some(a => a.id === id)) delete store[id];
    await put(tx, key, store, change.actor);
  }
  const packets = fixes.map(f => ({ ...f, decision: decisions.get(f.ruleId)?.decision ?? null }));
  const markdown = ['# ' + targetUrl, ...packets.map(p => ['## ' + p.ruleId + ' · ' + p.priority + ' · ' + (p.decision ?? '待决定'),
    ...p.techKeyPoints, p.currentState, '~~~', p.fixCodeSnippet, '~~~', ...p.deploymentVerification].join('\n'))].join('\n\n');
  return { site, auditId, targetUrl, contentHash, packets, markdown };
}

export function readAuditRemediation(db: Sql, site: Site, auditId: string) {
  return db.begin(readOnly, tx => remediation(tx, db, site, auditId));
}

export function saveRemediationDecision(db: Sql, site: Site, auditId: string, input: RemediationDecisionWrite, actor: string) {
  return withSiteTx(db, site, tx => remediation(tx, db, site, auditId, { input, actor }));
}

export function runGscPreflightCheck(site: Site, input: GscPreflightWrite) {
  requireSiteUrl(input.targetUrl, site);
  return evaluateGscRichResultPreflight({ ...input, site });
}

function paragraphLines(text: string) {
  return text.split(/\r?\n/).flatMap((value, i) => value.trim() ? [{ line: i + 1, text: value.trim() }] : []);
}

export function previewGeoRewrite(db: Sql, site: Site, input: RewritePreviewWrite): Promise<RewritePreviewResponse> {
  const { mode, title, hero, candidate, source, locale, sourceLocale, canonicalUrl, hreflang, query, impressions, clicks } = input;
  const markdown = title ? '# ' + title + '\n\n' + candidate : candidate;
  const rendered = renderReviewedBody(markdown);
  const issue = publicCopyIssue([markdown, hero, rendered, load(rendered, {}, false).root().text()].join('\n'), locale);
  if (issue) throw new GeoProblem(422, issue);
  const html = '<!doctype html><html lang="' + locale + '"><head><meta charset="utf-8"><title>Chipshow</title></head><body>' +
    rendered + '</body></html>';
  const page = { site, hreflang, locale };
  let plan: RewritePreviewResponse['plan'] = null;
  if (canonicalUrl && mode === 'BRAND_RESTRUCTURE' && query && impressions !== undefined && clicks !== undefined)
    plan = compileRewritePlan({ ...page, canonicalUrl, mode: 'GEO_BRAND_PURIFY', query, impressions, clicks });
  if (canonicalUrl && mode === 'FAITHFUL_TRANSLATION' && hreflang.length)
    plan = compileRewritePlan({ ...page, canonicalUrl, mode: 'FAITHFUL_LOCALE_REFRESH', sourceLocale });

  return db.begin(readOnly, async tx => {
    const { facts, media } = await projection(tx, db, site);
    const { config } = await readSiteState(tx, site);
    const before = paragraphLines(source), after = paragraphLines(candidate);
    const bindings = [...input.bindings];
    const selected = new Set([...input.factIds, ...bindings.map(b => b.factId)]);
    const approved = [...facts.values()].filter(f => f.site === site && f.approved && f.publicAllowed);
    const candidates = selected.size ? approved.filter(f => selected.has(f.id)) : approved;
    for (const a of before) {
      for (const fact of candidates) {
        if (!fact.entity || !fact.value || !a.text.includes(fact.entity) || !a.text.includes(fact.value)) continue;
        if (bindings.some(b => b.sourceLine === a.line && b.factId === fact.id)) continue;
        const c = after.find(c => c.text.includes(fact.entity) && c.text.includes(fact.value));
        bindings.push({ entityId: fact.entity, factId: fact.id, value: fact.value, sourceLine: a.line,
          candidateLine: c?.line ?? a.line });
        selected.add(fact.id);
      }
    }
    const { bindingStates, ...policy } = checkContent({ mode, source, candidate, bindings, assets: input.assets },
      { facts, independent: new Set() }, new Map(media.map(m => [m.asset + '\0' + m.artifact, m.real])), config.brand.narratives);
    const evaluated = bindings.map((b, i) => ({ ...b, state: bindingStates[i] }));
    const verified = evaluated.filter(b => b.state === 'PASS');
    const eeat = runEeatSelfCheck({ site, locale, title, hero, body: candidate, factIds: [...selected],
      approvedFactIds: [...new Set(verified.map(b => b.factId))] });
    if (eeat.issues.some(i => i.code === 'CJK')) throw new GeoProblem(422, 'CJK');
    const paragraphs: RewritePreviewResponse['paragraphs'] = [];
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      const a = before[i], c = after[i];
      const related = evaluated.filter(b => b.sourceLine === a?.line || b.candidateLine === c?.line);
      const boundFactIds = [...new Set(related.map(b => b.factId))];
      const changed = a?.text !== c?.text;
      const broken = related.some(b => b.state === 'FAIL');
      paragraphs.push({ index: i, sourceLine: a?.line ?? null, candidateLine: c?.line ?? null,
        sourceText: a?.text ?? '', candidateText: c?.text ?? '', changed, boundFactIds,
        status: broken ? 'FAIL' : related.some(b => b.state === 'PENDING_PM') ? 'PENDING_PM' :
          !a ? 'ADDED' : !c ? 'REMOVED' : changed ? 'CHANGED' : 'UNCHANGED' });
    }
    return { site, mode, locale, paragraphs, policy, eeat, plan,
      exports: { markdown, html, docxBase64: buildStudioDocx(markdown, locale, rendered).toString('base64') } };
  });
}
