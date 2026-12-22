# V5-05 · 品牌知识手工锁与 Innflows 回流

**交付目标。** 管理员复用工作间 #255，导入真实报告，预览哪些知识变了、哪些不能覆盖，再按站点回放原答和 Diff。实机底账与已知缺项见[主 PRD](../aihot-v5-innflows-geo-prd.md) §1.1。同步为人工导出、受控导入，不保管登录凭据。

## 流程与落点

1. **身份**　只接受匹配的工作间、Chipshow、主域及市场。当前 `Chipshow Global LED Display` 对应 `global`，United States 是采样市场，不把结果写到 `us` 或 `eu`。品线、检测和模型另记。未完成报告显示进度，拒绝用汇总字段生成实答或清空旧基线。
2. **手工锁**　在 `/config` 复用 [`configWrite`](../../packages/contracts/src/geo-v4.ts) 的 `brand.narratives[].locked` 与 `expectedRevision`，按实体标识对比表达。手工编辑默认锁定。导入不得修改、删掉或解锁受保护条目，展示当前值、候选、来源和冲突原因。解锁须管理员明确操作并留审计。产品参数沿用 `kb_records / kb_promotions` 的批签权，所有网页或供应商差异只能提案。不得把叙事锁当成参数授权。
3. **解析**　管理端离线预览脱敏 .xlsx、UTF-8 CSV 或 JSON，先核真实列名。CSV 复用 [`readCsv`](../../packages/backend/src/studio/studio-demand-csv.ts)，不运行公式、宏或外部链接。按来源批次与行号对账。用 Zod 在边界拒绝跨站、未知列、重复槽、越窗时间、明文凭据及客户信息，整批报错且不回显敏感值。
4. **映射**　按 `conceptId + engineId` 关联题面、主题、NC/BC、实答、排名与时间。AI Overview → `google_aio`，ChatGPT → `chatgpt`，Gemini → `gemini`。仅核实的 `url + factId + quote` 进入 `observation.citations`。单有链接可在离线预览交给 [V5-01](V5-01-citation-radar-and-offsite-seeding.md) 统计，禁止伪补事实。厂商 7/6/5 审计与原分独立标记，不覆盖本地 6/6/6 或 FLOWS。
5. **提交**　先预检全量。使用 [`updateConfig / saveRun / setBaseline`](../../packages/backend/src/studio/geo-v4-store.ts) 的现有版本、事务与回放规则。计划变更单独确认，保存新计划不等于导入报告。导入严格匹配已存 `planVersion`，保留同批 UUID。读回成功才允许另设基线。同窗修正指定 `supersedesRunId`。不复制原始报告，不新增表或无上限的 settings 键。
6. **复测**　按 `cadenceDays=7` 算到期时间。复用 [`compareRuns`](../../packages/backend/src/studio/geo-monitor-diff.ts) 比较共同计划槽，再按同题面、模型版本、地区、语言与轮次筛共同实答。缺必要元数据时只展示原批，禁止声称同口径提升。固定 30 题周测与供应商 100 题分开。

## 验收

- 隔离样本的 10 个意图、60 NC + 40 BC、3 个模型共 300 槽，299 答加 1 缺失时预览仍能核销 300，失败不计实答。重复导入新增记录 0，异内容复用 ID 返回 409。
- 预检配置 128 KiB、整期 256 KiB 限制。超限 413，保留预览、不截断、不覆盖上期。评分中、空导出、缺引用和明确 0 各有不同显示，自动新建工作间、检测和计费均为 0。
- 20 个 PM 事实逐个可定位到适用范围或待签原因。手工锁经连续两次导入仍在，显式解锁可审计。冲突、过期版本与跨市场样本不得产生部分写入。

在 [合同测试](../../tests/geo-v4-contracts.standalone.test.ts)、[集成测试](../../tests/geo-v4-integration.test.ts) 与 [页面测试](../../apps/web/tests/geo-v4.test.ts) 复现。撤回导入用原有基线切换及显式修订，不删除历史证据。
