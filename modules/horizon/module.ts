import { defineModule } from '@aihot/contracts/modules';

export const radarPath = '/admin/horizon';
export const apiPath = '/api/admin/horizon';

export default defineModule({
  name: 'horizon',
  adminPages: [
    { path: 'admin/horizon', file: 'web/radar.tsx', id: 'horizon-radar' },
    { path: 'admin/blind-review', file: 'web/blind-review.tsx', id: 'horizon-blind-review' },
  ],
});
