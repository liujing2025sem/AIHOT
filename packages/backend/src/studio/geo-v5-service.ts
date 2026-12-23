import { ACTIVE_PACK } from '@aihot/site/pack';
import { packBacklink, productionSite } from '@aihot/contracts/chipshow-sites';
import { load } from 'cheerio';
import { z } from 'zod';
import { geoId, geoSite, type Run, type Site } from '@aihot/contracts/geo-v4';
import {
  remediationDecisionWrite, storedChannel, type AuditRemediationResponse, type CitationRadarResponse,
  type ChannelRegistryResponse, type ChannelRegistryWrite, type ChannelWithdrawWrite, type GscPreflightWrite,
  type RemediationDecisionWrite, type RewritePreviewWrite, type RewritePreviewResponse,
} from '@aihot/contracts/geo-v5';
import { geoPageKey } from '@aihot/contracts/geo-url';
import { audit } from '../audit.ts';
import type { Sql, Tx } from '../db.ts';
import { sha256 } from '../lib/ids.ts';
import { assertDraftBelongsToSite, decode, GeoProblem, put, readDraftContext, readSiteState, withSiteTx, type DraftParent } from './geo-v4-store.ts';
import { geoEvidence } from './geo-evidence.ts';
import { requireSiteUrl } from './geo-v4-service.ts';
import { buildCitationRadar } from './geo-citation-radar.ts';
import { publicCopyIssue } from '@aihot/site/editorial';
import { buildFourPartRemediations, evaluateGscRichResultPreflight } from './geo-audit-remediator.ts';
import { evaluate18 } from './geo-site-audit-18.ts';
import { checkContent } from './geo-content-policy.ts';
import { compileRewritePlan, registerMultiChannelDistribution, runEeatSelfCheck } from './geo-rewriter-and-distribution.ts';
import { publicHtmlText, renderedCopyText, renderReviewedBody } from './studio-reviewed-html.ts';

const readOnly = 'isolation level repeatable read read only';
const channelKey = (site: Site) => 'studio.geo.v4.channels.' + site;
const decisionKey = (site: Site) => 'studio.geo.v4.remediation.' + site;
const storedChannels = z.array(storedChannel);
type Channels = z.infer<typeof storedChannels>;
async function readSetting<T>(tx: Tx, key: string, schema: z.ZodType<T>, initial: T) {
  const [row] = await tx<{ value: unknown }[]>`SELECT value FROM settings WHERE key=${key}`;
  return row ? decode(schema, row.value) : initial;
}

async function registry(tx: Tx, site: Site, rows: Channels, asOf: string): Promise<ChannelRegistryResponse> {
  const ids = [...new Set(rows.map(r => r.draftId))];
  const parents = await tx<DraftParent[]>`
    SELECT d.id, d.version, d.status, t.request AS "taskRequest", d.document->'interlock'->>'site' AS "boundSite"
    FROM studio_drafts d JOIN studio_tasks t ON t.id = d.task_id
    WHERE d.id = ANY(${tx.array(ids)}::text[])`;
  if (parents.length !== ids.length) throw new GeoProblem(409, '渠道父稿已不存在');
  for (const parent of parents) assertDraftBelongsToSite(site, parent);
  const byId = new Map(parents.map(p => [p.id, p]));
  return { site, asOf, entries: rows.map(row => {
    const parent = byId.get(row.draftId)!;
    const stale = row.withdrawnAt === null && (row.draftVersion !== parent.version || parent.status !== 'approved');
    return { ...row, latestParentVersion: parent.version, stale, citations: null,
      status: row.withdrawnAt ? 'WITHDRAWN' : stale ? 'STALE_PARENT_REVISION' : 'ACTIVE' };
  }) };
}

export function listDistributionChannels(db: Sql, site: Site) {
  geoSite.parse(site);
  return db.begin(readOnly, async tx => registry(tx, site,
    await readSetting(tx, channelKey(site), storedChannels, []), new Date().toISOString()));
}

