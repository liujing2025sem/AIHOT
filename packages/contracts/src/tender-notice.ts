import { z } from 'zod';

export const PROJECT_REQUIREMENT_CATEGORIES = [
  'en_12966_roadway_vms',
  'ul_safety_certification',
  'emc_compliance_scope',
  'ntcip_1203_protocol',
  'power_structural_interface',
  'service_access_clearance',
  'regional_warehouse_lead_time',
  'addenda_and_submittal_alignment',
  'witness_testing_and_handover',
] as const;
export type ProjectRequirementCategory = (typeof PROJECT_REQUIREMENT_CATEGORIES)[number];

export const tenderPortals = ['TED', 'Find a Tender', 'SAM.gov', 'Oregon Metro', 'CanadaBuys'] as const;
const clauses = {
  deadline: { label: '截标时间', requirement: 'addenda_and_submittal_alignment', aliases: ['submission deadline', 'closing date and time', 'response date', 'offers due', 'date offers due', 'bid closing', 'closing date', 'submission deadline date/time', 'deadline for receipt of tenders'] },
  timezone: { label: '原始时区', requirement: 'addenda_and_submittal_alignment', aliases: ['time zone', 'original timezone'] },
  lot: { label: '标段', requirement: 'addenda_and_submittal_alignment', aliases: ['lot number', 'lot identifier', 'lot no.'] },
  scope: { label: '采购范围', requirement: 'addenda_and_submittal_alignment', aliases: ['scope of work', 'description of procurement', 'procurement description'] },
  electrical: { label: '电气要求', requirement: 'power_structural_interface', aliases: ['electrical requirements', 'power supply', 'supply voltage'] },
  structural: { label: '结构要求', requirement: 'power_structural_interface', aliases: ['structural requirements', 'structural loads'] },
  emc: { label: 'EMC 要求', requirement: 'emc_compliance_scope', aliases: ['emc requirements', 'electromagnetic compatibility'] },
  ul: { label: 'UL 要求', requirement: 'ul_safety_certification', aliases: ['ul requirements', 'ul listing'] },
} satisfies Record<string, { label: string; requirement: ProjectRequirementCategory; aliases: string[] }>;
type Clause = keyof typeof clauses;
const fields = Object.keys(clauses) as Clause[];
const clauseValue = z.string().trim().min(1).max(1200).nullable();
export const noticeClauses = z.partialRecord(z.enum(fields), clauseValue)
  .refine(value => Object.keys(value).length > 0, '未识别到可核对的条款');
export type NoticeClauses = z.infer<typeof noticeClauses>;

export function noticeDeadlineLabel(deadline: string, timezone?: string | null) {
  const time = deadline.trim(), zone = timezone?.trim();
  if (!time || !zone) return time;
  const lowerTime = time.toLowerCase(), lowerZone = zone.toLowerCase();
  if (
    lowerTime.endsWith(lowerZone)
    || lowerTime.endsWith(`(${lowerZone})`)
    || lowerTime.endsWith(`[${lowerZone}]`)
  ) {
    return time;
  }
  const trailingParens = time.match(/\(([^()]+)\)$/)?.[1];
  if (trailingParens && trailingParens.split(/[,;/\s]+/).some(tok => tok.toLowerCase() === lowerZone)) {
    return time;
  }
  const abbreviation = time.match(/(?:\b|\()([A-Z]{2,5})\)?$/)?.[1];
  if (abbreviation && abbreviation.toLowerCase() === lowerZone) return time;
  if (abbreviation && zone.includes('(' + abbreviation + ',')) {
    return time + ' (' + zone.replace(' (' + abbreviation + ',', ',').replace(/\)$/, '') + ')';
  }
  return time + (/^[A-Za-z_]+\//.test(zone) ? ' (' + zone + ')' : ' ' + zone);
}
// Date-only entries denote the original calendar day, before an explicitly timed entry that day.
export function compareNoticeTime(a: string, b: string): number {
  if (a.length === 10 || b.length === 10) {
    return a.slice(0,10).localeCompare(b.slice(0,10)) || Number(a.length > 10) - Number(b.length > 10);
  }
  const instant = (s: string) => Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(s) ? s : s+'Z');
  return instant(a) - instant(b);
}
export const noticeVersionsSchema = z.array(z.object({
  issuedAt: z.union([z.iso.date(), z.iso.datetime({offset:true})]),
  relation: z.enum(['original','addendum','revision','superseding']).optional(),
  clauses: noticeClauses,
}).strict()).min(2).max(12).superRefine((versions,ctx) => {
  for (let i=1; i<versions.length; i++) {
    if (compareNoticeTime(versions[i].issuedAt, versions[i-1].issuedAt) <= 0)
      ctx.addIssue({code:'custom',path:[i,'issuedAt'],message:'补遗或修订的发布时间须晚于前一版本；同日请录入含时区的具体时刻。'});
  }
});
export type NoticeVersions = z.infer<typeof noticeVersionsSchema>;

