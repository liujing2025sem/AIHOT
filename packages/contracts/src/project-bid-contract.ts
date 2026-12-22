import { z } from 'zod';
import { type NoticeVersions, noticeVersionsSchema, PROJECT_REQUIREMENT_CATEGORIES, type ProjectRequirementCategory } from './tender-notice.ts';
export { PROJECT_REQUIREMENT_CATEGORIES, type ProjectRequirementCategory } from './tender-notice.ts';
import { MATERIAL_REUSE_MODES, VERIFICATION_STATUSES, evidenceIdentitySchema } from './d6-bridge.ts';

export const PROJECT_BID_RULES_VERSION = 'bid-material-check/v1' as const;

export const PROJECT_JURISDICTIONS = ['US', 'CA', 'US_CA', 'EU', 'UK', 'EU_UK', 'GLOBAL', 'UNKNOWN'] as const;
export type ProjectJurisdiction = (typeof PROJECT_JURISDICTIONS)[number];

export const PROJECT_SCENARIOS = [
  'roadway_vms',
  'outdoor_dooh',
  'commercial_indoor',
  'stadium_rental',
  'unknown',
] as const;
export type ProjectScenario = (typeof PROJECT_SCENARIOS)[number];

export const PROJECT_MOUNTING_TYPES = [
  'fixed_installation',
  'standalone_apparatus',
  'retrofit_existing_structure',
  'unknown',
] as const;
export type ProjectMountingType = (typeof PROJECT_MOUNTING_TYPES)[number];

export const projectCardSchema=z.object({
  id:z.string().trim().min(1).max(200),kind:z.enum(['reply','replacement']),title:z.string().max(300),
  evidenceIds:z.array(z.string().max(200)).max(40),
});
export type ProjectCard=z.infer<typeof projectCardSchema>;
export const projectContextInputSchema = z.object({
  tenderNoticeVersions: noticeVersionsSchema.optional(),
  knowledgeCards:z.array(projectCardSchema).max(80).optional(),
  replyCardId: z.string().trim().min(1).max(200).optional(),
  replacementCardId: z.string().trim().min(1).max(200).optional(),
  projectRef: z.string().trim().max(260).nullable().optional(),
  lotRef: z.string().trim().max(200).nullable().optional(),
  jurisdiction: z.enum(PROJECT_JURISDICTIONS).nullable().optional(),
  scenario: z.enum(PROJECT_SCENARIOS).nullable().optional(),
  mountingType: z.enum(PROJECT_MOUNTING_TYPES).nullable().optional(),
  proposedSeries: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  proposedModel: z.string().trim().max(120).nullable().optional(),
  displaySizeSqm: z.number().positive().max(100_000).nullable().optional(),
  dimensionsLabel: z.string().trim().max(120).nullable().optional(),
  requestedStandards: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
  supplyVoltageSpec: z.string().trim().max(120).nullable().optional(),
  serviceAccessSide: z.enum(['front', 'rear', 'front_and_rear', 'unknown']).nullable().optional(),
  tenderRevision: z.string().trim().max(200).nullable().optional(),
  submissionDeadline: z.string().trim().max(200).nullable().optional(),
  clarificationDeadline: z.string().trim().max(200).nullable().optional(),
  addendumUpdatedAt: z.string().trim().max(64).nullable().optional(),
  addendumAffectedCategories: z.array(z.enum(PROJECT_REQUIREMENT_CATEGORIES)).max(9).optional(),
  addendumSummary: z.string().trim().max(400).nullable().optional(),
  requiresLocalStock: z.boolean().nullable().optional(),
  ntcipRequiredVersion: z.string().trim().max(80).nullable().optional(),
  ntcipRequiredFeatures: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
}).strict();