export function registerDistributionChannels(db: Sql, site: Site, input: ChannelRegistryWrite, actor: string) {
  const { canonicalUrl, draftId, draftVersion, entries } = registerMultiChannelDistribution({ ...input, site });
  if (productionSite(canonicalUrl)?.geoKey !== site) throw new GeoProblem(422, '仅可登记本站正式网页');
  const asOf = new Date().toISOString();
  if (entries.some(e => e.publishedAt > asOf.slice(0, 10))) throw new GeoProblem(422, '发布日期不能在未来');
  return withSiteTx(db, site, async tx => {
    const parent = await readDraftContext(tx, site, draftId, draftVersion);
    if (parent.status !== 'approved') throw new GeoProblem(409, '只能登记当前已批准版本');
    if (parent.canonical && geoPageKey(parent.canonical) !== geoPageKey(canonicalUrl))
      throw new GeoProblem(409, '登记目标与原稿网址不一致');
    const key = channelKey(site);
    const rows = await readSetting(tx, key, storedChannels, []);
    const existing = new Map(rows.map(r => [r.entryId,r]));
    const added: string[] = [];
    for (const row of entries) {
      const entryId = sha256([site, draftId, draftVersion, row.channel, geoPageKey(row.url)].join('\0'));
      const prior = existing.get(entryId);
      if (prior) {
        if (prior.withdrawnAt || prior.publishedAt !== row.publishedAt || geoPageKey(prior.canonicalUrl) !== geoPageKey(canonicalUrl)
            || prior.backlink !== row.backlink) throw new GeoProblem(409, '回执已撤销或已用不同信息登记，请先核对记录');
        continue;
      }
      rows.push({ ...row, entryId, canonicalUrl, draftId, draftVersion, withdrawnAt: null });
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

export function projectCitationRadar(site: Site, run: Run, channels: Channels = []): CitationRadarResponse {
  if (run.site !== site) throw new GeoProblem(409, '监测记录与当前站点不符');
  const seeded = new Set(channels.filter(r => r.channel !== 'official_site' && r.publishedAt <= run.input.windowEnd.slice(0, 10) &&
    (!r.withdrawnAt || Date.parse(r.withdrawnAt) > Date.parse(run.input.windowEnd))).map(r => geoPageKey(r.url)));
  const concepts = new Map(run.plan.concepts.map(c => [c.conceptId, c]));
  const observations = run.input.answers.map(a => {
    const { prompt, track } = concepts.get(a.conceptId)!;
    return { ...a, prompt, track };
  });
  const radar = buildCitationRadar({ site, observations, aliases: run.aliases, competitors: run.competitors ?? [] }, seeded);
  const { ncAnswers, totalCitations, references, gapPrompts, brandCoverage, unverifiedSiteLinks } = radar;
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
    const groups = Map.groupBy(domain.citations, c => seeded.has(geoPageKey(c.url)));
    for (const [owned, citations] of groups) {
      const engines = [...new Set(citations.map(c => c.engineId))];
      if (owned) brand += citations.length;
      domains.push({ ...domain, citations, engines, engineCount: engines.length, citationCount: citations.length,
        promptCount: new Set(citations.map(c => c.conceptId)).size, share: share(citations.length),
        sourceClass: owned ? 'brand_seeded_offsite' : 'unverified_offsite' });
    }
  }
  const first = references.filter(r => r.owner).length;
  const rivals = references.filter(r => r.rival).length;
  const sourceBreakdown = { firstPartyChipshow: share(first), competitor: share(rivals),
    brandSeededOffsite: share(brand), unverifiedOffsite: share(totalCitations - first - rivals - brand) };
  const seedingTargets = run.competitors ? radar.seedingTargets : [];
  const ncPlanned = run.plan.concepts.filter(c => c.track === 'NC').length;
  const engineBreakdown = run.plan.engines.map(engineId => {
    const answers = observations.filter(a => a.engineId === engineId);
    const refs = references.filter(r => r.engineId === engineId);
    const domains = Array.from(Map.groupBy(refs, r => r.domain), ([domain, rows]) => ({
      domain, count: rows.length, share: rows.length / refs.length,
      evidence: rows.map(({ owner, rival, domain: _, ...edge }) => ({
        ...edge, attribution: owner ? 'owned' as const : rival ? 'competitor' as const :
          seeded.has(geoPageKey(edge.url)) ? 'seeded' as const : 'unverified' as const,
      })),
    })).sort((a,b) => b.count - a.count || a.domain.localeCompare(b.domain, 'en'));
    return { engineId, plannedSlots: concepts.size, observedSlots: answers.length, missingSlots: concepts.size - answers.length,
      ncPlanned, ncObserved: answers.filter(a => a.track === 'NC').length, totalCitations: refs.length, domains };
  });
  const topics = new Set([...gapPrompts.map(g => g.prompt), ...brandCoverage.linkOnly.map(g => g.prompt), ...references
    .filter(ref => seedingTargets.some(t => t.domain === ref.domain && t.engines.includes(ref.engineId)) &&
      !seeded.has(geoPageKey(ref.url))).map(ref => ref.prompt)]);
  const brief = [ACTIVE_PACK.slot4Editorial.offsiteTopicBriefHeader,
    ...(packBacklink ? ['Backlink: ' + packBacklink] : []), '## Buyer questions',
    ...Array.from(topics, prompt => '- ' + prompt), '## Seven-day outreach',
    ...seedingTargets.map(t => '- Day ' + t.day + ' · ' + t.engines.join(', ') + ' · ' + t.domain + ' — ' + t.action),
    '## Evidence and disclosure', ACTIVE_PACK.slot4Editorial.offsiteDisclosureBullet,
    '## Re-check', ...[24, 48, 72].map(h => '- [ ] +' + h + 'h · Re-check the answer, citation and backlink.')];
  const markdownBrief = brief.filter(line => !publicCopyIssue(line, 'en') && !/aihot/i.test(line)).join('\n');
  return { site, runId: run.id, asOf: run.input.windowEnd, awaitingAnswers: ncAnswers === 0, ncAnswers, totalCitations,
    brandCoverage, unverifiedSiteLinks, historicalClassification: !!run.competitors, sourceBreakdown, firstPartyBySite,
    competitorCitations, engineBreakdown, domains, gapPrompts, seedingTargets, markdownBrief };
}

export function readCitationRadar(db: Sql, site: Site, runId: string): Promise<CitationRadarResponse> {
  return db.begin(readOnly, async tx => {
    const { runs } = await readSiteState(tx, site);
    const run = runs.find(r => r.id === runId);
    if (!run) throw new GeoProblem(404, '本站没有这期监测');
    const channels = await readSetting(tx, channelKey(site), storedChannels, []);
    return projectCitationRadar(site, run, channels);
  });
}

const decisionStore = z.record(geoId, z.array(remediationDecisionWrite));
async function remediation(tx: Tx, site: Site, auditId: string,
  change?: { input: RemediationDecisionWrite; actor: string }): Promise<AuditRemediationResponse> {
  const { audits } = await readSiteState(tx, site);
  const saved = audits.find(a => a.id === auditId);
  if (!saved) throw new GeoProblem(404, '本站没有这次体检');
  const { targetUrl, facts: { contentHash } } = saved;
  if (change && change.input.contentHash !== contentHash) throw new GeoProblem(409, '体检内容已更新，请重新读取');
  const { facts, mediaAt } = await geoEvidence(tx, site);
  const { assets } = mediaAt();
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
  return db.begin(readOnly, tx => remediation(tx, site, auditId));
}

export function saveRemediationDecision(db: Sql, site: Site, auditId: string, input: RemediationDecisionWrite, actor: string) {
  return withSiteTx(db, site, tx => remediation(tx, site, auditId, { input, actor }));
}

export function runGscPreflightCheck(site: Site, input: GscPreflightWrite) {
  requireSiteUrl(input.targetUrl, site);
  if (input.isVmsTopic && ACTIVE_PACK.slot5Delivery.deliveryMode !== 'wordpress_matrix')
    throw new GeoProblem(422, '当前行业未配置此道路专题');
  return evaluateGscRichResultPreflight({ ...input, site });
}

function paragraphLines(text: string) {
  return text.split(/\r?\n/).flatMap((value, i) => value.trim() ? [{ line: i + 1, text: value.trim() }] : []);
}

export function previewGeoRewrite(db: Sql, site: Site, input: RewritePreviewWrite): Promise<RewritePreviewResponse> {
  geoSite.parse(site);
  const { mode, title, hero, candidate, source, locale, sourceLocale, canonicalUrl, hreflang, query, impressions, clicks } = input;
  const markdown = title ? '# ' + title + '\n\n' + candidate : candidate;
  const rendered = renderReviewedBody(markdown);
  const issue = publicCopyIssue([markdown, hero, hero && renderedCopyText(hero), publicHtmlText(load(rendered, {}, false))].join('\n'), locale);
  if (issue) throw new GeoProblem(422, issue);
  if (canonicalUrl) requireSiteUrl(canonicalUrl, site);
  const page = { site, hreflang, locale };
  let plan: RewritePreviewResponse['plan'] = null;
  if (canonicalUrl && mode === 'BRAND_RESTRUCTURE' && query && impressions !== undefined && clicks !== undefined)
    plan = compileRewritePlan({ ...page, canonicalUrl, mode: 'GEO_BRAND_PURIFY', query, impressions, clicks });
  if (canonicalUrl && mode === 'FAITHFUL_TRANSLATION' && hreflang.length)
    plan = compileRewritePlan({ ...page, canonicalUrl, mode: 'FAITHFUL_LOCALE_REFRESH', sourceLocale });

  return db.begin(readOnly, async tx => {
    if (input.original) {
      const draft = await readDraftContext(tx, site, input.original.draftId, input.original.draftVersion);
      if (source !== draft.body?.trim() || (title && title !== draft.title))
        throw new GeoProblem(409, '原文与当前版本不一致，请重新读取');
      if (draft.canonical && canonicalUrl && geoPageKey(draft.canonical) !== geoPageKey(canonicalUrl))
        throw new GeoProblem(409, '改写目标与原稿网址不符');
    }
    const { facts, mediaAt } = await geoEvidence(tx, site);
    const { config } = await readSiteState(tx, site);
    const before = paragraphLines(source), after = paragraphLines(candidate);
    const bindings = [...input.bindings];
    const selected = new Set([...input.factIds, ...bindings.map(b => b.factId)]);
    // A manually selected source breaks ties for an identical fact, never hides another protected value.
    const approved = [...Map.groupBy([...facts.values()].filter(f => f.site === site && f.approved && f.publicAllowed),
      f => JSON.stringify([f.entity, f.field, f.value, f.scope])).values()]
      .map(group => group.find(f => selected.has(f.id)) ?? group.toSorted((a,b) => a.id.localeCompare(b.id))[0]);
    for (const a of before) {
      for (const fact of approved) {
        if (!fact.entity || !fact.value || !a.text.includes(fact.entity) || !a.text.includes(fact.value)) continue;
        if (bindings.some(b => b.sourceLine === a.line && b.factId === fact.id)) continue;
        const c = after.find(c => c.text.includes(fact.entity) && c.text.includes(fact.value));
        bindings.push({ entityId: fact.entity, factId: fact.id, value: fact.value, sourceLine: a.line,
          candidateLine: c?.line ?? a.line });
        selected.add(fact.id);
      }
    }
    const { bindingStates, ...policy } = checkContent({ mode, source, candidate, bindings, assets: input.assets },
      { facts, independent: new Set() }, mediaAt().authorized, config.brand.narratives);
    const evaluated = bindings.map((b, i) => ({ ...b, state: bindingStates[i] }));
    const verified = evaluated.filter(b => b.state === 'PASS');
    const eeat = runEeatSelfCheck({ site, locale, title, hero, body: candidate, factIds: [...selected],
      approvedFactIds: [...new Set(verified.map(b => b.factId))] });
    const signOffRe = new RegExp(ACTIVE_PACK.slot4Editorial.engineeringSignOffPhrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    if (signOffRe.test(candidate) && !signOffRe.test(source))
      throw new GeoProblem(422, '不得新增未经确认的工程团队署名');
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
    return { site, mode, locale, paragraphs, policy, eeat, plan, original: input.original ?? null, candidate };
  });
}
