import { type BoundProjectMaterial, type ProjectContextInput, type ProjectJurisdiction, type RequirementActionBucket, type RequirementEvidenceStatus } from './project-bid-contract.ts';
import { type ClauseUpdate, type RequirementDef, isEuOrUk, isUsOrCa, modelMatchesScope, parseTimestampMs, standardRequested } from './project-bid-applicability.ts';
import { detectStockSeries, sanitizePublicEnglish } from './commercial-conversion.ts';
import { compareNoticeTime } from './tender-notice.ts';

function isTrustedBoundMaterial(m: BoundProjectMaterial): boolean {
  return m.verificationStatus === 'verified_primary' || m.verificationStatus === 'verified_secondary';
}

function extractEn12966Requirements(requestedStandards: readonly string[] = []) {
  const editions = new Set<string>();
  const classes = new Set<string>();
  let group: 'en12966' | 'other' | undefined;
  let unresolved = false;
  // A new standard identifier starts a group. Entries such as "Classes: L3 and R2"
  // or "2014+A1:2018" modify that group until the next standard identifier.
  const identifier = /\b(?:EN|IEC|ISO|DIN|UL|CSA|ASTM|NFPA|FCC|NTCIP|BS|ANSI|IEEE)\s*(?:Part\s+)?(?:[A-Z][- ]?)?\d{2,}(?:-\d+)*\b/gi;
  const modifiers = (value: string) => {
    if (group !== 'en12966' || !value.trim()) return;
    const residue = value.replace(/\b(?:19|20)\d{2}(?:\s*\+\s*A\d+\s*:\s*\d{4})?\b/gi, edition => {
      editions.add(edition.replace(/\s+/g, '').toUpperCase());
      return ' ';
    }).replace(/\b(?:L[1-3](?:\(T\))?|R[1-3]|C[12]|B[1-7]|T[1-3]|D[1-4]|P[1-3]|WL[1-9]|DSL[1-4])(?![a-z0-9])/gi, code => {
      classes.add(code.toUpperCase());
      return ' ';
    }).replace(/\b(?:edition|rev(?:ision)?|performance|VMS|class(?:es)?|and)\b|[\s:.,/;&+()-]/gi, '');
    if (residue) unresolved = true;
  };
  for (const entry of requestedStandards) {
    let start = 0;
    for (const match of entry.matchAll(identifier)) {
      modifiers(entry.slice(start, match.index));
      group = /^EN\s*12966(?:-\d+)?$/i.test(match[0]) ? 'en12966' : 'other';
      start = match.index + match[0].length;
    }
    modifiers(entry.slice(start));
  }
  return { requiredEditionTokens: [...editions], requiredClasses: [...classes], unresolved };
}

function ulScopeMatchesJurisdiction(
  scope: BoundProjectMaterial['ulJurisdictionScope'],
  jurisdiction: ProjectJurisdiction,
  requestedStandards?: readonly string[],
): boolean {
  const culRequested = standardRequested(requestedStandards, /\bc[ -]?ul\b/i);
  const needsCa = jurisdiction === 'CA' || jurisdiction === 'US_CA' || culRequested;
  const needsUs = jurisdiction === 'US' || jurisdiction === 'US_CA' || (standardRequested(requestedStandards, /\bul\s*(?:48|62368)/i) && jurisdiction !== 'CA');
  if (needsCa && needsUs) return scope === 'US_CA';
  if (needsCa) return scope === 'CA' || scope === 'US_CA';
  if (needsUs) return scope === 'US' || scope === 'US_CA';
  return Boolean(scope && scope !== 'UNKNOWN');
}

