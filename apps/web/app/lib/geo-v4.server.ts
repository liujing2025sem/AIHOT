import type { Overview, Site } from '@aihot/contracts/geo-v4';
import { geoApi } from './geo.ts';
import { adminGet } from './admin.server';

export async function loadGeoOverview(request: Request, site: Site, runId?: string | null): Promise<{ data?: Overview; runId?: string; error?: string }> {
  try {
    const data = await adminGet<Overview>(request, geoApi(site) + '/overview' + (runId ? '?runId=' + encodeURIComponent(runId) : ''));
    if (data.site !== site) return { error: '监测记录与当前站点不符，请重新读取。' };
    if (!Array.isArray(data.lamps)) return { error: '证据读取失败' };
    // The scoped overview verifies the period, including superseded runs omitted from the picker.
    return { data, runId: runId || undefined };
  } catch (error) {
    if (error instanceof Response && error.status >= 300 && error.status < 400) throw error;
    return { error: '证据读取失败' };
  }
}
