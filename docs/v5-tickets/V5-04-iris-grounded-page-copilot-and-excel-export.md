# V5-04 · Iris 式页面 Copilot 与 Excel 导出

**交付目标。** 在「可见度洞察、官网体检、内容工坊、回报观察」直接回答“为什么这项没有分数、哪条回答引错了、下一步补什么”，一键带走完整数据。遵守[主 PRD](../aihot-v5-innflows-geo-prd.md) §5。Innflows Iris 已解锁，其积分消费与本地导出分开。

## 最小实现

- **上下文**　由 [现有四个面板](../../apps/web/app/features/admin/geo-v4-views.tsx) 提供 `site + pane`、当前筛选和所选 `runId / auditId / draftId + draftVersion` 中适用的引用。服务端按管理员权限重新读取 [`overview / readRun`](../../packages/backend/src/studio/geo-v4-service.ts) 及选中证据。请求只携带 ID、意图和筛选，不信任浏览器传来的事实、分数或可执行指令。
- **回答**　先用本地数据回答固定意图「解释指标、列引用、定位风险、建议下一步」。每张卡给出结论、分子分母或缺数理由、证据时间、原答/规则/段落定位及可点动作。无证据明确写未测。切换站点或版本清空旧上下文。读取和解释不触发模型，写操作跳转已有确认页，禁止直接发布或开通监测。
- **导出**　拟在 `/api/admin/studio/seo-geo/v4/:site` 下提供只读 `GET /export`，显式选择 `topics / answers / scores / priorities` 和 `xlsx / csv`。用同一服务端筛选结果生成附件，包含所选范围全部行、数据来源、筛选与观测时点。优先级不能只导出 `deriveOperations` 截取的前三条，复用截取前的候选生成。无需保存下载链接或整份会话。
- **格式**　Excel 输出真实 .xlsx 工作簿，CSV 用 UTF-8，正确处理中文、引号、换行和公式前缀。复用已有 [`fflate` 打包能力](../../packages/backend/src/studio/draft-pack-assembler.ts)，文本不得执行为公式，不写外链宏。汇总和原答均先脱敏。缺值留空加原因，真实零保留。
- **账本**　关联[付费请求回执](../../packages/backend/src/providers/receipts.ts)与可验证的外部积分明细，展示业务类型、尝试、冻结、结算、退还、用量与币种。没有供应商流水只显示余额快照，禁止用余额差反推单笔成本。未知结果不自动重发。

## 验收

1. 按 #255 的进度快照提问，能答出 300/300 检查完成、总分待回，不能给出虚构总分。另一组隔离样本缺 SI，须解释 5 页、28 天及缺失证据。
2. 四种数据各导出两种格式。构造 5 个优先事项，首屏 3 个，两个文件均包含 5 个。逐列回读结果与同筛选明细一致，包含真实 0、缺值、非 ASCII 字符和公式形文本。
3. 越权、跨站、失效版本均不给数据。反复打开面板和下载不新建任务、不扣积分。冻结转扣减只记一次，2,499 → 2,499 不能推出每笔请求免费。

复用 [合同](../../tests/geo-v4-contracts.standalone.test.ts)、[集成](../../tests/geo-v4-integration.test.ts) 和 [工作台测试](../../apps/web/tests/geo-v4.test.ts)。撤回侧栏与下载操作不影响原数据和账本。