export const boundProjectMaterialSchema = z.object({
  id: z.string().trim().min(1).max(120),
  category: z.enum(PROJECT_REQUIREMENT_CATEGORIES),
  title: z.string().trim().min(1).max(300),
  evidenceIdentity: evidenceIdentitySchema,
  verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
  sourceUrl: z.string().trim().max(2000).nullable().optional(),
  publisher: z.string().trim().max(240).nullable().optional(),
  reuseMode: z.enum(MATERIAL_REUSE_MODES).optional(),
  attributionNote: z.string().trim().max(500).nullable().optional(),
  coveredModels: z.array(z.string().trim().min(1).max(120)).max(24).optional(),
  standardCode: z.string().trim().max(120).nullable().optional(),
  standardEdition: z.string().trim().max(120).nullable().optional(),
  performanceClasses: z.array(z.string().trim().min(1).max(40)).max(16).optional(),
  ulListingKind: z.enum(['component_recognition_ru', 'full_display_listing', 'unverified']).nullable().optional(),
  ulJurisdictionScope: z.enum(['US', 'CA', 'US_CA', 'UNKNOWN']).nullable().optional(),
  emcScope: z.enum(['apparatus_only', 'fixed_installation_documented', 'unverified']).nullable().optional(),
  ntcipSupportedFeatures: z.array(z.string().trim().min(1).max(160)).max(32).optional(),
  hasControllerTestEvidence: z.boolean().optional(),
  includesPeakAndTypicalPower: z.boolean().optional(),
  voltageGridScope: z.enum(['US_60HZ', 'EU_50HZ', 'DUAL', 'UNKNOWN']).nullable().optional(),
  includesClearanceDimensions: z.boolean().optional(),
  separatesCabinetWeightFromPeStamp: z.boolean().optional(),
  verifiedAt: z.string().trim().max(64).nullable().optional(),
  conflictsWithTender: z.boolean().optional(),
  conflictDetail: z.string().trim().max(400).nullable().optional(),
  articleId: z.string().trim().min(1).max(120).nullable().optional(),
  articleRevision: z.number().int().positive().nullable().optional(),
}).strict();

// Callers can pass immutable lists of requirements without freezing the parsed draft.
type ReadonlyStringLists<T> = {
  [K in keyof T]: NonNullable<T[K]> extends string[] ? Readonly<T[K]> : T[K];
};
export type ProjectContextInput = ReadonlyStringLists<z.infer<typeof projectContextInputSchema>>;
export type BoundProjectMaterial = ReadonlyStringLists<z.infer<typeof boundProjectMaterialSchema>>;

export type ProjectBidCheckInput = {
  context?: ProjectContextInput | null;
  materials?: readonly BoundProjectMaterial[];
  rulesVersion?: string;
};

export type BidEvaluationTier =
  | 'no_project_context'
  | 'requirements_without_materials'
  | 'requirements_with_materials';

export type RequirementApplicability = 'applicable' | 'not_applicable' | 'unknown';
export type RequirementEvidenceStatus = 'covered' | 'missing' | 'conflicting' | 'needs_review';
export type RequirementActionBucket = 'resolve_before_submittal' | 'owner_confirm' | 'ready' | 'not_applicable';

export type ProjectRequirementEvaluation = {
  id: ProjectRequirementCategory;
  labelZh: string;
  labelEn: string;
  applicability: RequirementApplicability;
  applicabilityReasonZh: string;
  applicabilityReasonEn: string;
  evidence: RequirementEvidenceStatus | null;
  actionBucket: RequirementActionBucket;
  detailZh: string;
  detailEn: string;
  addendumFlagged: boolean;
  matchedMaterialIds: string[];
  missingDoc: string;
  missingDocEn: string;
  blockedStep: string;
  blockedStepEn: string;
  askWhom: string;
  askWhomEn: string;
  deadline: string;
  deadlineEn: string;
  rfiQuestionEn: string;
  priority: number;
};

export type ProjectBidGap = {
  id: ProjectRequirementCategory;
  missingDoc: string;
  blockedStep: string;
  askWhom: string;
  deadline: string;
  reason: string;
};

export type ProjectBidCounts = {
  resolveBeforeSubmittal: number;
  ownerConfirm: number;
  ready: number;
  notApplicable: number;
};

export type ProjectBidMaterialCheck = {
  tenderNoticeVersions?: NoticeVersions;
  knowledgeCards?: ProjectCard[];
  replyCardId?: string;
  replacementCardId?: string;
  rulesVersion: typeof PROJECT_BID_RULES_VERSION;
  tier: BidEvaluationTier;
  tierNoteZh: string;
  tierNoteEn: string;
  projectRef: string | null;
  jurisdiction: ProjectJurisdiction;
  scenario: ProjectScenario;
  addendumAlertZh: string | null;
  counts: ProjectBidCounts;
  items: ProjectRequirementEvaluation[];
  topGaps: ProjectBidGap[];
};