export function evaluateBoundEvidenceForItem(
  def: RequirementDef,
  ctx: ProjectContextInput,
  jurisdiction: ProjectJurisdiction,
  materials: readonly BoundProjectMaterial[],
  update?: ClauseUpdate,
): {
  evidence: RequirementEvidenceStatus;
  actionBucket: RequirementActionBucket;
  detailZh: string;
  detailEn: string;
  matchedMaterialIds: string[];
  addendumFlagged: boolean;
} {
  const categoryMaterials = materials.filter(m => m.category === def.id);
  const nonBenchmark = categoryMaterials.filter(
    m => m.evidenceIdentity !== 'BENCHMARK_ONLY' && m.reuseMode !== 'benchmark_internal_only',
  );

  if (nonBenchmark.length === 0) {
    const onlyBenchmark = categoryMaterials.length > 0;
    const ownerDefault = def.id === 'service_access_clearance' || def.id === 'witness_testing_and_handover';
    return {
      evidence: update?.revised ? 'needs_review' : 'missing',
      actionBucket: ownerDefault ? 'owner_confirm' : 'resolve_before_submittal',
      detailZh: update?.revised ? '【补遗重核】'+update.issuedAt+' '+update.summary : onlyBenchmark
        ? '仅绑定了 BENCHMARK_ONLY 竞品对标参考，不构成我方项目实证；请补充对应配置的有效证明材料。'
        : `尚未绑定可核验材料：${def.defaultMissingDoc}。`,
      detailEn: onlyBenchmark
        ? 'Only BENCHMARK_ONLY competitor reference attached (cannot substantiate compliance); bind verified project evidence.'
        : `Missing bound documentation: ${def.defaultMissingDocEn}.`,
      matchedMaterialIds: [],
      addendumFlagged: Boolean(update?.revised),
    };
  }

  const requiresModelMatch = Boolean(ctx.proposedModel || (ctx.proposedSeries && ctx.proposedSeries.length > 0))
    && def.id !== 'addenda_and_submittal_alignment'
    && def.id !== 'witness_testing_and_handover';
  const eligible = requiresModelMatch
    ? nonBenchmark.filter(m => modelMatchesScope(m, ctx.proposedModel, ctx.proposedSeries))
    : nonBenchmark;
  const trusted = eligible.filter(isTrustedBoundMaterial);
  const matchedMaterialIds = eligible.map(m => m.id);

  // Start conservatively at needs_review; every category must explicitly prove verified coverage on matching material(s).
  let evidence: RequirementEvidenceStatus = 'needs_review';
  let actionBucket: RequirementActionBucket = 'resolve_before_submittal';
  let detailZh = `已绑定 ${eligible.length} 份材料，尚待按项目范围完成核验。`;
  let detailEn = `${eligible.length} bound document(s) require verification against project requirements.`;
  let coveringMaterials: BoundProjectMaterial[] = trusted;

  // Explicit conflict or model mismatch checks first
  const explicitConflict = (eligible.length > 0 ? eligible : nonBenchmark).find(m => m.conflictsWithTender);
  if (explicitConflict) {
    evidence = 'conflicting';
    actionBucket = 'resolve_before_submittal';
    detailZh = explicitConflict.conflictDetail?.trim()
      ? `材料与标书条款冲突：${explicitConflict.conflictDetail}`
      : `材料“${explicitConflict.title}”与当前标书条款存在冲突，须立即整改或通过 RFI 澄清。`;
    detailEn = `Bound material "${sanitizePublicEnglish(explicitConflict.title)}" conflicts with tender clause; resolve or submit RFI.`;
  } else if (requiresModelMatch && eligible.length === 0) {
    evidence = 'conflicting';
    actionBucket = 'resolve_before_submittal';
    detailZh = `已绑定材料未覆盖拟报型号/配置（${ctx.proposedModel ?? ctx.proposedSeries?.join('/') ?? '待确认'}），严禁以其他型号证书替代。`;
    detailEn = 'Bound certificate/sheet does not cover the proposed display model or configuration; model-matched evidence is required.';
  } else {
    // Category-specific real-world engineering & jurisdiction boundaries evaluated atomically per model-matched certificate
    switch (def.id) {
      case 'en_12966_roadway_vms': {
        const { requiredEditionTokens, requiredClasses, unresolved } = extractEn12966Requirements(ctx.requestedStandards);
        const matchesEdition = (m: BoundProjectMaterial): boolean => {
          const ed = (m.standardEdition ?? '').replace(/\s+/g, '').toUpperCase();
          if (!ed) return false;
          if (requiredEditionTokens.length === 0) return true;
          return requiredEditionTokens.every(tok => ed.includes(tok));
        };
        const matchesClasses = (m: BoundProjectMaterial): boolean => {
          if (requiredClasses.length === 0) {
            return (m.performanceClasses?.length ?? 0) > 0
              || /\b(?:L[1-3]|R[1-3]|C[12]|B[1-7]|T[1-3]|D[1-4]|P[1-3]|WL[1-9])\b/i.test(`${m.standardEdition ?? ''} ${m.title}`);
          }
          const haystack = [
            ...(m.performanceClasses ?? []),
            m.standardEdition ?? '',
            m.standardCode ?? '',
            m.title,
          ].join(' ').toUpperCase();
          return requiredClasses.every(cls => new RegExp(`(?<![A-Z0-9])${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Z0-9])`).test(haystack));
        };
        const editionConflict = requiredEditionTokens.length > 0
          && eligible.some(m => Boolean(m.standardEdition?.trim()))
          && !eligible.some(matchesEdition);
        const verifiedCovering = unresolved ? [] : trusted.filter(m => matchesEdition(m) && matchesClasses(m));
        coveringMaterials = verifiedCovering;

        if (editionConflict) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `EN 12966 证书版本与标书要求（${requiredEditionTokens.join(' / ')}）不一致，禁止用旧版证书替代。`;
          detailEn = `Conflict: bound EN 12966 edition does not match tender-specified edition (${requiredEditionTokens.join(' / ')}).`;
        } else if (verifiedCovering.length > 0) {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已绑定对应型号且已核验的 EN 12966 指定版本及性能等级证据（支撑结构/基础另列工程接口）。';
          detailEn = 'Model-matched, verified EN 12966 edition and performance class confirmed (support gantry/foundation separate).';
        } else {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '缺少已核验的对应型号 EN 12966 指定版本与性能等级（如 L/R/C/T 等级）证明（支撑龙门架/基础另列工程接口）。';
          detailEn = 'Missing verified model-matched EN 12966 edition and required optical/environmental performance classes; support structure remains separate.';
        }
        break;
      }

      case 'ul_safety_certification': {
        const verifiedFull = trusted.filter(m => m.ulListingKind === 'full_display_listing');
        const anyFull = eligible.filter(m => m.ulListingKind === 'full_display_listing');
        const hasRuOnly = eligible.some(m => m.ulListingKind === 'component_recognition_ru' || m.evidenceIdentity === 'UPSTREAM_SUPPLIER_REF');
        const verifiedScopeOk = verifiedFull.filter(m => ulScopeMatchesJurisdiction(m.ulJurisdictionScope, jurisdiction, ctx.requestedStandards));
        coveringMaterials = verifiedScopeOk;

        if (anyFull.length === 0 && hasRuOnly) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '拟报型号仅提交了上游器件 UL Component Recognition（RU / E-file），不能等同于整屏 UL 48 / UL 62368-1 列名认证；须补整屏证书或 RFI 确认 AHJ 验收口径。';
          detailEn = 'Conflict: only UL Component Recognition (RU/E-file) provided for the proposed model; cannot substitute for full-display UL 48 / UL 62368-1 listing.';
        } else if (verifiedFull.length === 0 && anyFull.length > 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '拟报型号的整屏 UL 列名证书尚未完成核验（verificationStatus=unverified），暂不可视为已覆盖。';
          detailEn = 'Needs review: full-display UL listing certificate for the proposed model is unverified.';
        } else if (verifiedFull.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = 'UL 认证类型（整屏列名 vs 器件认可）尚未核实，须补充对应型号的 UL 48 / UL 62368-1 范围文件。';
          detailEn = 'Needs review: confirm model-matched UL listing type (full display UL 48 / UL 62368-1 vs. component recognition).';
        } else if (verifiedScopeOk.length === 0) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `对应型号的整屏 UL 证书辖区范围与本项目（${jurisdiction}）不匹配（如加拿大项目缺少 cUL 覆盖），须核实美/加认证范围。`;
          detailEn = `Conflict: model-matched UL listing jurisdiction scope does not cover ${jurisdiction} (verify US vs. cUL Canada scope).`;
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = `已绑定对应型号且已核验的整屏 UL 列名证书并覆盖 ${jurisdiction} 辖区。`;
          detailEn = `Model-matched, verified full-display UL listing confirmed for ${jurisdiction} scope.`;
        }
        break;
      }

      case 'emc_compliance_scope': {
        const isFcc = (m: BoundProjectMaterial) => /\bfcc\b/i.test(m.standardCode ?? '');
        const isCeEmc = (m: BoundProjectMaterial) => /\b(?:ce|55032|55035|emc\s*directive)\b/i.test(m.standardCode ?? '');
        const hasFcc = eligible.some(isFcc);
        const hasCeEmc = eligible.some(isCeEmc);
        const matchesRegionStd = (m: BoundProjectMaterial) =>
          isUsOrCa(jurisdiction)
            ? isFcc(m)
            : isEuOrUk(jurisdiction)
              ? isCeEmc(m)
              : Boolean(m.standardCode?.trim());
        const isFixed = ctx.mountingType === 'fixed_installation' || ctx.mountingType === 'retrofit_existing_structure' || !ctx.mountingType || ctx.mountingType === 'unknown';
        const verifiedRegion = trusted.filter(matchesRegionStd);
        const verifiedCovering = verifiedRegion.filter(m =>
          isFixed
            ? m.emcScope === 'fixed_installation_documented'
            : (m.emcScope === 'apparatus_only' || m.emcScope === 'fixed_installation_documented'),
        );
        coveringMaterials = verifiedCovering;

        if (isUsOrCa(jurisdiction) && !hasFcc && hasCeEmc) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '北美项目仅绑定了 CE EMC 报告，缺少 FCC Part 15 适用范围文件。';
          detailEn = 'Conflict: CE EMC report attached for a North American project; FCC Part 15 documentation required.';
        } else if (isEuOrUk(jurisdiction) && !hasCeEmc && hasFcc) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '欧/英项目仅绑定了 FCC 报告，缺少 CE EMC 指令（EN 55032）适用范围文件。';
          detailEn = 'Conflict: FCC report attached for an EU/UK project; CE EMC (EN 55032) documentation required.';
        } else if (verifiedRegion.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '缺少已核验的区域设备级 EMC 标准文件（如 FCC Part 15 或 CE EN 55032），暂不可视为已覆盖。';
          detailEn = 'Needs review: missing verified regional EMC report (FCC Part 15 or CE EN 55032) for the proposed model.';
        } else if (verifiedCovering.length === 0) {
          const apparatusOnly = verifiedRegion.some(m => m.emcScope === 'apparatus_only');
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = apparatusOnly
            ? '当前仅有设备级 EMC 报告（FCC Part 15 / CE EN 55032），固定安装项目的现场布线、接地与整机 EMC 工程责任须由业主/本地集成商书面确认。'
            : '尚未明确设备级合规与固定安装现场 EMC 工程责任划分，须与总包/电气工程师确认。';
          detailEn = 'Apparatus EMC report alone does not cover fixed-installation site EMC; confirm cabling, earthing, and site EMC owner.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已匹配区域 EMC 规范并界定设备合规与安装现场工程责任。';
          detailEn = 'Regional EMC standard and fixed-installation responsibility boundary verified.';
        }
        break;
      }

      case 'ntcip_1203_protocol': {
        const reqVer = ctx.ntcipRequiredVersion?.trim().toLowerCase();
        const reqFeatures = (ctx.ntcipRequiredFeatures ?? []).map(f => f.trim().toLowerCase()).filter(Boolean);
        const versionMismatch = reqVer && eligible.every(
          m => m.standardEdition?.trim() && m.standardEdition.trim().toLowerCase() !== reqVer,
        );
        const matchesNtcip = (m: BoundProjectMaterial): boolean => {
          const ed = m.standardEdition?.trim().toLowerCase();
          if (!ed) return false;
          if (reqVer && ed !== reqVer) return false;
          const supported = new Set((m.ntcipSupportedFeatures ?? []).map(f => f.trim().toLowerCase()));
          if (reqFeatures.length > 0 ? !reqFeatures.every(req => supported.has(req)) : supported.size === 0) return false;
          return m.hasControllerTestEvidence === true;
        };
        const missingReqFeatures = reqFeatures.length > 0
          && !eligible.some(m => {
            const supported = new Set((m.ntcipSupportedFeatures ?? []).map(f => f.trim().toLowerCase()));
            return reqFeatures.every(req => supported.has(req));
          });
        const verifiedCovering = trusted.filter(matchesNtcip);
        coveringMaterials = verifiedCovering;

        if (versionMismatch) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `NTCIP 1203 版本与标书要求（${ctx.ntcipRequiredVersion}）不一致，须核对协议版本兼容性。`;
          detailEn = `Conflict: bound NTCIP 1203 edition does not match required ${ctx.ntcipRequiredVersion}.`;
        } else if (missingReqFeatures) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '绑定的 NTCIP 1203 功能子集（PRL）未完整覆盖项目要求的必选对象，须核实控制器支持清单。';
          detailEn = 'Conflict: bound NTCIP 1203 PRL feature subset does not cover all required project features.';
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '仅提及 NTCIP 1203 或未核验不算通过：须同时备齐已核验的指定版本、支持功能子集（PRL）及控制器实机测试证据。';
          detailEn = 'Needs review: NTCIP 1203 requires verified edition, supported PRL feature subset, and controller test evidence.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已备齐已核验的 NTCIP 1203 指定版本、支持功能子集（PRL）与控制器实机测试证据。';
          detailEn = 'Verified NTCIP 1203 edition, supported PRL feature subset, and controller test evidence confirmed.';
        }
        break;
      }

      case 'power_structural_interface': {
        const expectedGrid = isUsOrCa(jurisdiction) ? 'US_60HZ' : isEuOrUk(jurisdiction) ? 'EU_50HZ' : null;
        const gridMatches = (m: BoundProjectMaterial) =>
          !expectedGrid || m.voltageGridScope === expectedGrid || m.voltageGridScope === 'DUAL';
        const gridConflict = expectedGrid != null && eligible.every(
          m => m.voltageGridScope && m.voltageGridScope !== 'UNKNOWN' && m.voltageGridScope !== 'DUAL' && m.voltageGridScope !== expectedGrid,
        );
        const verifiedCovering = trusted.filter(
          m => gridMatches(m) && m.includesPeakAndTypicalPower === true && m.separatesCabinetWeightFromPeStamp === true,
        );
        coveringMaterials = verifiedCovering;

        if (gridConflict) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = expectedGrid === 'US_60HZ'
            ? '供电资料为欧标 230/400V 50Hz，与北美 120/208/240/277V 60Hz 项目电网制式冲突。'
            : '供电资料为美标 60Hz，与欧/英 230/400V 50Hz 项目电网制式冲突。';
          detailEn = expectedGrid === 'US_60HZ'
            ? 'Conflict: EU 50Hz power sheet attached for a US/CA 120/208/240/277V 60Hz project.'
            : 'Conflict: US 60Hz power sheet attached for an EU/UK 230/400V 50Hz project.';
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = '须同时提供已核验的区域电压制式峰值/典型功耗对比，并在图纸上清晰区分箱体净重与本地持牌 PE/SE 钢结构计算盖章边界。';
          detailEn = 'Needs review: provide verified regional-voltage peak & typical power load and explicitly separate cabinet net weight from local licensed PE/SE structural stamping.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已匹配区域电压制式、峰值/典型功耗与箱体净重/PE-SE 盖章责任边界。';
          detailEn = 'Regional voltage, peak vs. typical load, and cabinet net weight vs. local PE/SE stamp boundary verified.';
        }
        break;
      }

      case 'service_access_clearance': {
        const verifiedCovering = trusted.filter(m => m.includesClearanceDimensions === true);
        coveringMaterials = verifiedCovering;
        if (verifiedCovering.length === 0 || !ctx.serviceAccessSide || ctx.serviceAccessSide === 'unknown') {
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = '须在排布图上标明前/后维护方向及最小检修净距（mm/in），并由总包/安装商确认现场预留空间。';
          detailEn = 'Needs review: confirm front/rear service direction and minimum clearance dimensions (mm/in) with local installer.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已确认前/后维护方向及最小检修净距图纸。';
          detailEn = 'Front/rear service access orientation and clearance dimensions verified.';
        }
        break;
      }

      case 'regional_warehouse_lead_time': {
        const stockMatch = detectStockSeries(ctx.proposedModel ?? '', ctx.proposedSeries);
        const verifiedCovering = trusted.filter(m => Boolean(m.verifiedAt?.trim()) || m.evidenceIdentity === 'FIRST_PARTY_MEASURED' || m.evidenceIdentity === 'SPEC_CATALOG_BOUND');
        coveringMaterials = verifiedCovering;
        if (ctx.requiresLocalStock === true && stockMatch.length === 0) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '项目要求美/荷本地仓现货，但拟报系列不在常规现货目录内，须立即确认替代现货系列或交期方案。';
          detailEn = 'Conflict: local warehouse stock requested, but proposed series is outside US/EU stocked catalog.';
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '美/荷本地仓实时库存或排产交期记录尚未核验，请向供应链核实并补充核验日期。';
          detailEn = 'Needs review: US/EU warehouse allocation or factory lead-time record is unverified.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已绑定美/荷本地仓实时库存或交期核对记录。';
          detailEn = 'US/EU local warehouse allocation or build-to-order lead time documented.';
        }
        break;
      }

      case 'addenda_and_submittal_alignment': {
        const reqAddendumNums = [...(ctx.tenderRevision ?? '').matchAll(/\baddendum\s*#?\s*(\d+)\b/gi)].map(x => Number(x[1]));
        const reqAddendum = reqAddendumNums.length > 0 ? Math.max(...reqAddendumNums) : null;
        const boundAddendumNums = (m: BoundProjectMaterial): number[] => {
          // Read structured version fields only so free-text titles like "Addendum 2 pending review" cannot masquerade as acknowledged Addendum 2.
          const structured = [m.standardEdition ?? '', m.standardCode ?? ''].join(' ');
          return [...structured.matchAll(/\baddendum\s*#?\s*(\d+)\b/gi)].map(x => Number(x[1]));
        };
        const revMatches = (m: BoundProjectMaterial): boolean => {
          if (reqAddendum === null) return Boolean(m.standardEdition?.trim() || m.standardCode?.trim());
          return boundAddendumNums(m).some(n => n >= reqAddendum);
        };
        const revConflict = reqAddendum !== null
          && eligible.some(m => {
            const nums = boundAddendumNums(m);
            return nums.length > 0 && Math.max(...nums) < reqAddendum;
          })
          && !eligible.some(revMatches);
        const verifiedCovering = trusted.filter(
          m => Boolean(m.verifiedAt?.trim()) && revMatches(m),
        );
        coveringMaterials = verifiedCovering;
        if (revConflict) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `已绑定补遗版本早于标书最新要求（${ctx.tenderRevision}），禁止按旧版补遗报价，须按最新补遗复核。`;
          detailEn = `Conflict: bound addendum record predates required ${sanitizePublicEnglish(ctx.tenderRevision ?? '')}; align with the latest addendum.`;
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '尚未核验补遗编号/标书版本与核验日期，请登记最新确认补遗（Addenda）与原始时区截标时间。';
          detailEn = 'Needs review: verify acknowledged addendum revision number, verification timestamp, and original time-zone cutoff.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已核验最新补遗版本与原始时区截标对齐记录。';
          detailEn = 'Acknowledged addendum revision and original time-zone submission cutoff verified.';
        }
        break;
      }

      case 'witness_testing_and_handover': {
        const verifiedCovering = trusted.filter(m => Boolean(m.verifiedAt?.trim()));
        coveringMaterials = verifiedCovering;
        if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = '出厂/现场见证测试与竣工备件约定尚未核验，请与业主/集成商确认技术协议。';
          detailEn = 'Needs review: FAT/SAT witness testing and spare-parts handover schedule not yet verified.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已核验出厂/现场验收见证与竣工备件约定。';
          detailEn = 'FAT/SAT witness testing and handover documentation requirements verified.';
        }
        break;
      }
    }
  }

  let addendumFlagged = false;
  if (update) {
    const checkPool = coveringMaterials.length ? coveringMaterials : trusted;
    const fresh = checkPool.some(m => m.verifiedAt && parseTimestampMs(m.verifiedAt)!==null && (compareNoticeTime(m.verifiedAt, update.issuedAt) > 0 || (m.verifiedAt.length > 10 && compareNoticeTime(m.verifiedAt,update.issuedAt) === 0)));
    if (!fresh) {
      addendumFlagged = true;
      if (evidence === 'covered' || (update.revised && evidence !== 'conflicting')) {
        evidence = 'needs_review';
        actionBucket = 'resolve_before_submittal';
        detailZh = '请按最新条款重新核验已绑定材料。';
        detailEn = 'Re-verify the bound material against the revised clause.';
      }
      detailZh = `【补遗重核】${update.issuedAt} 更新${update.summary ? '（'+update.summary+'）' : ''}，尚无按本次更新核验的覆盖材料。${detailZh}`;
      detailEn = `[Addendum Re-check] Updated ${sanitizePublicEnglish(update.issuedAt)}. ${detailEn}`;
    }
  }
  return { evidence, actionBucket, detailZh, detailEn, matchedMaterialIds, addendumFlagged };
}

/**
 * Deterministic Customer-Success Project Material Check (P0-6 & P0-7).
 * Evaluates in 3 explicit tiers, always separating applicability BEFORE evidence,
 * and NEVER emits a misleading total readiness percentage.
 */
