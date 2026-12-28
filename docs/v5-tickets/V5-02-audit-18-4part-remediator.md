# V5-02 · 18 项官网审计与四段修复

**Turn 3 第二张工单。** 运营在「官网体检」粘贴快照即可拿到可复检的修复方案。#255 的审计仍待报告关联，不等待 SaaS 手动入口。按[主 PRD](../aihot-v5-innflows-geo-prd.md) §5 执行。

## 实施边界

1. **已有入口**　沿用 `POST /api/admin/studio/seo-geo/v4/:site/audits`、`offlineAudit` 与 [`createAudit`](../../packages/backend/src/studio/geo-v4-service.ts)。接收 `PASTED_HTML / LOCAL_DRAFT / IMPORTED_SNAPSHOT`，校验站点和稿件版本，正文上限 2 MiB，审计快照 64 KiB。无响应头、站点地图或地区回链时保留未知，不主动补抓。
2. **精确分组**　复用 [`extractPageFacts / evaluate18`](../../packages/backend/src/studio/geo-site-audit-18.ts) 与 [`Rule.order`](../../packages/contracts/src/geo-v4.ts)，保持本地 D1–D6 / U1–U6 / T1–T6。Innflows 为 D1–D7 / U1–U6 / T1–T5。外部行用来源、供应商版本、原 ID、标题、证据并列展示，语义确认前不得覆盖本地状态。严禁把外部 D7 顺移到 U1。
3. **按需生成**　在 `packages/backend/src/studio/geo-audit-remediator.ts` 用纯函数将本地规则和已核事实投影为可下载的 Markdown。拟在 [管理路由](../../apps/api/src/routes/admin-studio-seo-geo.ts) 只读提供 `GET /api/admin/studio/seo-geo/v4/:site/audits/:id/remediation`。服务端按本站审计 ID 取原快照，复用与总览相同的证据和评估时点。返回 `auditId / targetUrl / contentHash / ruleId`、状态及方案，不保存第二份审计。
4. **处置**　`PASS / NA` 无待办。`GRAY` 列缺失证据，`PENDING_PM` 列批签项。`FAIL` 输出下表四段。事实、商业承诺和授权问题只生成删除或待证差异，禁止补造数字、证书和许可。处理顺序先看阻断访问和事实冲突，再看内容结构。
5. **复检**　[体检界面](../../apps/web/app/features/admin/geo-v4-views.tsx) 提供查看、复制、导出、重新提交修订快照。仅对同站、同 URL、同规则、同页型比较。保留修订前 ID 和摘要，基线已变则拒绝套用旧方案。所有代码片段按文本转义，禁止在预览中执行或写入 WP。

| 输出 | D3 缺 canonical 的验收样例 |
|---|---|
| 技术要点 | 指明本页唯一规范归属、适用范围与风险 |
| 当前现状 | 引用快照时点与 `facts.canonical` 的实际结果。只存提取事实，不虚构原始源码 |
| 优化代码示例 | 用已核 `targetUrl` 生成唯一 `<link rel="canonical" …>`。已有错误链接给替换差异，禁止再追加第二条 |
| 部署方案 | 列出修改位置、离线复检、获批执行人、线上验收和恢复旧模板的方法 |

## 验收

实测补充见 [集合页空模块占位与内容恢复](../reviews/collection-empty-sections-20261224.md) 和 [AIHOT #38](https://github.com/liujing2025sem/AIHOT/issues/38)。静态 18 项不能确认布局。原网址的浏览器复验和补内容回放需分别留证。

- MAIN、US、EU 各 1 份离线样本，每份返回 18 个唯一规则。五种状态都有行为覆盖，所有失败项四段齐备，缺证误判通过为 0。外部 D7 只能进入待核区。
- 无地区替代链接的 D3 样例完成 `FAIL → PASS → 回放旧版 FAIL`。缺响应证据的 D6 保持 `GRAY`。训练策略与搜索访问独立，修复建议不得放开训练授权。
- 错站、过期稿、超限、恶意标记和伪造响应状态被拒或安全显示。关闭采集时 `/audits/live` 仍返回 403。生成方案触发网络、模型、扣费和站点写入均为 0。

覆盖 [引擎](../../tests/geo-v4-engines.standalone.test.ts)、[集成](../../tests/geo-v4-integration.test.ts) 与 [页面](../../apps/web/tests/geo-v4.test.ts) 用例。撤回投影后原有 `Rule.order` 与历史审计仍可用。