export function compareTenderNoticeVersions(baseline: NoticeClauses, revision: NoticeClauses) {
  const changes = fields.flatMap(field => {
    const after = revision[field];
    const before = baseline[field] ?? null;
    if (after === undefined || after === before) return [];
    return [{field, label:clauses[field].label, before, after, requirement:clauses[field].requirement}];
  });
  return {changes, impactedRequirementIds:[...new Set(changes.map(change => change.requirement))]};
}

// A superseding notice supplying replacement clause values replaces the prior notice in full (clearing omitted prior clauses);
// structured explicit-null-only patches withdraw only the explicitly nulled clauses.
function effectiveStepClauses(current: NoticeClauses, version: NoticeVersions[number]): NoticeClauses {
  if (version.relation === 'superseding' && Object.values(version.clauses).some(v => v !== null)) {
    return {
      ...Object.fromEntries(fields.filter(f => current[f] != null).map(f => [f, null])),
      ...version.clauses,
    };
  }
  return version.clauses;
}

export function resolveCurrentNoticeClauses(versions: NoticeVersions): NoticeClauses {
  const current: NoticeClauses = {...versions[0].clauses};
  for (const version of versions.slice(1)) {
    Object.assign(current, effectiveStepClauses(current, version));
  }
  return current;
}

export function compareNoticeHistory(versions: NoticeVersions) {
  const current: NoticeClauses = {...versions[0].clauses};
  return versions.slice(1).map(version => {
    const step = effectiveStepClauses(current, version);
    const diff = compareTenderNoticeVersions(current, step);
    Object.assign(current, step);
    const activeRequirements = [...new Set(fields.filter(field => current[field] != null).map(field => clauses[field].requirement))];
    return {issuedAt:version.issuedAt, relation:version.relation, activeRequirements, ...diff};
  });
}

const fieldByLabel = new Map(fields.flatMap(field =>
  [field,clauses[field].label,...clauses[field].aliases].map(label => [label.toLowerCase(),field] as const)));
export function parseNoticeClauses(text: string): NoticeClauses {
  // Structured input can explicitly withdraw a clause with null. Omitted clauses are carried forward.
  if (text.trimStart().startsWith('{')) return noticeClauses.parse(JSON.parse(text));
  const result: NoticeClauses = {};
  const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  for (let i=0; i<lines.length; i++) {
    const line=lines[i];
    const split=line.search(/[:：]/);
    const label=(split<0?line:line.slice(0,split)).trim().toLowerCase();
    const field=fieldByLabel.get(label);
    if (!field) continue;
    let value=split<0?'':line.slice(split+1).trim();
    if (!value && lines[i+1] && !fieldByLabel.has(lines[i+1].split(/[:：]/)[0].trim().toLowerCase())) value=lines[++i];
    if (!value) continue;
    if (result[field] && result[field]!==value) throw Error('同一条款出现多个取值，请按单一标段核对：'+clauses[field].label);
    result[field]=value;
  }
  if (!Object.keys(result).length) throw Error('未识别到公告条款。请按“截标时间：原文”逐行粘贴。');
  return noticeClauses.parse(result);
}

export function tryParseLocalNoticeClauses(text: string, lot = ''): NoticeClauses | null {
  const trimmed = text.trim();
  if (!trimmed || lot.trim() || trimmed.startsWith('<') || /^"?NoticeId"?,/i.test(trimmed) || /\bLot\s+\d+/i.test(trimmed)) return null;
  if (trimmed.startsWith('{')) {
    const doc = JSON.parse(trimmed);
    if (Array.isArray(doc?.releases) || Array.isArray(doc?.notices)) return null;
    const parsed = noticeClauses.safeParse(doc);
    return parsed.success ? parsed.data : null;
  }
  const result: NoticeClauses = {};
  const lines = trimmed.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const split = line.search(/[:：]/);
    const label = (split < 0 ? line : line.slice(0, split)).trim().toLowerCase();
    const field = fieldByLabel.get(label);
    if (!field) continue;
    let value = split < 0 ? '' : line.slice(split + 1).trim();
    if (!value && lines[i + 1] && !fieldByLabel.has(lines[i + 1].split(/[:：]/)[0].trim().toLowerCase())) value = lines[++i];
    if (!value) continue;
    if (result[field] && result[field] !== value) return null;
    result[field] = value;
  }
  const checked = noticeClauses.safeParse(result);
  return checked.success ? checked.data : null;
}
