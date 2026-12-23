import { ACTIVE_PACK } from '@aihot/site/pack';
import { z } from 'zod';

export const geoPersonaConstraintSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(2).max(120),
  terms: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
}).strict();

export const geoPersonaSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/),
  nameZh: z.string().min(2).max(80),
  roleLabel: z.string().min(2).max(80),
  regionLabel: z.string().min(2).max(80),
  operatingContextEn: z.string().min(20).max(600),
  budgetAndTariffEn: z.string().min(10).max(300),
  complianceStandards: z.array(z.string().min(2).max(80)).min(1).max(8),
  mandatoryConditions: z.array(geoPersonaConstraintSchema).min(2).max(8),
  fanOutPromptsEn: z.array(z.string().min(10).max(240)).min(2).max(6),
}).strict();

export const geoPersonaListSchema = z.array(geoPersonaSchema).min(1).max(8);
export const saveGeoPersonasCommand = z.union([
  z.object({ reset: z.literal(true) }).strict(),
  z.object({ personas: geoPersonaListSchema }).strict(),
]);
export type GeoPersona = z.infer<typeof geoPersonaSchema>;

export const PACK_DEFAULT_GEO_PERSONAS: readonly GeoPersona[] = ACTIVE_PACK.slot2Strategy.defaultGeoPersonas.map(p => ({
  ...p,
  complianceStandards: [...p.complianceStandards],
  mandatoryConditions: p.mandatoryConditions.map(c => ({ ...c, terms: [...c.terms] })),
  fanOutPromptsEn: [...p.fanOutPromptsEn],
}));

export const CHIPSHOW_DEFAULT_GEO_PERSONAS = PACK_DEFAULT_GEO_PERSONAS;
