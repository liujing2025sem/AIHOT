import { type BidEvaluationTier, PROJECT_BID_RULES_VERSION, type ProjectBidCheckInput, type ProjectBidCounts, type ProjectBidGap, type ProjectBidMaterialCheck, type ProjectContextInput, type ProjectJurisdiction, type ProjectRequirementEvaluation, type ProjectScenario } from './project-bid-contract.ts';
import { REQUIREMENT_DEFS, currentNoticeContext, exportedRevision, hasMeaningfulProjectContext, isEuOrUk, isUsOrCa, latestClauseUpdates, resolveApplicability, standardRequested } from './project-bid-applicability.ts';
import { evaluateBoundEvidenceForItem } from './project-bid-evidence.ts';
import { CJK_RE, type MaterialReuseMode, detectStockSeries, isSafePublicEnglishUrl, sanitizePublicEnglish } from './commercial-conversion.ts';
import { type EvidenceIdentity } from './d6-bridge.ts';

export function evaluateProjectBidMaterialCheck(input: ProjectBidCheckInput = {}): ProjectBidMaterialCheck {
  const rawCtx = currentNoticeContext(input.context ?? null);
  const cardRefs = {knowledgeCards:rawCtx?.knowledgeCards,tenderNoticeVersions:rawCtx?.tenderNoticeVersions,replyCardId: rawCtx?.replyCardId, replacementCardId: rawCtx?.replacementCardId};
  const boundEvidence = new Set(rawCtx?.knowledgeCards?.flatMap(card=>card.evidenceIds));
  const materials = [...(input.materials ?? [])].sort((a,b)=>Number(boundEvidence.has(b.id))-Number(boundEvidence.has(a.id)));
  const jurisdiction: ProjectJurisdiction = rawCtx?.jurisdiction ?? 'UNKNOWN';
  const scenario: ProjectScenario = rawCtx?.scenario ?? 'unknown';

  // Tier 1: no_project_context
  if (!hasMeaningfulProjectContext(rawCtx)) {
    const items: ProjectRequirementEvaluation[] = REQUIREMENT_DEFS.map(def => ({
      id: def.id,
      labelZh: def.labelZh,
      labelEn: def.labelEn,
      applicability: 'unknown',
      applicabilityReasonZh: '未录入具体项目国家、场景与标书要求，当前提供通用进场核对模板。',
      applicabilityReasonEn: 'No specific project tender context provided; confirm applicability with the integrator.',
      evidence: 'needs_review',
      actionBucket: 'owner_confirm',
      detailZh: `待收集项目上下文后核对：${def.defaultMissingDoc}。`,
      detailEn: `Collect project context first: ${def.defaultMissingDocEn}.`,
      addendumFlagged: false,
      matchedMaterialIds: [],
      missingDoc: def.defaultMissingDoc,
      missingDocEn: def.defaultMissingDocEn,
      blockedStep: def.defaultBlockedStep,
      blockedStepEn: def.defaultBlockedStepEn,
      askWhom: def.defaultAskWhom,
      askWhomEn: def.defaultAskWhomEn,
      deadline: def.defaultDeadline,
      deadlineEn: def.defaultDeadlineEn,
      rfiQuestionEn: def.defaultRfiEn,
      priority: def.priority,
    }));

    const topGaps: ProjectBidGap[] = [
      {
        id: 'power_structural_interface',
        missingDoc: '项目国家/辖区、应用场景、现场电压制式与钢结构持牌 PE/SE 归属',
        blockedStep: '决定适用安规/EMC/供电与结构接口范围',
        askWhom: '本地集成商 / 总包机电与结构工程师',
        deadline: '启动项目报价与图纸协同前',
        reason: '无具体项目招标要求时无法判定 UL / EN 12966 / 50Hz vs 60Hz 适用性。',
      },
      {
        id: 'addenda_and_submittal_alignment',
        missingDoc: '标书版本号、最新补遗（Addenda）与带原始时区的澄清/截标时间',
        blockedStep: '锁定报价有效期与技术澄清窗口',
        askWhom: '总包投标经理 / 招标代理',
        deadline: '标书澄清截止前',
        reason: '须以最新有效补遗与原始时区截标节点安排资料交付。',
      },
      {
        id: 'service_access_clearance',
        missingDoc: '目标显示尺寸、拟报系列及前/后维护检修空间约束',
        blockedStep: '输出箱体排布 CAD 与美/荷仓现货适用性核对',
        askWhom: '本地安装商 / 业主项目经理',
        deadline: '深化图纸绘制前',
        reason: '确认尺寸、型号与维护方向后方可绑定 D1 配置资料与库存核查。',
      },
    ];

    return {
      rulesVersion: PROJECT_BID_RULES_VERSION, ...cardRefs,
      tier: 'no_project_context',
      tierNoteZh: '无具体项目招标要求，提供通用进场核对模板（先向集成商/总包收集辖区、场景、电压与补遗，再进入逐项材料核对）。',
      tierNoteEn: 'No specific project tender requirements supplied; providing the generic pre-bid & site interface checklist template.',
      projectRef: null,
      jurisdiction: 'UNKNOWN',
      scenario: 'unknown',
      addendumAlertZh: null,
      counts: {
        resolveBeforeSubmittal: 0,
        ownerConfirm: items.length,
        ready: 0,
        notApplicable: 0,
      },
      items,
      topGaps,
    };
  }

  const tier: BidEvaluationTier = materials.length > 0
    ? 'requirements_with_materials'
    : 'requirements_without_materials';

  const updates = latestClauseUpdates(rawCtx);
  const deadlineText = rawCtx.clarificationDeadline?.trim()
    || rawCtx.submissionDeadline?.trim()
    || null;

  const items: ProjectRequirementEvaluation[] = REQUIREMENT_DEFS.map(def => {
    const update = updates.get(def.id);
    const app = update?.required ? {applicability:'applicable', reasonZh:update.summary, reasonEn:'Explicit requirement in the revised notice.'}
      : resolveApplicability(def, rawCtx, jurisdiction, scenario);
    const deadlineZh = deadlineText ? `截止前（${deadlineText}）` : def.defaultDeadline;
    const deadlineEn = deadlineText ? `Before ${formatPublicEnglishDeadline(deadlineText)}` : def.defaultDeadlineEn;

    if (app.applicability === 'not_applicable') {
      return {
        id: def.id,
        labelZh: def.labelZh,
        labelEn: def.labelEn,
        applicability: 'not_applicable',
        applicabilityReasonZh: app.reasonZh,
        applicabilityReasonEn: app.reasonEn,
        evidence: null,
        actionBucket: 'not_applicable',
        detailZh: app.reasonZh,
        detailEn: app.reasonEn,
        addendumFlagged: false,
        matchedMaterialIds: [],
        missingDoc: '本项目不适用',
        missingDocEn: 'Not applicable to this project scope',
        blockedStep: '不阻塞投标',
        blockedStepEn: 'Does not block submittal',
        askWhom: '无需额外动作',
        askWhomEn: 'No action required',
        deadline: '—',
        deadlineEn: 'N/A',
        rfiQuestionEn: def.defaultRfiEn,
        priority: def.priority,
      };
    }

    if (app.applicability === 'unknown') {
      return {
        id: def.id,
        labelZh: def.labelZh,
        labelEn: def.labelEn,
        applicability: 'unknown',
        applicabilityReasonZh: app.reasonZh,
        applicabilityReasonEn: app.reasonEn,
        evidence: 'needs_review',
        actionBucket: 'owner_confirm',
        detailZh: app.reasonZh,
        detailEn: app.reasonEn,
        addendumFlagged: false,
        matchedMaterialIds: [],
        missingDoc: def.defaultMissingDoc,
        missingDocEn: def.defaultMissingDocEn,
        blockedStep: def.defaultBlockedStep,
        blockedStepEn: def.defaultBlockedStepEn,
        askWhom: def.defaultAskWhom,
        askWhomEn: def.defaultAskWhomEn,
        deadline: deadlineZh,
        deadlineEn,
        rfiQuestionEn: def.defaultRfiEn,
        priority: def.priority,
      };
    }

    const ev = evaluateBoundEvidenceForItem(def, rawCtx, jurisdiction, materials, updates.get(def.id));
    return {
      id: def.id,
      labelZh: def.labelZh,
      labelEn: def.labelEn,
      applicability: 'applicable',
      applicabilityReasonZh: app.reasonZh,
      applicabilityReasonEn: app.reasonEn,
      evidence: ev.evidence,
      actionBucket: ev.actionBucket,
      detailZh: ev.detailZh,
      detailEn: ev.detailEn,
      addendumFlagged: ev.addendumFlagged,
      matchedMaterialIds: ev.matchedMaterialIds,
      missingDoc: def.defaultMissingDoc,
      missingDocEn: def.defaultMissingDocEn,
      blockedStep: def.defaultBlockedStep,
      blockedStepEn: def.defaultBlockedStepEn,
      askWhom: def.defaultAskWhom,
      askWhomEn: def.defaultAskWhomEn,
      deadline: deadlineZh,
      deadlineEn,
      rfiQuestionEn: def.defaultRfiEn,
      priority: def.priority,
    };
  });

  const counts: ProjectBidCounts = {
    resolveBeforeSubmittal: items.filter(i => i.actionBucket === 'resolve_before_submittal').length,
    ownerConfirm: items.filter(i => i.actionBucket === 'owner_confirm').length,
    ready: items.filter(i => i.actionBucket === 'ready').length,
    notApplicable: items.filter(i => i.actionBucket === 'not_applicable').length,
  };

  const addendumFlaggedItems = items.filter(i => i.addendumFlagged);
  const addendumAlertZh = addendumFlaggedItems.length > 0
    ? '补遗待重核：'+addendumFlaggedItems.map(item=>{
      const update=updates.get(item.id)!;
      return item.labelZh+'（'+update.issuedAt+(update.summary?' · '+update.summary:'')+'）';
    }).join('、')
    : null;

  const severityRank = (item: ProjectRequirementEvaluation): number => {
    if (item.evidence === 'conflicting') return 0;
    if (item.addendumFlagged) return 1;
    if (item.actionBucket === 'resolve_before_submittal' && item.evidence === 'missing') return 2;
    if (item.actionBucket === 'resolve_before_submittal') return 3;
    if (item.actionBucket === 'owner_confirm') return 4;
    return 9;
  };

  const topGaps: ProjectBidGap[] = items
    .filter(i => i.actionBucket === 'resolve_before_submittal' || i.actionBucket === 'owner_confirm')
    .sort((a, b) => severityRank(a) - severityRank(b) || a.priority - b.priority)
    .slice(0, 3)
    .map(i => ({
      id: i.id,
      missingDoc: i.missingDoc,
      blockedStep: i.blockedStep,
      askWhom: i.askWhom,
      deadline: i.deadline,
      reason: i.detailZh,
    }));

  const tierNoteZh = tier === 'requirements_without_materials'
    ? '已录入项目招标要求但尚未绑定结构化证据材料，以下按“先判适用性、再列缺口”输出项目化缺口清单（不适用项已排除，不计算总百分比）。'
    : '已按项目要求与绑定材料逐项执行“先适用性、后证据范围”双轴核对（不计算误导性总百分比）。';
  const tierNoteEn = tier === 'requirements_without_materials'
    ? 'Project requirements captured without bound materials; showing structured project gaps after applicability filtering.'
    : 'Project requirements evaluated against bound materials using applicability-before-evidence scope rules.';

  return {
    rulesVersion: PROJECT_BID_RULES_VERSION, ...cardRefs,
    tier,
    tierNoteZh,
    tierNoteEn,
    projectRef: rawCtx.projectRef?.trim() || null,
    jurisdiction,
    scenario,
    addendumAlertZh,
    counts,
    items,
    topGaps,
  };
}
const UNKNOWN_TZ_CUE_RE = /时区未注明|原文未注明时区|时区待核实|timezone\s*(?:unknown|unverified|not\s+stated)|time\s*zone\s*(?:unknown|unverified|not\s+stated)/i;

