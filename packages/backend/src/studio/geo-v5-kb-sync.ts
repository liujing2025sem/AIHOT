import type { PMItem, BrandKnowledgeSyncWrite } from '@aihot/contracts/geo-v5';
import type { Config, Site } from '@aihot/contracts/geo-v4';
import { audit } from '../audit.ts';
import type { Sql } from '../db.ts';
import { incorrectCabinetRatio } from './geo-content-policy.ts';
import { projection } from './geo-v4-service.ts';
import { editConfig, GeoProblem } from './geo-v4-store.ts';

type Narrative = Config['brand']['narratives'][number];

const pmSubjects = [
  'C-MAX-A 箱体与刷新', 'C-MAX-A 安装净重', '前维护与包装', '会议屏控制器搭配', 'C-Slim 箱体与功率',
  'C-Slim 亮度选项', '美国项目供电', '商业显示与道路信息屏边界', 'C-FIT 系列型号', 'C-Smart 应用范围',
  '安装净重与运输毛重', '额定功率和能耗情景', '前后防护与检修', '美国合规材料', '欧洲合规材料',
  '区域交期与库存', '节假日排产', '老化测试与同批备件', '质保和报价响应', '调光与户外产品范围',
];

export async function readPMFacts(db: Sql, site: Site): Promise<PMItem[]> {
  const { facts } = await db.begin('read only', tx => projection(tx, site));
  return pmSubjects.map((label, i) => {
    const base = 'PM-F' + String(i + 1).padStart(2, '0');
    const fact = facts.get(base + '.' + site.toUpperCase()) ?? facts.get(base);
    if (!fact) return { id:base, label, state:'unbound', detail:'未找到本站对应记录，请核对编号和资料版本', source:null };
    const id = fact.id;
    if (fact.site !== site || !fact.approved || !fact.publicAllowed || !fact.sourceUrl)
      return { id, label, state:'pending', detail:'缺少本站公开批签或可核实的出处', source:null };
    if (incorrectCabinetRatio(fact.value))
      return { id, label, state:'conflict', detail:'单箱为 4∶3，4 列 × 3 行整墙才是 16∶9。请核对原文。', source:null };
    return { id, label, state:'approved', detail:fact.value, source:fact.sourceUrl };
  });
}

export function mergeLockedNarratives(current: readonly Narrative[], incoming: readonly Narrative[]): Narrative[] {
  const incomingByEntity = new Map(incoming.map(row => [row.entityId, row]));
  const merged = current.map(row => row.locked ? row : incomingByEntity.get(row.entityId) ?? row);
  const existing = new Set(current.map(row => row.entityId));
  for (const row of incoming) if (!existing.has(row.entityId)) merged.push(row);
  return merged;
}

export function syncBrandKnowledge(db: Sql, site: Site, input: BrandKnowledgeSyncWrite, actor: string, asOf: string) {
  if (site !== input.identity.market) throw new GeoProblem(422, '工作间 255 只属于全球站，美国是采样市场');
  return editConfig(db, site, input, actor, asOf, async (current, tx) => {
    const incoming = input.narratives.map(row => ({ ...row, locked: false }));
    const narratives = mergeLockedNarratives(current.brand.narratives, incoming);
    if (narratives.length > 80) throw new GeoProblem(422, '合并后超过 80 个产品，请先核对已有记录');
    const locked = current.brand.narratives.filter(n => n.locked).map(n => n.entityId);
    await audit(actor, 'studio.geo.brand-sync', 'studio.geo.v4.config.' + site, null, { revision: current.revision },
      { batch: input.sourceBatchId, protected: locked, imported: incoming.filter(n => !locked.includes(n.entityId)).map(n => n.entityId) },
      { db: tx, requestId: input.requestId });
    return { plan: current.plan, brand: { ...current.brand, narratives } };
  });
}
