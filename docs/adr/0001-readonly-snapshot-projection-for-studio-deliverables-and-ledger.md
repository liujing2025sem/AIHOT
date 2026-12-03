---
status: accepted
date: 2026-11-21
---

# ADR 0001 · 用只读事务快照生成单稿成品状态与账本

## 背景和决定

稿件详情需要同时回答两个问题。当前正文、封面、正文配图、社媒派生和 WordPress 回执分别绑定哪个版本（T01）？这篇稿件的生成、采用、送达、费用和人工耗时各有多少记录（T04）？

采用读时投影。管理接口 `GET /api/admin/studio/drafts/:id` 通过 `studioDraftWithReport(id)` 一次返回详情、成品依赖和账本。postgres.js 在事务期间保留池中的一条连接，在同一个 `REPEATABLE READ READ ONLY` 快照上以流水线方式读取。两轮 `Promise.all` 及其依赖共执行 16–17 条读取语句，涉及以下 10 张既有权威表。

| 事实 | 来源 |
| --- | --- |
| 稿件版本、同任务稿件数、任务输入与选题归属 | `studio_drafts`、`studio_tasks`、`studio_recommendations` |
| 原文、信源 | `articles`、`sources` |
| 封面设置、版本确认、审批与交付历史 | `settings`、`audit_log` |
| 社媒稿与父稿版本 | `studio_social_drafts` |
| 请求主体、尝试、金额、币种与费用口径 | `receipts`、`receipt_attempts` |

`evaluateStudioDeliverables` 和 `summarizeStudioLedger` 在内存中处理同一快照的记录。另一种方案是在保存、送审、选封面、交付、离线导入和计费时同步维护汇总表。这会增加写入方，并要求处理原始记录写入成功、汇总写入失败时的恢复。保留现有模块的写入归属，新增写表为 0，表结构迁移为 0。

## 正文逐张配图的采用记录

S21-01 在上述历史基线上增加一条快照查询。管理员在 `POST /api/admin/studio/drafts/:id/figure-selection` 提交稿件 `version`、从零开始的 `figureIndex`、`artifactId`、`assetId`、`sourceSha256` 和 `derivativeSha256`。采用动作核对图位、绑定和本机 JPG 字节，与稿件递增版本、回到草稿及一条 `studio.figure.select` 审计记录共同提交。离线导入方可用 `registerMediaLineageAsset(db, asset, localJpg)` 保存与登记摘要匹配的预览。已有纯元数据登记仍可用于 GEO 检查。

详情和账本沿用同一只读查询。每个图位取最近一次采用记录，核对该位当前的配图配置，再用产物、资产和两个 SHA-256 关联 `artifact_media_bindings` 与 `media_lineage_assets`。`deliverables.figures.items` 按正文图位排列，含采用时的稿件版本、F7 布尔值和内容寻址的本机 JPG 路径。绑定撤销或哈希变化后保留原采用身份，标为 `binding_changed`，此时 OCR 和路径均为空。旧稿只有配置时保留原计数，采用列表为空。本机路径指已在采用时核验的文件，详情读取不重新渲染或读取图片字节。

## 在线索引与读取耗时

本次有 1 个服务于只读查询的在线索引迁移。`0106` 在只读请求之外执行，使用独立语句为回执主体建立前缀索引。[数据库迁移](../../database/migrations/0106_receipts_subject_pattern_idx.sql)

```sql
CREATE INDEX CONCURRENTLY IF NOT EXISTS receipts_subject_pattern_idx ON receipts (subject text_pattern_ops);
```

在 `en_US.utf8` / `en-US` 等非 C 排序规则下，本次测量的回执查询从并行顺序扫描转为六路索引扫描后以 `BitmapOr` 合并。长扫描会延长每个详情事务占用连接的时间，并发请求可能耗尽 `DATABASE_POOL_MAX=10` 的连接池。

Opus 5.5 v2 在 PostgreSQL 17.12 上测得以下 p50 / p95，单位为毫秒。行数为 `receipts` 规模。

| 读取范围 | 94.5k 行 | 994.5k 行 |
| --- | ---: | ---: |
| 回执尝试关联查询，0106 前 | 169 / 266 | 686 / 985 |
| 回执尝试关联查询，0106 后 | 1.26 / 1.84 | 0.67 / 1.24 |
| 快照投影，排除已批准稿全文扫描 | 5.33 / 14.1 | 2.54 / 3.40 |
| 完整 `studioDraftWithReport`，含 `currentDraftGate` 读取 1,231 篇已批准稿全文 | 56.8 / 133 | 44.3 / 56.3 |

当详情 GET 的 p95 超过 200 ms，或已批准稿超过 1,000 篇，启动对 `currentDraftGate` 全文读取的专项检查。该组基准已达到稿量触发条件。详情读取耗时以完整路径测量为准。

## Q2 A-Prime 费用归属

| 单稿范围 | 主体与记法 |
| --- | --- |
| 本稿独占 `exclusive` | 稿件及其修订的调用。同一任务只有一篇稿件时，也包括任务和片段调用。 |
| 共享整笔 `sharedTask` | 同一任务产出多篇稿件时，任务与片段调用保留整笔原值，显示快照中的 `siblingDraftCount`。禁止按篇均摊或与其他稿件显示的整笔相加。 |
| 选题阶段 `sharedPitch` | 选题研究和建议调用。一个选题卡可能关联多个任务。 |

每次尝试在一个单稿账本中只归入一个范围。每个范围按币种分别用整数微单位累计实计、估算和口径未注明的金额，三者之和等于该币种的小计。单稿顶层只返回费用状态和待核实次数。跨稿周报、月报从回执及尝试表出发，按 `(receipt_id, attempt)` 去重后再按币种汇总，保留每次实际重试。

`StudioCostStatus` 的判断顺序为无记录（`none`）、含缺失或无效的金额或币种（`unverified`）、含未注明口径（`unspecified_basis`）、含估算（`includes_estimate`）、全部实计（`actual_only`）。缺失金额保留待核实次数。系统外离线 Agent 的费用需另行核实。

## 运行边界

详情读取只访问已有记录。采集、模型、飞书、索引提交和 WordPress 草稿推送分别由 `COLLECT_ENABLED`、`MODEL_CALLS_ENABLED`、`FEISHU_*_ENABLED`、`INDEXNOW_SUBMIT_ENABLED` 和 `WP_DRAFT_PUSH_ENABLED` 控制。开发环境保持关闭，各项外部动作须在相应开关显式设为 `true` 后执行。
