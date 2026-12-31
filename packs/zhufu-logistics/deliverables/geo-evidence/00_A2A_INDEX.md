# 祝福国际物流 ZHUFU · 外部 Innflows GEO 实测证据与 A2A 交接索引（2026-12-31）

- **采集引擎**：AIHOT `audit:innflows`（官方 `@innflows/ai-readiness-audit@0.4.0` 5 工具 MCP 只读采集）
- **采集时间**：`2026-12-31T03:53:12Z`（北京时间 `2026-12-31 11:53`）
- **覆盖范围**：祝福现有旧站 `http://www.zfgjwl.cn`（另测 `https://www.zfgjwl.cn` 返回 `ECONNRESET`）+ IMO 危化品权威一手规范页 `imo.org` + 3 家全球海运货代/船司 GEO 标杆（`flexport.com`、`kuehne-nagel.com`、`maersk.com`）。
- **严格隔离与证据边界**：本目录仅含祝福国际物流（ZHUFU）及海运合规/行业公开标杆事实，零个人隐私（Zero-PII），不含任何其他品牌信息；`score` 为 Innflows AgentReady 技术就绪分，不代表排名、推荐、流量、询盘或承运确认。

## 关键发现（按优先级）

1. **[P0 · 旧站 HTTPS 缺失与内容失真，不建议投流]** 现网 `https://www.zfgjwl.cn` 返回 `ECONNRESET`（仅 `http://` 可达，`78/100`，`7/9` 通过），首字节可见正文仅 `1,264` 字符，缺少 `canonical`、Schema.org JSON-LD 与 `/llms.txt`，`sitemap.xml` 仅 20 条旧链接。结合已有旧站实勘，应保持对旧站零广告投入，优先推进新英文航线信任站落地。
2. **[标杆拆解 · `flexport.com` 100/100 满分样板]** `flexport.com` 实测 `10/10` 满分：首字节 SSR 文本 `27,631` 字符、7 种 Schema.org 实体含 8 个 `@id` 节点、`/llms.txt`（109 条链接，0 失效）且**显式从页面/响应头声明链接（`AR-READ-06`）**、9/9 AI 爬虫零拦截。这是祝福新站东莞→胡志明化工海运页与同口径第二报价页的最佳技术蓝本。
3. **[标杆短板 · 机会窗口]** `kuehne-nagel.com`（`100/100`，`9/9`）未发布 `/llms.txt`；`maersk.com`（`70/100`，`7/10`）存在 `/404` soft-200 跳转、缺 JSON-LD、`/llms-full.txt` 返回 SPA 壳页以及 9 类合成 AI 爬虫探针触发挑战（需 CDN 日志确认）；`imo.org` 权威页仅 `38/100`（无 canonical/JSON-LD、404 探针返回 500）。祝福新站只要上线 HTTPS + 英文分段航线正文 + IMO IMDG 2024（42-24 修正案）一手引文 + 显式链接 `/llms.txt` + `/api/geo/corridors.json`，即可在细分“东莞/南沙→胡志明化工海运”长尾形成清晰的结构化信任优势。

## 本目录文件清单

- `2026-12-31-innflows-audit.json`：遵循 `innflows-audit/1` 契约的 5 目标完整只读回执（含 SSR、canonical、JSON-LD 图谱、`/llms.txt` 校验、9 类 AI 爬虫探针与 16 条需人工确认的待办动作）。
- `2026-12-31-innflows-compare.md`：Innflows `compare_websites_ai_readiness` 5 站横向对比原始表格与结构化结论。

## 给下游 AI / 建站维护者的接棒指令

1. 严禁修改旧站对外投流或沿用旧画册无依据宣传语（20 年零事故、130 艘船/65 万 TEU、当天报关放行、海运最快 2 天到门）；严禁 AI 替代有资质专员做危化品 UN 归类。
2. 新站独立域名与 HTTPS 就绪后，参考 `flexport.com` 的技术就绪规范落地 `<link rel="alternate" type="text/markdown" href="/llms.txt">`，并用已接入 AGY/T3 的 `innflows-ai-audit` MCP 执行上线前复测。
3. 报价结构严格分列 CNY/USD/VND 不同币种与起运/海运/目的港责任段，全站保持 Zero-PII。
