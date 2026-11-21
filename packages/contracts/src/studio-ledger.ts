export type DraftStatus = 'draft' | 'in_review' | 'approved';
export type StudioDeliverablesSummary = {
  prose: { version: number; status: DraftStatus; approvedVersion: number | null; currentApproved: boolean };
  cover: { revision: number; candidateCount: number; selectedHash: string | null; state: 'adopted_confirmed' | 'adopted_unconfirmed' | 'none_confirmed' | 'none_unconfirmed' };
  figures: { configuredCount: number; boundVersion: number };
  bundle: { state: 'ready' | 'needs_approval' | 'needs_confirmation'; confirmedVersion: number | null; coverRevision: number };
  wordpress: { state: 'synced_current' | 'synced_stale' | 'pending_recovery' | 'mismatch' | 'blocked' | 'not_sent'; syncedVersion: number | null };
  social: { total: number; currentVersionCount: number; staleVersionCount: number };
};

export type StudioLedgerSummary = {
  units: {
    articles: { generated: number; adopted: number; deliveredWordpress: number; adoptedVersions: number[]; deliveredVersions: number[] };
    bundles: { confirmedVersions: number[]; confirmedCount: number; duplicateConfirmRequests: number };
    images: { candidateCovers: number; adoptedCovers: number; configuredFigures: number };
  };
  attempts: { total: number; generationAttempts: number };
  cases: { adopted: boolean; generatedUnadopted: boolean; billedFailedOrUnknownAttempts: number; partialRetryAttempts: number; duplicateDeliveryRequests: number };
  cost: { byCurrency: Record<string, { actual: string; estimated: string; total: string }>; unverifiedAttempts: number; status: 'none' | 'unverified' | 'verified' };
  timing: { wallClockMs: number; backgroundWaitMs: number; operatorReviewMinutes: number | null; specialistReviewRecorded: boolean; parallelOverlap: boolean };
};
