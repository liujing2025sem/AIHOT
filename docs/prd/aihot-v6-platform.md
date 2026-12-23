# AIHOT v6 通用采编与商业增长平台
## 架构框架、AI 工作流与产品需求文档

| 项目 | 定义 |
|---|---|
| 文档版本 | v6.0 · Architecture & Product Specification |
| 建议文件名 | `docs/prd/aihot-v6-platform.md` |
| 设计基线 | `refactor/chipshow-canonical-20261222` |
| 基线提交 | `75e19a49e3ab76f9368575bed1be7ebd9eea06d3` |
| 目标主分支 | `feat/aihot-generalized-v6` → `main` |
| 优先级 | P0 采编真实性 → P0 品牌隔离 → P1 架构泛化 → P1 商业闭环 → P1 可复制交付 |
| 文档属性 | 内部完整设计稿。客户交付包按品牌裁剪 |
| 当前状态 | 设计基线已保留。当前实现和待决事项见 [运营验收](../operations-v6.md) 与 [架构决定 0003](../adr/0003-source-verification-and-industry-boundaries.md) |

---

# 0. 产品决策摘要

## 0.1 产品定位

AIHOT v6 是面向 B2B 企业的**证据驱动型采编与商业增长平台**。

企业接入自己的行业知识、产品资料、客户问题、工程证据和经营规则后，可以完成以下工作。

1. 发现客户正在搜索和询问的问题。
2. 判断本企业是否进入 AI 推荐名单，竞争对手为什么被推荐。
3. 判断已有网站缺少哪些回答、证据和转化入口。
4. 从可核验的原始资料生成有商业价值的内容。
5. 检查每一项关键声明的出处、适用范围和有效期。
6. 把内容交付给网站、销售和业务负责人。
7. 复测引用、点击、合格询盘、订单和实际经营收益。
8. 将已验证的商业方法沉淀为其他行业可复用的规则。

**产品的核心交付单位是一项有证据、有责任人、有下一步动作、有结果回执的商业改进。**

文章、网页、工程图、询盘卡和销售清单都是这一过程中的交付物。

## 0.2 北极星指标

首要经营目标沿用现有产品决策。

> 在不伤害商誉的前提下，以流量最大化、询盘最大最准为目的。

v6 将这一目标拆成可独立验证的指标。

| 层级 | 核心指标 | 数据来源 |
|---|---|---|
| 商誉与真实性 | 无证据关键声明逃逸数、错误版本数、虚假新品数 | 采编证据、抽检与纠错回执 |
| 运营效率 | 从机会发现到可交付稿件的人工分钟数 | 工作台操作记录、人工复核记录 |
| AI 可见度 | 自然提及率、选型推荐表现、可核验引用份额 | 逐题逐模型原答 |
| 搜索表现 | 同口径页面点击、有效收录、目标市场表现 | GSC 原始报表 |
| 商业转化 | 合格询盘、试样、明确委托、订单 | 销售确认及业务系统 |
| 实际收益 | 已确认收入、直接成本、获客成本、项目经营贡献 | 财务和项目回执 |

缺少真实观测时显示“未测”或“待核”。禁止将缺失数据换算为零，禁止将内容产量换算为业务增长。

## 0.3 五项不可妥协的产品决定

| 编号 | 决定 |
|---|---|
| V6-D01 | 所有对外采编事实必须有可核验的证据链。关键事实缺证据时禁止展示、批准、导出和发布 |
| V6-D02 | 信源时效性与采编时效性永久分离，重新抓取旧资料不会产生新品新闻 |
| V6-D03 | 同一部署实例只装载一个企业行业包和一套私有数据。通用知识只读共享 |
| V6-D04 | 保留齐普现有操作入口、稿件版本、商业归因、WordPress 模式和已验证功能 |
| V6-D05 | Google AI Studio 承担交互原型和脱敏演示，正式采编、证据签发、费用、数据与发布归属本机平台 |

---

# 1. 现状审计与真实问题

## 1.1 已核实的工程基线

本次只读核验结果如下。

| 检查项 | 结果 |
|---|---|
| 架构仓库 | 前一版隔离采编工作树 |
| 当前分支 | `refactor/chipshow-canonical-20261222` |
| 当前提交 | `75e19a4` |
| 架构仓库工作区 | 干净 |
| 原始工作区 | 本机原工程，54 项工作副本变更保留 |
| 本次依赖图重新扫描 | 539 个文件，2,508 条依赖，零循环 |
| 本次独立架构测试 | 17 项通过 |
| 完整测试基线 | 任务交接提供 1,813 项通过，本次只读设计阶段未重新运行全量套件 |
| 数据库迁移 | 当前已到 `0119_publication_receipt_draft_lookup.sql` |
| 运行基线 | Node.js ≥24.22.1，PostgreSQL 17，npm workspaces |
| 跨行业手册 | 02、03、04 三份 Markdown 的 SHA-256 与交接索引一致 |
| 物流访谈 | 原始文本中核对到 Q01–Q56 共 56 道题 |

实施依据依次为仓库 `README.md`、`docs/LIVE.md`、`docs/adr/0002-editorial-ownership.md`、`docs/geo-operator-loop.md` 及实际代码和数据库约束。

已存在的工作台、监测、审稿、工程图、回执、WordPress 与归因机制继续使用。

## 1.2 当前架构的主要问题

现有系统已经完成多轮治理，业务闭环具备良好的基础。下一阶段的重点是将行业知识从通用业务机制中分离。

本次针对 `Chipshow`、`Unishine`、`C-Slim`、`C-Max`、`LED`、`MiP` 等词的 TypeScript 初步扫描发现：

| 位置 | 命中文件数 | 主要问题 |
|---|---:|---|
| `packages/contracts/src` | 16 | 行业产品、站点、销售、地区规则进入共享合同 |
| `packages/backend/src/studio` | 42 | 品牌默认值、工程公式、图稿、提示词、GEO 判断混入编排 |
| `packages/backend/src/interlock` | 1 | 三站规则直接进入通用路由判断 |
| `packages/backend/src/geo-gate` | 3 | 行业标准与通用发布检查混合 |
| `packages/backend/src/kb-ingest` | 2 | 区域、品牌、媒体与来源约束绑定 |
| `apps/api/src` | 1 | 专属业务入口需要明确所有权 |
| `apps/web/app` | 22 | 品牌展示、专属操作与通用工作台混合 |

这是一份迁移候选清单。命中词本身不能证明代码应当删除。

更重要的问题来自以下四个真实边界。

### 问题 A　站点成为了隐式全局变量

例如：

- `chipshow-sites.ts` 同时定义品牌、站点、域名和发布归属。
- `geo-v4.ts` 固定 `global/us/eu`。
- `geo-v4-store.ts` 默认品牌别名包含 Chipshow。
- `geo-flows-engine.ts` 在传入品牌配置之外再次注入 Chipshow。
- `live-url-sentinel.ts` 维护独立的三域名映射。
- `studio-interlock-document.ts` 为部分文档和结构化数据设置固定品牌。

只替换 Logo 和首页文字无法完成行业泛化。

### 问题 B　证据结构尚未完全贯通最终交付

已有系统具备：

- `articles` 与 `article_revisions`
- `sourceBinding`
- `claims` 与 `claim_bindings`
- `kb_records`
- `studio-handoff`
- `editorial-gate`
- `geo-gate`
- `studio-figure-auth`
- 发布与费用回执

但“存在来源字段”“模型提供一段 quote”“URL 可以解析”“事实已经逐字核实”仍然属于不同状态。

v6 必须让最终输出中的每项关键事实都能反向定位到受信任的来源版本。

### 问题 C　行业约束已经进入历史 SQL

以下数据库迁移不能通过移动 TypeScript 文件完成泛化。

| 迁移 | 当前约束 |
|---|---|
| `0108_kb_records.sql` | 区域枚举 |
| `0109_kb_promotions.sql` | 固定三站审批目标 |
| `0110_interlock_work_items.sql` | 固定三站与地区 |
| `0113_claims.sql` | 固定三站 |
| `0115_kb_derived_atoms.sql` | 固定齐普 HTTPS 域名 |
| `0116_media_lineage_assets.sql` | 特定工程媒体来源与隔离规则 |
| `0117_artifact_media_bindings.sql` | 固定齐普媒体域名 |
| `0118_topic_bridge_322.sql` | 齐普问题编号及专属主题桥接 |

因此，现有齐普数据库升级与新行业实例安装必须分别验收。禁止修改已发布迁移。

### 问题 D　AI Studio 同步状态需要独立核查