function formatPublicEnglishDeadline(raw: string | null | undefined): string {
  if (!raw?.trim()) return '';
  const tzUnknown = UNKNOWN_TZ_CUE_RE.test(raw);
  const cleaned = sanitizePublicEnglish(raw);
  if (!cleaned) return '';
  if (tzUnknown && !/time\s*zone\s+not\s+stated/i.test(cleaned)) {
    return `${cleaned} (original time zone not stated in source notice; verify before submittal)`;
  }
  return cleaned;
}

export type BidKitExternalReference = {
  id?: string;
  identity: EvidenceIdentity;
  publisher?: string | null;
  sourceUrl?: string | null;
  reuseMode?: MaterialReuseMode;
  attributionRequired?: boolean;
  attributionText?: string | null;
};

export type BidKitExportInput = {
  check?: ProjectBidMaterialCheck | null;
  context?: ProjectContextInput | null;
  linkedSeries?: readonly string[];
  titleEn?: string;
  whatsappShortcode?: string | null;
  externalReferences?: readonly BidKitExternalReference[];
};

const KNOWN_AUTHORITY_ATTRIBUTIONS: readonly { match: RegExp; label: string; note: string }[] = [
  { match: /\boaaa\b/i, label: 'OAAA', note: 'OAAA digital billboard luminance guidance (reference scope only; confirm local sign ordinance).' },
  { match: /\beia\b/i, label: 'U.S. EIA', note: 'U.S. Energy Information Administration commercial electricity reference data (verify local utility tariff).' },
  { match: /\beurostat\b/i, label: 'Eurostat', note: 'Eurostat non-household electricity price statistics (verify national utility tariff).' },
  { match: /\ben\s*12966\b/i, label: 'EN 12966', note: 'EN 12966 roadway VMS standard scope reference only (full standard text is copyright-protected and not reproduced).' },
  { match: /\boregon\s*metro\b/i, label: 'Oregon Metro', note: 'Oregon Metro public procurement reference metadata (link and original summary only).' },
  { match: /\bntcip\s*1203\b/i, label: 'NTCIP 1203', note: 'NTCIP 1203 standard scope reference only (full standard text and MIB/data dictionary follow NTCIP license terms).' },
];

