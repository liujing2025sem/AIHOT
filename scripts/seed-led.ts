// Original install command retained for deployments that register only the paused pilot sources.
import { closeDb } from '@aihot/backend/db';
import { seedPilotSources } from './seed.ts';

try {
  await seedPilotSources();
} finally {
  await closeDb();
}
