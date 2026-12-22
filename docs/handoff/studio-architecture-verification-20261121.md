# Studio architecture verification

Round 2 is uncommitted on `codex/astra-arch-complete-20261121` at `4457dbe`. The coordinator verified the Round 1 production build, 479 standalone tests and 83 live Edge Studio tests on the host. The table records verification of the Round 2 files.

## Round 2 verification

| Check | Result |
|---|---|
| `npx tsc -p` for contracts, backend, API, worker, tests, modules and web | All seven passed in that order |
| Four required standalone suites | 31 passed, 0 failed. Reviewed HTML 4, brief selection 12, ledger 8, writing policy 7 |
| Static architecture checks | 12 passed, 0 failed on the sandbox-compatible rerun, including the HTTP-only web boundary |
| `git diff --check main` and `git diff --check 4457dbe` | Both passed |
| Round 2 host build, Edge and Impeccable | Awaiting coordinator verification. The browser regressions cover manuscript contrast under a dark OS and disclosure state after an unused candidate is removed |
| PostgreSQL integration | Pending a database-backed run. The route test exercises both pitch associations, exact receipt membership and a JSON-null figures field |

On sandbox Node 26.13.1 the requested architecture command selected the database test despite its negative name filter. The standalone preload points PostgreSQL at an unreachable port. Two other tests hit `spawnSync git EPERM` when Node opened child pipes. The rerun added `--test-skip-pattern="every table and column"` and a temporary preload that redirected the real `git ls-files` stdout to a file. It retained all 12 static tests and their original assertions.

## Added production lines

