import type { Overview, Site } from '@aihot/contracts/geo-v4';
import { geoApi } from './geo.ts';
import { adminGet } from './admin.server';

export async function loadGeoOverview(request: Request, site: Site, runId?: string | null): Promise<{ data?: Overview; error?: string }> {
  try {
    const data = await adminGet<Overview>(request, geoApi(site) + '/overview' + (runId ? '?runId=' + encodeURIComponent(runId) : ''));
    if (!Array.isArray(data.lamps)) return { error: '证据读取失败' };
    return { data };
  } catch (error) {
    if (error instanceof Response && error.status >= 300 && error.status < 400) throw error;
    return { error: '证据读取失败' };
  }
}
