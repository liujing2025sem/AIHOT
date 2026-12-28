import { defineWebModule } from '@aihot/web/modules';
import { roomPath } from './review.ts';
import { radarPath } from './module.ts';

export default defineWebModule({
  name: 'horizon',
  admin: {
    primary: [{ to: radarPath, label: '新闻雷达', count: 'horizon', icon: 'radar' }],
    studioReviews: [{ to: roomPath, label: '稿件盲评', icon: 'compare' }],
    workbench: () => import('./web/overview.tsx'),
  },
});