function collectSafeAttributionLines(input: BidKitExportInput): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();

  for (const ref of input.externalReferences ?? []) {
    // Hard guard: BENCHMARK_ONLY / benchmark_internal_only NEVER enters public English copy!
    if (ref.identity === 'BENCHMARK_ONLY' || ref.reuseMode === 'benchmark_internal_only') continue;
    if (ref.identity !== 'EXTERNAL_AUTHORITY_REF' && !ref.attributionRequired && !ref.attributionText) continue;

    const publisher = sanitizePublicEnglish(ref.publisher ?? '');
    const rawNote = ref.attributionText ?? '';
    const knownAuth = KNOWN_AUTHORITY_ATTRIBUTIONS.find(a => a.match.test(publisher) || a.match.test(rawNote));
    const customNote = CJK_RE.test(rawNote)
      ? (knownAuth?.note ?? '')
      : sanitizePublicEnglish(rawNote);
    const safeUrl = ref.sourceUrl && isSafePublicEnglishUrl(ref.sourceUrl) ? ref.sourceUrl.trim() : '';
    const key = (publisher || customNote || safeUrl).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const licenseCaveat = ref.reuseMode === 'restricted_verify_license'
      ? ' (link & original checklist scope only; verify source license before verbatim reuse)'
      : '';
    const parts = [
      publisher ? `${publisher}:` : 'External Authority:',
      customNote || 'Referenced for regulatory/procurement scope only (original checklist; full standard text not mirrored).',
      safeUrl ? `[${safeUrl}]` : '',
    ].filter(Boolean);
    lines.push(`- ${parts.join(' ')}${licenseCaveat}`);
  }

  const standardsCorpus = [
    ...(input.context?.requestedStandards ?? []),
    input.titleEn ?? '',
  ].join(' ');
  for (const auth of KNOWN_AUTHORITY_ATTRIBUTIONS) {
    if (auth.match.test(standardsCorpus) && !seen.has(auth.label.toLowerCase())) {
      const alreadyMentioned = lines.some(l => auth.match.test(l));
      if (!alreadyMentioned) {
        seen.add(auth.label.toLowerCase());
        lines.push(`- ${auth.label}: ${auth.note}`);
      }
    }
  }

  return lines;
}

