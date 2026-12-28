import { defineModule } from '@aihot/contracts/modules';

export default defineModule({
  name: 'geo-hub',
  pages: [
    { path: 'hub', file: 'web/hub-index.tsx', id: 'geo-hub-index' },
    ...['ar', 'de', 'es', 'fr', 'ja', 'ko', 'pt-br', 'vi', 'zh-cn', 'zh-tw'].map((locale) => ({
      path: `hub/${locale}`,
      file: 'web/hub-index.tsx',
      id: `geo-hub-l10n-${locale}`,
    })),
    { path: 'hub/:locale/:slug', file: 'web/hub-article.tsx', id: 'geo-hub-l10n-article' },
    { path: 'hub/:slug', file: 'web/hub-article.tsx', id: 'geo-hub-article' },
  ],
  adminPages: [{ path: 'admin/geo-hub', file: 'web/hub-admin.tsx', id: 'geo-hub-admin' }],
  apiPaths: [/^\/api\/v1\/hub(?:\/|$)/, /^\/api\/v1\/agent\/hub(?:\/|$)/, /^\/api\/admin\/geo-hub(?:\/|$)/, /^\/hub-sitemap\.xml$/, /^\/llms-full\.txt$/],
});
