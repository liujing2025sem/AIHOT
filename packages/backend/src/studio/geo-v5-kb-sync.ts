import { geo } from '@aihot/industry/taxonomy';
import { geoSite, type Config, type Site } from '@aihot/contracts/geo-v4';
import { workspaceSite, type PMItem, type BrandKnowledgeSyncWrite } from '@aihot/contracts/geo-v5';
import { audit } from '../audit.ts';
import type { Sql } from '../db.ts';
import { incorrectCabinetRatio } from './geo-content-policy.ts';
import { geoFacts } from './geo-evidence.ts';
import { editConfig, GeoProblem } from './geo-v4-store.ts';

type Narrative = Config['brand']['narratives'][number];

export async function readPMFacts(db: Sql, site: Site): Promise<PMItem[]> {
  geoSite.parse(site);
  const facts = await db.begin('read only', tx => geoFacts(tx, site));
  return geo.productChecks.map((label, i) => {
    const base = 'PM-F' + String(i + 1).padStart(2, '0');
    const fact = facts.get(base + '.' + site.toUpperCase()) ?? facts.get(base);
    if (!fact) return { id:base, label, state:'unbound', detail:'未找到本站对应记录，请核对编号和资料版本', source:null };
    const id = fact.id;
    if (fact.site !== site || !fact.approved || !fact.publicAllowed || !fact.sourceUrl)
      return { id, label, state:'pending', detail:'缺少本站公开批签或可核实的出处', source:null };
    if (geo.graphics.some(g => g.id === 'cabinet_fit') && incorrectCabinetRatio(fact.value))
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
  if (site !== workspaceSite) throw new GeoProblem(422, '品牌档案不属于当前站点');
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
