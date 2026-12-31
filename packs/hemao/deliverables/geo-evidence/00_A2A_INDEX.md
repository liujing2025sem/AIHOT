# 禾茂塑胶 HEMAO · 外部 Innflows GEO 实测证据与 A2A 交接索引（2026-12-31）

- **采集引擎**：AIHOT `audit:innflows`（官方 `@innflows/ai-readiness-audit@0.4.0` 5 工具 MCP 只读采集）
- **采集时间**：`2026-12-31T03:50:37Z`（北京时间 `2026-12-31 11:50`）
- **覆盖范围**：禾茂现有公开官网 `http://www.hemaokj.com`（另测 `https://www.hemaokj.com` 返回 `ECONNRESET`）+ 国际 TPU/PVC 涂层复合技术纺织品对标站点 4 个（`derflex.com/tpu-fabric.html`、`derflex.com`、`rivertex.com`、`sioen.com`）。
- **严格隔离与证据边界**：本目录仅含禾茂（HEMAO）及所属技术纺织品对标公开事实，不含任何其他品牌数据或客户隐私；`score` 为 Innflows AgentReady 技术就绪分，不代表 Google 排名、AI 推荐、流量、询盘或成交。

## 关键发现（按优先级）

1. **[P0 · HTTPS 缺失]** 现网 `https://www.hemaokj.com` 返回 `ECONNRESET`（仅 `http://` 可达，得分 `78/100`，`7/9` 通过）。海外 B2B 买家浏览器会触发不安全拦截，AI 检索与规范引用受阻。新站 `hemaotex` 上线 Cloudflare Pages 即可自动启用全站 HTTPS + HSTS。
2. **[P1 · 行业结构化空白窗口]** 实测 5 个目标中，**0/5 站点发布 `/llms.txt` 或 `/.well-known/ai-catalog.json`**，仅 `derflex.com/tpu-fabric.html` 部署了完整 Schema.org（11 种类型含 `Product`、`PropertyValue`、`FAQPage` 与 5 个 `@id` 节点，首字节 SSR 文本 `16,832` 字符），但其 `/robots.txt` 与 `/sitemap.xml` 均返回 `404`。
3. **[P1 · 同步推送至 `hemaotex` 网站项目]** 核对 `hemao888888-bit/hemaotex` `main` 源码发现 3 项低成本高收益补强点，已通过独立分支 PR 与 Issue 同步交接：
   - `src/layouts/Shell.astro` 补齐生产态 `<link rel="alternate" type="text/markdown" title="HEMAO LLM Navigation Index" href="/llms.txt" />`（此前仅链接 `/llms-full.txt` 与 `/specs/catalog.json`），打通 Innflows `AR-READ-06/07` 显式发现链路；
   - `src/layouts/Shell.astro` 为 `WebSite` 补 `@id` 与 `publisher`、为 `WebPage` 补 `@id` 与 `isPartOf`，消除实体图谱孤立节点（`AR-READ-08`）；
   - 新增模式感知端点 `src/pages/.well-known/ai-catalog.json.ts`（`AR-FIND-04`），向 AI Agent 统一宣告 `/llms.txt`、`/llms-full.txt`、`sitemap.xml` 及 6 类 `/specs/*.json` 规格端点。

## 本目录文件清单

- `2026-12-31-innflows-audit.json`：遵循 `innflows-audit/1` 契约的 5 目标完整只读回执（含 SSR、canonical、JSON-LD 图谱、`/llms.txt` 校验、9 类 AI 爬虫探针与 14 条需人工确认的待办动作）。
- `2026-12-31-innflows-compare.md`：Innflows `compare_websites_ai_readiness` 5 站横向对比原始表格与结构化结论。

## 给下游 AI / `hemaotex` 维护者的接棒指令

1. 先核对 `2026-12-31-innflows-audit.json` 与 `2026-12-31-innflows-compare.md`，区分“现网 `hemaokj.com` 实测”与“新站 `hemaotex.com` 未上线构建状态”，严禁把预部署构建写成线上流量成果。
2. 审阅并合并 `hemao888888-bit/hemaotex` 的 Innflows GEO 补强 PR 后，待 `hemaotex.com` 正式绑定 Cloudflare 域名与 HTTPS，使用已接入 AGY/T3 的 `innflows-ai-audit` MCP 对上线后的 `https://hemaotex.com` 及核心材料页做一次上线后复测。
3. 继续严守禾茂 Rule 0（厂内四工序自检不挂外部标准号）、禁止承诺成品干袋 100% 不漏水、区分现货免费裁样与付费开机定制。
