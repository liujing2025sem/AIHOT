import { BookOpenText } from 'lucide-react';
import { defineWebModule } from '@aihot/web/modules';

export default defineWebModule({
  name: 'geo-hub',
  sidebar: {
    section: '内容',
    items: [
      {
        to: '/hub',
        label: '工程知识库',
        icon: ({ size = 18 }) => <BookOpenText size={size} aria-hidden="true" />,
      },
    ],
  },
  admin: {
    primary: [{ to: '/admin/geo-hub', label: 'GEO 知识库', count: 'geoHub', icon: 'guide' }],
    workbench: () => import('./web/hub-workbench-widget.tsx'),
  },
});
