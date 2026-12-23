export { workspaceSite, reportSite } from '@aihot/contracts/geo-v5';
import { PACK_SITE_CODES } from '@aihot/contracts/chipshow-sites';
import { GEO_API_ROOT, type AuditView, type GeoPane, type Site } from '@aihot/contracts/geo-v4';

const viewFor = { visibility: 'discover', audit: 'preflight', workshop: 'ops', impact: 'outcomes' } as const;
export const paneNames = { visibility: '可见度洞察', audit: '官网体检', workshop: '内容工坊', impact: '回报观察' };
export const stages = { awareness: '认识需求', interest: '比较方案', validation: '技术验证', purchase: '采购决策' };
export const sources = { editor: '编辑拟题', voc: '买家原声', paa: '相关问题', gsc: '搜索词', ads: '广告搜索词', crm: '询盘聚合' };

export function selectedGeoSite(params: URLSearchParams): Site | null {
  const requested = params.get('site');
  if (!PACK_SITE_CODES.length) return null;
  if (!requested) return PACK_SITE_CODES[0];
  const site = PACK_SITE_CODES.find(code => code === requested);
  if (!site) throw new Response('当前行业未配置此站点。', { status: 404 });
  return site;
}

export type GeoSelection = { site: Site; runId?: string; audit?: AuditView };

export function urlFor(current: Site | GeoSelection, pane: GeoPane, drawer?: string) {
  const { site, runId, audit }: GeoSelection = typeof current === 'string' ? { site: current } : current;
  const query = new URLSearchParams({ view: viewFor[pane], pane, site });
  if (runId) query.set('runId', runId);
  if (audit) query.set('audit', audit.id);
  if (drawer) query.set('drawer', drawer);
  return '/admin/studio/seo-geo?' + query;
}

export function geoToolUrl(params: URLSearchParams, view: typeof viewFor[GeoPane], filter?: { draftId: string } | { window: string }) {
  const site = params.has('site') && selectedGeoSite(params);
  return '?' + new URLSearchParams({ view, ...(site ? { site } : {}), ...filter });
}

export function geoApi(site: Site) {
  return GEO_API_ROOT + site;
}

export async function readGeo<T>(site: Site, path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(geoApi(site) + path, {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    signal,
  });
  if (!r.ok) {
    if (r.headers.get('content-type')?.includes('json')) {
      const body = await r.json();
      if (typeof body?.detail === 'string') throw Error(body.detail);
    }
    throw Error('证据读取失败，请重试');
  }
  return r.json();
}
