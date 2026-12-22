export type DraftStatus = 'draft' | 'in_review' | 'approved';
export type StudioFigureLineage = {
  figureIndex: number; adoptedVersion: number; artifactId: string; assetId: string;
  sourceSha256: string; derivativeSha256: string;
} & (
  | { state: 'bound'; ocrPixelCjkClean: boolean; localPreviewPath: string }
  | { state: 'binding_changed'; ocrPixelCjkClean: null; localPreviewPath: null }
);
export type StudioDeliverablesSummary = {
  prose: { version: number; status: DraftStatus; approvedVersion: number | null; currentApproved: boolean };
  cover: { revision: number; candidateCount: number; selectedHash: string | null; state: 'adopted_confirmed' | 'adopted_unconfirmed' | 'none_confirmed' | 'none_unconfirmed' };
  figures: { configuredCount: number; boundVersion: number; items: StudioFigureLineage[] };
  bundle: { state: 'ready' | 'needs_approval' | 'needs_confirmation'; confirmedVersion: number | null; coverRevision: number };
  wordpress: { state: 'synced_current' | 'synced_stale' | 'pending_recovery' | 'mismatch' | 'blocked' | 'not_sent'; syncedVersion: number | null };
  social: { total: number; currentVersionCount: number; staleVersionCount: number };
};

export type ReviewObservationCategory = 'verify_source' | 'rewrite_candidate' | 'ui_operation' | 'specialist_check';
export type StudioCostStatus = 'none' | 'actual_only' | 'includes_estimate' | 'unspecified_basis' | 'unverified';
export type StudioCurrencyAmounts = { actual: string; estimated: string; unspecified: string; total: string };
export type StudioCostBucket = {
  byCurrency: Record<string, StudioCurrencyAmounts>;
  attemptCount: number;
  unverifiedAttempts: number;
  status: StudioCostStatus;
};
export type StudioSharedTaskCostBucket = StudioCostBucket & { siblingDraftCount: number };

export type StudioLedgerSummary = {
  units: {
    articles: { generated: number; adopted: number; deliveredWordpress: number; adoptedVersions: number[]; deliveredVersions: number[] };
    bundles: { confirmedVersions: number[]; confirmedCount: number; duplicateConfirmRequests: number };
    images: { candidateCovers: number; adoptedCovers: number; configuredFigures: number };
  };
  attempts: { total: number; generationAttempts: number };
  cases: { adopted: boolean; generatedUnadopted: boolean; billedFailedOrUnknownAttempts: number; partialRetryAttempts: number; duplicateDeliveryRequests: number };
  cost: {
    status: StudioCostStatus; unverifiedAttempts: number;
    exclusive: StudioCostBucket; sharedTask: StudioSharedTaskCostBucket; sharedPitch: StudioCostBucket;
  };
  timing: {
    wallClockMs: number; backgroundWaitMs: number; operatorReviewMinutes: number | null;
    specialistReviewRecorded: boolean; parallelOverlap: boolean;
    reviewMinutesByCategory?: Partial<Record<ReviewObservationCategory, number>>;
  };
};
