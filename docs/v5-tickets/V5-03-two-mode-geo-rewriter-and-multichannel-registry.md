# V5-03 · 双模式 GEO 改写与多渠道登记

**Turn 3 第三张工单。** 运营在原稿内选择改写方向，看逐段证据差异，采纳后按同一批准版本导出，并分别核对官网与站外去向。接收 [V5-01](V5-01-citation-radar-and-offsite-seeding.md) 的题号或 [V5-02](V5-02-audit-18-4part-remediator.md) 的审计项，也能从已有稿独立开始。

## 一次审稿，两种处理

| 入口 | 允许变化 | 必须守住 |
|---|---|---|
| `BRAND_RESTRUCTURE` · GEO 品牌提纯重构 | 将已有答案前置，重排买家问题、证据与限制，保留未选段 | 锁定叙事、主体、型号、参数、单位、来源和适用条件 |
| `FAITHFUL_TRANSLATION` · 忠实多语改写 | 对齐原段与目标语候选，调整表达，可查看中文回译 | 段序、否定、上下限、标配/选配和区域逐段相符。网站多语交 CSM，中文不进公开英文 Blog |

1. 选择版本和段落。重构模式用已核答案与证据片段生成候选顺序，忠实模式对齐粘贴的 CSM 译稿，缺译文返回待译清单。零模型时两路仍能预览差异。旧 `request_revision` 会由 worker 直接写回新草稿版本，不能作为预览。只有用户明确选择正式修订时才走原 `/review` 动作、[回执](../../packages/backend/src/providers/receipts.ts) 和预算，不扩展 `generateWrite` 枚举。
2. 沿用 `POST /api/admin/studio/seo-geo/v4/:site/content/check` 的 [`checkWrite`](../../packages/contracts/src/geo-v4.ts) 和 [`checkContent`](../../packages/backend/src/studio/geo-content-policy.ts)。新增逐段投影，输出原段、候选、`sourceLine / candidateLine`、绑定事实、素材、四项 EEAT 状态及下一步。后端从当前版本补齐应保护的绑定，空绑定、换位、串型号或跨市场均不得绕过 [Product Truth](../aihot-v5-innflows-geo-prd.md)。`GRAY` 保留人工复核，`PENDING_PM` 不放行对应声明。
3. 采纳走[原稿编辑与复审](../../packages/backend/src/studio/studio.ts)。只对现有建议使用 `apply-edit` 所需的 `issueId + fingerprint + suggestionId`，自由编辑走原保存入口。版本冲突 409，改变正文后升版、重跑检查、旧批准与派生失效。拒绝候选不改稿。
4. 在 [`/drafts/:id/export`](../../apps/api/src/routes/admin-studio.ts) 原有 `md / html` 旁补真实 `docx`，复用同一批准正文和版本检查。Word 文档必须可解包读取正文、标题、表格与来源。禁止把 HTML 改扩展名。保留 `bundle` 的封面和交付确认。

## 一稿多投的回执

- 官网继续走 `/api/admin/studio/seo-geo/outcomes` 与 [`upsertPublishedGeoOutcome`](../../packages/backend/src/studio/studio-geo-outcomes.ts)。只有 `readGeoOutcomeProjection` 认定 `published_verified` 的本站记录可进入成熟页候选。
- 站外拟加管理员 `GET/POST /api/admin/studio/seo-geo/v4/:site/channels`。按 `site + origin + draftId + draftVersion + channel + normalizedGeoUrl(url)` 去重，登记实际公开日期、公开 URL、证据引用和撤回原因。拒绝未来日期、敏感链接、冒用本站及未批准版本。复用现有分站事务和 [`audit`](../../packages/backend/src/audit.ts) 追加最小事件，按同一身份读最新状态，重放不重复计数。无 DDL，无正文副本。
- 从「回报观察」读各渠道的登记、撤回、待复审状态。外发由获准人员完成。不得执行远程写入、用下载代替发布、将站外回执写入 `PublishedGeoOutcomeSchema` 或用其抬高 SI。

## 验收

用现有 [引擎](../../tests/geo-v4-engines.standalone.test.ts)、[稿件](../../tests/studio.test.ts)、[成效](../../tests/studio-geo-outcomes.test.ts)、[手工交付](../../apps/web/tests/studio-manual-delivery.test.ts) 用例覆盖两模式各一稿。单箱 4:3 被改成 16:9、调换两型号数值、删掉限定词和冒用工程署名均不能通过。未改段逐字保留，三种导出内容同版。登记官网与 LinkedIn 各一次，重复导入后仍为两条，撤回其中一条不影响另一条。改稿后旧版可查、不能续用其批准。
