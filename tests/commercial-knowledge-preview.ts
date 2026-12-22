import { createCommercialKbReader } from '@aihot/backend/studio/commercial-kb';
import { commercialKbQuery, type SeoGeoBoardResponse } from '@aihot/contracts/studio-seo-geo';
import { fakeApi, startWebServer } from '../apps/web/tests/web-server.ts';

export async function startCommercialKnowledgePreview(root: string, board: SeoGeoBoardResponse) {
  const base = '/api/admin/studio/seo-geo';
  const read = createCommercialKbReader(root), requests: string[] = [], writes: string[] = [];
  const api = fakeApi(async (url, _res, req) => {
    if (url.pathname.startsWith('/api/admin/') && req.method !== 'GET' && req.method !== 'HEAD') writes.push(url.pathname);
    if (url.pathname === '/api/admin/me') return {name:'Operator',csrf:'fixture',dev:false};
    if (url.pathname === base) return { ...board, view: url.searchParams.get('view') };
    if (url.pathname === base + '/commercial-kb') {
      requests.push(req.method!);
      return read(commercialKbQuery.parse(Object.fromEntries(url.searchParams)));
    }
    if (url.pathname.endsWith('/questions')) return { rows: [], options: { roles: [], dimensions: [], sources: [] } };
    if (url.pathname.endsWith('/recommendations')) return { rows: [], metrics: { adoptionRate:null, reasons:[] } };
    if (url.pathname.startsWith('/api/admin/studio/')) return { rows: [] };
  });
  const web = await startWebServer(api);
  return { web, requests, writes };
}
