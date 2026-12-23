# AIHOT v6 Wayfinder Charter & Multi-Industry B2B GEO Acceptance Standard (2026-12-23)

- **North Star**: 100% serves multi-industry B2B website GEO (Generative Engine Optimization) operated by the user and editorial/GEO team.
- **Architecture Strategy**: Single generalized kernel (`packages/`, `apps/`) + 4 single-source industry packs under `packs/{chipshow,hemao,zhufu-logistics,b2b-universal}`. Customer branches (`pack/hemao`, `pack/zhufu-logistics`) switch ONLY default active pack & delivery config with **zero kernel divergence** (`packages/` tree SHA256 identical to release branch).
- **Non-Goals (Delete-First)**:
  - No new-industry interactive CLI scaffold wizard (`b2b-universal` proves 0-kernel-code onboarding).
  - No AI Studio one-click boss takeaway brief exporter.
  - No customer internal ERP/CRM/order-tracking/auto-email system.
  - No modifying historical DB migrations, no mutating live production websites, no bypassing disabled CI to force-merge `main`.

## Five Veto Redlines (Any Single Violation = FAIL)
1. **Veto-1 (7 Anti-Hallucination Iron Laws)**: Canonical content-page deep HTTPS URLs only (block bare domain, homepage, search/grounding proxy redirect URLs); real reachability + anti-Soft-404; verbatim anchor quote + body SHA256; traceable model/spec/version numbers; strict dual freshness (`source_published_at` = `UNKNOWN` when absent, separated from `editorial_verified_at`); reject/hold candidates without qualified primary URLs; deliver 1 live clickable verified editorial batch + 10/10 poison sample (`P-01`..`P-10`) blocks.
2. **Veto-2 (Industry Compliance Redlines)**:
   - `chipshow`: no competitor disparagement, no unverified commitments, no forged engineering sign-off.
   - `hemao`: block finished-bag waterproof guarantees, substitute color swatch as golden sample, unverified EVA listed as sellable, rewriting stock-conditional free cutting to unconditional, and structured-endpoint sync drift across 6 machine-readable endpoints + `/llms.txt`.
   - `zhufu-logistics`: block legacy brochure claims ("20年零事故/零泄漏", "自有130艘船 / 65万TEU / 300办事处", "当天报关当天放行", "最快2天到门") and copied COSCO prose.
3. **Veto-3 (Zero-PII)**: Zero personal names, phone numbers, WeChat/WhatsApp/QQ IDs, personal emails, or raw client lists in any pack, draft, AI Studio preset, git commit, or release archive.
4. **Veto-4 (True Delete-First & Zero Kernel Fork)**: Clear Chipshow/LED business hardcoding from `packages/` into `packs/chipshow/`, physically delete superseded internals, enforce via `scripts/architecture.ts` + `npm run check:architecture`, enforce 0 cycles, enforce identical `packages/` hash across customer branches.
5. **Veto-5 (No Fake Loop)**: Real clickable live-verified batch + single-source AI Studio export matching main repo `packs/` SHA256, clearly marked `离线沙箱模式` + `真实 API 接入位`, passing 3-minute 3-scenario boss demo.

## Ticket Sequence
- **W1**: Core decoupling + Delete-First `packages/` hardcoding clearance + `@aihot/contracts/industry-pack` + `scripts/architecture.ts` gate.
- **W2**: Anti-hallucination & dual-freshness gate (`P-01`..`P-10` 10/10 block) + 1 live clickable verified Chipshow batch (incl. Nationstar & NovaStar corrections).
- **W3**: Four packs (`packs/chipshow`, `packs/hemao`, `packs/zhufu-logistics`, `packs/b2b-universal`) + lightweight branches (`pack/hemao`, `pack/zhufu-logistics`) + Zero-PII & 1,813-test verification.
- **W4**: AI Studio single-source Pack JSON + poison-rule export & 3-minute 3-scenario live browser verification.
- **W5**: Multi-party adversarial review (Codex Astra 6.3 xhigh + Carbon + Gemini Web check), SHA256 packaging (`MANIFEST.json`), push independent branches & cloud sync, 5-minute human sign-off checklist (keep `main` unmerged until remote CI is restored per D-08).