| Comparison base | Physical added TS/TSX | Effective runtime additions | Defense | Main | Defense / main |
|---|---:|---:|---:|---:|---:|
| `76392e3` (main) | 716 | 514 | 64 | 450 | 64/450 = 14.2222% |
| `4457dbe` (PR #35) | 590 | 411 | 53 | 358 | 53/358 = 14.8045% |

These local counts include untracked production files. The denominator is effective additions minus defense. The worktree count takes added TS/TSX lines from zero-context diffs, strips imports, erased types and comments, excludes lines without word characters, and cancels matching removals within the same file after whitespace normalization. Tests, docs and CSS are outside the count.

Each line below is charged once. Defense covers input validation, sanitization, missing-data guards, request failures and cancellation, and preserving editor or configuration state. Event eligibility, deduplication, delivery status, receipt aggregation and elapsed-time arithmetic are business logic. The independent Round 1 audit reported 19.27%. Its line assignments were unavailable for comparison, so reproducing that audit's before-and-after ratio remains a host verification item.

| Production file | Defense lines against both bases unless qualified |
|---|---|
| `apps/api/src/routes/admin-studio-brief.ts` | 8–11, 16 |
| `apps/web/app/features/admin/draft-covers.tsx` | 71, 73, 119, 142 |
| `apps/web/app/features/admin/toast.tsx` | 21 against main |
| `apps/web/app/routes/admin/channels.tsx` | 31–34 against main |
| `apps/web/app/routes/admin/source.tsx` | 46–47, 51, 54, 307 against main |
| `apps/web/app/routes/admin/studio-draft.tsx` | 338, 360, 371, 514–516, 670, 679. Against main, also 495 |
| `apps/web/app/routes/admin/studio.tsx` | 118, 131–134, 137, 139, 143–144, 146–148, 151, 187, 208 |
| `packages/backend/src/studio/studio-brief-inspection.ts` | 58–59 |
| `packages/backend/src/studio/studio-ledger.ts` | 57–59, 93, 97–98, 109, 113–114, 132–133, 139, 170, 176, 211, 218 |
| `packages/backend/src/studio/studio-reviewed-html.ts` | 19–20, 29 |

## Working-tree file inventory

These are the 36 modified or new files relative to `4457dbe`.

| Files | Change |
|---|---|
| `packages/contracts/src/studio-ledger.ts`, `packages/contracts/src/studio-handoff.ts` | Define artifact and accounting summaries, language-neutral cost status, and the shared brief inspection, issue and duplicate types |
| `packages/backend/src/studio/studio-ledger.ts` | Computes deliverables from stored inputs. Reads attempts for the task, draft, fragments, revisions and associated pitch in one repeatable-read snapshot. Includes pre-task activity in wall time and handles JSON-null figures |
| `packages/backend/src/studio/studio.ts`, `packages/backend/src/audit.ts` | Read the draft, material, history and review state on the caller's connection. Submit independent draft reads together and use the operator-facing model and materials labels |
| `packages/backend/src/studio/studio-wordpress.ts` | Submits independent version and receipt reads together and renders delivered English through the shared renderer |
| `apps/api/src/routes/admin-studio.ts` | Serves the private ledger endpoint and includes both summaries in draft detail |
| `apps/web/app/routes/admin/studio-draft.tsx` | Preserves the English editor across source and Chinese views, labels saved previews, and renders artifact versions and localized accounting. Optional summaries support existing HTTP fixtures that omit them |
| `packages/backend/src/studio/studio-reviewed-html.ts` | Renders indented HTML blocks at the margin while preserving fenced examples and approved table/list attributes |
| `apps/web/app/features/admin/draft-covers.tsx`, `apps/web/app/features/admin/original-workbench.css`, `apps/web/app/components/ui/primitives/checkbox.tsx` | Initializes the upload drawer on first load and updates it on explicit adoption. Keeps the manuscript readable on white and applies the control-border and responsive editor styles |
| `apps/web/app/components/shell/nav.ts`, `apps/web/app/features/studio/StudioRail.tsx` | Aligns destinations and labels. The compact rail uses two columns below the small breakpoint |
| `apps/web/app/routes/admin/workbench.tsx`, `apps/web/app/routes/admin/studio-material.tsx`, `apps/web/app/routes/admin/studio-pitch.tsx`, `apps/web/app/routes/admin/studio-planning.tsx`, `apps/web/app/routes/admin/channels.tsx` | Updates Chipshow page titles, saved buyer-question actions, the materials return link and the accessible model connection label |
| `packages/backend/src/studio/studio-brief-inspection.ts`, `packages/backend/src/studio/studio-brief.ts`, `apps/api/src/routes/admin-studio-brief.ts` | Share eligibility and event grouping between inspection and composition. Only rows without issues enter the event list. The route validates the selection and returns its read-only inspection |
| `apps/web/app/routes/admin/studio.tsx`, `apps/web/app/features/admin/publishing.tsx` | Uses the shared inspection type, cancels superseded reads, displays per-material issues, and creates offline Agent tasks for 1–12 complete materials. Improves review and filter control borders |
| `tests/studio-reviewed-html.standalone.test.ts`, `tests/studio-ledger.standalone.test.ts` | Verify exact block and fenced HTML, sanitization, the production evaluator's three change scenarios, costs, overlapping intervals and pre-task timing |
| `tests/studio-brief.standalone.test.ts`, `tests/studio-brief.test.ts` | Verify returned event membership, eligibility messages, the private inspection API and read-only behavior |
| `tests/studio.test.ts` | Exercises authentication, missing drafts, detail/report parity, both pitch receipt associations, JSON-null figures and similar IDs |
| `apps/web/tests/studio-review-workbench.test.ts`, `apps/web/tests/studio-manual-delivery.test.ts` | Supply reviewed HTML through the fixture API. Cover unsaved edits, returned versions, dark-OS contrast, and the drawer after uploading and removing an unused candidate |
| `apps/web/tests/studio-shell.test.ts`, `apps/web/tests/studio-planning.test.ts` | Verify buyer-question navigation, brief inspection and offline task creation |
| `GLOSSARY.md`, `docs/studio-brief-selection-inspection-20261113.md`, `docs/handoff/studio-architecture-verification-20261121.md` | Record selection vocabulary, acceptance paths and verification results |

Duplicate-request counts come from recorded audit entries. Costs for a shared generation task can appear on each sibling draft's report.
