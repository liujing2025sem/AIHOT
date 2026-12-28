import { z } from 'zod';

export const PERSONA_IDS = ['buyer', 'engineer', 'marketing_operator'] as const;
export const PERSONA_DIMENSIONS = [
  'evidence_quality',
  'answer_usefulness',
  'task_completion',
  'reversibility',
  'human_care',
] as const;
export const EPISTEMIC_STATES = ['proxy', 'unknown', 'human_confirmed'] as const;
export const SCORECARD_STATES = ['not_measured', 'proxy_only', 'observed'] as const;
export const SCORECARD_GATES = ['pass', 'review', 'blocked'] as const;

export type PersonaId = (typeof PERSONA_IDS)[number];
export type PersonaDimension = (typeof PERSONA_DIMENSIONS)[number];
export type EpistemicState = (typeof EPISTEMIC_STATES)[number];
export type ScorecardState = (typeof SCORECARD_STATES)[number];
export type ScorecardGate = (typeof SCORECARD_GATES)[number];

const personaWeights: Record<PersonaId, Record<PersonaDimension, number>> = {
  buyer: { evidence_quality: 25, answer_usefulness: 15, task_completion: 15, reversibility: 25, human_care: 20 },
  engineer: { evidence_quality: 30, answer_usefulness: 15, task_completion: 30, reversibility: 15, human_care: 10 },
  marketing_operator: { evidence_quality: 15, answer_usefulness: 25, task_completion: 25, reversibility: 15, human_care: 20 },
};

export const personaDimensionSchema = z.object({
  id: z.enum(PERSONA_DIMENSIONS),
  score: z.number().min(0).max(100).nullable(),
  state: z.enum(EPISTEMIC_STATES),
  applicability: z.enum(['required', 'not_applicable']),
  evidenceIds: z.array(z.string().min(1)).max(20),
  sampleSize: z.number().int().nonnegative(),
  confidence: z.number().min(0).max(1).nullable(),
}).strict();

export const personaScorecardSchema = z.object({
  schemaVersion: z.literal('persona-scorecard.v1'),
  personaId: z.enum(PERSONA_IDS),
  taskId: z.string().min(1),
  recordedAt: z.string().datetime(),
  dimensions: z.array(personaDimensionSchema).length(PERSONA_DIMENSIONS.length),
  weightedScore: z.number().min(0).max(100).nullable(),
  effectiveScore: z.number().min(0).max(100).nullable(),
  coverage: z.number().min(0).max(1),
  state: z.enum(SCORECARD_STATES),
  gate: z.enum(SCORECARD_GATES),
  source: z.enum(['deterministic_audit', 'human_review', 'observed_outcome']),
  scoringVersion: z.literal('persona-scorecard.v1'),
}).strict();

export type PersonaDimensionObservation = z.infer<typeof personaDimensionSchema>;
export type PersonaScorecard = z.infer<typeof personaScorecardSchema>;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function hasRequiredEvidence(dimension: PersonaDimensionObservation): boolean {
  return dimension.applicability === 'not_applicable'
    || (dimension.score !== null && dimension.state !== 'unknown' && dimension.evidenceIds.length > 0);
}

export function scorePersonaExperience(input: {
  personaId: PersonaId;
  taskId: string;
  recordedAt: string;
  dimensions: PersonaDimensionObservation[];
  source: PersonaScorecard['source'];
  gate?: ScorecardGate;
}): PersonaScorecard {
  const parsed = personaScorecardSchema.partial({ weightedScore: true, effectiveScore: true, coverage: true, state: true, gate: true, scoringVersion: true }).parse({
    ...input,
    schemaVersion: 'persona-scorecard.v1',
    weightedScore: null,
    effectiveScore: null,
    coverage: 0,
    state: 'not_measured',
    gate: input.gate ?? 'review',
    scoringVersion: 'persona-scorecard.v1',
  });
  const dimensions = parsed.dimensions;
  const applicable = dimensions.filter((dimension) => dimension.applicability === 'required');
  const observed = applicable.filter(hasRequiredEvidence);
  const coverage = applicable.length === 0 ? 1 : observed.length / applicable.length;
  const complete = observed.length === applicable.length;
  const weights = personaWeights[parsed.personaId];
  const weightedScore = complete
    ? round(dimensions.reduce((sum, dimension) => sum + (dimension.applicability === 'not_applicable' ? 0 : (dimension.score ?? 0) * weights[dimension.id] / 100), 0))
    : null;
  const effectiveScore = weightedScore === null ? null : parsed.gate === 'blocked' ? 0 : parsed.gate === 'review' ? Math.min(78, weightedScore) : weightedScore;
  return personaScorecardSchema.parse({
    ...parsed,
    weightedScore,
    effectiveScore,
    coverage: round(coverage),
    state: complete ? (parsed.source === 'human_review' || parsed.source === 'observed_outcome' ? 'observed' : 'proxy_only') : 'not_measured',
  });
}

export function personaWeighting(personaId: PersonaId): Record<PersonaDimension, number> {
  return { ...personaWeights[personaId] };
}