目标交互项目为 [Google AI Studio 应用](https://aistudio.google.com/apps/a30a7358-b8b1-4a4b-8f86-1c4f1df5a657?showPreview=true&showAssistant=true)。

本次通过 GitHub 接口只读检查 [AIhot-1222](https://github.com/liujing2025sem/AIhot-1222)，观察到 `main` 分支提交 `37a1eae` 仅包含 `README.md`。

当前证据不足以证明交互应用源码已经完整同步。后续必须以可下载源码、独立构建、预览行为和提交版本共同验收。

---

# 2. 第一支柱：Delete-First 架构框架

## 2.1 七条架构原则

| 原则 | v6 工程裁决 | 自动验收 |
|---|---|---|
| Single Source of Truth | 一个业务事实只有一个权威定义和写入所有者 | 状态所有权测试、配置重复扫描 |
| Canonical Implementation | 相同语义只保留一套实现 | AST 禁止重复规则、行为对照 |
| Deep Modules | 对外暴露少量完成业务动作的接口，内部封装复杂性 | 调用层依赖审查、接口契约测试 |
| 高内聚、低耦合 | 行业规则在行业包内完成，基础设施只处理通用机制 | 导入方向与零循环检查 |
| Locality of Change | 新增行业、型号、站点和行业红线应主要修改所属行业包 | 新行业脚手架与差异范围测试 |
| Deletion over Accumulation | 新实现必须迁完真实调用方并删除旧实现 | 调用图、废弃入口与状态清单 |
| Enforceable Architecture | 使用类型、AST、数据库约束、契约测试和 CI 守住边界 | 必须通过分支保护检查 |

## 2.2 每项新抽象必须通过 Deletion Test

每个新增接口、服务、适配器、注册表、共享组件都回答以下问题。

1. 删除以后，复杂性是否真正消失？
2. 删除以后，有几个调用方需要重新处理相同规则？
3. 当前是否已有模块能自然承担这一职责？
4. 该抽象是否拥有真实业务状态、不可替代的外部协议或复杂的约束？
5. 是否有正在使用它的生产调用方？

满足以下任一情况，优先删除或内联。

- 纯转发且没有协议或业务意义。
- 只有一名调用者，拆分后没有降低理解成本。
- 将不同含义的概念强行抽象为万能对象。
- 同一数据被两个可写状态保存。
- 为未来可能出现的行业提前建立尚无用例的扩展层。
- 新旧实现长期同时执行相同业务判断。

**禁止以目录数量、文件数量或代码行数作为主要治理成果。**

每一波记录实际删除的重复判断、跨层依赖、业务入口和需要同步维护的位置。

---

## 2.3 目标架构

```mermaid
flowchart TB
    Ops[运营工作台]
    Preview[AI Studio 脱敏交互原型]
    API[管理 API]
    Worker[任务 Worker]
    Contract[通用合同与类型]
    Industry[当前行业包]
    Core[采编与商业业务核心]
    Proof[来源与声明核验]
    Delivery[交付与发布]
    Publication[统一公开读取层]
    Metrics[监测与经营归因]
    DB[(实例独立 PostgreSQL)]
    Assets[实例独立资料与媒体]
    Model[模型供应商与费用回执]
    WP[WordPress 或手工交付]
    Public[网站 RSS API MCP]
    Snapshot[脱敏证据快照]

    Ops --> API
    API --> Core
    Worker --> Core
    Core --> Contract
    Core --> Industry
    Core --> Proof
    Core --> Metrics
    Core --> Delivery
    Core --> DB
    Proof --> DB
    Proof --> Assets
    Worker --> Model
    Delivery --> WP
    Delivery --> Publication
    Publication --> Public
    Publication --> DB
    Metrics --> DB
    Proof --> Snapshot
    Snapshot --> Preview
```

依赖方向必须保持单向。

- `contracts` 不依赖应用、数据库、Worker 或后台实现。
- 行业包依赖通用合同和允许使用的纯函数。
- 通用核心通过行业包合同消费行业能力。
- API 和 Worker 在组合入口装配当前行业包。
- Web 只通过 HTTP 读取后台状态。
- 公开页面只通过 `publication` 读取已批准内容。
- 行业包不得直接获得数据库连接、管理员凭据、模型密钥、WordPress 写入客户端或费用审批权。

## 2.4 目标目录

```text
apps/
  api/
  worker/
  web/

packages/
  contracts/
    src/
      industry-pack.ts
      provenance.ts
      studio-handoff.ts
      studio-pitch.ts
      studio-interlock.ts
      geo-v4.ts
      geo-v5.ts
      geo-url.ts
      time.ts
      ...

  backend/
    src/
      sources/
      content/
      editorial/
      studio/
      interlock/
      geo-gate/
      kb-ingest/
      providers/
      publication/
      reports/
      operations/
      ...

packs/
  chipshow-led/
    pack.json
    sites/
    industry/
    editorial/
    knowledge/
    commercial/
    visuals/
    integrations/
    tests/

  b2b-universal/
    pack.json
    industry/
    editorial/
    commercial/
    visuals/
    tests/

industry/
site/
modules/

database/
  migrations/
  profiles/

scripts/
  aihot-pack.ts
  package-aihot-platform.mjs
  architecture.ts
  check-migrations.ts
  check-production-size.ts

docs/
  prd/
  adr/
  maintenance.md
```

根目录 `industry/` 与 `site/` 现有工作空间入口继续服务真实调用方。迁移结束后只保留通用机制及当前构建选择对应的公开配置入口，业务数据的权威来源归属 `packs/<pack-id>/`。

禁止长期维护根目录配置与行业包配置两份独立数据。

---

## 2.5 唯一行业包合同

权威入口为 `@aihot/contracts/industry-pack`。

采用项目现有 Zod 定义运行时合同，由 `z.infer` 推导 TypeScript 类型。

### 行业包最小清单

```json
{
  "schemaVersion": 1,
  "id": "b2b-universal",
  "version": "1.0.0",
  "coreCompatibility": "6",
  "kind": "starter",
  "editorialLanguage": "en",
  "sites": [],
  "capabilities": [
    "editorial",
    "visibility",
    "website-audit",
    "manual-delivery"
  ],
  "resources": {
    "taxonomy": "industry/taxonomy.json",
    "sourcePolicy": "industry/source-policy.json",
    "editorialPolicy": "editorial/policy.json",
    "commercialProfile": "commercial/profile.blank.json",
    "visualTemplates": "visuals/catalog.json"
  }
}
```

### 合同组成

| 模块 | 主要字段 | 责任 |
|---|---|---|
| Identity | `id, version, kind, coreCompatibility` | 包身份与兼容性 |
| Sites | `siteId, releaseKey, geoKey, canonicalHost, ownedDomains, locales` | 站点归属与允许目标 |
| Taxonomy | `categories, topics, entities, aliases` | 行业分类与实体 |
| Sources | `sourceIds, allowedHosts, primaryRoles, datePolicy` | 来源等级与采集资格 |
| Editorial | `newsKinds, freshnessWindows, prohibitedClaims, terminology` | 行业选题与文风 |
| Evidence | `claimKinds, evidenceRequirements, restrictionRules` | 行业证据要求 |
| Commercial | `profileSchema, conversionEvents, handoffStages` | 商业流程与转化 |
| Visuals | `templateIds, parameterSchemas, renderers` | 参数化图稿 |
| Delivery | `placement, supportedFormats, destinationPolicy` | 业务交付限制 |

### 合同的加载规则

1. `pack.json` 由 CLI 在磁盘读取边界严格解析。
2. 检查包 ID、版本、核心兼容性、资源路径和域名唯一性。
3. 拒绝绝对资源路径、目录穿越、符号链接逃逸和未注册脚本。
4. 代码能力只从构建时已登记的 TypeScript 模块加载。
5. 行业包不得通过 JSON 提供可执行 JavaScript、SQL、Shell 或任意网络地址。
6. 生产构建只包含选定行业包。
7. 缺少必需配置时直接停止启动，并报告缺失字段。
8. `starter` 包允许空站点和空信源进行离线演练，其对外能力保持关闭。
9. `enterprise` 包开放业务使用前，必须拥有经确认的站点、信源、证据和交付配置。

运行时不根据请求参数切换企业包。行业包身份由构建产物和实例初始化记录共同确定。

---

## 2.6 核心与行业包的精确边界

### A. `packages/contracts/`

| 当前文件 | 保留在通用核心 | 移至齐普行业包 |
|---|---|---|
| `chipshow-sites.ts` | 通用站点身份、域名归属和精确发布主机判断 | 全球站、美国站、欧洲站及实际域名 |
| `commercial-conversion.ts` | 转化阶段、金额结构、证据引用 | 齐普 CRM 历史基准、仓储及系列规则 |
| `d6-bridge.ts` | 证据身份、状态和使用权限 | 齐普专属子域、编号、系列 BOM 约束 |
| `geo-v4.ts` | 监测合同、FLOWS、站点归属算法、规则编号 | 固定站点集合、专属路径规则 |
| `geo-v5.ts` | 导入、导出、复测、检查命令 | 齐普固定品牌映射和企业事实 |
| `project-bid-*` | 基础证据、项目范围和审批语义 | LED 投标条款、适用判断、技术清单 |
| `studio-4k-configurator.ts` | 通用参数输入与输出协议 | C-Max、4K 计算和产品配置 |
| `studio-outdoor-eval.ts` | 通用评估结果格式 | C-Slim、户外工程公式 |
| `studio-geo-personas.ts` | 买家角色结构 | LED 采购角色和问题内容 |
| `studio-geo-revenue.ts` | 发布、点击、引用、询盘对账 | 企业专属站点及经营基准 |
| `studio-handoff.ts` | 任务、来源绑定、返回稿、审稿协议 | LED 专属生成说明 |
| `studio-interlock.ts` | 工件、审核、发布、路由合同 | 三站模板槽与具体地区内容 |
| `studio-pitch.ts` | 选题、事实、片段、图稿引用 | LED 模板参数与行业枚举 |
| `studio-seo-geo.ts` | SEO/GEO 输入输出与归因计算 | 固定品牌、产品领域、站点归属数据 |

已有 `@aihot/contracts` 子路径中，存在测试或外部消费者的导出必须继续可解析。

兼容出口只保存契约要求的名称和单一实现引用。禁止保留两套相同算法。齐普专属旧路径仅在齐普构建中提供，通用客户分发物不携带这些内容。

### B. `packages/backend/src/studio/`

以下功能归属通用核心。

- 选题与资料装配。
- 版本管理、片段合成和旧稿升级。
- 采编辑稿、审稿、批准与修订。
- 证据核验和审稿问题归并。
- 监测导入、差异分析、引用质量与网站体检。
- WordPress API、手工交付与发布恢复。
- 图稿授权、媒体血缘及成品导出。
- 经营归因、成本与观测窗口。

以下内容迁入 `packs/chipshow-led/`。

```text
chipshow-brand-theme
cmax-4k-draft-pack
cmax-elevation
outdoor-cslim-artwork
outdoor-cslim-draft-pack
cmax-assets/
visual-assets/ 中的 LED 专属素材
LED 的 CAMOS 方法与专属写作说明
具体产品、停产型号与市场术语
单箱/整墙比例和点间距校验
三站独立营销建议和供电标准识别
WordPress 分类、标签、特色图配置映射
```

以下混合模块保留通用编排，抽出行业判断。

| 模块 | 迁出内容 |
|---|---|
| `geo-flows-engine` | 固定 Chipshow 别名 |
| `geo-v4-store` | 默认品牌配置 |
| `geo-citation-radar` | 固定站点、回链和行业渠道 |
| `geo-site-audit-18` | 品牌识别、LED 专属证据要求 |
| `geo-audit-remediator` | 针对三站的修复示例和工程红线 |
| `geo-content-policy` | LED 箱体比例等语义规则 |
| `live-url-sentinel` | 固定目标域名表 |
| `studio-figures` | LED 参数校验和工程公式 |
| `studio-figures-render` | LED 图形布局和产品解剖 |
| `studio-pitch-evidence` | LED 技术实体脱敏例外 |
| `studio-interlock-document` | 固定品牌和署名 |
| `studio-wordpress` | 行业分类、标签和媒体映射 |
| `studio-handoff` | 具体行业写作任务说明和示例 |

### C. `packages/backend/src/interlock/`

通用核心拥有以下能力。

```text
工件身份
内容指纹
状态机
版本匹配
审批回执
发布回执
共享模板保护
事务一致性
发布前检查
```

行业包拥有以下能力。

```text
行业声明识别
工程风险词典
允许的安全表述
目标站点及市场组合
行业规范适用范围
产品与行业事实约束
行业模板槽
行业特定关联页
```

具体处理：

- `index.ts` 保留通用状态机。
- `release.ts` 保留事务和发布回执。
- `physical-claims.ts` 中的 LED 维护、电气及设备词典迁入齐普包。
- `site-copy.ts` 保留通用材料投影，工程依据与客户文案由包提供。
- `three-site-routing.ts` 的 URL、canonical、hreflang 检查泛化为站点集合检查，齐普的三站调用合同继续可用。
- `kb-ingest` 拥有证据入库和使用权限。
- `geo-gate` 消费已核验证据，禁止反向驱动知识入库。

### D. 其他目录

同步检查 `site/`、`industry/`、`modules/`、`apps/web/`、`apps/api/`、`scripts/`、`deployment/`、Docker 和数据库初始化。

行业泛化验收必须覆盖整个运行产物。只清理 `packages/` 不算完成。

---

## 2.7 状态所有权

| 业务事实 | 唯一权威来源 | 禁止的第二份状态 |
|---|---|---|
| 来源原文 | `articles`、`article_revisions` | 浏览器自行拼出的原文 |
| 网络核验 | `source_checks` | 模型声明链接已打开 |
| 声明与证据关系 | 既有 `claims`、`claim_bindings` 及版本化证据记录 | 前端确认框直接授信 |
| 选题版本 | `studio_recommendations` | 页面缓存覆盖服务端版本 |
| 正文审稿 | `studio_drafts` | 组件自己的批准状态 |
| 模型费用 | `receipts`、`receipt_attempts` | 根据成功次数估算实际扣费 |
| 公开发布 | 发布回执及 `publication` | 根据文件生成或 WP 草稿推断上线 |
| 图像权限 | `studio-figure-auth` 与血缘记录 | 图像文件存在即默认可用 |
| 监测结果 | `geo-v4-store` 已保存的快照 | 从历史汇总还原虚构原答 |
| 经营事实 | 销售核准、订单和财务记录 | 由访问量自动推算询盘与收入 |
| 当前行业包 | 选定构建清单与实例绑定 | 浏览器 URL 或 localStorage 指定企业 |

---

## 2.8 齐普兼容合同

### 路由与操作

必须保留以下入口及真实调用语义。

```text
/admin/workbench
/admin/studio
/admin/studio?tab=materials
/admin/studio/pitch
/admin/studio/drafts/:id?stage=review
/admin/studio/drafts/:id?stage=cover
/admin/studio/drafts/:id?stage=delivery
/admin/studio/seo-geo
/api/admin/studio/*
/api/admin/studio/seo-geo/v4/:site/*
```

保留历史审稿动作 `confirm`、`return`，以及现有 `update_confirmations`、`submit`、`approve`、`request_revision` 和恢复操作。

保留当前站点关系。

| 发布键 | 监测键 | 正式主机 |
|---|---|---|
| GLOBAL | global | `www.chipshow.com` |
| US | us | `www.chipshowledusa.com` |
| EU | eu | `chipshow.eu` |

独立写作站 `unishineled.com` 保留现有独立写作和交付边界，不进入齐普三站的新监测与业务归因。

### settings 键名

以下键名保持不变。

```text
studio.publishing
studio.geo_personas
studio.geo_published_outcomes
studio.geo_citation_checks
studio.geo_page_clicks
studio.geo_inquiry_confirmations

studio.geo.v4.config.<site>
studio.geo.v4.index.<site>
studio.geo.v4.run.<site>.<id>
studio.geo.v4.audit.<site>.<id>
studio.geo.v4.channels.<site>
studio.geo.v4.remediation.<site>
studio.geo.rights/<site>
```

保留对应的审计事件、版本、并发控制和历史读取规则。

禁止通过给全部历史键名添加行业前缀实现隔离。企业隔离在部署与数据库层完成。

### WordPress

保留：

- `manual` 与 `wordpress` 两种部署交付能力。
- `review`、`one_click`、`automatic` 三种发布偏好。
- `WP_DRAFT_PUSH_ENABLED`。
- `industry-news`、`consumer-display` 和已配置的指南分类。
- 现有词条、特色图及附件逻辑。
- 旧页影子草稿、原 URL、WP ID、基线摘要和独立覆盖确认。
- 旧回执只读恢复。
- 未知结果不重复盲发。

v6 的真实性门禁适用于上述全部模式。

---

## 2.9 数据库迁移方案

### 现有齐普实例

- 保留全部历史迁移及原始账本。
- 新增证据与行业绑定表，使用 `0120` 之后实际可用的迁移编号。
- 不修改已执行 SQL。
- 不在发布迁移中批量回填历史证据。
- 旧稿件和旧来源保留原始状态，缺少完整证据的内容进入待复核队列。
- 历史回执不被重新解释为新证据。

### 新行业实例

建立独立、版本化的 `portable-v1` 新库安装清单。

新库安装清单必须满足：

1. 共用无品牌历史数据库定义。
2. 对含固定齐普地区、域名、题号及工程媒体限制的历史表，采用有独立文件名的通用建表定义。
3. 通用定义使用实际注册的站点、地区和受信任资源关系，禁止以业务代码放宽数据库约束。
4. 齐普专属历史表只在齐普实例安装。
5. 明确记录安装清单版本和实际执行文件。
6. 不伪造历史 SQL 已执行记录。
7. 后续通用在线迁移必须兼容两种已验证的安装基线。
8. 每个新 SQL 仍通过现有在线迁移安全检查。

### 实例绑定

首次初始化保存不可由普通管理请求修改的实例身份。

```json
{
  "schemaVersion": 1,
  "packId": "b2b-universal",
  "databaseProfile": "portable-v1",
  "initializedAt": "RFC3339",
  "installationId": "UUID"
}
```

API、Worker、迁移、恢复与数据导入在业务读写前核对身份。

错包、错库、错媒体目录、错检索索引必须停止，禁止自动接管或覆盖。

历史齐普实例通过显式迁移登记身份，禁止通过默认品牌猜测未知数据库的所有者。

### 已实现的安装身份检查与历史登记

新库执行 `scripts/migrate.ts` 时先核对已有绑定，迁移完成后写入 `settings.aihot_installation_identity`。API 与 Worker 在启动前读取同一条记录。并发启动以实际写入数据库的身份为准。已有绑定的包名、数据库类型或记录格式不符时停止。此处的身份标记仅识别归属，不能证明上文的新版数据库安装清单已经交付。

旧库即使还没有对外发布，只要已有素材、草稿、配置或排队任务，就不能作为新库自动绑定。先核对连接目标和备份，停止旧服务。仅在操作人确认这是原有齐普实例、当前激活包为 `chipshow`、原库有 `0004_admin_ops.sql` 迁移记录时，在迁移前运行下列命令。将占位符替换为实际数据库名，不填完整连接串。

```sh
node --env-file=.env packages/backend/src/installation-identity.ts --register-legacy chipshow EXACT_DB_NAME
```

核对返回的实例编号，再依次执行迁移、种子初始化和服务启动。已有归属不能用此命令改写，来源不明的库应隔离核查。`site/pack.ts` 的 `LEGACY_INSTALLATION_PACK_ID` 只登记这一处历史归属，后续增加 WordPress 客户也不能自行取得旧库权限。等所有旧实例及可恢复的备份都登记身份后，移除首次手工登记入口；所有旧库完成经验证的新版结构迁移后，再移除此历史映射。

---

# 3. 第二支柱：P0 采编真实性与双时效门禁

## 3.1 事故复盘与本次真实核验

### 事故一　NovaStar 软件和固件版本

问题卡出现以下未获得对应发布证据的内容。

- COEX VMP 2.6
- MX40 Pro V2.6
- Low Latency 与 Genlock 可以同时开启

本次实际读取的官方文件给出了可以验证的边界。

| 官方材料 | 可确认事实 |
|---|---|
| [MX40 Pro 规格书 V1.4.0，第 4 页](https://oss.novastar.tech/uploads/2024/06/MX40-Pro-LED-Display-Controller-Specifications-V1.4.0.pdf#page=4) | 文件明确列出低延迟与 Genlock 等功能的互斥条件 |
| [MX40 Pro 用户手册 V1.5.0，第 2 页](https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=2) | 手册修订日期为 2025-09-30 |
| [MX40 Pro 用户手册 V1.5.0，第 30 页](https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=30) | 低延迟开启时不能选择 Genlock 同步源 |
| [VMP 用户手册 V1.5.0，第 62 页](https://oss.novastar.tech/uploads/2025/09/VMP-Vision-Management-Platform-User-Manual-V1.5.0-1.pdf#page=62) | 同样说明低延迟状态对同步源和相位调节的限制 |

由此确定：

- 两条 `2.6` 版本声明在现有证据下必须拦截。
- 手册版本、软件版本、控制器固件版本分别建模。
- 不允许将手册封面的版本号写成固件发布日期或软件发布版本。
- 对已查手册适用范围内的互斥关系，任何相反的兼容性声明必须阻断。
- 未找到某版本的有效证据，只能得出“尚未核实”。不能由此证明它永远不存在。

### 事故二　国星光电 MiP 0404 被写成当期新品

已找到以下可直接打开的官方原文。

| 来源 | 原文日期 | 可确认事实 |
|---|---|---|
| [国星光电透明衬底 MIP 器件加码赋能超高清显示产业](https://www.nationstar.com/home/content/2907) | 2023-11-14 | 官方当时已介绍 MIP-Y0404，并提及其他 MIP 产品 |
| [看！国星光电 MIP 产品长这样](https://www.nationstar.com/home/content/3184) | 2024-05-06 | 官方当时已展示 MIP0404 |
| [Nationstar 英文原文](https://www.nationstar.com/nationstar/content/2041328745236709378) | 2024-05-06 | 英文原文同样介绍 MIP0404 |

原文证明该型号至少在 2024 年已被公开介绍。

采用此材料时，允许作为技术背景和历史演进依据。若要写“2026 年新一代发布”，必须取得能明确证明本次改版、新型号或新事件的独立资料。

`MIP0404`、`MIP-Y0404`、`MIP-C0404` 分别建档。未经证据证明，不得合并为同一产品版本。

---

## 3.2 真实性门禁的产品定义

**所有正式采编卡必须回答五个问题。**

1. 这是谁说的？
2. 原文在哪里？
3. 原文什么时候发布？
4. 我们什么时候采集、什么时候核实？
5. 这段原文具体支持哪一句话？

其中任一项缺失，内容不能以已验证事实的形式进入正式卡片。

“零幻觉”在工程上定义为：

> 已定义的高风险声明无法在缺少受信任证据的情况下通过系统门禁。对尚未被结构化识别的自然语言错误，持续通过人工抽检、反例测试和规则改进降低风险。

系统不得向用户承诺模型能够永远识别所有语义错误。

---

## 3.3 来源核验合同

新增 `@aihot/contracts/provenance`。

```ts
type SourceDateStatus =
  | 'verified'
  | 'missing'
  | 'invalid'
  | 'future'
  | 'conflicting'

type SourceCheckStatus =
  | 'verified'
  | 'unreachable'
  | 'access_denied'
  | 'homepage'
  | 'redirect_rejected'
  | 'unsupported_content'
  | 'empty_content'
  | 'content_changed'

type EditorialStatus =
  | 'captured'
  | 'verification_pending'
  | 'verified'
  | 'blocked'
  | 'stale'
  | 'revoked'

interface SourceCheck {
  id: string
  article_id: string
  revision: number

  source_url: string
  final_url: string | null
  http_status: number | null
  checked_at: string
  content_sha256: string | null

  content_type: string | null
  extraction_version: string
  extracted_text_sha256: string | null

  source_published_at: string | null
  source_date_status: SourceDateStatus
  source_date_precision: 'date' | 'instant' | null
  source_timezone: string | null

  source_status: SourceCheckStatus
}
```

正式实现应将成功与失败状态定义为 Zod 可辨识联合类型。

成功记录必须同时具备：

- 真实 HTTPS 深链。
- 最终有效 HTTPS 地址。
- HTTP 200。
- 完整、非截断的有效文档。
- 可识别的 HTML 或受支持 PDF 正文。
- 真实检查时间。
- 文件摘要与正文提取摘要。
- 有效来源身份。
- 可定位的证据片段。

失败记录允许没有 HTTP 状态或文件摘要，但必须保留具体失败原因，禁止生成虚假的成功字段。

---

## 3.4 URL 必须真正可用

### 允许

```text
https://www.nationstar.com/home/content/3184

https://oss.novastar.tech/uploads/2025/09/
MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=30
```

第二条为排版换行，实际链接必须为单一连续 URL。

### 拒绝

- 单独域名。
- 站点首页。
- 仅添加追踪参数的首页。
- 语言首页。
- 无法定位具体材料的搜索结果页、列表页或栏目页。
- 跳转到首页的旧文章链接。
- 登录页、验证码、付费墙和访问拒绝页。
- HTTP 200 但内容是不存在提示的软 404。
- 非 HTTPS。
- 内网、回环地址及未批准的跳转目标。
- URL 中携带凭据、访问令牌或个人信息。

对以查询参数承载真实文章身份的 CMS 页面，允许来源策略声明其具体文章定位方式。必须验证文章主体，不能仅凭路径包含字符就认定为深链。

### 实现要求

复用 `lib/http-fetch.ts` 的 `guardedFetch`、现有网络边界和正文解析能力。

```text
解析 URL
  → 检查来源和 Deep Link
  → 执行受控 GET
  → 每次跳转重新检查目标
  → 检查 200、类型、完整性
  → 提取原文和日期
  → 计算文件与正文摘要
  → 定位引用
  → 保存核验回执
```

禁止使用 HEAD 成功、搜索结果摘要或域名可以访问作为正文已核实的依据。

采集关闭时只允许复用已保存且仍符合条件的证据。不得为了打开一张卡片自动访问外网。

---

## 3.5 双时效模型

### 第一条时间轴　信源时效性

回答“这件事是什么时候发生或发布的”。

```ts
interface SourceFreshness {
  source_published_at: string | null
  source_date_status: SourceDateStatus
  source_freshness_window: number | null
  date_basis: 'published' | 'observed_version' | null
  version_observed_at: string | null
  event_id: string | null
  classification:
    | 'current_news'
    | 'historical_reference'
    | 'undated_reference'
    | 'future_or_invalid'
    | 'already_reported'
}
```

### 第二条时间轴　采编时效性

回答“平台什么时候处理和核实了它”。

```ts
interface EditorialFreshness {
  editorial_captured_at: string
  editorial_verified_at: string | null
  editorial_status: EditorialStatus
  evidence_revision: number
  verified_document_sha256: string | null
  verification_expires_at: string | null
}
```

两条时间轴独立记录、同时显示。

### 齐普现有时效规则

继续复用 `industry/news-eligibility.ts` 的 G3 判定。

| 材料类型 | 新闻窗口 | 当期使用条件 |
|---|---:|---|
| 展会、项目、市场新闻 | 14 天 | 原文日期可信，事件未重复报道 |
| 上游新品、规格、软件版本 | 30 天 | 原始日期及发布事件有效，版本或产品身份成立 |
| 无日期普通材料 | 无 | 进入资料池，禁止当作当期新闻 |
| 受控软件源基线后出现的新版本 | 30 天 | 保留原有首次观察例外，并提供真实版本证据 |
| 历史资料与常青参考 | 无新闻窗口 | 可用于技术背景，仍需证据和适用性核验 |
| 未来日期或冲突日期 | 无 | 暂停新闻资格，等待修正 |

窗口判断保持现有边界行为。恰好达到窗口上限仍可用，超过窗口即过期。

`observed_version` 必须显示为“首次观察到版本”，不能显示成“厂商发布日期”。

### 新增采编核验有效期

v6 建议初始采用如下配置，属于待用真实运行数据校准的产品参数。

| 使用场景 | 建议核验有效期 |
|---|---:|
| 当期新闻、短讯 | 24 小时 |
| 软件版本、重大兼容性声明 | 24 小时 |
| 常青资料外部链接 | 30 天 |
| 第一方批签及检测 | 采用批签、报告和使用许可中最早到期时间 |

过期后标记 `stale`，等待受控复核。禁止依靠重复更新 `checked_at` 刷新证据。

重新核验旧文章不会修改 `source_published_at`。

### 多来源文章

- 每个事件独立判断时效。
- 每项声明都拥有自己的证据关系。
- 历史参考资料不占新闻事件名额。
- 一个新事件可以引用旧背景，但标题、导语和新闻时间只能由新事件的有效证据支撑。
- 无法辨别新旧事件时进入待核。
- 同一事件已有真实发布历史时，撤回文章不会重新取得首次报道资格。

---

## 3.6 Claim-to-Source 逐项事实合同

```ts
type ClaimKind =
  | 'software_version'
  | 'firmware_version'
  | 'document_version'
  | 'sku'
  | 'numeric_spec'
  | 'compatibility'
  | 'exclusion'
  | 'measurement'
  | 'launch'
  | 'certification'
  | 'commercial_promise'
  | 'company_fact'

interface ClaimEvidence {
  claim_id: string
  claim_kind: ClaimKind

  entity_id: string
  field: string
  value: string
  unit: string | null
  polarity: 'positive' | 'negative'
  conditions: readonly string[]

  source_check_id: string | null
  evidence_record_id: string | null
  receipt_id: string | null

  verbatim_excerpt: string
  locator: {
    page?: number
    section?: string
    start_byte: number
    end_byte: number
  }

  excerpt_sha256: string
  scope: string
  decision: 'supported' | 'contradicted' | 'missing'
}
```

具体状态以严格联合合同实现，外部原文、内部检测记录和 PM 批签分别限定必需字段。

### 证据权威等级

复用现有五种证据身份。

| 身份 | 允许支持的声明 |
|---|---|
| `FIRST_PARTY_MEASURED` | 有真实测量记录的本企业实测结果 |
| `SPEC_CATALOG_BOUND` | 已批准产品规格与适用型号 |
| `UPSTREAM_SUPPLIER_REF` | 上游厂商明确声明的产品能力 |
| `EXTERNAL_AUTHORITY_REF` | 权威机构、标准和法规适用信息 |
| `BENCHMARK_ONLY` | 对标、内部研究和机会判断 |

`BENCHMARK_ONLY` 永远不能证明本企业具备某项产品能力。

### 高风险声明判定矩阵

| 声明 | 必要证据 | 必须阻断的情况 |
|---|---|---|
| 软件版本 | 官方版本发布记录或对应 PM 批签 | 使用文档版本推断软件版本 |
| 固件版本 | 对应设备的固件版本记录 | 使用其他型号、平台版本替代 |
| SKU | 完整型号及对应产品记录 | 合并前后缀不同的型号 |
| 数值规格 | 数值、单位、对象、限定条件全部一致 | 单位错误、缺少条件、把典型值写成保证值 |
| 兼容性 | 同一产品范围内的明确支持关系 | 只证明两项功能分别存在 |
| 互斥条件 | 对应原文中的否定或排除条件 | 丢失 `cannot`、`only`、`except` 等语义 |
| 实测 | 原始实验、方法、样品、条件、结果及授权 | 将厂家数据、公式计算写成自行实测 |
| 新品发布 | 当前发布日期、具体型号、本次发布事件 | 重新抓取旧稿后称新品 |
| 认证 | 对象、证书覆盖范围、有效状态 | 用体系证书代替单品认证 |
| 价格与交期 | 本企业允许公开的最新商业批签 | 历史询价或竞争对手数据 |
| 企业实力 | 经核准的本企业事实 | 复制合作方资产或能力 |

### 内部实验与 PM 批签

内部回执至少保存：

```text
receipt_id
evidence_type
entity_id
applicable_site
applicable_market
method
sample_or_model
conditions
result
source_artifact_sha256
approved_role
approved_at
expires_at
public_allowed
revoked_at
```

PM 可以确认产品规格和适用范围。使用“实测”仍需具备实际测量记录。

内部凭据只能通过管理员权限查看。对外需要来源链接时，必须同时拥有获准公开的对应深链。禁止将内部文件路径、私有网盘、联系人和批签人员资料暴露给读者。

---

## 3.7 证据核验执行算法

### 第一步　冻结输入

绑定原始来源 ID、revision、内容摘要、原文发布时间、实际正文、核验回执和当前稿件版本。

### 第二步　提取所有关键声明

同时检查：

- 中文选题卡和摘要。
- 英文标题、正文与 meta description。
- 表格、FAQ、脚注。
- 图片 ALT、图注、SVG 中的可见文字。
- JSON-LD。
- WordPress 最终 HTML。
- DOCX、Markdown、手工包及社媒衍生稿。

模型可提供候选声明。服务端仍需独立检查版本、型号、数字、单位、比较词、否定、兼容性与实测词汇。

### 第三步　逐字核验

统一原文提取规则：

```text
正文提取 → Unicode NFC → 统一空白 → UTF-8
```

原始文件摘要独立保留。

对每段证据：

1. 确认引用属于已绑定来源的对应 revision。
2. 确认原文片段真实存在。
3. 确认定位范围与片段摘要一致。
4. 确认实体、字段、数值、单位和条件一致。
5. 确认否定、适用范围及互斥关系未被反转。
6. 确认使用权限和批签仍有效。
7. 遇到明确冲突时，冲突优先阻断。
8. 无法确定语义时进入人工核验。

禁止仅依靠模型返回的 `verified: true` 放行。

### 第四步　计算型事实

允许平台通过确定性公式产生派生结果，必须保存：

```text
formula_id
formula_version
input_claim_ids
input_units
computed_value
rounding_rule
output_unit
```

例如齐普的单箱尺寸 `640 × 480 mm` 对应 4:3。四列三行拼接得到 `2560 × 1440 mm`，对应 16:9。

结果可以写为计算值。不得自动转换成实验结果。

### 第五步　生成最终核验决定

```ts
type ProvenanceDecision =
  | {
      status: 'PASS'
      document_sha256: string
      evidence_revision: number
      source_check_ids: string[]
      claim_ids: string[]
      valid_until: string
    }
  | {
      status: 'BLOCK'
      blockers: Array<{
        code: string
        field: string
        claim_id?: string
        source_check_id?: string
        reason: string
        repair: string
      }>
    }
```

核心提供单一纯判断函数。

```ts
evaluateProvenance(input, policy, now)
```

业务操作调用同一个判断结果。不同出口不得维护自己的宽松版本。

---

## 3.8 阻断错误码

| 错误码 | 原因 | 运营可执行动作 |
|---|---|---|
| `SOURCE_DEEP_LINK_REQUIRED` | 只有首页或裸域名 | 补充官方文章或文件深链 |
| `SOURCE_UNREACHABLE` | 原文无法读取 | 更换有效官方来源 |
| `SOURCE_ACCESS_DENIED` | 访问受限 | 使用获授权原件，保留限制记录 |
| `SOURCE_BODY_MISSING` | 没有可核正文 | 补齐正文或移除材料 |
| `SOURCE_DATE_UNKNOWN` | 新闻没有可信日期 | 转入参考资料 |
| `SOURCE_HISTORICAL` | 原始事件超过新闻窗口 | 改成历史资料或补充新事件 |
| `SOURCE_CONTENT_CHANGED` | 被引用正文发生变化 | 重新核验引用及下游稿件 |
| `SOURCE_VERSION_UNBOUND` | 软件或固件版本缺少证据 | 删除版本或补官方发布记录 |
| `CLAIM_QUOTE_MISSING` | 找不到逐字依据 | 重新定位或删除声明 |
| `CLAIM_ENTITY_MISMATCH` | 证据属于其他型号 | 核对准确型号 |
| `CLAIM_CONDITION_LOST` | 关键适用条件被省略 | 补回完整语义 |
| `CLAIM_CONTRADICTED` | 声明与原文相反 | 更正或删除 |
| `MEASUREMENT_RECEIPT_REQUIRED` | 实测声明无记录 | 补实验回执或明确改成厂商数据 |
| `EDITORIAL_REVERIFY_REQUIRED` | 核验已过期 | 发起重新核验 |
| `DOCUMENT_CHANGED_AFTER_VERIFY` | 内容版本变化 | 重新检查当前版本 |
| `PACK_SCOPE_MISMATCH` | 品牌或实例不一致 | 停止交付并纠正目标 |

同一问题在工作台显示一次，附事实、出处、影响和建议动作。

不得通过普通 checkbox 消除真实性 BLOCK。

---

## 3.9 数据库存储

在既有来源、稿件和知识表基础上，新增最少必要的证据存储。

### `source_checks`

保存每次来源核验的不可变结果。

```text
id                         uuid PK
article_id                 text FK
revision                   integer
source_url                 text
final_url                  text
http_status                integer
checked_at                 timestamptz
content_sha256             text
extracted_text_sha256      text
content_type               text
extraction_version         text
source_published_at        timestamptz
source_date_raw            text
source_date_status         text
source_date_precision      text
source_timezone            text
status                     text
failure_code               text
```

保存原始时间精度。只有年月日的来源不能虚构具体发布时间。

### `editorial_verifications`

保存某项内容、某一版本和证据集合的核验决定。

```text
id                         uuid PK
subject_type               text
subject_id                 text
subject_version            integer
document_sha256            text
pack_id                    text
pack_version               text
policy_version             text
editorial_captured_at      timestamptz
editorial_verified_at      timestamptz
valid_until                timestamptz
status                     text
evidence_manifest          jsonb
decision                   jsonb
created_at                 timestamptz
```

`subject_type` 至少支持：

```text
material
recommendation
draft
brief_item
publication
social_derivative
```

### `editorial_claim_evidence`

保存精确声明位置与来源回执的联系。

```text
verification_id
claim_id
source_check_id
kb_record_id
internal_receipt_id
field
locator
verbatim_excerpt
excerpt_sha256
entity_id
claim_kind
conditions
decision
```

现有 `claims`、`claim_bindings` 和 `kb_records` 继续承担其已经拥有的企业事实和知识关系。

新增记录保存“本次稿件使用了哪一次证据”的版本关系，避免重新复制整个知识库。

### 迁移与性能

- 每个迁移文件一条在线安全语句。
- 索引使用 `CREATE INDEX CONCURRENTLY IF NOT EXISTS`。
- 建立 `(article_id, revision, checked_at)` 检索。
- 建立 `(subject_type, subject_id, subject_version)` 检索。
- 建立有效核验记录与到期检查索引。
- 列表页批量读取当页证据，禁止逐卡查询。
- 历史补证单独执行，禁止在发布迁移中发起网络请求或模型调用。

---

## 3.10 API 合同

在既有管理路由下增加：

| HTTP | 路径 | 操作 |
|---|---|---|
| GET | `/api/admin/studio/materials/:id/provenance` | 查看来源、双时效与证据关系 |
| POST | `/api/admin/studio/materials/:id/verify` | 按当前 revision 发起核验 |
| GET | `/api/admin/studio/drafts/:id/provenance` | 查看当前稿件逐项声明 |
| POST | `/api/admin/studio/drafts/:id/verify` | 核验当前稿件版本 |
| POST | `/api/admin/studio/drafts/:id/evidence` | 绑定已授权证据 |
| GET | `/api/admin/studio/verification-queue` | 查看缺证据、冲突及过期项目 |

所有写操作要求管理员认证、CSRF、目标实例和预期版本匹配。

示例请求：

```json
{
  "expected_revision": 3,
  "request_id": "UUID"
}
```

示例返回：

```json
{
  "editorial_status": "verified",
  "source_freshness": {
    "source_published_at": "2024-05-06",
    "source_date_status": "verified",
    "source_freshness_window": 30,
    "classification": "historical_reference"
  },
  "editorial_freshness": {
    "editorial_captured_at": "2026-12-23T06:17:08.258Z",
    "editorial_verified_at": "2026-12-23T06:17:08.258Z",
    "editorial_status": "verified"
  },
  "allowed_uses": [
    "historical_reference"
  ],
  "news_eligible": false
}
```

上述返回为目标接口示范，时间采用本次只读核验记录。

HTTP 状态约定：

- `200` 已有核验结果。
- `202` 已受理异步核验。
- `400` 输入合同错误。
- `403` 缺少权限或安全阀关闭。
- `404` 当前实例不存在该对象。
- `409` 版本、状态或实例冲突。
- `422` 正式交付缺少必要证据。

旧 API 的既有错误合同保持原样，新增能力通过稳定业务错误码解释。

---

## 3.11 工作台交互

### 已核实的历史资料卡

> **国星光电 MIP0404 的早期公开资料**
>
> 国星光电在 2024 年的官方报道中已展示 MIP0404，可用于核对器件发展历程。
>
> **信源时效性**　2024-05-06 · 历史资料<br>
> **采编时效性**　2026-12-23 · 原文已核验<br>
> **来源**　[国星光电｜看！国星光电 MIP 产品长这样 ↗](https://www.nationstar.com/home/content/3184)
>
> `查看原文依据`　`用于常青稿`

### 已核实的工程约束卡

> **MX40 Pro 开启低延迟后，Genlock 同步源受到限制**
>
> NovaStar 用户手册 V1.5.0 对这一组合给出了明确限制。选型时需要核对项目实际采用的设备与版本。
>
> **信源时效性**　2025-09-30 · 技术参考<br>
> **采编时效性**　2026-12-23 · 原文已核验<br>
> **来源**　[NovaStar｜MX40 Pro 用户手册，第 30 页 ↗](https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=30)
>
> `查看约束原文`　`用于工程选型稿`

### 缺证据材料

运营核验队列显示：

> **有一项软件版本待核实**
>
> 当前资料无法证明稿件中的软件版本。<br>
> 建议补充厂商版本发布记录，或删除未核实的版本描述。
>
> `补充来源`　`移除声明`　`转参考资料`

正式推荐区、买家可见卡片和交付预览不得继续展示被阻断的错误声明。

管理员仅在受控纠错详情中查看原始错误文本，并明确标为待核内容。

### 可访问性要求

- 来源使用真正的 `<a href>`。
- 站点名称和文章标题均可点击。
- PDF 支持页码定位。
- 使用键盘可以打开证据。
- 状态同时使用文字和颜色表达。
- 不采用悬浮提示作为唯一证据入口。
- 手机和桌面都能看到两条时间轴。

---

## 3.12 本次真实核验样本

以下记录来自本次实际 HTTPS GET 与内存正文解析，可用于建立首批回归样本。未写入生产数据库。

### NS-0404-01

```yaml
source_url: https://www.nationstar.com/home/content/3184
final_url: https://www.nationstar.com/home/content/3184
http_status: 200
checked_at: 2026-12-23T06:17:08.131Z
content_sha256: bbad265ec6cc04c8f1c5640b8105886710ef934ecf39aa70e4cdfa6a7ba98c28
source_published_at: "2024-05-06"
source_date_status: verified
source_date_precision: date
editorial_captured_at: 2026-12-23T06:17:08.258Z
editorial_verified_at: 2026-12-23T06:17:08.258Z
classification: historical_reference
news_eligible: false
excerpt: "图中显示的是国星光电可实现量产的最小器件MIP0404"
excerpt_sha256: 355a7868729407c46bedcdd9c73fddfec9ad3b06c62be7a26b33f707d2858ce7
```

[原文核对](https://www.nationstar.com/home/content/3184)

### NOVA-MX40-01

```yaml
source_url: https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf
final_url: https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf
http_status: 200
checked_at: 2026-12-23T06:16:42.390Z
content_sha256: 592444fbce1d783eb1f15d9e1998df649fe8cbd6d5c9a7123b0cdab6b6ea0569
source_published_at: "2025-09-30"
source_date_status: verified
source_date_precision: date
editorial_captured_at: 2026-12-23T06:16:42.556Z
editorial_verified_at: 2026-12-23T06:16:42.562Z
document_version: V1.5.0
classification: historical_reference
news_eligible: false
locator:
  page: 30
excerpt: "When low latency is enabled, the sync source cannot be set to Genlock."
excerpt_sha256: f84ef2abd6323610cddaace2c948e6f3bec5b83e37239541560c794515fa36d0
```

[原文核对](https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=30)

测试使用固定、获准保存的最小引文与合成文档。线上 HTML 可能包含变化的浏览计数，因此每次真实复核都记录新的原始文件摘要和提取正文摘要。原始文件变化后，必须重新比较证据片段与业务语义。

---

# 4. 第三支柱：端到端 AI 工作流

## 4.1 总体业务链路

```mermaid
flowchart LR
    A[买家问题与经营资料]
    B[脱敏与行业规则]
    C[AI 可见度洞察]
    D[官网体检]
    E[机会排序]
    F[采集与原文核验]
    G[证据约束采编]
    H[工程与商业复核]
    I[图稿与交付]
    J[引用 点击 询盘]
    K[订单与经营收益]
    L[已验证经验沉淀]

    A --> B --> C --> D --> E
    E --> F --> G --> H --> I
    I --> J --> K --> L --> B
    H -->|缺少事实| F
    J -->|复测发现缺口| E
```

每一步均保存输入、输出、版本、责任角色、执行状态和下一动作。

---

## 4.2 L0–L3 跨行业知识泛化

### L0　企业实例层

保存真实业务材料。

- 原始询盘。
- 产品资料。
- 工程记录。
- 报价版本。
- 内部审批。
- 订单与收款记录。
- 异常及售后情况。

只允许当前企业获授权岗位读取。

### L1　商业机制层

从真实实例中提取：

```text
触发条件
实际动作
可能原因
影响
损失或收益
相反案例
验证方法
```

例如客户将提货方式从自提改为送到指定地点，原报价没有覆盖新增服务范围。

先验证原合同是否已有包干安排，再判断是否发生费用漏算。

### L2　跨行业元规则层

只允许无主体、无金额、无具体客户身份的通用判断进入共享库。

```json
{
  "id": "R01",
  "if": "scope_changed_and_cost_uncovered",
  "action": "hold_affected_item",
  "owner": "cost_role",
  "proof": "new_cost_basis",
  "except": "valid_coverage",
  "unknown": "request_scope_review"
}
```

共享前必须通过三个检查。

1. 有反例能证明规则何时不适用。
2. 不借用原企业数字也能在另一行业运行。
3. 无法通过罕见地区、日期、金额和工艺组合识别原始客户。

### L3　六个行业参数槽

| 参数槽 | 必填定义 | 责任人 |
|---|---|---|
| ACV | 币种、合同周期、年化依据、区间、样本日期 | 财务 |
| Decision Chain | 必经角色、顺序、否决权、审批方式 | 销售主管 |
| Compliance Redlines | 市场、禁止动作、依据版本、复核角色 | 业务或合规负责人 |
| Deliverable Form | 计量单位、服务范围、验收凭据 | 履约负责人 |
| Acquisition Hub | 主获客渠道、辅助渠道、识别方法 | 运营 |
| Margin Floor | 核算单位、金额底线、比例底线、例外审批 | 财务负责人 |

每个实填值附带生效日期、复查日期、批准岗位和证据编号。

一次性项目保留项目总额。没有年度合同承诺的物流单票不得乘十二作为 ACV。

### 知识跨行业迁移验收

使用三笔虚构业务：

| 场景 | 预期 |
|---|---|
| 新增交付责任，现有成本未覆盖 | 暂停受影响费用项 |
| 已有有效包干凭据 | 记录依据并继续其他检查 |
| 无法判断责任是否发生变化 | 交业务负责人确认 |

三个场景全部放行或全部阻断都视为泛化失败。

---

## 4.3 Innflows 四中心产品结构

在现有 `/admin/studio/seo-geo` 工作区延续四中心。

| 中心 | 运营需要回答的问题 | 主要输出 |
|---|---|---|
| 可见度洞察 | 客户问 AI 时，我们有没有进入答案？ | 问题缺口、竞争对手、引用页 |
| 官网体检 | 网站哪一页缺少能被理解和引用的证据？ | 18 项体检和修复工单 |
| 内容工坊 | 应当修哪段、补什么事实、画什么图？ | 有证据的稿件、FAQ、工程图 |
| 回报观察 | 修改之后带来了什么商业结果？ | 引用、点击、询盘、经营对账 |

四中心共用企业包和站点上下文。

---

## 4.4 中心一　可见度洞察

### 监测维度

每个原答保留：

```text
pack_id
site_id
sample_market
language
concept_id
track
prompt
engine_id
model_version
round
observed_at
answer_text
rank
recommendation
claims
citations
unverified_links
```

`site_id` 与 `sample_market` 独立。

齐普全球站在美国采样，仍归全球站监测记录。

### FLOWS 评分

沿用现有算法和权重。

| 维度 | 权重 | 计算原则 |
|---|---:|---|
| FI 自然提及 | 25% | 未点名品牌问题中的真实正文提及 |
| LO 选型推荐 | 25% | 排名表现及点名问题的事实支持 |
| OV 引用质量 | 20% | 可核验事实与引用原文的一致性 |
| WS 官网就绪 | 15% | 目标页面适用体检项的通过情况 |
| SI 发布成果 | 15% | 成熟页面的引用及合格询盘观察 |

保持现有门槛：

- NC 问题至少 10 道。
- BC 问题至少 5 道。
- NC 数量不少于 BC。
- 可参与选型排名的 NC 问题至少 5 道。
- 至少 2 个监测模型。
- 实答覆盖率达到现有 90% 要求。
- 分模型检查 NC、BC、选型覆盖率。
- 发布成果至少 5 个有效成熟页面。
- 成熟窗口 28 天。

保留现有 LO 的 65% 排名与 35% 事实核准组合，以及 SI 的 60% 引用与 40% 合格询盘组合。

任一必需维度未知，总分保持未知。

### Citation Radar

必须提供：

- 自有品牌、竞争品牌、其他来源分类。
- 回答正文品牌提及。
- 已核实引用。
- 单独网址线索。
- 引用域名及份额。
- 可追溯原答。
- 竞争对手已进入、当前品牌未进入的买家问题。
- 对应目标页和建议采编动作。

裸网址不增加自然提及。

单独出现链接不等于获得独立背书。

自投渠道、竞争对手和自有域名分别记录。

站外渠道推荐不得自动发帖、购买链接或对外发送消息。

---

## 4.5 中心二　官网 18 项体检

保持现有规则编号，规则实现唯一。

| 编号 | 核验对象 |
|---|---|
| D1 | 搜索与访问许可 |
| D2 | 机器可读导航 |
| D3 | 规范链接与地区版本 |
| D4 | 索引政策 |
| D5 | 首次 HTML 响应中的静态采购信息 |
| D6 | 页面响应状态与重定向 |
| U1 | 页面主体实体 |
| U2 | 采购摘要 |
| U3 | 结构化数据 |
| U4 | 规格结构 |
| U5 | 法域与工程声明 |
| U6 | 采购咨询入口 |
| T1 | 事实批签 |
| T2 | 商业承诺时效 |
| T3 | 认证溯源 |
| T4 | 品牌身份 |
| T5 | 图片来源与授权 |
| T6 | 标准配置与定制边界 |

结果保留：

```text
PASS
FAIL
PENDING_PM
GRAY
NA
```

每一项失败或 PM 待核必须给出四段工单。

```text
当前问题
实际证据
具体修复
复验方法
```

机器合同保留现有 `symptom`、`evidence`、`repair`、`acceptance` 及对应工单投影。

### GSC Preflight

交付前核对：

- JSON-LD 语法。
- Schema 实体与可见正文一致。
- Dataset 许可。
- VideoObject 时间、时区、时长和实际播放主体。
- ImageObject 授权信息。
- canonical 与可索引状态。
- WordPress 保留查询参数。
- 核心产品 DOM 是否遭到意外修改。
- 已停产 SKU。
- 跨市场标准和单位混入。
- 语言目录与 CSM 所有权。

保留冻结的 `csm-sitemap.xml` 及标识 `4edaa026`。

系统以离线副本出具建议。任何站点写入继续遵守现有授权与发布合同。

---

## 4.6 中心三　证据约束内容工坊

### 采编阶段

| 阶段 | AI 可以做什么 | 系统必须验证什么 |
|---|---|---|
| 机会识别 | 聚合买家问题、判断内容缺口 | 原答、来源和实际目标页 |
| 脱敏 | 提示敏感字段和业务实体 | 服务端脱敏规则与人工复查 |
| 拆题 | 分解买家子问题 | 每个问题是否可回答 |
| 备料 | 推荐相关原文和资料 | 原文真实存在、来源有效 |
| 事实装配 | 从材料中提出候选声明 | 逐字引文、实体、数值、范围 |
| 编辑计划 | 提议标题、段落和证据顺序 | 每段可用事实集合 |
| 片段写作 | 使用已提供的 `fact_id` 成稿 | 声明覆盖、引用与内容比对 |
| 工程复核 | 标记冲突并建议保守改写 | 工程批签和适用规则 |
| 配图 | 挑选模板并提出参数 | 参数来源、计算公式和媒体授权 |
| 审稿交付 | 指出未解决问题 | 当前版本、证据、权限与回执 |
| 复测 | 解释结果与后续机会 | 真实观察数据与统计口径 |

### 模型输入合同

```json
{
  "task_id": "task-001",
  "pack_id": "chipshow-led",
  "site_id": "global",
  "buyer_question": "Buyer question",
  "allowed_fact_ids": ["F01", "F02"],
  "facts": [
    {
      "id": "F01",
      "entity": "MX40 Pro",
      "kind": "exclusion",
      "value": "Genlock unavailable with low latency",
      "source_check_id": "source-check-001"
    }
  ],
  "required_output": "evidence_bound_fragment"
}
```

模型只能引用本次允许的事实集合。

### 模型输出合同

```json
{
  "html_en": "<p>...</p>",
  "zh_review": "中文审稿说明",
  "used_facts": ["F01"],
  "claim_links": [
    {
      "fact_id": "F01",
      "field": "html_en",
      "statement": "..."
    }
  ],
  "unresolved": []
}
```

服务端检查输出，拒绝不存在的事实编号、虚构引用及未绑定关键声明。

继续保留现有片段生成最多 6 个事实、人工现有图稿最多 30 项事实的不同约束。

### 内容路径

- 新闻短讯按 5–12 个独立、合格事件形成一期。
- 短文章围绕有来源的新事件和买家问题。
- 长文解决一个真实采购或工程问题。
- 旧页升级保留批准范围之外的原始片段。
- 销售清单绑定实际项目上下文。
- 社媒稿绑定父稿版本并独立复核。
- 齐普英文交付继续与 CSM 翻译分工协作。

---

## 4.7 参数化 SVG 视觉系统

### 通用能力

平台负责：

- 参数合同。
- 单位与数值范围检查。
- 证据绑定。
- 确定性绘制。
- 文本转义。
- SVG、PNG、WebP 输出。
- ALT 与 caption。
- 图稿版本和位置。
- 授权与撤销。
- 可访问版数据表。

行业包负责：

- 图形物理结构。
- 专属参数。
- 专属公式。
- 图形语义。
- 行业词汇和品牌视觉。

### 图稿合同

```ts
interface FigureRequest {
  template_id: string
  template_version: string
  parameters: Record<string, unknown>
  fact_ids: readonly string[]
  draft_id: string
  draft_version: number
  purpose: 'article' | 'engineering' | 'sales'
}
```

每个模板用自己的 Zod 合同解析 `parameters`。

### 齐普现有模板

```text
grid-sizer
bar-compare
layer-stack
signal-flow
```

保持现有确定性输出和工程参数约束。

齐普原有 C-Max、C-Slim、工程视觉与图稿授权工程继续在专属行业包中运行。

### 视觉真实性红线

- 效果图不能作为实拍证据。
- 结构示意不能作为检测记录。
- 计算图必须显示可追溯的输入。
- 不得将 AI 生成场景写为真实客户现场。
- 失效授权阻断后续下载和使用。
- 无法验证的图片不能通过编辑确认获得授权。
- 图稿质量不足可以移除该图，正文按自身证据独立验收。

---

## 4.8 中心四　归因与 ROI 对账

### 经营事件链

```text
监测问题
→ 机会
→ 稿件版本
→ 真实发布回执
→ 页面观测
→ 合格询盘
→ 项目
→ 订单或委托
→ 交付
→ 财务确认
```

### 四维归因

| 维度 | 定义 |
|---|---|
| 曝光 | 有数据依据的展示和 AI 引用 |
| 首次触达 | 最早可核实的商业接触 |
| 最后归因 | 指定转化节点前最后一次有证据的来源 |
| 经营贡献 | 实际收入扣除已确认成本后的项目贡献 |

同一项目允许不同阶段存在不同来源。

同一笔收入只能进入经营汇总一次。

### 计算规则

```text
项目经营贡献
= 已确认收入
- 折让及退回
- 项目直接成本
- 未包含在直接成本中的试样与异常成本
- 可归属获客成本
```

```text
可归属投资回报率
= 可归属增量经营贡献 ÷ 已确认投入
```

只有具备明确归因依据、完整观察窗口和非零投入时才计算 ROI。

缺乏增量对照时只展示项目经营贡献和费用，不声称投资产生了相应增量。

所有金额必须绑定币种、期间、费用编号和批准汇率。

### 齐普 CRM

沿用业务负责人已确认的固定入口。

```text
客户 → 商机 → 商机管理
```

关联方式：

```text
AccountObj._id
    → NewOpportunityObj.account_id
```

商机标题使用 `field_ntt98__c`。

允许同一客户对应多个项目。新询盘先核对客户和已有商机。

不恢复已经停用的销售线索池。

---

## 4.9 AI 安全阀与费用

默认配置：

```dotenv
COLLECT_ENABLED=false
MODEL_CALLS_ENABLED=false
FEISHU_CONTENT_PUSH_ENABLED=false
FEISHU_INTERNAL_ENABLED=false
INDEXNOW_SUBMIT_ENABLED=false
WP_DRAFT_PUSH_ENABLED=false
STUDIO_DELIVERY_MODE=manual
```

全部安全阀只接受小写 `true`。

### 模型调用边界

1. 所有付费调用通过 `providers/receipts.ts`。
2. 只有 Worker 可以发起正式模型任务。
3. 调用前保存逻辑请求与尝试记录。
4. 请求身份绑定任务、输入版本、行业包版本、模型、提示词及有效配置。
5. 预算按真实尝试计入。
6. 原始返回先保存，再执行后续业务写入。
7. Studio 付费请求结果未知时禁止自动重发。
8. 已存在有效返回时优先复用并重新验证。
9. 沿用现有其他任务的既定恢复机制，不扩大自动重试范围。
10. 页面阅读、监测浏览、复制、筛选和历史回放零模型调用。

费用状态分别显示已确认、已拒绝、未知、未执行和预算不足。

禁止将未知费用显示为免费。

---

# 5. 第四支柱：多分支、多行业适配

## 5.1 Git 分支矩阵

```text
75e19a4
  │
  └── feat/aihot-generalized-v6
        │
        ├── packs/chipshow-led
        ├── packs/b2b-universal
        │
        └── main
              │
              ├── pack/hemao-coated-textiles
              │     └── packs/hemao-coated-textiles
              │
              └── pack/zhufu-logistics
                    └── packs/zhufu-logistics
```

### 主分支

允许包含：

- 通用核心。
- 齐普默认行业包。
- 无企业私有资料的 B2B 通用起步包。
- 通用测试与合成数据。
- 客户适配所需的公开方法。

### 客户分支

允许包含：

- 经过确认的对应行业包。
- 对应行业自动化测试。
- 获授权的公开内容及合成业务样例。
- 客户独立交付清单。

禁止包含：

- 其他客户的私有资料。
- 真实联系人和个人联系方式。
- 原始询盘、合同、报价、客户录音。
- 实际利润、账户密码和 API 凭据。
- 其他品牌的写作资料、素材、检索索引和演示卡片。

Git 分支只承担开发管理。客户实际分发通过单包构建完成，禁止直接把含其他品牌历史的完整 `.git` 仓库交付客户。

客户分支中产生的通用改进，提取为不含企业数据的独立提交，再回合主线。

---

## 5.2 品牌隔离模型

每个实例独立拥有：

```text
PostgreSQL 数据库及账号
实例身份
来源配置
私有知识库
检索索引
模型会话
媒体目录
审计与费用回执
缓存
备份
交付目录
WordPress 目标
外部服务凭据
```

企业间只共享经过批准的 L2 通用规则和 L3 空白模板。

每次数据读取必须由当前实例身份决定可访问范围。

### 防串品牌检查

生成、审稿、打包和分发都检查：

- 企业中英文名。
- 企业缩写和旧名称。
- 域名与子域名。
- Logo 和媒体资源指纹。
- 专属 SKU。
- 专属标准、市场说明和提示词。
- WordPress 分类与目标地址。
- 私有来源 ID 和知识记录 ID。
- 测试植入的跨品牌虚构标记。

通用版不得出现任何真实企业的客户业务内容。

---

# 6. 行业包 A：禾茂工业材料与技术纺织品

**仅进入 `pack/hemao-coated-textiles` 的专属实现与交付文档。**

## 6.1 产品定位

服务东莞禾茂塑胶制品的涂层、复合材料和技术纺织品业务。

首要目标是将买家的材料问题转化为**可复核的选材、试样和项目推进请求**。

## 6.2 双业务模式

```text
MATERIAL_SALE
CONTRACT_PROCESSING
```

| 模式 | 核心问题 | 主要交付 |
|---|---|---|
| 材料销售 | 买家需要什么结构和用途的材料？ | 选材说明、可用样件、规格确认 |
| 来料加工 | 买家提供的基布是否适合目标工艺？ | 来料评估、试贴方案、异常反馈 |

用户在指南、材料详情和应用页之间切换时保留采购意图。

不能因为阅读公共指南而丢失其原有业务模式。

## 6.3 四实体信息架构

```mermaid
flowchart TD
    M[Material 材料]
    A[Application 应用]
    P[Problem 工程问题]
    B[Business Mode 业务模式]
    Q[带上下文的询盘]

    M <--> A
    A <--> P
    P <--> M
    M --> B
    A --> B
    P --> B
    B --> Q
```

### 材料实体

纳入 TPU 膜、TPU 复合布、涂层织物、Hypalon、RPET 等候选领域。

每个材料必须区分：

```text
可验证的供应能力
可验证的加工能力
待工厂确认
仅作行业知识
已停用
```

Hypalon、RPET 等产品不得仅凭研究计划或同业资料自动标为禾茂现售产品。

### 应用实体

围绕实际业务批准的干袋、充气结构、户外用品、工业柔性容器及相关应用进行建设。

医疗等高要求用途只在产品和合规依据齐全时进入可交付内容。

### 工程问题实体

优先覆盖：

- 防水与气密区别。
- 涂层和贴合区别。
- 聚醚与聚酯 TPU 选择。
- 焊接与缝合适用范围。
- 水解与剥离。
- 来料基布适配。
- 试焊和试样验证。
- 转角、接缝与阀座风险。

### 业务模式实体

通过材料销售和来料加工分别引导下一步。

---

## 6.4 询盘合同

基础输入沿用审计材料中的低门槛原则。

```text
Company
Country
Email
```

上述联系方式进入企业已有、获授权的业务接收端。采编平台只接收必要的脱敏项目编号和业务上下文。

自动带入：

```text
business_mode
material_reference
application
problem
source_page
guide_context
sample_intent
```

技术参数允许未知，不能强迫客户编造厚度、克重、焊接温度或测试条件。

后续由业务人员按需要逐项询问。

---

## 6.5 Rule 0 厂内自检红线

**厂内自检记录一律不挂外部标准号。**

| 工序 | 可以证明的范围 |
|---|---|
| 来料 | 本次收到的材料、标记和观察情况 |
| 流延贴合 | 当前加工结构、生产记录和留样 |
| 高频试焊条 | 对应试片在指定条件下的观察 |
| 出货核卷 | 对应卷号与已核对的规格版本 |

强制阻断：

- 厂内观察自动升级为 ISO、ASTM、EN 等检测结论。
- 体系类文件被用于证明单项材料性能。
- 试片表现被写成整个成品的防漏保证。
- 材料参数被扩大到接缝、阀门和完整成品。
- 未核实的客户合作、认证、检测数值和现货承诺。

第三方报告必须绑定真实原件、样品、方法、日期、范围和公开许可。

### 样品商业规则

- 常备现货样按已有企业政策执行，须先取得仓库对目标结构和颜色的确认。
- 需要专门开机的定制样转入开机费核算。
- 相似结构的替代样保留差异说明。
- 探索样不能自动视为最终签板。
- 实际费用、邮寄安排和特殊样品范围按本次业务批准执行。

---

## 6.6 禾茂参数化视觉模板

| 模板 ID | 作用 | 输入示例 |
|---|---|---|
| `textile-layer-stack` | 材料层次与组合 | 基布、膜面、贴合层 |
| `seam-overlap` | 接缝与搭接结构 | 试片方向、接触面、结构参数 |
| `weld-sample-plan` | 直缝、转角和贴片验证 | 样件、试验位置、状态 |
| `material-selection-matrix` | 选材比较 | 已批准材料与应用边界 |
| `inspection-lineage` | 工序与证据关系 | 工序记录和样件编号 |

图稿的层次、颜色和结构示意显示“示意图”，不能推断真实库存或试验结果。

---

## 6.7 禾茂商业转化链

```text
买家问题
→ 材料或加工意图
→ 选材依据
→ 试样申请
→ 仓库或工程确认
→ 常备样 / 开机样
→ 包厂反馈
→ 指定单
→ 实际订单
→ 项目经营贡献
```

首期验收：

1. 两种业务模式能独立进入和恢复。
2. 材料、应用、问题三种入口能够交叉到达。
3. 规格缺失时允许发起有效咨询。
4. 厂内记录套用外部标准的案例全部被阻断。
5. 不能确认的产品与性能不会进入正式页面。
6. 用户切换指南后保留业务上下文。
7. 客户构建产物中其他品牌的识别标记为零。

---

# 7. 行业包 B：祝福国际物流

**仅进入 `pack/zhufu-logistics` 的专属实现与交付文档。**

## 7.1 产品定位

围绕化工产品、危险品及工业品海运业务，优先解决：

1. 海外英文询价快速拆解。
2. 运输任务跨人员交接。
3. 费用异常和单票毛利核对。
4. 目标企业筛选及指定货代权判断。
5. 能够经受客户追问的企业宣发。

根据访谈约束，首期采用零新增现金投入、每周一至两小时训练、人工复核后对外发送的方式。

禁止让 AI 自动承诺运输时效、判定危险货物属性、批准价格、报关、放货或付款。

---

## 7.2 三个目标市场

| 方向 | 首要业务问题 | 必须核实 |
|---|---|---|
| 越南胡志明 | 工厂补料、批次衔接和到仓窗口 | 实际港口、到仓要求、当地承接方 |
| 柬埔寨金边 | 建材五金、设备和多供应商集货 | 卸货点、转接段、清关责任和尾程费用 |
| 阿联酋迪拜 | 工业及项目货物分批到场 | 进场窗口、承运条件、仓储及附加费用 |

三个方向分别建立资料、页面、问题、业务校验和费用字段。

不能用一个地区的热线、费用、代理资质或经验推断另一地区的实际履约能力。

---

## 7.3 IMDG 合规核对

IMO 官方资料确认，IMDG Code 2024 Edition 中的 Amendment 42-24 自 2026 年 1 月 1 日起强制适用。具体适用范围和例外须依据当前正式规则核对。[IMO 官方版本说明](https://www.imo.org/en/publications/pages/imdg%20code.aspx)

IMDG 的相关规定适用于海运包装危险货物。散装化学品及其他运输方式应进入其相应的专业审核路径。[IMO 危险货物运输说明](https://www.imo.org/en/ourwork/safety/pages/dangerousgoods-default.aspx)

平台仅承担**资料完整性、版本和专业审核状态管理**。

### 业务核对清单

| 核对项 | 系统记录 |
|---|---|
| 原始品名 | 原文、翻译和资料版本 |
| SDS | 是否取得、版本、日期、待核事项 |
| 危险货物分类信息 | 专业人员已确认、待核或不适用 |
| UN 编号 | 由获授权专业来源提供的记录 |
| 正式运输名称 | 已核记录及依据 |
| 类别与包装组 | 专业审核状态 |
| 海洋污染物相关信息 | 对应审核依据 |
| 包装、标识及单证 | 专业检查回执 |
| 船公司与港口条件 | 本次书面承运确认 |
| 起运、中转与目的地要求 | 各责任主体与依据版本 |
| 当前规则版本 | 核验日期和适用版本 |
| 业务批准 | 角色、记录、有效期限 |

禁止 AI 根据商品俗名独立生成运输分类或危险属性结论。

禁止以取得 SDS 代替正式运输审核。

未完成专业核验时，系统只生成缺项清单和内部追问草稿。

---

## 7.4 三分钟 RFQ 拆解器

### 业务目标

在典型英文询盘中，将首次结构化整理和对照时间控制在三分钟以内。

实际达标情况通过同题人工计时验证。

### 输入

```text
询价编号
收到时间与时区
脱敏后的英文原文
已批准引用的资料摘要
已批准业务条款
```

### 输出

| 字段组 | 核心字段 |
|---|---|
| 询价身份 | RFQ 编号、渠道、时间、版本 |
| 货物 | 原始品名、中文说明、资料审核状态 |
| 地点 | 提货点、工厂数量、目的地、实际港口 |
| 货量 | 数量、毛重、体积、计费单位 |
| 时间 | 备货时间、到仓窗口、尚未确认日期 |
| 范围 | 到港、到仓、清关要求、费用承担方 |
| 决策 | 指定货代权、现有合作方、审批人 |
| 下一步 | 可以核价、需要追问、转专业审核 |

### 合成验收样例

> Could you quote door delivery for adhesive from two factories in Dongguan to our warehouse near Ho Chi Minh City next month?

正确输出：

- 两个提货来源。
- 胡志明附近仓库。
- 目的为送到仓库。
- 货物原词保留。
- 实际港口、重量、体积、日期、资料和服务范围待核。
- 生成追问草稿。
- 不自动报价。
- 不判断货物运输类别。
- 不登记为正式委托。

### 新客户审批

依据 Q44 的原始勾选结果，普通新客户也需要负责人先确认。

价格接受与明确运输委托分别记录。没有明确委托凭据，禁止进入已委托状态。

---

## 7.5 一票八阶段交接

| 阶段 | 关键任务 | 必备凭据 |
|---|---|---|
| 1. 发货前准备 | 采用报价、明确委托、服务范围、收款节点 | 委托和采用版本 |
| 2. 订舱 | 申请、确认、SO、截止时间 | 舱位确认与变更通知 |
| 3. 提货与装柜 | 分厂备货、提货、装柜交接 | 对应交接记录 |
| 4. 出口报关 | 提交、审核、放行状态 | 对应正式回执 |
| 5. 单证、开船与放货方式 | VGM、补料、提单、离港、付款、放货授权 | 各项独立凭据 |
| 6. 到港 | ETA、实际到港、到货通知、免用期 | 船方通知和当地回执 |
| 7. 进口清关与放货 | 清关进度、税费、各方放行状态 | 当地执行方和授权回执 |
| 8. 派送与结案 | 提货、派送、签收、还柜、最终费用 | 签收、还柜及账单 |

每个节点保存：

```text
shipment_id
stage
action
original_plan
latest_estimate
actual_at
timezone
deadline
status
responsible_role
next_update_at
evidence_id
```

必须区分预计、实际、待确认和不适用。

一份委托允许关联多票运输。一票改期只影响对应运输记录。

付款、放货、签收和还柜均为独立事实。

---

## 7.6 滞箱、滞港与毛利护栏

每个异常至少记录：

```text
exception_id
shipment_id
exception_type
discovered_at
evidence_id
original_plan
revised_plan
fee_currency
fee_amount
cost_bearer
approval_status
deadline
next_action
```

滞箱与滞港分别建项。

免费期、计算起点、终点、费率和责任方只能来自本票有效依据。

缺少起算依据时显示“待取得计费规则”，禁止按上票经验推算。

### 单票核算

```text
预估毛利
= 已批准报价收入 - 已知预估成本

实结毛利
= 已确认收入 - 已确认直接成本 - 已确认异常费用

毛利差额
= 实结毛利 - 预估毛利
```

执行以下约束：

- 费用编号去重。
- 预估与实结不得重复扣除。
- 多票共用费用的分摊总额必须等于原账单。
- 汇率缺失时暂停跨币种合计。
- 缺失费用不得按零结案。
- 未经授权的用户不可查看利润。
- 毛利底线由企业财务填写，禁止套用其他企业的示例金额或比例。

---

## 7.7 15 家同行比较

初始比较池来源于业务材料中的 15 家同行。

所有条目初始状态为 `pending_verification`。下表为待研究问题，不代表各企业实际拥有相应服务能力。

| 同行 | 指定比较问题 |
|---|---|
| 广东乾洋国际物流 | 报价从工厂还是港口起算 |
| 深圳富海通国际货运代理 | 舱位申请与最终确认是否区分 |
| 广州汇辰国际货运代理 | 起运地本地费用能否逐项核对 |
| 深圳立之盛国际货运代理 | 特殊货物资料不齐时如何回复 |
| 嘉林国际物流东莞分公司 | 多工厂备货窗口如何交接 |
| 深圳华展国际物流 | 预计与实际离港如何更新 |
| 深圳汇嘉信供应链 | 到门服务各段实际执行方 |
| 凯迪物流（深圳） | 费用有效期适用哪个事件 |
| 深圳鸿航国际货运代理 | 甩柜后如何提供选择与费用变化 |
| 深圳海元国际物流东莞分公司 | 换人能否复述采用报价版本 |
| 广州海崴达国际货运代理 | 目的港费用承担方能否明确 |
| 深圳新起点物流科技 | 状态更新能否追溯原始通知 |
| 盈川航（青岛）供应链 | 跨区域报价如何统一比较口径 |
| 青岛诺海国际物流 | 免用期和额外收费依据 |
| 上海煦云船务 | 订舱、承运和目的地交接责任 |

比较时统一货量、线路、时间、地点、币种、服务范围及费用口径。

每个结论保存出处深链、取得日期、适用范围和原文。

无法验证的条目保持未知。禁止生成虚构排名、价格、事故记录和客户评价。

---

## 7.8 历史 PPT 声明阻断

以下内容不得进入正式外发材料，除非取得对应企业的真实证明并完成审批。

- 公司成立时间与创始人从业年限混用。
- 长期零泄漏、零事故的绝对声明。
- 当天报关当天放行保证。
- 固定天数到达保证。
- 其他承运企业的船舶数量、箱位和网点。
- 无凭据的清关能力、付款期限和门到门保证。
- 未获授权的客户名称、评价、照片。
- 历史 PPT 中的乱码、错位与归属不明图片。

旧册第 18 页和第 21 页按现有审计结论从外发候选中移除，原始文件只保留在隔离档案中。

可替代的正式内容包括：

- 运输范围责任表。
- 询盘资料清单。
- 报价费用对照。
- 八阶段交接记录。
- 异常通知机制。
- 具备授权的真实案例。

## 7.9 访谈约束覆盖

建立 `questionnaire-mapping.json`，逐题记录 Q01–Q56 的：

```text
question_id
selected_options
business_constraint
implementation
acceptance_case
conflict_status
owner_role
```

至少保留以下关键判断：

| 题号 | 落地决定 |
|---|---|
| Q04 | 每周一至两小时训练 |
| Q21–Q23 | 收入口径与毛利分离，实际票数和单票费用重新核对 |
| Q24 | 首期零新增现金 |
| Q25–Q28 | 统一录入、本地保存、资料与工具授权、人工复核 |
| Q32 | 目的地执行能力逐票确认 |
| Q35 | 跟进提醒与实际发送分开 |
| Q38 | 明确委托后进入执行 |
| Q40–Q43 | 拆票、异常、费用和收款节点分别管理 |
| Q44 | 普通新客也先由负责人确认 |
| Q46 | 优先拆询价、做待办和企业调查 |
| Q52 | 先核实旧站管理与收件情况，暂缓重建 |
| Q54 | 利润权限未明确前限制访问 |
| Q55 | 能迅速找回报价、进度和原件 |
| Q56 | 先用少量合成或获授权脱敏订单演练 |

所有多选冲突保留记录，不擅自将建议答案覆盖成企业决定。

---

# 8. 第五支柱：打包、分发与 AI Studio 双轨策略

## 8.1 三种产品交付

| 类型 | 内容 | 对象 |
|---|---|---|
| Platform Source | 通用引擎、齐普默认包、通用 B2B 起步包、测试 | 内部工程维护 |
| Enterprise Distribution | 通用引擎、单个企业包、安装与验收文件 | 单个企业部署 |
| AI Studio Companion | 脱敏交互原型、通用样例、可核验公开来源 | 产品演示与交互验证 |

客户交付物只允许一个企业行业包。

---

## 8.2 行业包 CLI

新增 `scripts/aihot-pack.ts`。

### list

```powershell
node scripts/aihot-pack.ts list
```

输出已获准的行业包、版本、能力、兼容性和就绪状态。

### validate

```powershell
node scripts/aihot-pack.ts validate --pack chipshow-led
node scripts/aihot-pack.ts validate --pack b2b-universal
```

验证：

- 清单合同。
- 资源存在性。
- 配置引用。
- 路径安全。
- 站点唯一性。
- 品牌归属。
- 分类与信源一致性。
- 图稿参数合同。
- 商业参数完整性。
- 禁止项和数据泄漏。

### scaffold

```powershell
node scripts/aihot-pack.ts scaffold --pack example-industry --from b2b-universal
```

仅生成：

- 空白企业配置。
- 六个参数槽。
- 采编与证据政策模板。
- 合成测试样本。
- 未配置的站点与信源清单。
- 交付与隐私检查说明。

已有同名目录时拒绝覆盖。

### verify

```powershell
node scripts/aihot-pack.ts verify --pack chipshow-led
node scripts/aihot-pack.ts verify --pack b2b-universal
```

执行合同、引用、行业红线、隔离、三笔反例和离线工作流验证。

验证命令默认不访问远端，不产生模型费用。

### 退出状态

```text
0  PASS
1  运行或验证失败
2  参数或清单合同错误
3  品牌、隐私或密钥隔离失败
4  版本或数据库安装清单不兼容
5  交付物完整性错误
```

---

## 8.3 平台打包脚本

新增：

```text
scripts/package-aihot-platform.mjs
```

复用现有 `package-react-workbench.mjs` 已验证的路径安全与 ZIP 基础能力。不同交付产品继续分别拥有自己的文件清单。

建议命令：

```powershell
node scripts/package-aihot-platform.mjs --edition platform --ref HEAD --out dist
```

```powershell
node scripts/package-aihot-platform.mjs --edition enterprise --pack hemao-coated-textiles --ref HEAD --out dist
```

```powershell
node scripts/package-aihot-platform.mjs --edition enterprise --pack zhufu-logistics --ref HEAD --out dist
```

### 打包流程

```text
锁定目标提交
  → 核实工作区和行业包版本
  → 读取显式允许的文件集合
  → 按选定行业包组装
  → 校验数据库安装清单
  → 编译与离线测试
  → 扫描机密、PII 和其他品牌
  → 生成交付索引与清单
  → 生成 SHA256SUMS
  → 确定性压缩
  → 重新解压独立验证
  → 记录 ZIP 外部摘要
```

### 文件布局

```text
ROOT/
  00_A2A_INDEX.md
  RELEASE.json
  PACK_CATALOG.json
  MANIFEST.json
  SHA256SUMS
  README.md
  QUICKSTART.md
  CHANGELOG.md
  LICENSE
  NOTICE
  .env.example
  package.json
  package-lock.json
  Dockerfile
  docker-compose.yml
  apps/
  packages/
  packs/
  industry/
  site/
  modules/
  database/
  scripts/
  docs/
```

---

## 8.4 RELEASE.json

```json
{
  "schemaVersion": 1,
  "product": "aihot-platform",
  "platformVersion": "6.0.0",
  "edition": "enterprise",
  "sourceCommit": "<full-git-commit>",
  "sourceDateEpoch": 0,
  "activePack": {
    "id": "<selected-pack>",
    "version": "1.0.0"
  },
  "databaseProfile": "portable-v1",
  "node": ">=24.22.1",
  "postgres": "17",
  "deliveryMode": "manual",
  "externalCallsDefault": false,
  "verification": {
    "architecture": "required",
    "contracts": "required",
    "provenance": "required",
    "brandIsolation": "required",
    "secretScan": "required"
  }
}
```

示例中的 `sourceDateEpoch` 必须由实际 Git 提交时间生成。构建时不能保留示例值。

`PACK_CATALOG.json` 由实际打包集合生成，禁止维护另一份人工包列表。

---

## 8.5 可复现 ZIP 合同

同一源码提交、相同行业包、相同依赖锁文件和相同打包工具链必须生成字节一致的 ZIP。

要求：

- 文件使用 UTF-8 路径。
- 统一使用 `/` 分隔目录。
- 按稳定顺序排序。
- 固定时区及 ZIP 时间戳。
- 固定压缩工具和压缩级别。
- 统一文件模式。
- 禁止写入当前机器路径和随机生成时间。
- 构建报告与运行时间单独保存。
- 构建两次并比较 ZIP 的 SHA-256。

校验清单避免自引用。

```text
MANIFEST.json
  → 清单生成前的全部业务文件摘要

SHA256SUMS
  → 全部归档文件摘要，排除 SHA256SUMS 自身

ZIP.sha256
  → 最终 ZIP 摘要，保存在 ZIP 外部
```

读取 ZIP 时拒绝重复文件名、绝对路径、目录穿越、大小写冲突和超出允许范围的文件。

---

## 8.6 零密钥与零 PII

禁止进入任何交付包：

```text
.git/
.data/
node_modules/
runtime/
.env
.env.local
私人写作包
真实数据库备份
聊天记录
原始 CRM 导出
个人邮箱
个人手机
QQ / 微信 / WhatsApp 联系方式
未脱敏 RFQ
真实报价与财务明细
API 密钥
登录 Cookie
访问令牌
私有证书及密钥
个人电脑绝对路径
```

`.env.example` 只允许空凭据和安全默认值。

扫描覆盖源代码、配置、静态 HTML、Markdown、JSON、CSV、SVG、压缩包内部、构建 JS、图片元数据以及可提取文字的附件。

客户包原则上不包含原始 DOCX、PPTX、PDF 和工作附件。

通过允许清单选择公开资料与合成样本，配合自动识别和人工敏感材料验收。

无法可靠检查的二进制文件不得进入默认交付清单。

---

## 8.7 本机快速启动

以下为 v6 包实施完成后的目标安装合同。

### 本机源码

```powershell
npm ci --no-audit --no-fund

node scripts/aihot-pack.ts validate --pack b2b-universal

node scripts/init-env.ts

npm run db:migrate

node --env-file=.env scripts/seed.ts
```

启动前在本机私有 `.env` 配置独立 PostgreSQL 地址。

分别运行：

```powershell
npm run dev:api
```

```powershell
npm run dev:web
```

需要任务处理时再运行：

```powershell
npm run dev:worker
```

访问：

```text
http://localhost:3000/admin/workbench
```

不开启采集、模型和外发安全阀也能完成离线演练。

### Docker

```powershell
node scripts/init-env.ts

docker compose up -d --build

docker compose ps

node scripts/smoke.ts --base http://localhost:3000
```

每个客户实例使用独立 Compose 项目、数据库卷、媒体卷和端口。

默认只开放获授权的访问范围。后台不得直接暴露到互联网。

已存在的业务实例按照升级说明执行迁移，禁止重新执行完整初始化覆盖已有配置。

---

## 8.8 Google AI Studio 双轨架构

### 本机正式平台

```text
PostgreSQL
真实来源
完整原文
费用回执
审核与授权
WordPress
CRM 与财务对账
```

### AI Studio Companion

```text
静态脱敏数据
即时行业切换
买家问题演示
证据卡交互
双时效展示
网站体检示例
参数化 SVG
商业流程模拟
零数据库运行
```

Google AI Studio 官方构建模式支持 GitHub 项目协作与源码同步，见 [官方 Build Mode 文档](https://aistudio.google.com/docs/aistudio-build-mode)。

### 原型允许的数据合同

```text
public-pack-catalog.json
public-evidence.json
verified-cards.json
audit-fixtures.json
workflow-fixtures.json
visual-fixtures.json
```

这些文件由正式平台的脱敏投影生成。

原型不得自行伪造厂商来源、科研结论、模型版本、客户数据或经营结果。

### 行业切换

共享演示环境只允许使用：

- 通用 B2B 样例。
- 获准公开的齐普资料。
- 完全合成的技术纺织行业样例。
- 完全合成的物流行业样例。

真实客户专属原型分别使用独立授权项目或单客户构建。

切换行业时清空：

```text
当前选题
当前草稿
证据筛选
历史搜索
当前费用视图
行业图形参数
浏览器持久化状态
未完成的异步响应
```

不得让迟到的上一行业响应写回当前行业视图。

### 原型首页

建议将首页组织为四个业务动作。

```text
今天值得解决的问题
客户为什么没有找到我们
哪些内容需要补证据
最近一次改进带来了什么结果
```

演示卡必须明确标识数据性质。

```text
已核验公开资料
历史参考
待核验
合成演练
```

没有真实数据时展示有意义的空状态和下一步动作。

### AI Studio 同步验收

必须同时提供以下证据：

1. AI Studio 项目可以打开。
2. 已删除不实新品卡和虚构版本卡。
3. 已核实来源能够点击。
4. 两条时间轴可以独立显示。
5. 行业切换不会带出前一个行业的内容。
6. GitHub 仓库具有实际源码和依赖锁文件。
7. 从指定提交独立安装并构建成功。
8. 独立构建与 AI Studio 预览的关键业务行为一致。
9. 无真实企业隐私、费用凭据和生产连接。
10. 主平台没有反向依赖 AI Studio。

Google AI Studio 的预览成功不能代替本机正式版本的验收。

---

# 9. 精确实施计划：Delete-First Waves 1–5

每一波都必须可独立提交、部署验证和回退。

首要修复真实用户已经遇到的采编事故。

## Wave 1　P0 证据与双时效闭环

**目标：先让现有齐普系统停止输出未经核实的关键事实。**

### 实施

1. 固化已有公开出口、稿件和监测行为基线。
2. 使用两个真实事故建立失败回归用例。
3. 新增来源核验和稿件证据合同。
4. 增加所需在线迁移。
5. 接入已有 `guardedFetch` 与正文解析。
6. 复用 G3 新闻分类和历史版本判断。
7. 增加声明与原文的逐项核验。
8. 接入推荐卡、短讯、审稿、导出、发布及公开读取。
9. 添加来源链接和双时效 UI。
10. 建立历史待补证据队列。

### 同波删除

- 仅凭域名生成的正式来源展示。
- 单凭模型自报确认事实的路径。
- 用抓取日期替代原文日期的错误展示。
- 正式卡片中无证据的演示数据。
- 不同出口重复且宽松的真实性判断。

### 验收

两个事故必须分别产生正确、可解释的阻断与历史资料结果。

建议提交：

```text
fix(editorial): bind published claims to verified sources and separate freshness clocks
```

---

## Wave 2　行业合同、站点与配置归一

**目标：让通用代码不再拥有企业身份。**

### 实施

1. 建立 `@aihot/contracts/industry-pack`。
2. 建立齐普行业包。
3. 迁移站点、品牌别名、分类、术语和来源策略。
4. 统一域名归属、发布目标和监测站点解析。
5. 保留独立写作站边界。
6. 迁移 Web 和后台全部实际调用方。
7. 开始实施行业包身份验证。

### 同波删除

- 业务模块内重复的 Chipshow 默认值。
- 三站域名重复表。
- 重复站点映射。
- 多份维护的品牌与页面身份判断。
- 旧配置副本和已无调用者的转发函数。

### 验收

- 齐普全部实际路由和已有 settings 键名不变。
- 三站与独立写作站场景通过。
- 未配置的行业包不会自动读取齐普数据。
- 行业注册表不存在第二份可写权威来源。

建议提交：

```text
refactor(platform): centralize industry identity and site ownership
```

---

## Wave 3　工程、商业、视觉与发布解耦

**目标：将齐普深度专业能力完整迁入行业包。**

### 实施

1. 迁移 LED 投标、商业参数、产品能力和专属规则。
2. 迁移 C-Max、C-Slim 与工程视觉。
3. 迁移 LED 特定工程声明和安全词典。
4. 泛化站点集合与 interlock 输入。
5. 迁移 WordPress 分类及媒体映射。
6. 统一图稿参数合同。
7. 保持 GEO、GSC、Schema 和经营归因的现有语义。
8. 增加新行业数据库安装方案与实例身份检查。

### 同波删除

- 通用核心中的 LED 常量与行业公式。
- 固定产品型号和行业图片。
- 重复的工程词典。
- 依赖某一客户特定目录的核心代码。
- 被迁移完成的旧实现。

### 验收

- 原有齐普试样和工程交付结果保持一致。
- 所有历史真实消费者可继续使用。
- 通用核心不再依赖齐普事实。
- 现有原库升级和全新独立数据库安装分别验证通过。

建议提交：

```text
refactor(platform): isolate industry engineering and commercial behavior
```

---

## Wave 4　通用起步包与两个客户分支

**目标：用三个不同业务场景证明平台具备真实泛化能力。**

### 主线

1. 完成 `b2b-universal`。
2. 实现六个 L3 参数槽。
3. 增加规则反例和行业隔离测试。
4. 完成通用脚手架。
5. 用不含齐普信息的实例完成一次离线采编。

### 禾茂分支

1. 建立双业务模式。
2. 建立材料、应用与问题实体。
3. 实现 Rule 0。
4. 实现试样、试焊、指定单和订单流程。
5. 建立专属视觉模板。
6. 验证询盘上下文和独立品牌构建。

### 物流分支

1. 建立 56 题约束映射。
2. 实现三分钟 RFQ 整理。
3. 实现三地线路业务配置。
4. 建立八阶段交接。
5. 实现费用异常、毛利护栏与审核。
6. 建立 15 家同行比较结构。
7. 加入历史 PPT 声明阻断。

### 同波删除

- 从齐普复制形成的客户专属代码副本。
- 模板中的真实客户示例。
- 为客户专门复制的整套后台。
- 任何跨品牌共享的可写数据目录。

### 验收

每个行业都能完成真实业务语义的端到端演练。

新增行业包不要求修改通用核心的既有业务算法。

分别提交：

```text
feat(platform): ship an isolated B2B starter pack
feat(pack): add coated-textile selection and sampling workflows
feat(pack): add evidence-bound freight inquiry and handoff workflows
```

---

## Wave 5　可复制分发与 AI Studio 联动

**目标：得到可安装、可核验、可继续开发的完整产品。**

### 实施

1. 完成行业包 CLI。
2. 完成平台打包脚本。
3. 生成确定性 ZIP 和完整交付索引。
4. 验证空目录安装。
5. 验证 Docker 安装。
6. 验证错包错库阻断。
7. 生成 AI Studio 脱敏投影。
8. 清除原型中的虚假内容。
9. 核实 GitHub 完整源码同步。
10. 完成全量测试及真实采编验收。

### 同波删除

- 无消费者的临时分发脚本。
- 多份行业目录清单。
- 旧演示假新闻。
- 固定本机路径。
- 无法解释来源的预填数字。
- 已由自动化检查替代的重复人工维护步骤。

建议提交：

```text
feat(release): package reproducible isolated distributions and verified studio fixtures
```

---

# 10. 第六支柱：验收与自动化门禁

## 10.1 基线回归纪律

1,813 项原有测试作为零回归基线。

Wave 1 前先保存真实测试清单，包括测试名称、文件、运行环境、通过状态和已存在的系统平台差异。

每一波执行以下要求。

- 原有测试身份和业务覆盖不减少。
- 禁止删除失败测试来获得通过。
- 禁止新增 skip、todo、测试环境特例绕开生产判断。
- 对必须补充核验回执的既有合成样本，在测试数据边界补齐有效证据。
- 如果某项旧断言明确要求放行无证据错误内容，记录为 P0 需求冲突，独立审查后修改该断言并保留事故反例。
- 新增用例数量不抵消原有测试失败数量。

最终成绩以实际运行结果为准，禁止提前填写原有 1,813 项全部通过。

---

## 10.2 标准工程验证

在隔离工作树和独立 PostgreSQL 测试实例中执行。

```powershell
npm ci --no-audit --no-fund

npm run check:architecture

node scripts/architecture.ts

node scripts/check-migrations.ts --base 75e19a4

npm run check:size -- --base 75e19a4

npm run typecheck

npm run test:standalone
```

后端完整测试使用测试专用数据库：

```powershell
$env:DATABASE_URL = 'postgres://127.0.0.1:5432/aihot_v6_test'

npm test
```

Web 验证：

```powershell
npm run build -w @aihot/web

node --test apps/web/tests/*.test.ts
```

站点启动后：

```powershell
node scripts/smoke.ts --base http://localhost:3000

node scripts/mcp-check.ts http://localhost:3000/api/mcp
```

正式 CI 使用 Node.js 24、PostgreSQL 17，以及已配置的 Chromium 和 WebKit 测试环境。

Windows 受限沙箱内禁止直接生成 Chromium、Edge 或本地 Playwright 浏览器进程。浏览器验证使用宿主或获授权的浏览器工具。

---

## 10.3 AST 架构规则

扩展现有 `scripts/architecture.ts` 和 `tests/architecture.standalone.test.ts`，不得另建第二套依赖分析器。

| 编号 | 可执行规则 |
|---|---|
| ARC-01 | 应用、通用包、行业包、模块和运行脚本零循环依赖 |
| ARC-02 | Web 禁止导入 backend、postgres、pg-boss |
| ARC-03 | contracts 禁止导入后台运行时、应用或行业包实现 |
| ARC-04 | 通用业务核心禁止直接导入具体企业行业包 |
| ARC-05 | 行业包不得导入其他企业行业包 |
| ARC-06 | 公开内容查询只通过 publication |
| ARC-07 | 核验记录只能由证据所有者写入 |
| ARC-08 | 模型付费请求只能经过受控回执路径 |
| ARC-09 | 安全阀通过后端有效配置读取 |
| ARC-10 | 核心禁止新增企业域名、SKU、默认品牌和专属图片 |
| ARC-11 | 入口以外禁止加载任意动态行业脚本 |
| ARC-12 | 禁止新增个人工作站绝对路径 |
| ARC-13 | 同一事实不得存在两个可写业务状态 |
| ARC-14 | 行业包不能取得原始数据库、密钥、发布客户端或模型供应商接口 |
| ARC-15 | 旧合同兼容出口必须有真实调用者或明确外部契约依据 |

现有规则继续保留：

- TypeScript 未使用变量和参数检查。
- 生产文件规模约束。
- clipboard 唯一入口。
- reduced-motion 唯一入口。
- 圆角尺度。
- 导航预取。
- 迁移不可变与在线安全。
- 权威表写入所有权。
- 依赖解析覆盖类型导入、重导出和延迟导入。

存量违规逐波递减，新代码不得新增违规。最终通用核心行业硬编码清单必须归零，显式对外合同名称除外。

---

## 10.4 证据回归测试矩阵

| 编号 | 输入 | 预期 |
|---|---|---|
| PRV-01 | `nationstar.com` | `SOURCE_DEEP_LINK_REQUIRED` |
| PRV-02 | HTTPS 首页或语言首页 | BLOCK |
| PRV-03 | 文章跳转到首页 | BLOCK |
| PRV-04 | HTTP 200 软 404 | BLOCK |
| PRV-05 | 403、429、登录页或验证码 | BLOCK，不绕过 |
| PRV-06 | 正常 HTTPS 官方文章 | 生成有效回执 |
| PRV-07 | PDF 有效且引用页正确 | PASS |
| PRV-08 | 引用页不含对应证据 | BLOCK |
| PRV-09 | 来源文章修订后引用内容变化 | 原核验失效 |
| PRV-10 | 国家或型号不同 | BLOCK |
| PRV-11 | COEX VMP 2.6 缺少发布证据 | BLOCK |
| PRV-12 | MX40 Pro V2.6 缺少固件证据 | BLOCK |
| PRV-13 | 将手册版本作为固件版本 | BLOCK |
| PRV-14 | Low Latency 与 Genlock 同时可用 | `CLAIM_CONTRADICTED` |
| PRV-15 | 保留原文互斥条件 | PASS |
| PRV-16 | 国星 2024 原文作为当期新品 | BLOCK |
| PRV-17 | 同一国星原文用于历史技术背景 | PASS |
| PRV-18 | 重新采集旧文 | 原始发布日期保持不变 |
| PRV-19 | 普通无日期材料 | 仅资料池 |
| PRV-20 | 受控软件源首次导入 | 仅建立基线 |
| PRV-21 | 基线后首次出现且有证据的新版本 | 允许现有首次观察规则 |
| PRV-22 | 已知旧发布日期与新抓取时间同时存在 | 以发布日期判断 |
| PRV-23 | 时间窗口 14 天和 30 天边界 | 与现有 G3 一致 |
| PRV-24 | 外部厂商数据被写成自行实测 | BLOCK |
| PRV-25 | 有效实验记录与授权 | 按适用范围 PASS |
| PRV-26 | 过期、撤销的证据 | BLOCK |
| PRV-27 | 已核验稿件被编辑 | 旧核验失效 |
| PRV-28 | 标题正确但 ALT 或 FAQ 造假 | BLOCK |
| PRV-29 | 正文正确但 JSON-LD 版本错误 | BLOCK |
| PRV-30 | 文件导出前证据失效 | 不生成交付物 |
| PRV-31 | WordPress 入队后目标发生变化 | 不产生远端写入 |
| PRV-32 | 公开阅读时核验过期 | 不展示失效事实，零模型请求 |
| PRV-33 | 已有公开旧文章没有可恢复证据 | 进入补证队列，禁止继续将其标为已核验 |
| PRV-34 | 模型自行提供伪造的核验状态 | 忽略该状态并重新核实 |

涉及网络的自动测试仅使用本地受控假服务和合成响应。

真实外部来源验证独立执行。禁止 CI 在运行单元或集成测试时访问正式外部服务。

---

## 10.5 应复用的现有测试套件

优先将反例加入已有对应文件。

```text
tests/
  architecture.standalone.test.ts
  architecture.test.ts
  repo-structural-guardrails.standalone.test.ts

  source-safety-valves.test.ts
  source-publication-window.test.ts
  source-config-dates.standalone.test.ts
  source-dates.standalone.test.ts

  editorial-gate.standalone.test.ts
  editorial-issues.standalone.test.ts
  studio-recommendations.test.ts
  studio-brief.test.ts
  studio-planning.test.ts
  studio.test.ts
  studio-publishing.test.ts
  studio-wordpress.test.ts
  studio-figures.test.ts
  studio-figure-lineage.test.ts
  studio-social.test.ts

  geo-v4-contracts.standalone.test.ts
  geo-v4-engines.standalone.test.ts
  geo-v4-integration.test.ts
  geo-v5-gsc-preflight.standalone.test.ts
  geo-v5-innflows-engines.standalone.test.ts
  geo-v5-studio-export.test.ts

  ticket-01-b014-interlock-tracer.test.ts
  ticket-02-three-site-routing.test.ts
  ticket-03-cmax-4k-lazy3d-intentcodec.test.ts
  ticket-04-outdoor-cslim-us-eu.test.ts
  ticket-09-geo-outcomes-reconciliation.test.ts

  publication.test.ts
  content-publication.test.ts
  public-cache.test.ts
  report-outlets.test.ts
```

Web 回归：

```text
apps/web/tests/
  studio-shell.test.ts
  studio-navigation.test.ts
  studio-planning.test.ts
  studio-review-workbench.test.ts
  studio-manual-delivery.test.ts
  studio-publishing.test.ts
  studio-seo-geo-board.test.ts
  geo-v4.test.ts
```

新增能力仅在没有对应测试所有者时建立新套件：

```text
tests/industry-pack.standalone.test.ts
tests/provenance.standalone.test.ts
tests/provenance.test.ts
tests/pack-isolation.test.ts
tests/package-platform.standalone.test.ts
```

行业包测试通过标准测试入口纳入 CI，不允许只存在于未运行的目录。

---

## 10.6 客户隔离自动化测试

### 通用测试

在每个实例植入不同的合成唯一标记。

```text
SYNTHETIC-PACK-A-CANARY
SYNTHETIC-PACK-B-CANARY
SYNTHETIC-PACK-C-CANARY
```

从另一个实例执行以下行为，结果必须为零：

- 搜索。
- 资料推荐。
- 向量检索。
- 选题生成。
- 图稿预览。
- 知识导出。
- 费用查询。
- 发布历史。
- 压缩包解压扫描。
- AI Studio 静态数据读取。

### 品牌专属测试

| 场景 | 预期 |
|---|---|
| 禾茂实例加载物流数据目录 | 启动失败 |
| 物流实例加载齐普数据库 | 停止业务访问 |
| 通用包残留 LED 产品默认值 | 构建失败 |
| 客户包携带另一个企业的站点 | 打包失败 |
| 未获准的私人 PPT 被加入 ZIP | 打包失败 |
| 合成测试注入电话号码、个人邮箱、QQ | 隐私检查失败 |
| 稿件来源来自其他实例 | 证据绑定失败 |
| UI 切换行业后上一请求迟到 | 丢弃过期响应 |
| 客户包携带 `.git` | 打包失败 |
| 包内静态 JS 残留其他客户知识 | 打包失败 |

---

## 10.7 禾茂专属验收

- `HM-01` 材料销售与来料加工独立可用。
- `HM-02` 买家阅读中间指南后保留原模式。
- `HM-03` 询盘自动携带材料、应用和问题上下文。
- `HM-04` 三项基础信息即可进入已有业务收件流程。
- `HM-05` 未知技术参数保持未知。
- `HM-06` 厂内自检附加外部标准号必阻断。
- `HM-07` 体系认证代替材料性能必阻断。
- `HM-08` 单片结果推断成品防漏必阻断。
- `HM-09` 未确认库存不得宣称现货。
- `HM-10` 需要专门开机的样件进入费用评估。
- `HM-11` 图稿、试样、实际订单与费用可以追溯。
- `HM-12` 客户交付物零其他品牌标记。

## 10.8 物流专属验收

- `ZF-01` 56 道访谈题全部拥有可追溯映射。
- `ZF-02` 三条目标线路独立核对。
- `ZF-03` 英文 RFQ 合成样例在三分钟目标内完成对照演练，并记录实际用时。
- `ZF-04` 缺少货量、日期或审核资料时不会自动报价。
- `ZF-05` AI 无法自行授予危险货物专业审核状态。
- `ZF-06` 新客户确认符合 Q44。
- `ZF-07` 一份委托能够管理两票独立运输。
- `ZF-08` 订舱申请不能替代舱位确认。
- `ZF-09` 已提交不能替代实际放行。
- `ZF-10` 付款不能替代放货授权。
- `ZF-11` 签收不能替代还柜和费用结清。
- `ZF-12` 免费期依据缺失时不计算最后免费日。
- `ZF-13` 重复费用和分摊不平衡被阻断。
- `ZF-14` 毛利权限未明确时限制访问。
- `ZF-15` 15 家同行均可单独登记证据和未知状态。
- `ZF-16` 旧 PPT 高风险声明无法进入正式输出。
- `ZF-17` 对外消息必须经过人工确认。
- `ZF-18` 完成一次换人查报价、进度和原件的实际演练。
- `ZF-19` 交付物及原型中零个人识别信息。
- `ZF-20` 未经批准不产生新增付费调用与外部发送。

---

## 10.9 真实采编验收清单

上线前至少完成一次有真实公开来源的完整采编循环。

### A. 取材

- [ ] 在获授权环境选择真实资料。
- [ ] 记录原始 URL 和最终 URL。
- [ ] 实际打开来源。
- [ ] 检查 HTTP 状态和正文类型。
- [ ] 保存完整内容摘要。
- [ ] 对照真实原文日期。

### B. 事实

- [ ] 列出每个型号。
- [ ] 列出每个版本号及版本类型。
- [ ] 列出数值、单位和条件。
- [ ] 检查否定、互斥和适用限制。
- [ ] 每条高风险声明都能定位到原始证据。
- [ ] 对照来源允许的公开范围。

### C. 采编

- [ ] 按真实新闻窗口判定用途。
- [ ] 核实历史事件是否已经报道。
- [ ] 工作台正确展示两条时间轴。
- [ ] 来源可以点击。
- [ ] 历史材料没有进入新品推荐。
- [ ] 缺证据声明被移除或留在纠错队列。

### D. 审稿与交付

- [ ] 生成或导入有证据约束的英文稿件。
- [ ] 对应稿件版本和核验版本一致。
- [ ] 检查最终 HTML、图片说明、FAQ 和结构化数据。
- [ ] 核对手工文件。
- [ ] 经授权时使用独立私密测试文章验证 WordPress。
- [ ] 不覆盖现有公开页面。
- [ ] 保存真实交付结果及费用状态。

### E. 现有齐普业务试用顺序

维持 `LIVE.md` 已有决定。

```text
6098 旧页升级
  → MiP 长文
  → 五个独立事件的首期短讯
```

核验过程中不得代替运营批准真实稿件，不得把本机模拟发布写成已上线。

---

## 10.10 打包完整性验收

每个交付包必须完成：

```text
相同提交构建 A
相同提交构建 B
比较 ZIP SHA-256
解压到新的空目录
核对 SHA256SUMS
核对 MANIFEST.json
核对 RELEASE.json
核对 PACK_CATALOG.json
执行机密及 PII 扫描
执行错误品牌扫描
执行行业包合同验证
安装独立 PostgreSQL
执行数据库初始化
启动 API 与 Web
检查安全阀
执行 smoke
验证无外部模型请求
```

任一检查失败，交付状态为 `FAILED`。

不得用“已生成 ZIP”代替“可安装交付”。

---

# 11. 发布与回退

## 11.1 每波提交门禁

每个独立提交必须具备：

```text
业务问题
旧行为基线
实际调用者
变更所有权
新实现
已删除的旧路径
验证结果
尚未验证的业务条件
回退方式
```

维护：

```text
docs/maintenance.md
docs/adr/
docs/prd/
```

跨多个行业包的合同变动由一名负责人先完成合同与测试，再迁移消费方。

禁止多个执行者同时独立发明同一个状态或协议。

## 11.2 数据回退

- 新增表和新增字段采用前向兼容迁移。
- 不能识别新版数据的旧程序禁止继续写入。
- 证据核验结果和历史发布回执保持不可变。
- 删除或修改历史来源不会自动恢复已失效证据。
- 跨实例恢复前核对行业包、数据库安装清单、版本和媒体目录。
- 生产环境变更前保留可验证的备份和恢复演练结果。

## 11.3 发布许可矩阵

| 操作 | 默认行为 |
|---|---|
| 查看公开内容 | 仅读取有效发布内容 |
| 查看后台待核问题 | 管理员 |
| 保存私人草稿 | 允许包含待解决问题 |
| 批准正式稿件 | 当前版本证据必须通过 |
| 下载正式交付物 | 重新核对证据与权限 |
| WordPress 草稿 | 受部署能力和草稿开关控制 |
| 一键发布 | 遵守现有发布偏好及真实性强制门禁 |
| AI Studio 演示 | 仅使用脱敏或已获准公开内容 |
| CRM 写入 | 按当前实际授权执行 |
| 支付、报价确认、放货 | 企业授权岗位决定 |

---

# 12. 最终完成定义

v6 只有同时满足下列条件才能标记为正式发布。

### 产品

- [ ] 工作台仍能从机会发现完成到真实交付的全部既有流程。
- [ ] 来源为可点击的具体原文。
- [ ] 信源时效性与采编时效性同时可见。
- [ ] 关键声明能够逐项回查证据。
- [ ] 两起真实采编事故的反例全部通过。
- [ ] 四个增长中心形成可复测闭环。

### 架构

- [ ] 行业包有唯一正式合同。
- [ ] 通用核心不拥有企业专属知识。
- [ ] 齐普既有合同、路由、数据和操作能力保留。
- [ ] 依赖图零循环。
- [ ] 删除已被替代的重复实现。
- [ ] 新客户可在独立行业包中完成适配。

### 行业

- [ ] 通用 B2B 起步包可独立运行。
- [ ] 禾茂双模式及厂内自检红线通过。
- [ ] 物流 RFQ、八阶段、费用及历史声明检查通过。
- [ ] 三个行业实例的隔离验证通过。

### 工程

- [ ] 原有 1,813 项基线逐项核对，业务覆盖无回退。
- [ ] 新增证据与行业测试全部通过。
- [ ] 类型、迁移、构建、浏览器和 smoke 通过。
- [ ] 真实采编循环具有可读的核验与交付记录。
- [ ] Docker 与本机安装都通过。
- [ ] ZIP 可重复构建，校验完整。

### 分发

- [ ] 主线代码已完成正式合并。
- [ ] 两个客户包分别交付。
- [ ] 客户包不含其他品牌数据。
- [ ] 个人信息和机密扫描通过。
- [ ] AI Studio 实际源码已同步并独立构建。
- [ ] 云端文件和本机文件的摘要相符。

---

# 13. Neon 执行交接

## 第一优先工单

```text
WO-V6-01
目标：修复真实性门禁，完成一次真实可核验采编。

基线：75e19a4
约束：隔离工作树，原始54项工作副本保持不动。

先完成：
1. 两条真实事故的失败回归。
2. 正式来源网络核验回执。
3. 信源时效性、采编时效性双字段。
4. 型号、版本、数值、互斥条件和实测声明绑定。
5. 卡片、审稿、导出、发布和公开读取统一拦截。
6. 国星历史材料与 NovaStar 技术资料真实回放。
7. 保存提交、验证和未完成条件。

退出条件：
实际来源可点击。
历史资料不会被判为新品。
没有出处的版本无法成为正式事实。
明确互斥条件不能被生成稿反转。
所有正式出口执行同一真实性判断。
```

## 后续工单

| 工单 | 负责人职责 | 依赖 |
|---|---|---|
| WO-V6-02 | 行业合同、站点与权威配置 | WO-V6-01 |
| WO-V6-03 | 齐普工程、视觉、商业及发布解耦 | WO-V6-02 |
| WO-V6-04 | 通用 B2B 起步包与知识泛化 | WO-V6-03 |
| WO-V6-05 | 禾茂行业包 | WO-V6-04 |
| WO-V6-06 | 物流行业包 | WO-V6-04 |
| WO-V6-07 | 确定性打包与安装验收 | WO-V6-04 至 06 |
| WO-V6-08 | AI Studio 脱敏原型与源码同步 | WO-V6-01、02 |
| WO-V6-09 | 全量回归、真实运营验收、发布 | 全部前序工单 |

Neon 负责总体主持与交付编排。架构、工程和事实核验根据实际授权分工执行。Carbon Task 与 Gemini Web Task 的联审分别保留真实身份、模式和回件记录，缺少回件时不得标记双签。

---

**本次设计交付状态**　已完成六大支柱、五波工程计划、两个客户适配方案及验收合同。已实际核对四个厂商官方深链、两项逐字证据、仓库依赖图与独立架构测试。

**只读范围**　未修改两个仓库，未写入业务数据库，未执行生产发布、GitHub 推送或云盘上传。AI Studio 完整源码同步仍待验收。本 Markdown 可直接作为 Neon 的内部 PRD 母稿。
