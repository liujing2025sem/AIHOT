import { ACTIVE_PACK } from '@aihot/site/pack';
import { type BoundProjectMaterial, PROJECT_REQUIREMENT_CATEGORIES, type ProjectContextInput, type ProjectJurisdiction, type ProjectRequirementCategory, type ProjectScenario, type RequirementApplicability } from './project-bid-contract.ts';
import { compareNoticeHistory, compareNoticeTime, noticeDeadlineLabel, resolveCurrentNoticeClauses } from './tender-notice.ts';
import { detectStockSeries, sanitizePublicEnglish } from './commercial-conversion.ts';

export function parseTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00Z` : /(?:Z|[+-]\d\d:\d\d)$/i.test(trimmed) ? trimmed : trimmed+'Z');
  return Number.isFinite(ms) ? ms : null;
}

export function currentNoticeContext(ctx: ProjectContextInput | null): ProjectContextInput | null {
  if (!ctx?.tenderNoticeVersions?.length) return ctx;
  const current = resolveCurrentNoticeClauses(ctx.tenderNoticeVersions);
  const base = current.deadline === undefined ? ctx.submissionDeadline : current.deadline;
  const oldZone = ctx.tenderNoticeVersions.flatMap(v => v.clauses.timezone ? [v.clauses.timezone] : [])
    .find(zone => base?.endsWith(' '+zone) || base?.endsWith(' ('+zone+')'));
  let deadline = base?.trim();
  if (deadline && current.timezone !== undefined) {
    const nextZone = current.timezone?.trim() ?? '';
    if (!nextZone || (oldZone && oldZone.toLowerCase() !== nextZone.toLowerCase())) {
      if (oldZone) {
        deadline = deadline.endsWith(' ('+oldZone+')')
          ? deadline.slice(0, -(oldZone.length+3))
          : deadline.slice(0, -(oldZone.length+1));
      } else if (!nextZone) {
        deadline = deadline.replace(/\s+\(?(?:UTC|GMT|[EPCM][DS]T|CET|CEST)\)?$/i,'');
      }
    } else if (!oldZone && !deadline.endsWith(')')) {
      deadline = deadline.replace(/\s+(?:UTC|GMT|[EPCM][DS]T|CET|CEST)$/i,'');
    }
    deadline = nextZone ? noticeDeadlineLabel(deadline, nextZone) : deadline;
  }
  return {...ctx,
    submissionDeadline: deadline || null,
    ...(current.lot !== undefined ? {lotRef:current.lot} : {}),
  };
}

export function exportedRevision(ctx: ProjectContextInput | null, fallback: string) {
  const latest = ctx?.tenderNoticeVersions?.at(-1);
  if (latest && (!ctx?.addendumUpdatedAt || compareNoticeTime(latest.issuedAt,ctx.addendumUpdatedAt) >= 0))
    return 'Notice revised ' + latest.issuedAt + ' (confirm acknowledgement of this version)';
  return sanitizePublicEnglish(ctx?.tenderRevision ?? (ctx?.addendumUpdatedAt ? 'Addendum ' + ctx.addendumUpdatedAt : '')) || fallback;
}

export type ClauseUpdate = { issuedAt: string; summary: string; revised?: boolean; required?: boolean };
export function latestClauseUpdates(ctx: ProjectContextInput) {
  const updates=new Map<ProjectRequirementCategory,ClauseUpdate>();
  if (ctx.addendumUpdatedAt && parseTimestampMs(ctx.addendumUpdatedAt)!==null) {
    for (const id of ctx.addendumAffectedCategories?.length ? ctx.addendumAffectedCategories : PROJECT_REQUIREMENT_CATEGORIES)
      updates.set(id,{issuedAt:ctx.addendumUpdatedAt,summary:ctx.addendumSummary?.trim() ?? ''});
  }
  const history = ctx.tenderNoticeVersions ? compareNoticeHistory(ctx.tenderNoticeVersions) : [];
  const finalActive = history.length ? new Set(history.at(-1)!.activeRequirements) : null;
  for (const diff of history) {
    const active = new Set(diff.activeRequirements);
    for (const id of diff.impactedRequirementIds) {
      const prior=updates.get(id);
      if (prior && compareNoticeTime(prior.issuedAt,diff.issuedAt)>0) continue;
      const summary=diff.changes.filter(c=>c.requirement===id).map(c=>c.label+'：'+(c.after??'已撤回')).join('；');
      updates.set(id,{issuedAt:diff.issuedAt,summary,revised:true,required:active.has(id)});
    }
  }
  if (finalActive && ctx.tenderNoticeVersions?.length) {
    const baseIssuedAt = ctx.tenderNoticeVersions[0].issuedAt;
    for (const id of finalActive) {
      if (!updates.has(id)) {
        updates.set(id,{issuedAt:baseIssuedAt,summary:'当前有效公告条款明确要求。',revised:false,required:true});
      }
    }
  }
  return updates;
}

export function hasMeaningfulProjectContext(ctx: ProjectContextInput | null | undefined): ctx is ProjectContextInput {
  if (!ctx) return false;
  return Boolean(
    ctx.tenderNoticeVersions?.length || ctx.projectRef?.trim()
    || (ctx.jurisdiction && ctx.jurisdiction !== 'UNKNOWN')
    || (ctx.scenario && ctx.scenario !== 'unknown')
    || (ctx.mountingType && ctx.mountingType !== 'unknown')
    || (ctx.proposedSeries && ctx.proposedSeries.length > 0)
    || ctx.proposedModel?.trim()
    || (ctx.requestedStandards && ctx.requestedStandards.length > 0)
    || ctx.supplyVoltageSpec?.trim()
    || ctx.addendumUpdatedAt?.trim()
    || ctx.submissionDeadline?.trim()
    || ctx.tenderRevision?.trim()
    || ctx.requiresLocalStock != null,
  );
}

export function standardRequested(standards: readonly string[] | undefined, pattern: RegExp): boolean {
  return (standards ?? []).some(s => pattern.test(s));
}

export function modelMatchesScope(
  material: BoundProjectMaterial,
  proposedModel: string | null | undefined,
  proposedSeries: readonly string[] | undefined,
): boolean {
  if (!material.coveredModels || material.coveredModels.length === 0) return false;
  const covered = material.coveredModels.map(v => v.trim().toLowerCase()).filter(Boolean);
  if (covered.length === 0) return false;

  const exactModel = proposedModel?.trim().toLowerCase();
  if (exactModel) {
    return covered.some(c => c === exactModel || exactModel.startsWith(`${c}-`) || exactModel.startsWith(`${c} `));
  }

  const seriesTargets = (proposedSeries ?? []).map(v => v.trim().toLowerCase()).filter(Boolean);
  if (seriesTargets.length === 0) return true;
  return seriesTargets.some(s => covered.some(c => c === s || c.startsWith(`${s}-`) || c.startsWith(`${s} `)));
}

export function isUsOrCa(j: ProjectJurisdiction): boolean {
  return j === 'US' || j === 'CA' || j === 'US_CA';
}

export function isEuOrUk(j: ProjectJurisdiction): boolean {
  return j === 'EU' || j === 'UK' || j === 'EU_UK';
}

export type RequirementDef = {
  id: ProjectRequirementCategory;
  priority: number;
  labelZh: string;
  labelEn: string;
  defaultMissingDoc: string;
  defaultMissingDocEn: string;
  defaultBlockedStep: string;
  defaultBlockedStepEn: string;
  defaultAskWhom: string;
  defaultAskWhomEn: string;
  defaultDeadline: string;
  defaultDeadlineEn: string;
  defaultRfiEn: string;
};

const bidRole = (key: string, fallbackZh: string, fallbackEn: string) =>
  (ACTIVE_PACK.slot4Editorial.bidTeamRoles as Record<string, { zh: string; en: string }>)[key]
  ?? { zh: fallbackZh, en: fallbackEn };

export const REQUIREMENT_DEFS: readonly RequirementDef[] = [
  {
    id: 'en_12966_roadway_vms',
    priority: 1,
    labelZh: 'EN 12966 道路可变信息标志（VMS）合规',
    labelEn: 'EN 12966 Roadway VMS Compliance',
    defaultMissingDoc: '对应型号 EN 12966 招标指定版本与性能等级测试报告（含 DoP / 光学与环境等级）',
    defaultMissingDocEn: 'Model-specific EN 12966 test report & DoP for tender-specified edition and performance classes',
    defaultBlockedStep: '技术标资格预审与欧洲交通业主验收',
    defaultBlockedStepEn: 'Technical tender qualification and European highway authority approval',
    defaultAskWhom: bidRole('en_12966_roadway_vms', '合规工程团队 + 欧洲本地交通集成商', 'Compliance Engineering + Local EU Traffic Integrator').zh,
    defaultAskWhomEn: bidRole('en_12966_roadway_vms', '合规工程团队 + 欧洲本地交通集成商', 'Compliance Engineering + Local EU Traffic Integrator').en,
    defaultDeadline: '标书技术澄清截止前',
    defaultDeadlineEn: 'Before tender technical clarification deadline',
    defaultRfiEn: 'Please confirm whether EN 12966 applies to this lot, the exact mandatory edition (e.g., EN 12966:2014+A1:2018), required optical/environmental performance classes, and confirm that supporting gantry/foundation design remains outside display hardware scope.',
  },
  {
    id: 'ul_safety_certification',
    priority: 1,
    labelZh: 'UL / cUL 整屏安全认证范围（北美）',
    labelEn: 'UL / cUL Full-Display Safety Certification Scope (NA)',
    defaultMissingDoc: '对应型号整屏 UL 48 / UL 62368-1 列名证书（区分上游器件 UL Component Recognition RU/E-file 与美/加适用范围）',
    defaultMissingDocEn: 'Model-specific full-display UL 48 / UL 62368-1 listing certificate (distinct from UL Component Recognition RU/E-file; confirming US/CA scope)',
    defaultBlockedStep: '北美 AHJ 电气审查与工程挂牌验收',
    defaultBlockedStepEn: 'North American AHJ electrical inspection and final sign permit sign-off',
    defaultAskWhom: bidRole('ul_48_ul_8750_fcc', '认证合规团队 + 北美持牌安装商', 'Certification Desk + Local NA Sign Installer / AHJ Liaison').zh,
    defaultAskWhomEn: bidRole('ul_48_ul_8750_fcc', '认证合规团队 + 北美持牌安装商', 'Certification Desk + Local NA Sign Installer / AHJ Liaison').en,
    defaultDeadline: '投标封标与 UL 送审前',
    defaultDeadlineEn: 'Prior to bid submittal and permit review',
    defaultRfiEn: 'Please confirm whether the procuring authority requires a full-display listing (UL 48 / UL 62368-1, including cUL for Canada where applicable) or accepts UL Recognized Components (RU/E-file) with field inspection by the local AHJ.',
  },
  {
    id: 'emc_compliance_scope',
    priority: 2,
    labelZh: 'EMC 电磁兼容范围（设备级 vs 固定安装现场责任）',
    labelEn: 'EMC Compliance Scope (Apparatus vs. Fixed-Installation Site Responsibility)',
    defaultMissingDoc: '对应区域设备级 EMC 报告（FCC Part 15 / CE EN 55032）及固定安装现场布线/接地 EMC 责任界定',
    defaultMissingDocEn: 'Regional apparatus EMC report (FCC Part 15 / CE EN 55032) plus fixed-installation site EMC & grounding responsibility boundary',
    defaultBlockedStep: '现场电气并网、抗干扰审查与竣工验收',
    defaultBlockedStepEn: 'Site electrical commissioning, EMC sign-off, and final handover',
    defaultAskWhom: bidRole('ce_emc_lvd_erp_ukca', '业主/总包电气工程师 + 合规团队', 'Owner / GC Electrical Engineer + Compliance Engineering').zh,
    defaultAskWhomEn: bidRole('ce_emc_lvd_erp_ukca', '业主/总包电气工程师 + 合规团队', 'Owner / GC Electrical Engineer + Compliance Engineering').en,
    defaultDeadline: '深化设计图纸确认前',
    defaultDeadlineEn: 'Before detailed electrical submittal sign-off',
    defaultRfiEn: 'Please confirm the required EMC standard (FCC Part 15 Class A/B or CE EMC Directive EN 55032/55035) and clarify the engineering responsibility split between display apparatus compliance and fixed-installation site cabling, earthing, and surge protection.',
  },
  {
    id: 'ntcip_1203_protocol',
    priority: 2,
    labelZh: 'NTCIP 1203 动态信息标志通信协议与实机测试',
    labelEn: 'NTCIP 1203 DMS Protocol Version, Feature Subset & Controller Test',
    defaultMissingDoc: 'NTCIP 1203 指定版本、项目选定功能子集/PRL 映射及主控实机联调测试记录',
    defaultMissingDocEn: 'NTCIP 1203 specified edition, project PRL / supported feature subset, and controller lab test log',
    defaultBlockedStep: '交通监控中心（TMC）协议对接与现场 FAT/SAT',
    defaultBlockedStepEn: 'Traffic Management Center (TMC) protocol integration and FAT/SAT acceptance',
    defaultAskWhom: bidRole('ntcip_1203_nema_ts4', '交通集成商控制系统工程师 + 控制系统团队', 'ITS Control Integrator + Control Systems Engineering').zh,
    defaultAskWhomEn: bidRole('ntcip_1203_nema_ts4', '交通集成商控制系统工程师 + 控制系统团队', 'ITS Control Integrator + Control Systems Engineering').en,
    defaultDeadline: '标书技术偏离表提交前',
    defaultDeadlineEn: 'Before technical compliance schedule submission',
    defaultRfiEn: 'Please specify the exact NTCIP 1203 edition (e.g., v03), mandatory Protocol Requirements List (PRL) feature subset, communications interface, and required controller witness-test evidence for TMC acceptance.',
  },
  {
    id: 'power_structural_interface',
    priority: 1,
    labelZh: '供电配电（峰值/典型功耗与电压制式）与钢构 PE/SE 盖章边界',
    labelEn: 'Branch Power (Peak vs. Typical & Regional Voltage) & Local PE/SE Structural Stamp Boundary',
    defaultMissingDoc: '对应电压制式（美 120/208/240/277V 60Hz 或欧 230/400V 50Hz）峰值/典型功耗表 + 箱体净重清单（明确本地持牌 PE/SE 钢构计算与盖章归属）',
    defaultMissingDocEn: 'Regional voltage (US 120/208/240/277V 60Hz vs. EU 230/400V 50Hz) peak vs. typical load sheet + cabinet net weight schedule separating local licensed PE/SE structural stamping',
    defaultBlockedStep: '现场配电容量复核、钢结构荷载计算与施工报建',
    defaultBlockedStepEn: 'Branch feeder sizing, structural wind-load calculation, and building permit filing',
    defaultAskWhom: '业主/总包机电与结构工程师（PE/SE）',
    defaultAskWhomEn: 'Owner / GC Electrical Designer & Local Licensed PE/SE Structural Engineer',
    defaultDeadline: '进场前深化设计冻结节点',
    defaultDeadlineEn: 'Prior to pre-site interface freeze and permit submittal',
    defaultRfiEn: 'Please confirm available site supply voltage, phase, feeder connection point, and confirm that branch circuit breaker/cable sizing and wind-load/supporting steel structure engineering with local PE/SE stamping are carried out by the project licensed engineers based on display cabinet net weight and load sheets.',
  },
  {
    id: 'service_access_clearance',
    priority: 3,
    labelZh: '前/后维护检修空间与箱体排布接口',
    labelEn: 'Front / Rear Service Access Clearance & Cabinet Layout Interface',
    defaultMissingDoc: '标注前/后维护方式与最小检修净距（mm/in）的箱体排布 CAD 图纸',
    defaultMissingDocEn: 'Cabinet layout CAD drawing specifying front/rear service access direction and minimum maintenance clearance (mm/in)',
    defaultBlockedStep: '立面预留空间审查、钢架深度定型与后期运维',
    defaultBlockedStepEn: 'Facade recess sizing, steel frame depth lock, and post-handover servicing',
    defaultAskWhom: '总包建筑师 / 本地安装商',
    defaultAskWhomEn: 'General Contractor Architect / Local Installation Partner',
    defaultDeadline: '钢结构加工下料前',
    defaultDeadlineEn: 'Before structural steel fabrication release',
    defaultRfiEn: 'Please confirm required service access orientation (front-only, rear walkway, or dual access) and available structural clearance in mm/inches behind or in front of the display envelope.',
  },
  {
    id: 'regional_warehouse_lead_time',
    priority: 3,
    labelZh: '美/荷本地现货仓适用范围与交期核实',
    labelEn: 'US / EU (Netherlands) Local Warehouse Applicability & Lead-Time Confirmation',
    defaultMissingDoc: '美/荷本地仓实时库存锁定单或标准排产+海运/空运交期确认',
    defaultMissingDocEn: 'Live US/EU (Netherlands) warehouse inventory allocation note or factory production & freight lead-time confirmation',
    defaultBlockedStep: '项目工期排程与合同违约交期风险评估',
    defaultBlockedStepEn: 'Project delivery schedule lock and liquidated-damages risk review',
    defaultAskWhom: bidRole('local_warehouse_spot_stock', '本地仓调度与供应链团队', 'Regional Warehouse Logistics & Supply Desk').zh,
    defaultAskWhomEn: bidRole('local_warehouse_spot_stock', '本地仓调度与供应链团队', 'Regional Warehouse Logistics & Supply Desk').en,
    defaultDeadline: '商务报价锁价前',
    defaultDeadlineEn: 'Prior to commercial price and schedule lock',
    defaultRfiEn: 'Please confirm the target on-site delivery window and whether phased local warehouse dispatch (applicable only to stocked series subject to live inventory) or factory build-to-order shipping is acceptable.',
  },
  {
    id: 'addenda_and_submittal_alignment',
    priority: 2,
    labelZh: '标书最新补遗（Addenda）版本对齐与原时区截止核对',
    labelEn: 'Latest Acknowledged Addenda & Original Time-Zone Submission Cutoff Alignment',
    defaultMissingDoc: '标书当前版本号、全部已确认补遗（Addenda）清单及带原始时区的澄清/截标时间',
    defaultMissingDocEn: 'Current tender revision, acknowledged addenda register, and clarification/submission cutoffs with original time zone',
    defaultBlockedStep: '避免按作废技术条款报价导致废标或漏项',
    defaultBlockedStepEn: 'Preventing non-responsive submittal against superseded tender clauses',
    defaultAskWhom: '招标代理 / 总包投标经理',
    defaultAskWhomEn: 'Procuring Entity / GC Bid Manager',
    defaultDeadline: '补遗澄清截止前',
    defaultDeadlineEn: 'Before official tender clarification cutoff',
    defaultRfiEn: 'Please confirm the latest issued addendum number and release date, confirm whether any optical, structural, electrical, or certification clause has been amended, and verify the submission deadline time zone.',
  },
  {
    id: 'witness_testing_and_handover',
    priority: 4,
    labelZh: '出厂/现场验收见证、竣工资料与备品备件边界',
    labelEn: 'Witness Testing, As-Built Handover Pack & Spare Parts Boundary',
    defaultMissingDoc: '出厂检验（FAT）/现场验收（SAT）见证要求、运维培训及备件清单约定',
    defaultMissingDocEn: 'FAT/SAT witness testing scope, as-built documentation list, operator training, and spare parts ratio',
    defaultBlockedStep: '竣工验收签字与质保尾款结算',
    defaultBlockedStepEn: 'Final acceptance sign-off and retention release',
    defaultAskWhom: '业主项目经理 / 本地集成商',
    defaultAskWhomEn: 'Owner Project Manager / Local Integrator',
    defaultDeadline: '合同技术协议签署前',
    defaultDeadlineEn: 'Prior to technical schedule sign-off',
    defaultRfiEn: 'Please clarify factory/site witness testing expectations, required handover drawings and configuration records, and spare module/PSU/receiving-card ratios.',
  },
];

export function resolveApplicability(
  def: RequirementDef,
  ctx: ProjectContextInput,
  jurisdiction: ProjectJurisdiction,
  scenario: ProjectScenario,
): { applicability: RequirementApplicability; reasonZh: string; reasonEn: string } {
  const reqStd = ctx.requestedStandards;
  const stockMatch = detectStockSeries(ctx.proposedModel ?? '', ctx.proposedSeries);

  switch (def.id) {
    case 'en_12966_roadway_vms': {
      if (scenario === 'roadway_vms') {
        if (isEuOrUk(jurisdiction) || standardRequested(reqStd, /\ben\s*12966\b/i)) {
          return {
            applicability: 'applicable',
            reasonZh: '道路/高速 VMS 场景且属于欧/英辖区或标书明确引用 EN 12966，须逐项核验指定版本与性能等级。',
            reasonEn: 'Applicable: roadway VMS scope in EU/UK or tender citing EN 12966.',
          };
        }
        if (isUsOrCa(jurisdiction)) {
          return {
            applicability: 'not_applicable',
            reasonZh: '北美道路 VMS 未引用 EN 12966（通常适用 NTCIP 1203 / MUTCD / UL 48）。',
            reasonEn: 'Not applicable: North American roadway VMS without EN 12966 citation.',
          };
        }
        return {
          applicability: 'unknown',
          reasonZh: '道路 VMS 场景尚未明确国家/辖区，须确认项目属于欧/英还是北美体系后再判定 EN 12966 适用性。',
          reasonEn: 'Unknown: roadway VMS jurisdiction not specified; confirm EU/UK vs. North America scope for EN 12966.',
        };
      }
      if (scenario === 'commercial_indoor' || scenario === 'outdoor_dooh' || scenario === 'stadium_rental') {
        const misCited = standardRequested(reqStd, /\ben\s*12966\b/i);
        return {
          applicability: 'not_applicable',
          reasonZh: misCited
            ? 'EN 12966 仅适用于道路/高速可变信息标志（VMS），不适用于室内零售或普通商业显示；标书疑似误引，建议通过 RFI 澄清豁免。'
            : 'EN 12966 仅适用于道路/高速可变信息标志（VMS），普通商业/室内/DOOH 显示项目不适用。',
          reasonEn: misCited
            ? 'Not applicable: EN 12966 applies strictly to roadway Variable Message Traffic Signs, not commercial/indoor displays; clarify via RFI.'
            : 'Not applicable: EN 12966 applies strictly to roadway/highway VMS only.',
        };
      }
      return isUsOrCa(jurisdiction) && !standardRequested(reqStd, /\ben\s*12966\b/i)
        ? {
          applicability: 'not_applicable',
          reasonZh: '北美辖区且未引用 EN 12966，默认不适用。',
          reasonEn: 'Not applicable in US/CA without EN 12966 requirement.',
        }
        : {
          applicability: 'unknown',
          reasonZh: '尚未确认项目是否属于道路交通 VMS 场景，须先确认应用类别再判定 EN 12966 适用性。',
          reasonEn: 'Unknown: confirm whether application is roadway traffic VMS before assessing EN 12966.',
        };
    }

    case 'ul_safety_certification': {
      if (isUsOrCa(jurisdiction) || standardRequested(reqStd, /\bc?ul\b|\bul\s*(?:48|62368)/i)) {
        return {
          applicability: 'applicable',
          reasonZh: '北美（US/CA）项目或标书指定 UL/cUL 安全认证，须核验整屏列名（UL 48 / UL 62368-1）而非仅器件 RU 认可。',
          reasonEn: 'Applicable: US/CA jurisdiction or UL/cUL listed in tender.',
        };
      }
      if (isEuOrUk(jurisdiction)) {
        return {
          applicability: 'not_applicable',
          reasonZh: '欧/英辖区且标书未要求 UL 认证（适用 CE LVD / EN 62368-1 等欧标体系）。',
          reasonEn: 'Not applicable: EU/UK project without UL requirement.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '项目所属国家/辖区未明确，须先确认是否进入北美（US/CA）市场。',
        reasonEn: 'Unknown: confirm project country/jurisdiction for US/CA UL scope.',
      };
    }

    case 'emc_compliance_scope': {
      if (isUsOrCa(jurisdiction) || isEuOrUk(jurisdiction) || standardRequested(reqStd, /\b(?:emc|fcc|en\s*55032|ce\s*emc)\b/i)) {
        return {
          applicability: 'applicable',
          reasonZh: '需按项目辖区（FCC Part 15 或 CE EN 55032）及安装形式（单机设备 vs 固定安装）分别界定 EMC 合规与现场责任。',
          reasonEn: 'Applicable: regional EMC apparatus compliance and fixed-installation responsibility boundary required.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '尚未明确目标国家/辖区，须确认适用 FCC、CE EMC 或本地电磁兼容规范。',
        reasonEn: 'Unknown: confirm regional EMC regime (FCC Part 15 vs. CE EN 55032).',
      };
    }

    case 'ntcip_1203_protocol': {
      if (scenario === 'roadway_vms') {
        if (isUsOrCa(jurisdiction) || standardRequested(reqStd, /\bntcip\b/i)) {
          return {
            applicability: 'applicable',
            reasonZh: '交通动态信息标志（DMS/VMS）须核验 NTCIP 1203 指定版本、支持功能子集（PRL）及控制器联调测试证据。',
            reasonEn: 'Applicable: roadway DMS requiring NTCIP 1203 version, PRL feature subset, and controller test evidence.',
          };
        }
        if (isEuOrUk(jurisdiction)) {
          return {
            applicability: 'not_applicable',
            reasonZh: '欧/英道路 VMS 未指定 NTCIP 1203 协议。',
            reasonEn: 'Not applicable: EU/UK roadway VMS without NTCIP 1203 requirement.',
          };
        }
        return {
          applicability: 'unknown',
          reasonZh: '道路 VMS 场景尚未明确国家/辖区，须确认是否适用北美 NTCIP 1203 协议。',
          reasonEn: 'Unknown: roadway VMS jurisdiction not specified; confirm whether NTCIP 1203 protocol applies.',
        };
      }
      if (scenario === 'commercial_indoor' || scenario === 'outdoor_dooh' || scenario === 'stadium_rental') {
        return {
          applicability: 'not_applicable',
          reasonZh: 'NTCIP 1203 仅适用于道路交通动态信息标志（DMS），普通商显/广告/室内项目不适用。',
          reasonEn: 'Not applicable: NTCIP 1203 applies only to roadway Dynamic Message Signs.',
        };
      }
      return isEuOrUk(jurisdiction) && !standardRequested(reqStd, /\bntcip\b/i)
        ? {
          applicability: 'not_applicable',
          reasonZh: '欧/英辖区且未要求 NTCIP 1203。',
          reasonEn: 'Not applicable in EU/UK without NTCIP citation.',
        }
        : {
          applicability: 'unknown',
          reasonZh: '尚未明确是否属于道路交通 DMS 项目，须先确认场景再判定 NTCIP 1203 适用性。',
          reasonEn: 'Unknown: confirm whether roadway DMS protocol integration is required.',
        };
    }

    case 'power_structural_interface':
      return {
        applicability: 'applicable',
        reasonZh: '所有 LED 工程项目均须核对支路供电制式（峰值/典型功耗与电压）、箱体净重与本地持牌 PE/SE 结构盖章边界。',
        reasonEn: 'Applicable: mandatory electrical load/voltage and local PE/SE structural boundary check for every installation.',
      };

    case 'service_access_clearance':
      return {
        applicability: 'applicable',
        reasonZh: '进场前须明确前/后维护方向与最小检修净距（mm/in），避免钢架施工后无法检修。',
        reasonEn: 'Applicable: front/rear maintenance access clearance required before steel fabrication.',
      };

    case 'regional_warehouse_lead_time': {
      if (ctx.requiresLocalStock === true || stockMatch.length > 0) {
        return {
          applicability: 'applicable',
          reasonZh: stockMatch.length > 0
            ? `拟报系列（${stockMatch.join(' / ')}）属于美/荷仓常规现货范围，须锁定实时库存与交期。`
            : '项目明确要求本地仓现货交付，须核对拟报型号是否在美/荷现货目录内。',
          reasonEn: 'Applicable: local US/EU warehouse stock requested or stocked series proposed.',
        };
      }
      if ((ctx.proposedSeries && ctx.proposedSeries.length > 0) || ctx.proposedModel?.trim()) {
        return {
          applicability: 'not_applicable',
          reasonZh: '拟报定制/非现货系列且未要求本地仓调拨，本项目不适用现货核查（不扣分）。',
          reasonEn: 'Not applicable: build-to-order / non-stock series with no local stock requirement.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '尚未确定拟报系列与交期要求，须确认是否需要美/荷本地仓现货调拨。',
        reasonEn: 'Unknown: confirm proposed display series and delivery schedule.',
      };
    }

    case 'addenda_and_submittal_alignment': {
      if (ctx.tenderNoticeVersions?.length || ctx.addendumUpdatedAt || ctx.tenderRevision || ctx.submissionDeadline || ctx.clarificationDeadline) {
        return {
          applicability: 'applicable',
          reasonZh: '已存在标书版本、补遗更新或截标时间，所有绑定证据须与最新补遗保持一致。',
          reasonEn: 'Applicable: tender revision, addendum date, or submission deadline requires alignment.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '尚未录入标书最新补遗（Addenda）与原始时区截标时间，请向集成商/总包核实。',
        reasonEn: 'Unknown: confirm latest tender revision, acknowledged addenda, and cutoff time zone.',
      };
    }

    case 'witness_testing_and_handover': {
      if (scenario === 'roadway_vms' || scenario === 'outdoor_dooh' || scenario === 'stadium_rental' || (ctx.displaySizeSqm != null && ctx.displaySizeSqm > 30)) {
        return {
          applicability: 'applicable',
          reasonZh: '户外/交通或中大型工程通常涉及出厂/现场见证测试、竣工图与备件约定。',
          reasonEn: 'Applicable: outdoor, roadway, or large-format project requiring handover & witness testing alignment.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '请与业主/集成商确认是否需要出厂/现场见证验收及备件比例。',
        reasonEn: 'Unknown: confirm whether witness testing and spare parts ratios are specified.',
      };
    }
  }
}
