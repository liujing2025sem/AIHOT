import { z } from 'zod';

export const ROUTING_TIERS = [
  'S_DUAL_PRIORITY',
  'A_TASTE_NEWS',
  'B_COMMERCIAL_EVERGREEN',
  'C_WATCH_REFERENCE',
  'D_DROP_NOISE',
] as const;
export type RoutingTier = (typeof ROUTING_TIERS)[number];

export const ROUTING_FALLBACK_REASONS = [
  'T08_HARD_REJECT',
  'EXPIRED_OR_UNDATED_TASTE',
  'NEAR_S_BAND',
  'LOW_TASTE_MID_COMMERCIAL',
] as const;
export type RoutingFallbackReason = (typeof ROUTING_FALLBACK_REASONS)[number] | null;

export const D6_SUB_LEDGERS = ['D6-U', 'D6-D'] as const;
export type D6SubLedger = (typeof D6_SUB_LEDGERS)[number];

export const D6_NEWS_WINDOW_DAYS: Record<D6SubLedger, number> = {
  'D6-U': 30,
  'D6-D': 14,
};
export const D6_EVERGREEN_MAX_AGE_DAYS = 184 as const;

export const D6_SCORING_CALIBRATION = {
  calibration_status: 'PENDING_PHASE4_CALIBRATION',
  ticket_coord: 'D6.SCORING_CALIBRATION.tier_thresholds',
  uncalibrated_parameters: [
    'source_tier.T1',
    'source_tier.T1_5',
    'source_tier.T2',
    'understandFloor',
    'freshness_urgency.unknown_date_branch',
  ],
} as const;

export const routingTierSchema = z.enum(ROUTING_TIERS);
export const routingFallbackReasonSchema = z.enum(ROUTING_FALLBACK_REASONS).nullable();
export const d6SubLedgerSchema = z.enum(D6_SUB_LEDGERS);

export const tasteBasisSchema = z.object({
  content_type: z.enum([
    'product_launch',
    'tool_or_prompt',
    'research_paper',
    'industry_event',
    'opinion_analysis',
    'tutorial_explainer',
  ]).optional(),
  axes: z.object({
    sig: z.int().min(0).max(10),
    nov: z.int().min(0).max(10),
    cred: z.int().min(0).max(10),
    reson: z.int().min(0).max(10),
    act: z.int().min(0).max(10),
  }),
}).strict();
export type TasteBasis = z.infer<typeof tasteBasisSchema>;

export const commercialBasisSchema = z.object({
  buyer_pain_fit: z.union([z.literal(0), z.literal(5), z.literal(15), z.literal(25)]),
  competitor_gap_leverage: z.union([z.literal(0), z.literal(8), z.literal(18), z.literal(25)]),
  kb_truth_grounding: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(20)]),
  geo_citability_potential: z.union([z.literal(3), z.literal(9), z.literal(15)]),
  freshness_urgency: z.union([z.literal(0), z.literal(6), z.literal(8), z.literal(10), z.literal(15)]),
}).strict();
export type CommercialBasis = z.infer<typeof commercialBasisSchema>;

export type RoutingContext = {
  hardReject?: boolean;
  subLedger?: D6SubLedger;
  publishedAt?: string | null;
  ageDays?: number | null;
  anchorDate?: string;
};

export type RoutingMatchedRule =
  | 'STEP_1_HARD_REJECT_T08'
  | 'STEP_2_S_DUAL_PRIORITY'
  | 'STEP_3A_A_TASTE_NEWS'
  | 'STEP_3B_EXPIRED_OR_UNDATED_TASTE'
  | 'STEP_4A_STANDARD_B_EVERGREEN'
  | 'STEP_4B_NEAR_S_BAND_FALLBACK'
  | 'STEP_5A_STANDARD_C_WATCH'
  | 'STEP_5B_LOW_TASTE_MID_COMMERCIAL_FALLBACK'
  | 'STEP_6_D_DROP_NOISE_DEFAULT';

export type RoutingDecision = {
  routing_tier: RoutingTier;
  routing_fallback_reason: RoutingFallbackReason;
  matched_step: 1 | 2 | 3 | 4 | 5 | 6;
  matched_rule: RoutingMatchedRule;
};