/**
 * Pure-English buyer-facing Pre-Bid Submittal & Site Interface Checklist (EN).
 * Guaranteed 0 CJK/Kana, 0 internal codenames, 0 PII, 0 BENCHMARK_ONLY leakage.
 */
export function buildPreBidChecklistEn(input: BidKitExportInput = {}): string {
  const check = input.check ?? evaluateProjectBidMaterialCheck({ context: input.context ?? null });
  const ctx = currentNoticeContext(input.context ?? null);
  const projectRef = sanitizePublicEnglish(ctx?.projectRef ?? check.projectRef ?? '') || '[Project / Lot reference to confirm]';
  const revision = exportedRevision(ctx, '[Latest revision / acknowledged addenda to confirm]');
  const submissionDeadline = formatPublicEnglishDeadline(ctx?.submissionDeadline) || '[Submission deadline + original time zone to confirm]';
  const clarificationDeadline = formatPublicEnglishDeadline(ctx?.clarificationDeadline) || '[Clarification cutoff to confirm]';
  const modelParts = [
    sanitizePublicEnglish(ctx?.proposedModel ?? ''),
    ...(ctx?.proposedSeries ?? input.linkedSeries ?? []).map(series => sanitizePublicEnglish(series)),
  ].filter(Boolean);
  const uniqueModels = [...new Set(modelParts)];
  const proposedConfig = uniqueModels.length ? uniqueModels.join(' / ') : '[Proposed display model & configuration to confirm]';
  const matchedStock = detectStockSeries(
    [input.titleEn ?? '', ctx?.proposedModel ?? ''].join(' '),
    [...(ctx?.proposedSeries ?? []), ...(input.linkedSeries ?? [])],
  );
  const voltageNote = sanitizePublicEnglish(ctx?.supplyVoltageSpec ?? '')
    || (isUsOrCa(check.jurisdiction)
      ? 'US/CA 120/208/240/277V 60Hz (verify site feeder)'
      : isEuOrUk(check.jurisdiction)
        ? 'EU/UK 230/400V 50Hz (verify site feeder)'
        : 'US 120/208/240/277V 60Hz vs. EU 230/400V 50Hz (confirm site supply)');
  const accessNote = ctx?.serviceAccessSide && ctx.serviceAccessSide !== 'unknown'
    ? `${ctx.serviceAccessSide.replace(/_/g, ' ')} service access (confirm mm/in clearance on CAD)`
    : 'Confirm front vs. rear service access and minimum clearance (mm/in)';

  const safetyScopeSummary = isUsOrCa(check.jurisdiction)
    ? 'Confirm full-display UL 48 / UL 62368-1 listing (distinct from UL Component Recognition RU/E-file; include cUL for Canada) and FCC Part 15 apparatus vs. fixed-installation site EMC.'
    : isEuOrUk(check.jurisdiction)
      ? `Confirm CE LVD & CE EMC (EN 55032) apparatus vs. fixed-installation site EMC boundary${check.scenario === 'roadway_vms' ? ', plus EN 12966 edition & performance classes (roadway VMS only)' : ' (EN 12966 not applicable outside roadway VMS)'}.`
      : 'Confirm regional safety listing (UL 48 / UL 62368-1 vs. CE LVD), apparatus vs. fixed-installation EMC scope, and roadway-only EN 12966 applicability.';

  const stockLeadSummary = matchedStock.length > 0
    ? `Confirm signal/control routing${check.scenario === 'roadway_vms' ? ' and NTCIP 1203 version/PRL/controller test' : ''}; US/EU (Netherlands) local stock check applies to ${matchedStock.join(', ')} subject to live inventory confirmation.`
    : `Confirm signal/control routing${check.scenario === 'roadway_vms' ? ' and NTCIP 1203 version/PRL/controller test' : ''}; build-to-order factory production and freight lead time apply (do not assume local stock for custom series).`;

  const lines = [
    '# Pre-Bid Submittal & Site Interface Checklist (EN)',
    '',
    `Project / Lot: ${projectRef}`,
    `Tender revision & acknowledged addenda: ${revision}`,
    `Submission deadline (original time zone): ${submissionDeadline}`,
    `Clarification deadline: ${clarificationDeadline}`,
    `Proposed display model & configuration: ${proposedConfig}`,
    '',
    '| Site & Submittal Interface | Verification Scope & Engineering Boundary |',
    '|---|---|',
    `| 1. Branch Power & Voltage | Verify peak vs. typical load (W/sqm), supply voltage & phase (${voltageNote}), connection point, and licensed electrical design owner for feeder/breaker sizing. |`,
    `| 2. Service Access Clearance | ${accessNote}; verify cabinet layout CAD (DWG/PDF), ventilation/louver clearance, and safe maintenance reach. |`,
    '| 3. Structural Load & Local PE/SE Stamp Boundary | Separate display cabinet net weight schedule from supporting steel structure, anchorages, wind-load calculation, and local licensed PE/SE structural stamping. |',
    `| 4. Regional Safety & EMC Scope | ${safetyScopeSummary} |`,
    `| 5. Control Signal & Warehouse Lead-Time Boundary | ${stockLeadSummary} |`,
  ];

  const openItems = check.items
    .filter(i => i.actionBucket === 'resolve_before_submittal' || i.actionBucket === 'owner_confirm')
    .slice(0, 5);
  if (openItems.length > 0) {
    lines.push(
      '',
      '## Open Items to Confirm Before Submittal',
      '| Open Item | Required Document or Clarification | Owner | Due Date |',
      '|---|---|---|---|',
      ...openItems.map(item =>
        `| ${sanitizePublicEnglish(item.labelEn)} | ${sanitizePublicEnglish(item.missingDocEn)} | ${sanitizePublicEnglish(item.askWhomEn)} | ${sanitizePublicEnglish(item.deadlineEn)} |`,
      ),
    );
  }

  const attributionLines = collectSafeAttributionLines(input);
  if (attributionLines.length > 0) {
    lines.push(
      '',
      '## Reference & Attribution Scope',
      ...attributionLines,
    );
  }

  const shortcode = sanitizePublicEnglish(input.whatsappShortcode ?? '');
  lines.push(
    '',
    `Next step: Share the project reference, tender clauses, acknowledged addenda, and site interface details through the Chipshow project enquiry channel${shortcode ? ` (Reference: ${shortcode})` : ''} to prepare a configuration-matched drawing and submittal pack.`,
  );

  return lines.join('\n');
}

