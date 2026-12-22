import { GEO_API_ROOT, type GeoPane, type Site } from '@aihot/contracts/geo-v4';

const viewFor = { visibility: 'discover', audit: 'preflight', workshop: 'ops', impact: 'outcomes' } as const;
export const paneNames = { visibility: '可见度洞察', audit: '官网体检', workshop: '内容工坊', impact: '回报观察' };
export const stages = { awareness: '认识需求', interest: '比较方案', validation: '技术验证', purchase: '采购决策' };
export const sources = { editor: '编辑拟题', voc: '买家原声', paa: '相关问题', gsc: '搜索词', ads: '广告搜索词', crm: '询盘聚合' };

export function selectedGeoSite(params: URLSearchParams): Site {
  const site = params.get('site');
  return site === 'us' || site === 'eu' ? site : 'global';
}

export const urlFor = (site: Site, pane: GeoPane, drawer?: string) =>
  '/admin/studio/seo-geo?' + new URLSearchParams({ view: viewFor[pane], pane, site, ...(drawer ? { drawer } : {}) });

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