export type SourceGrounding = 'public_verified' | 'labeled_scenario' | 'internal_only' | 'none';
export type EditorialValueInput = {
  taste: number;
  buyerPain: 'core' | 'related' | 'weak' | 'none';
  competitorGap: 'documented_vacancy' | 'missing_boundary' | 'covered' | 'generic';
  grounding: SourceGrounding;
  citability: 'multiple_blocks' | 'one_block' | 'narrative';
  subLedger?: D6SubLedger;
  publishedAt?: string | null;
  ageDays: number | null;
  recentPriority: boolean;
  existingPageGap: boolean;
  missingFirstPartyEvidence?: boolean;
  hardReject?: boolean;
  tasteBasis?: TasteBasis;
};

const painPoints = { core: 25, related: 15, weak: 5, none: 0 } as const;
const gapPoints = { documented_vacancy: 25, missing_boundary: 18, covered: 8, generic: 0 } as const;
const groundingPoints = { public_verified: 20, labeled_scenario: 12, internal_only: 5, none: 0 } as const;
const citationPoints = { multiple_blocks: 15, one_block: 9, narrative: 3 } as const;

export function diffCalendarDays(publishedAt: string, anchorDate: string): number {
  return Math.round((Date.parse(`${anchorDate}T00:00:00Z`) - Date.parse(`${publishedAt}T00:00:00Z`)) / 86_400_000);
}

function resolveAgeDays(ctx: RoutingContext): number | null {
  if (ctx.publishedAt === null) return null;
  if (ctx.ageDays !== undefined) return ctx.ageDays;
  return ctx.publishedAt && ctx.anchorDate ? diffCalendarDays(ctx.publishedAt, ctx.anchorDate) : null;
}

function urgency(input: EditorialValueInput): CommercialBasis['freshness_urgency'] {
  const age = input.publishedAt === null ? null : input.ageDays;
  if (age === null || age < 0) return 0;
  if (age <= 30) return input.recentPriority ? 15 : 10;
  if (age <= 90) return 10;
  if (age <= D6_EVERGREEN_MAX_AGE_DAYS) return 6;
  return input.existingPageGap ? 8 : 0;
}

/**
 * Commander SCHEMA-SPEC-v1.0 Ruling 1: Deterministic 6-step First-Match Short-Circuit Ladder.
 * Covers all 16 cells of [0..100] x [0..100] with zero overlap and zero gaps.
 */
export function routeEditorialValue(taste: number, commercial: number, ctx: RoutingContext = {}): RoutingDecision {
  if (ctx.hardReject) {
    return { routing_tier: 'D_DROP_NOISE', routing_fallback_reason: 'T08_HARD_REJECT', matched_step: 1, matched_rule: 'STEP_1_HARD_REJECT_T08' };
  }
  if (taste >= 75 && commercial >= 70) {
    return { routing_tier: 'S_DUAL_PRIORITY', routing_fallback_reason: null, matched_step: 2, matched_rule: 'STEP_2_S_DUAL_PRIORITY' };
  }
  if (taste >= 70 && commercial < 70) {
    const age = resolveAgeDays(ctx);
    const maxWindow = D6_NEWS_WINDOW_DAYS[ctx.subLedger ?? 'D6-U'];
    const withinWindow = ctx.publishedAt !== null && age !== null && age >= 0 && age <= maxWindow;
    return withinWindow
      ? { routing_tier: 'A_TASTE_NEWS', routing_fallback_reason: null, matched_step: 3, matched_rule: 'STEP_3A_A_TASTE_NEWS' }
      : { routing_tier: 'C_WATCH_REFERENCE', routing_fallback_reason: 'EXPIRED_OR_UNDATED_TASTE', matched_step: 3, matched_rule: 'STEP_3B_EXPIRED_OR_UNDATED_TASTE' };
  }
  if (taste < 70 && commercial >= 75) {
    return { routing_tier: 'B_COMMERCIAL_EVERGREEN', routing_fallback_reason: null, matched_step: 4, matched_rule: 'STEP_4A_STANDARD_B_EVERGREEN' };
  }
  if (taste >= 70 && taste < 75 && commercial >= 70) {
    return { routing_tier: 'B_COMMERCIAL_EVERGREEN', routing_fallback_reason: 'NEAR_S_BAND', matched_step: 4, matched_rule: 'STEP_4B_NEAR_S_BAND_FALLBACK' };
  }
  if ((taste >= 50 && taste < 70) || (commercial >= 50 && commercial < 70)) {
    return { routing_tier: 'C_WATCH_REFERENCE', routing_fallback_reason: null, matched_step: 5, matched_rule: 'STEP_5A_STANDARD_C_WATCH' };
  }
  if (taste < 50 && commercial >= 70 && commercial < 75) {
    return { routing_tier: 'C_WATCH_REFERENCE', routing_fallback_reason: 'LOW_TASTE_MID_COMMERCIAL', matched_step: 5, matched_rule: 'STEP_5B_LOW_TASTE_MID_COMMERCIAL_FALLBACK' };
  }
  return { routing_tier: 'D_DROP_NOISE', routing_fallback_reason: null, matched_step: 6, matched_rule: 'STEP_6_D_DROP_NOISE_DEFAULT' };
}