/**
 * Pure-English RFI Clarification Block (EN) ready for EU/NA integrators to paste into tender addenda Q&A.
 * Guaranteed 0 CJK, 0 internal codenames, 0 PII, 0 BENCHMARK_ONLY leakage.
 */
export function buildRfiClarificationBlockEn(input: BidKitExportInput = {}): string {
  const check = input.check ?? evaluateProjectBidMaterialCheck({ context: input.context ?? null });
  const ctx = currentNoticeContext(input.context ?? null);
  const projectRef = sanitizePublicEnglish(ctx?.projectRef ?? check.projectRef ?? '') || '[Project / Tender Reference]';
  const revision = exportedRevision(ctx, '[Current Tender Revision / Addendum]');

  const questions: string[] = [];
  const pushQ = (q: string) => {
    const clean = sanitizePublicEnglish(q);
    if (clean && !questions.includes(clean)) questions.push(clean);
  };

  if (check.tier === 'no_project_context') {
    pushQ('Safety & EMC Scope: Please confirm the mandatory full-display safety listing (e.g., UL 48 / UL 62368-1 including cUL where applicable, or CE LVD) versus accepted UL Recognized Components (RU/E-file), and clarify the EMC responsibility split between display apparatus compliance (FCC Part 15 / CE EN 55032) and fixed-installation site wiring/earthing.');
    pushQ('Traffic / Standard Edition Scope: If any lot involves roadway Variable Message Signs (VMS/DMS), please specify the exact EN 12966 edition/performance classes or NTCIP 1203 version, required PRL feature subset, and controller test evidence; for non-roadway commercial displays, please confirm roadway VMS standards do not apply.');
    pushQ('Branch Power & Electrical Design Boundary: Please confirm site supply voltage, phase, frequency (US 120/208/240/277V 60Hz vs. EU 230/400V 50Hz), feeder connection point, and confirm that final circuit breaker and cable sizing is performed by the licensed project electrical engineer.');
    pushQ('Structural Load & Local PE/SE Stamp Boundary: Please confirm that the display manufacturer provides cabinet net weight and mounting interface drawings while wind-load engineering, supporting steel fabrication, and local licensed PE/SE structural stamping remain within the local structural/GC scope.');
    pushQ('Addenda, Service Clearance & Handover: Please confirm the latest acknowledged addendum, submission deadline with original time zone, required front/rear maintenance clearance (mm/in), and witness-testing/spare-parts deliverables.');
  } else {
    // Include RFI questions for all unresolved applicable/unknown items (and mis-cited EN 12966!)
    const prioritized = check.items
      .filter(i => i.actionBucket === 'resolve_before_submittal' || i.actionBucket === 'owner_confirm')
      .sort((a, b) => Number(b.evidence === 'conflicting') - Number(a.evidence === 'conflicting') || Number(b.addendumFlagged) - Number(a.addendumFlagged) || a.priority - b.priority);

    for (const item of prioritized.slice(0, 5)) {
      pushQ(`${item.labelEn}: ${item.rfiQuestionEn}`);
    }

    // If EN 12966 was mis-cited on a non-roadway project, proactively add an RFI waiver clarification!
    const enItem = check.items.find(i => i.id === 'en_12966_roadway_vms');
    if (enItem?.applicability === 'not_applicable' && standardRequested(ctx?.requestedStandards, /\ben\s*12966\b/i)) {
      pushQ('EN 12966 Scope Clarification: Because EN 12966 covers roadway Variable Message Traffic Signs only, please confirm via addendum that EN 12966 is waived for this commercial/non-roadway display lot.');
    }

    // Ensure at least 3 high-value RFI items even if most items are already covered
    if (questions.length < 3) {
      for (const fallbackId of ['power_structural_interface', 'emc_compliance_scope', 'addenda_and_submittal_alignment'] as const) {
        const item = check.items.find(i => i.id === fallbackId);
        if (item) pushQ(`${item.labelEn}: ${item.rfiQuestionEn}`);
        if (questions.length >= 3) break;
      }
    }
  }

  const lines = [
    '# Pre-Bid RFI Clarification Block (EN)',
    `Project / Tender Reference: ${projectRef}`,
    `Referenced Document / Addendum: ${revision}`,
    '',
    'To the Procuring Entity / General Contractor:',
    'Prior to finalizing our technical submittal and site interface drawings, please clarify the following items in the next tender addendum:',
    '',
    ...questions.map((q, idx) => `${idx + 1}. ${q}`),
  ];

  const attributionLines = collectSafeAttributionLines(input);
  if (attributionLines.length > 0) {
    lines.push(
      '',
      'Reference & Attribution Scope:',
      ...attributionLines,
    );
  }

  return lines.join('\n');
}