export function classifyNewsWindowBucket(
  subLedger: D6SubLedger,
  publishedAt: string | null,
  ageDays: number | null,
): string | null {
  if (publishedAt === null || ageDays === null || ageDays < 0) return null;
  const briefMax = D6_NEWS_WINDOW_DAYS[subLedger];
  if (ageDays <= briefMax) return `within_${briefMax}d_brief_eligible`;
  if (ageDays <= D6_EVERGREEN_MAX_AGE_DAYS) return `${briefMax + 1}_to_${D6_EVERGREEN_MAX_AGE_DAYS}d_evergreen`;
  return `gt_${D6_EVERGREEN_MAX_AGE_DAYS}d_archive`;
}

export function scoreEditorialValue(input: EditorialValueInput) {
  const grounding: SourceGrounding = input.missingFirstPartyEvidence && input.grounding !== 'none' ? 'internal_only' : input.grounding;
  const commercial_basis: CommercialBasis = {
    buyer_pain_fit: painPoints[input.buyerPain],
    competitor_gap_leverage: gapPoints[input.competitorGap],
    kb_truth_grounding: groundingPoints[grounding],
    geo_citability_potential: citationPoints[input.citability],
    freshness_urgency: urgency(input),
  };
  const commercialScore =
    commercial_basis.buyer_pain_fit
    + commercial_basis.competitor_gap_leverage
    + commercial_basis.kb_truth_grounding
    + commercial_basis.geo_citability_potential
    + commercial_basis.freshness_urgency;
  const decision = routeEditorialValue(input.taste, commercialScore, {
    hardReject: input.hardReject,
    subLedger: input.subLedger,
    publishedAt: input.publishedAt,
    ageDays: input.ageDays,
  });
  const needsFirstParty = grounding === 'internal_only' || grounding === 'none' || Boolean(input.missingFirstPartyEvidence);
  const evidenceGate = needsFirstParty
    ? 'NEEDS_FIRST_PARTY_EVIDENCE'
    : grounding === 'labeled_scenario'
      ? 'LABEL_ASSUMPTIONS'
      : 'PUBLIC_SOURCE_VERIFIED';
  const recordStatus = commercial_basis.kb_truth_grounding === 5
    ? 'NEEDS_FIRST_PARTY_EVIDENCE'
    : decision.routing_tier === 'S_DUAL_PRIORITY' && needsFirstParty
      ? 'HOLD'
      : 'ACTIVE';
  return {
    tasteScore: input.taste,
    commercialScore,
    dimensions: commercial_basis,
    commercial_basis,
    ...(input.tasteBasis ? { taste_basis: input.tasteBasis } : {}),
    routingTier: decision.routing_tier,
    routingFallbackReason: decision.routing_fallback_reason,
    matchedStep: decision.matched_step,
    matchedRule: decision.matched_rule,
    evidenceGate,
    recordStatus,
    calibrationStatus: D6_SCORING_CALIBRATION.calibration_status,
  } as const;
}

export function buildRoutingProofMatrix16() {
  const bands = [
    { band: '<50', sample: 45 },
    { band: '50..69', sample: 60 },
    { band: '70..74', sample: 72 },
    { band: '>=75', sample: 80 },
  ] as const;
  return bands.flatMap(t => bands.map(c => {
    const fresh = routeEditorialValue(t.sample, c.sample, { subLedger: 'D6-U', publishedAt: '2026-11-20', ageDays: 4 });
    const expired = routeEditorialValue(t.sample, c.sample, { subLedger: 'D6-U', publishedAt: null, ageDays: null });
    return {
      taste_band: t.band,
      commercial_band: c.band,
      sample_taste: t.sample,
      sample_commercial: c.sample,
      fresh_dated: fresh,
      expired_or_undated: expired,
    };
  }));
}
