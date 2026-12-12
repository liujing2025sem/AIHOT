# AIHOT v5.0 主 PRD｜Chipshow 从买家问题到可核验引用

2026-12-12 · Turn 2 联审版 · `feat/aihot-v5-innflows-geo-engine` @ `2bc8b9f` · 排期按上海时间，外部记录保留原时区。本文给出实施合同，尚未发布 v5。

**目标是让买家从 AI 回答找到正确的 Chipshow 页面，拿到可核验的工程依据，再发起有效询价。** 运营据此决定优先回答哪个问题、补哪一页、在哪个第三方渠道发布。每周把模型引用、搜索点击、销售认可的询盘分开复盘。

| 运营决策 | 当前依据 | 下一步 |
|---|---|---|
| 今天先做什么 | Innflows 已登录，唯一工作间已用，300/300 次模型检查已结束，评分仍在运行 | 复用现有任务。准备来源分析、离线体检和改写，不重复检测、不预支积分 |
| 12/13–17 能否获客 | BI 隔离覆盖 12/17 全天，30 道固定题仍未实测 | 站外准备五类工程素材，按授权投放和复测，记录带回主站的证据 |
| 12/18–19 改哪些页 | P01 历史高曝光，15 个备弹网址与既有部署检查回执全部重合 | 等 BI 逐页放行。先核版本和对照组，首选标题实验，跳过同版 |
| 14–30 天如何扩量 | 需要配对引用、页面点击和销售确认 | 扩大有增量的题型，合并重复意图，缺基线只报绝对数 |

## 1. 产品定位与版本演进（v1.1 → v4 → v5.0）

| 版本 | 运营拿到的结果 | 保留的约束 |
|---|---|---|
| [v1.1](aihot-product-prd.md) | 用材料版本、聚合需求、真实旧页找出值得审的动作 | A 变化 → E 版本 → B 需求 → C 缺口 → D 新闻。采纳沿用 `studio_tasks`，否决留理由，稍后不计采纳率 |
| v4 | 在 `/admin/workbench` 看优先事项，在 `/admin/studio/seo-geo` 看可见度、体检、工坊、回报 | 三站分账，计划和实测快照可回放，事实取自后台批签。缺观测显示灰色 |
| v5.0 | 从具体原答追到引用页、缺失证据、修复稿、渠道 URL、版本回执和下次复测 | 复用 `visibility / audit / workshop / impact` 四个界面和原稿审阅链。首版零 DDL，四阀默认关闭，对外只用 Chipshow |

**决议继承。** [Grill §2 D1–D18](aihot-grill-decisions-20261103.md) 与 [LIVE 的 D-01 等当期决定](LIVE.md) 分开编号。保留全品类、实机教程、四类角色脱敏画像、美欧条件源、同行仅述事实与信源先预览。画像只定方向。英文 Blog 零汉字，中文审稿内用，中英文社媒和视频各自审阅，网站翻译交 CSM。选题先于视频、下载中心，下载物仍登记来源、版本和校验值。沿用人读 Word、机器读 Markdown 的交接方式。真实采编验收顺序仍为 **6098 → MiP → 首期短讯**。

每 UTC 周由运营选 **5–15 件**新卡上限，复测和多渠道副本不重复造卡。对同批材料与「定时检索＋上期摘要＋相同模型＋人工发布」比较，报采纳率 `采纳 / (采纳 + 否决)`、基线漏掉的旧页机会及实际完成数。另列分钟、费用、引用和询盘，空分母为未知。反超要能证明少做了哪次误改、多发现了哪个有效机会。

### 1.1 实机底账与未决项

依据 `innflows_live_recon.json`，采集于 **2026-12-12 08:14:50 UTC（上海 16:14:50）**。账号 `manager@chipshow.com` 在 `https://geo.innflows.com/` 登录成功（`SUCCESS`）。当前以本次回执覆盖旧登录记录。以下数字来自快照，未发起新的检测。

| 项目 | 实测 | 操作含义 |
|---|---|---|
| 订阅 | Professional（`PROFESSIONAL`，Active），$399/月。界面起止 2026-12-10 00:28 至 2027-03-10 00:28 | 席位 1/3、工作间 1/1。席位以账号实测为准，不套手册的单席样例 |
| 永久工作间 | **#255 · Chipshow Global LED Display**，品牌 Chipshow，官网 `https://www.chipshow.com`，目标市场 United States (US) | 四项已锁，禁止再建或改名。产品 `Commercial & Outdoor LED Display` 可改，此批冻结。网站键 `global` 与检测市场 US 分列 |
| 使用量 | 当月洞察显示 0/6，监测任务 0/1。Credit **2,499 → 2,499**，此次消耗 0 | 在途评分可能尚未结算。不得把 0/6 解释为无任务，亦不得据此推断 Token 用量或后续免费 |
| 当前洞察 | 识别为 `Outdoor LED display manufacturer`，选定 10 个意图，100 题（60 NC、40 BC），模型 AI Overview、ChatGPT、Gemini | 300/300 是模型检查进度。按计划为 180 个 NC、120 个 BC 槽，实答与引用须逐条核销。此批未选 Perplexity |
| 异步任务 | `RUNNING_ASYNC_REPORT_GENERATION`，`fingerprint_id` 前缀 `39e82b38`，`score_task_id` 前缀 `0d94ad78` | 完整标识留在本地回执。FI、LO、OV、WS、SI、总分、排名及第三方域名榜均未返回，显示「报告生成中」 |
| 官网审计 | 主站 `PENDING_LINKED_REPORT`，`reportAuditId=null`，可见 18 项，当前未见独立手动运行入口 | 未返回健康分和逐项结果。实机 D1–D7 / U1–U6 / T1–T5（7/6/5），本地 D1–D6 / U1–U6 / T1–T6（6/6/6）。不可按序号合并 |

**识别出的十个竞品。** Daktronics、Watchfire、SNA Displays、YESCO、Samsung、Unilumin、Absen、ROE Visual、Planar、LinsnLED。只作本次分析候选。人工确认别名、域名和品线后再进匹配表，不能从名称猜测域名或将竞品当成高权重引用站。

**已经解锁。** Optimization Center 中 Audit Agent 为 Monitoring，Content Agent 为 Ready，Citation Agent 为 Coming Soon。Audit Center、Content Workshop、Iris、Brand Library、Brand Vision（本次 0 Credit）均可见。Brand Monitoring 可查看 Overview、Task Management、AI Traffic。Competitor Dynamics 与 Sentiment Tracking 均为 Coming Soon。优先交付 V5-01 来源雷达和 V5-02 独立体检，暂不生成无依据的情绪结论。

**下一次回流。** 只读核对同一工作间和同一检测，报告、引用、审计、账本分别更新。先核最终状态和结算，再取分模型原答、来源、分数与规则明细。部分到达就只显示有证据的部分。失败保留任务与错误摘要，不自动重开检测、自动订阅周任务或重试扣费。

## 2. AIHOT v4 vs Innflows GEO V1.7 逐章对标与超越矩阵

手册 V1.7（2026-12-10）第 1–9 章定义能力，第 10–11 章补充配额与导出限制。下列「已有」以仓库代码为准，「补齐」「反超」是 v5 交付与验收目标。

| 手册章节与运营动作 | v4 已有 | v5 补齐 | v5 反超（验收对象） |
|---|---|---|---|
| 1 产品简介 · p1 | `overview`、五盏灯、最多三张优先卡 | 洞察 → 监测 → 优化各显示负责人和下一步 | 点击建议可回到原答、批准版及商业结果，三者分别取证 |
| 2 快速入门 · p1–3 | `geoPlan`、`scoreFlows`、原始回执 | 在途进度、历史报告、NC/BC 释义、权限与余额 | 每个本地分数可展开分子、分母、缺数理由。供应商原分单列 |
| 3 工作间 · p4–5 | `configWrite`、`expectedRevision`、按站配置 | 管理员核对 #255 永久字段，防重复建档 | 一个外部工作间只映射获准品牌、市场和站点，三站权属独立 |
| 4.1–4.3、4.5 洞察 · p5–22 | 主题、别名、竞品、题型、排名、分组与原答 | 六步向导、VOC/PAA 意图画布、跨模型排名、BC 事实防御 | 每个意图连到脱敏需求、目标页与证据缺口，事实冲突定位到型号 |
| 4.4 引用分析 · p20–22 | `breakdown` 按主机计回答，`citationCredit` 核引文 | Citation Radar 展示来源图谱、高权重第三方域名雷达、页面及分模型份额 | 分开自有、同行、品牌站外自投和独立佐证，追到哪条证据被采信 |
| 5 品牌监测 · p23–29 | `readRun` 对上期或基线，`compareRuns` 算五维与 URL 增失 | 活动任务、暂停/恢复、完成、实例任意两期 Diff、主题下钻 | 锁定同题同环境，揭示缺答、错页、冲突和首次引用。保留基线与修订链 |
| 6.1–6.2 优化与审计 · p30–33 | `evaluate18`、`Rule.order` 给症状、证据、修复、验收 | 分严重度采纳/忽略，4-Part Auto-Remediator 自动出四段方案 | 同 URL、同法域、同规则离线复检，修复可撤回，方案不直接改站 |
| 6.3 内容工坊 · p33–43 | Studio 英文稿、`generateContent` 三类结构稿、`checkContent` 双模式检查 | Two-Mode Rewriter 生成候选、逐段 EEAT、Word/HTML/MD、Multi-Channel Registry | 原段与候选逐项对证，父稿变更使旧派生待复审，公开回执按渠道分开 |
| 7 Iris · p43–44、58 | 页面筛选、抽屉与审稿动作 | 页面级上下文 Copilot，解释分数、调度任务、提议改段、导出 Excel/CSV | 答案附原始证据和拟执行动作，换站清空上下文，读取零扣费 |
| 8 品牌资料 · p45–47 | `brand.aliases`、`brand.narratives[].locked`、`brand.competitors`、KB 批签 | 共享品牌身份，品线分叙事/产品/竞品，手工编辑锁停自动更新 | 网页只能提差异，人工锁也不能越过 Product Truth 或解锁其他市场 |
| 9 品牌视界 · p47–56 | 素材来源、授权和图文绑定 | 先交付工程图与分镜关键帧，后续扩展素材库编辑、视频直出、任务进度与 MP4 导出 | 代码计算工程图和视频关键帧，逐项核肖像权、著作权和使用范围 |
| 2.2.4、10–11 用量 · p3、56–59 | `providers/receipts.ts` 记录付费请求、预算与未知结果 | Credit/Token 可审计账本，按业务、任务和月度核销 | 同一版本可追成本、渠道及合格询盘，未知费用不记零 |

**六步交互。** ① 选工作间、品线、市场，生成需求指纹 → ② 确认品牌资料，增删竞品及域名/别名 → ③ 默认 5 个意图，可加自定义主题，点开买家原声（VOC）、相关问题（PAA）、人群、场景与案例 → ④ 分主题或批量配非品牌题（NC）与品牌题（BC），导入、去重、校订并冻结题面 → ⑤ 按地区与配额选模型，异步看进度和失败槽位 → ⑥ 从提及初报下钻完整五维、排名、原答与引用。合成建议标清来源，不冒充买家原话或搜索实测。

## 3. chipshow.com 主站旱地拔葱爆发增长总纲

**增长路径。** ① 从已有展示争取点击 → ② 用可计算、可复核的工程答案留住买家 → ③ 把同一份证据放到模型真正常引的站外页面，导回主站 → ④ 用复测与合格询盘挑选下一批长尾问题，再回到①。③从 Day 1 并行启动。四阶段共用一份规范页清单，各自核算收益。

**隔离窗。** `BI-ISOLATION-20261212` 至 12/17 23:59:59（含当天）。自有 WordPress 三站零请求、零写入。禁实时抓取、链接预览回源、草稿推送、表单测试、缓存刷新及索引提交，保持 CSM、GTM、广告不变。只用已有快照、脱敏导出和站外证据。会自动抓官网或无法隔离回源的流程留到签核后。

### ① 12/18 首日 CTR 引爆｜P01 带动 Engine C 八页

**第一优先为 P01 / RD-12 · `/standard-billboard-dimensions-guide/`。** 历史简报 90 天 **30,577 曝 / 60 点击 / 0.20% CTR**（未舍入约 0.196%）。同量曝光若提升 0.10 个百分点，算术增量约 31 次点击。另一份 GSC 对账表在 9/7–12/5 记 30,429 曝，先锁属性、页、窗口与筛选条件，禁止将两个数字拼成趋势。

**第一版只改标题。** 让买家一眼看出能解决「现有框体能装多少整箱」。例如标题候选 *Standard Billboard Sizes and Whole-Cabinet Layouts*，须与现有正文相符。保留 H1、摘要、正文、图、Schema、内链、表单和归因。D+14 看同窗点击、CTR、排名与搜索词结构，D+30 同未变更对照比较 `实验页前后 CTR 差 − 对照页前后 CTR 差`。若归属、标题实际生效日或对照失真，只报观察值。独立验收后再测首屏直答、工程图和计算器入口。

| Engine C 归属 | 唯一目标路径 | 买家下一步与约束 |
|---|---|---|
| MAIN · RD-12 / P01 | `/standard-billboard-dimensions-guide/` | 从框体尺寸进整箱试算。停用错址 `/led-display-screen-sizes-guide/` 作为发布目标 |
| MAIN · RD-13 | `/led-video-wall-aspect-ratio/` | 看 4:3 单箱如何拼 16:9 整墙 |
| MAIN · RD-24 | `/moire-effect-led-screens/` | 区分摩尔纹与移动条带，进入相机和控制器排障 |
| MAIN · RD-25 | `/variable-message-sign-vms-guide/` | 道路 VMS 专题。与 CTR 队列 P06 冻结对照重合，先核污染，未结案不改 |
| MAIN · RD-26 | `/outdoor-led-display-installation-guide/` | 看检修空间，索取匹配图纸 |
| EU · RD-35 | `/es/products/rental-stage-led-display/` | 西语租赁分类，由区域/CSM 接手，不走英文写入 |
| US · RD-36 | `/product/c-smart/` | 以本型号证据衔接选型询价 |
| US · RD-37 | `/products/outdoor-led-display/` | 户外商显选型，不向重复路径分流 |

P01 算在八页之内。Engine C 为 **MAIN 5 + US 2 + EU 1**，与 Batch 2+3 的八个 MAIN 老页仅四个重合（RD-12/13/24/25）。跨计划按主机与规范路径合并，保留各自的 ID、实验状态与权限。已生效混合改动不能归因于这次单改标题。

### ② 正面抢夺 LinsnLED 的非品牌工具与 Image Pack 流量

| 经核实的对标口径 | 先交付什么 | 业务复核 |
|---|---|---|
| Semrush 美国库 10/17，月非品牌访问估算 LinsnLED 2,908、Chipshow 241，约 **12.1×** | 从尺寸页直接进入零摩擦 SSR 计算器和控制系统选型中枢 | GSC 非品牌查询与承接页分列，再看工具完成、复制参数、询价和销售接收 |
| 同库 10/17→11/14，LinsnLED 总估算 2,915→3,912，图片包 959→1,849。**89.3% = 890 / 997**，指对手估算净增量中来自图片包的比例 | 优先发布能直接回答尺寸、分辨率、端口容量和维护条件的工程图 | Semrush 图片包估算、同词同地区网页 SERP 图片包实证、GSC Image 点击分三栏。89.3% 不能解读为市场占有率 |

1. **SSR 先给答案。** 复核已有 `/led-engineering/led-wall-size-pixel-power-configurator/` 的归属，避免另起同义工具页。无需登录、邮箱或脚本即可看到输入、算例、结果表与依据。开口宽高、箱体实际尺寸决定行列，原生像素以获批箱体矩阵计算。可交互时允许改值、复制配置、带非敏感参数进入 RFQ，表单提交另算。
2. **给买家可复算的选择。** 示例取 10 × 5 m 开口与 960 × 960 mm 方箱。框内下取整为 10 × 5 = 50 箱，9.60 × 4.80 m。全覆盖上取整为 11 × 6 = 66 箱，10.56 × 5.76 m，须核框体变化。多 16 箱不能推出整单涨价比例。
3. **四条控制系统路径。** NovaStar COEX 聚焦迁移和端口负载，Huidu 聚焦连接与版本，Colorlight 聚焦发送/接收配置，Brompton 聚焦摄影棚同步与刷新。入口按「症状 → 设备与固件 → 实机截图/记录 → 可验证结论 → 兼容配置清单」组织。缺对应版本实测只列取证需求。官方手册和下载地址带日期，不镜像来历不明的程序。
4. **每个问题配一张能独立读懂的图。** 从同一获批输入生成 `1600×900` SVG/WebP、可见数据表、英文 ALT、图注、`ImageObject` 与图片地图条目。先做整箱适配、COEX 端口，再验证区域合规图。图、正文和 MD 数字逐项相等。图像上线与搜索结果出现分别留证。

### ③ Day 1–5 站外高权重引用源精准包抄（Off-Site Citation Seeding）

**Day 1 定位来源。** 按 Innflows §4.4 先分开处理 AI Overview、ChatGPT、Gemini 的 NC 导出。Perplexity 由独立周测补齐，跨批不拼榜。当前没有来源明细。按 `引擎 → 主题 → 问题 → 回答 → 引用 URL → 域名 → 引文/事实 → 关联品牌` 下钻。用 `canonicalUrl` 去重，同一回答同一规范 URL 计一次，保留出现位置。域名份额 = 该域去重引用数 / 同模型同窗全部 NC 去重引用数。另报覆盖题数、支持事实数和自有份额。按第三方份额、覆盖题数、可验证引文数依次排序，每模型取前 3 个可进入的域名，量不足就少列。高权重指同类问法中的实际被引份额。无实答不预填榜单。

**Day 2–3 制作与获准投放。** 目标是 5 份原生素材，优先在榜内发布至少 3 份，覆盖至少 2 个域名。下表是候选池，实际去向由原答与渠道准入决定。只用已批准证据，公开品牌关系，尊重社区规则。未获外发许可的成品留在待审区。

| 候选渠道 | 买家问题与可复核资产 | 留证 |
|---|---|---|
| YouTube | 整箱拼 16:9 如何选行列？长尾演示、完整英文字幕、章节和逐步算式 | 视频 URL、时间码、字幕版本 |
| Reddit ProAV / Signage 社区 | 更换模组后出现色缝，如何记录现场条件？工程实操帖与脱敏比对表 | 原帖、披露、跟进问题 |
| LinkedIn | 北美户外项目与欧盟商显报价分别需哪些证据？分市场工程深文 | 原文 URL、适用市场、证据版本 |
| GitHub | 开源箱体排列、像素及端口负载计算公式，附最小输入、边界测试和许可证 | 发布版本、测试算例、文件链接 |
| Medium / 行业媒体 | 旧广告牌框体改造的整数箱体适配算例与误差解释 | 署名、编辑确认、原文链接 |

**Day 3–5 验证速度。** 以实际公开时间起算，在 +24、+48、+72 小时复查同一问法，争取 **72 小时内至少 1 条可复核的新增站外引用**。分别记公开、可检索、抓取证据、回答显式引用及是否支持论点。无抓取证据标未知。首次被引留引擎、题号、时间、原答、URL 和引文。未到期滚入后续日程，满窗无命中便检查题面匹配、可读性和域名选择。站外命中率 = 显式引用新投 URL 的 NC 实答数 / 同批 NC 实答数。自投不计独立背书，转载共用 `origin_id`。24–72 小时是试验窗口，平台时延由实测决定。

**回链统一到 `https://www.chipshow.com/`。** 五类素材均保留主站规范入口，正文可再深链至同主机、已核实且未冻结的对应页。链接不含凭据、个人信息或中转域。登记渠道原帖、落地 URL、发布时间与内容版本。隔离期禁用回源预览，强制回源或渠道不允许原生回链时只存草案。回流看可核实的引荐、工具完成和销售确认，不把自投当媒体独立推荐。

### ④ 12/18 后安全程序化长尾工程矩阵（Programmatic GEO）

**点间距 × 场景 × 箱体 × 控制系统** 只生成候选清单。每个候选走下列决策，禁止组合穷举建页。

| 决策 | 通过条件 | 不满足时 |
|---|---|---|
| 有人问吗 | 至少一项真实 NC 漏答、GSC 查询或脱敏采购需求指向明确决策 | 留在研究池 |
| 需要独立页面吗 | 现有页无法完整回答，且有独有的计算结果、实测条件或故障证据 | 回到原页补段，只有数值不同就做计算器参数 |
| 能兑现吗 | `PM-F01..F20` 适用项逐条通过，控制系统和箱体版本匹配。给出独立算例、边界、来源及报价输入 | 缺证停稿，禁止靠改标题或替换型号批量成文 |
| 值得扩大吗 | 唯一 canonical、双生页同版、图文一致、无渠道冲突。D+14 看同题引用和搜索，D+30 看点击、合格询盘和同词互抢 | 可见但无点击先修承接，互抢则合并，未覆盖或无增量暂缓扩同类题 |

合格候选回到每周 5–15 件的审核额度。获批后与老页共用 **≤6 页/批、三站合计 ≤8 URL/日**，超额顺延。按真实需求和证据选下一个组合。

## 4. 诚实数学与「7 天 GEO 100× 突击架构」

**100× 是待证目标。** 当前 30 题文件标记 `NOT_RUN`，实测增长未知。严格目标页引用率 `R = 合格引用回答数 / 有效观测数`。在同题、同引擎、同地区、同轮次的共同样本上算 `倍数 = R后 / R前`、`百分点差 = 100 × (R后 − R前)`。基线为 0 只报新增数与百分点，未测留空。

**首周无法用 90 个固定槽证明 100×。** 只有 `0 < R前 ≤ 1%` 才有可能。90 个配对槽从 1 次命中升至全中也只有 90×。若后续 360 个深测槽全部合格可比，从 1 次到 100 次才是 100×。这是算例，不能把渠道数、稿量与曝光相乘充当增长。

| 记分板 | 7 天可验证实果 | 14–30 天复利放量依据 |
|---|---|---|
| A · 模型可见度 | 实答数/计划数、NC 提及、域名榜、站外已公开 URL、首次被引原答与时差。无观测与观测为零分开 | 同题严格引用率、增失域名、错引页及参数冲突。连续复现且无事实冲突才优先扩相邻题 |
| B · 经营结果 | 发布与索引通知回执、历史 GSC 页级基线、询盘路径是否保留 | 同属性、同页、同设备/地区、等长完整窗口对照未改页。分列搜索与图片点击、销售确认有效询盘和高意向商机 |

### 杠杆 1 · 站外先行

按 §3 第③阶段，Day 1 锁定原答来源，Day 2–3 分渠道发布获准素材，Day 3–5 回查。把「新投 URL 被引用」和「主站目标页被正确引用」分开计量，禁止互相替代。

### 杠杆 2 · 复用 #255，回收首份真实报告

**工作间防错。** 管理员在工作间管理中逐项核对 §1.1 的名称、品牌、官网、市场和主力产品。前四项不可自行修改，异常由客户经理处理。保留已启动的 10 主题、60/40 题型和三模型。Pro 每月最多新建一个周监测任务，创建即首跑。未核预算和题单前保留当前 0/1 名额。

**导出回流协议（v5 拟建适配层）。** 回执只含汇总，不能倒推 300 份原答。未完成时仍可用脱敏历史批次或隔离样例演练。

1. 从检测详情或获准的 Iris 导出完整主题、答案、评分明细和优先级 Excel，手册中的 Iris 链接 7 天有效。仅接收脱敏 .xlsx、等价 UTF-8 CSV 或按模板整理的 JSON。记录工作间、市场、语言、模型版本、检测时间、`sourceBatch`、文件摘要与行号。首份真实表头先预览映射，未证实存在的 API 和列不作依赖。
2. 计划映射到 `configWrite`。题号 → `conceptId`，原题 → `prompt`，主题 → `topic`，题型 → `track`，平台 → `engines[]`，原答对应 `engineId`。站点来自受控配置。NC 不含目标品牌、别名或竞品，BC 必含 Chipshow 或别名，单品牌核事实，对比题成对保留。由编辑确认 `rankEligible`、`factIds` 和目标页。多题可共用一个目标页，v4 `targets` 对同一 URL 只留一个主概念，余下关联留在 v5 题单。
3. 实答映射为 `runWrite` 的 `planVersion / windowStart / windowEnd / answers`。每条 `observation` 绑定题号、引擎、`observedAt` 和脱敏原答。仅带 URL 的来源在预览内单列，核实 `url + factId + quote` 后才写入 `citations`。无引文、无排名、无回答分别标记，拒绝编造事实 ID 或把失败写成空回答。跨市场、重复槽、未来时间、敏感字段整批拒绝并指明行列。
4. 按站点、批次和内容摘要复用 UUID `requestId`。在现有快照保留期内，同请求同内容只记一次，异内容冲突返回 409。同窗更正用新请求显式指定 `supersedesRunId`。将 `/runs` 返回的 `id` 作为 `runId`，回读原答并核销成功/缺失/拒绝行数，再用 `baselineWrite` 固定基线。供应商原分、积分与本地复算分别可追溯。

### 杠杆 3 · Day 6–7 签核后点火 Batch 2+3

**先处理回执冲突。** 离线 `WEEK1_1218_1224_UNIFIED_LAUNCH_MANIFEST.json` 计划 12/18–24 分批。另一份 12/12 的 `20261212-b3-v1` 回执已记录 **8 个老页、7 个新页及其 Markdown、4 张图**的访问检查，并记录 IndexNow 已提交 MAIN 3、EU 3、US 1 个新网址。离线比对发现 15/15 个规范网址重合，版本是否相同仍待解禁后核实。本轮未访问现网。BI 标注影响时间和页面，按该版实际生效日建组，禁止补造发布前样本。

**一键点火 = 一次核对整包，按签核范围逐批执行。** 15 篇 GEO v9 英文 HTML + `.md` 双生页和 4 张 Google Image Pack 工程图全部进清单。每个规范页只有一个处置结果，附版本和回滚指针。已上线同版跳过，差异版生成最小变更，缺授权或归属不清留队。手工档一键生成执行包与待办，生产操作由授权发布人执行。

| 时间与责任 | 优先动作 | 验收与止损 |
|---|---|---|
| **12/18 · BI 与运营** | 00:00 后才可复核，按既有 S1 计划 16:00 核各时区结窗、归因、成本及追踪连续性。逐站逐页签核，未签继续隔离 | 核准范围、旧版快照、可回滚版本齐备才放行。MAIN 放行不连带 US/EU、GTM 或广告 |
| **12/18 · MAIN 首位** | P01 / `RD-12` 锁定 `/standard-billboard-dimensions-guide/`，核对 WP ID 与 canonical。未实施时 Phase A 只改标题。直答、FAQ、图和计算器链接作为 Phase B 独立变量 | 保护正文、H1、描述、表单和追踪。旧页使用影子草稿，绝不降为 draft。已有混合改动则记录污染，不能归功于单改标题 |
| **12/18–19 · 区域包** | 并行核 US 户外招牌 UL 48 / FCC 材料、EU 商用 DOOH、符合性声明与招标证据。4 张 `1600×900` WebP 分别覆盖美国项目、欧盟范围、端口负载、整数箱体适配 | 逐张核源数据、ALT、图注、`ImageObject`、图片站点地图和宿主页。核对 HTML 可见事实与 MD、JSON-LD 一致 |
| **12/19 · 验证日** | 依分日清单只验收获准范围，核响应、规范页、双生链接、图片和既有归因路径。其余差异进入 12/20–24 分日队列 | 异常停本批，按原版本回滚并复检，未完成留在原位。无签核只出离线差异表 |

每批 **≤6 页**，三站合计 **≤8 URL/日**，扣除当天其他队列已占用量。HTML 与 MD 合计一个发布单元，MD 的 HTTP canonical 指回 HTML。IndexNow 仅在独立授权、回读通过后提交新增或确有更新的 HTML 规范 URL，不交 MD、图片或未变页。HTTP 200 只登记通知回执。分日清单中 12/19 只核验。Day 7 按「同版跳过、已执行、待签、已回滚」核销全部 15 页。

### 杠杆 4 · 每 7 天滚动复测

**执行链。** Citation Radar 找出「谁引用了什么」 → 4-Part Auto-Remediator 生成技术修复 → Two-Mode Rewriter 生成内容差异 → Multi-Channel Registry 登记实际版本与渠道 → 同题复测 → 按漏引、错引和询盘证据重排建议。技术缺口直接进修复，内容缺口直接进工坊，无需逐环强制走完。

- **周测。** 锁定 `geo_citation_eval_30q.json` 的 30 道英文 NC（MAIN 12、US 9、EU 9）。ChatGPT、Gemini、Perplexity 每轮 **90 个计划槽**。记录题面、别名表、目标页、事实锚点、模型/搜索模式、语言、国家和时间。新会话无品牌提示、无跟问。Day 1 首测，则首次整周复测为 12/20。Day 7 只报已到期的短窗观测。缺数如实列出。
- **严格引用。** 当前题单 9 题 `confirmed`、21 题 `provisional`，现有映射每轮最多 27 个严格可评槽。后者可进来源榜，确认映射前不计页面提升。正确引用要能追到预先指定的规范页、正确支持至少两个锚点且无实质矛盾。只提品牌、引错页、只列自然搜索结果均不通过。分母限确认归属且有效的观测，技术失败、无权限和不可用单列。未变更的对照题同窗复测。
- **深测。** 以各页实际公开日为 D，保留 D−1、D+14、D+30 的完整测量设计，每窗 30 题 × 4 引擎（含 `google_aio`）× 3 次独立会话 = **360 个计划观测**，与周测分表。AIO 的 `NO_OVERVIEW` 在端到端口径记未命中，单算触发后的引用率时排除。按题配对，三个重复均留证，不选最佳回答。
- **自动化边界。** `cadenceDays=7` 是计划值，v4 不会据此主动检测。v5 先按上次窗口终点算到期日、自动列出待测题和缺答，导入即复算 Diff。获准的周任务由已有调度或供应商执行，二者只选其一。没有可用任务时显示「待导入」，绝不自行开通、扣费或轮询第三方。

## 5. 工程架构、安全红线与验收门禁

### 5.1 联审修正与最小改动边界

| 从代码核实的问题 | v5 决定 |
|---|---|
| v4 已有 [分站快照](../packages/backend/src/studio/geo-v4-store.ts)、任务、回执和发布成效 | **零 DDL**。不建第二套原答库、规则表、事件总线、定时器或通用聊天平台。V5-01/02/04/06 按需计算与导出。V5-03 只给站外登记追加最小审计事件，V5-05 复用配置与导入事务 |
| 合同允许 100 题、12 个引擎及 1,200 答，但 `saveRun` 保存含计划的整期记录 | 每站配置 128 KiB，24 个 run 各 256 KiB，20 个 audit 各 64 KiB。300 个槽在未扣元数据前平均只余约 874 字节。完整批次先预检，超限只给离线预览与 413，禁止截断、另存逐答副本或伪造时间窗 |
| [`geo-citation-batch.ts`](../packages/backend/src/studio/geo-citation-batch.ts) 每批 1–200 个样本，核一个已登记目标，错页为 `WRONG_URL` | 来源雷达直接分析原答，不把第三方链接塞进 `/citation-batches`。域名频率、独立佐证、合格目标页引用分开 |
| [`geo-v4-service.ts`](../packages/backend/src/studio/geo-v4-service.ts) 只把三阀送入 `Overview`，`RawEvidence.independent` 为空 | 不改旧响应，不把上榜域名注入独立证据。v5 无远程发布动作，保留部署侧第四项禁发约束 |
| [`check-production-size.ts`](../scripts/check-production-size.ts) 按物理行检查 `apps/`、`packages/` 中非测试 TS/TSX | 新文件 ≤800 行，既有文件改后若处于 801–1,000 行不得比基线增长，>1,000 行一律失败。现有 `geo-v4-drawer.tsx` 728 行、`studio.ts` 764 行，只接必要入口。禁止压行或搬入测试目录规避 |

**入口与证据。** `apps/web` 只经 HTTP 访问 `apps/api`。沿用 [管理路由](../apps/api/src/routes/admin-studio-seo-geo.ts) 的 `adminHandler`、CSRF、站点校验与 `/api/admin/studio/seo-geo/v4/:site`。复用 `/config`、`/runs`、`/runs/:id`、`/baseline`、`/audits`、`/content/check`、`/content/generate`。[`geo-v4.ts`](../packages/contracts/src/geo-v4.ts) 维持 `SCHEMA_VERSION=1`。新操作在同一管理路由按需扩展，不复制整套 v5 API。读页无副作用，公开读取只经 `packages/backend/src/publication/`。

**Boundary-Only Validation。** HTTP、导入文件、数据库、配置和模型返回在各自边界用 Zod 严格解析一次。域内信任类型，禁 `as any`、重复验形、静默 `catch {}`。无效 422、冲突 409、超限 413、越权 403，日志只记脱敏定位信息。计划、别名或竞品改变须升计划版。内容绑定 `draftId + draftVersion + artifactId + artifactHash`，改稿即重审。旧记录保留，不修改历史迁移及七套母库。

**四道运行时安全阀，默认全部锁死。**

| 部署值 | 拦住的动作 |
|---|---|
| `STUDIO_DELIVERY_MODE=manual` | 仅生成本地交付包，禁止 WordPress 写入 |
| `WP_DRAFT_PUSH_ENABLED=false` | 不创建普通或影子 WP 草稿 |
| `COLLECT_ENABLED=false` | 不执行在线采集、URL 解析回源或 `/audits/live` |
| `PUBLISH_ENABLED=false` | 禁止 v5 公开发布、自动分发及绕道触发上线 |

[`run-daily.ps1`](../scripts/supervision/run-daily.ps1) 显式设 `PUBLISH_ENABLED=false`，[后端配置](../packages/backend/src/config.ts) 未读取它，不能宣称已全局强制拦截。首版六个切片均无发布、推稿、自动回源或 IndexNow 出口，即使单阀误开也不能外发。将来接通发布前须先在服务端落实第四道拒绝检查。不得用草稿阀代替发布阀或改动旧发布档。开发保持 `MODEL_CALLS_ENABLED=false`、`FEISHU_*_ENABLED=false`、`INDEXNOW_SUBMIT_ENABLED=false`。模型只走获准 worker 任务、回执和预算熔断。

### 5.2 Product Truth 与三站规范主权

**事实硬互锁。** 以签核登记 `PM-F01..F20`（`PM-F01` 至 `PM-F20`）为索引，绑定当前有效修订、`cfg_id`、型号、字段、单位、条件、市场与证据。F01–04 管 C-MAX-A，F05–08 管 C-Slim，F09–13 管系列、配置与工况，F14–20 管地区合规、库存、交期、质保与项目口径。按适用事实核验，严禁把 20 条全塞进每篇稿。

- 后端从 `kb_records` 和 `kb_promotions` 解析本站实际 `record_id`，核 `publishable`、双侧 `VERIFIED`、`target_site`、适用范围和来源。用 `claims / claim_bindings` 绑定对外句子与文稿摘要，执行 [`evaluateRelease`](../packages/backend/src/geo-gate/index.ts)。前端不得提交 `approved` 或 `publicAllowed` 提权。
- 手工修订的字段带编辑人、版本和依据，后续网页导入仅展示差异。缺签、失效、同型号不同修订冲突则隔离相应断言，私人稿可保存，补签或删去冲突句后重审。禁止用整段商品话术覆盖数值。例如 640 × 480 mm 单箱是 **4:3**，4 列 × 3 行得到 2560 × 1440 mm 整墙才是 **16:9**。正文、图、字幕和计算器共用算式。
- Chipshow、Unishine、Hemao 的事实、认证、专利、素材、询盘与凭据全隔离。美国、荷兰现货和交期须有本 SKU、仓别、时间及有效签核。缺任一项禁写。禁止明文密码、访问 Token、Cookie、客户 PII 和原始询盘进入文件、日志、导出、模型上下文或回执。命中敏感数据整批拒收，不回显原值。

| 运营站 | 发布键 / `geoSite` | 唯一规范主机 | 内部文案边界 |
|---|---|---|---|
| MAIN | `GLOBAL / global` | `www.chipshow.com` | 通用选型、几何、原理。市场规则交给区域站 |
| US | `US / us` | `www.chipshowledusa.com` | `120/208/240/277V 60Hz`，禁 `110V`。场地供电与设备额定输入分列，禁止推断全系支持 |
| EU | `EU / eu` | `chipshow.eu` | `230/400V 50Hz`。商业 DOOH 不出现 `EN 12966`，该编号只进道路 VMS 专题。UK 独立分列，不沿用 EU 结论 |

以上为内部市场口径，具体声明须有本型号证据。按 [`CHIPSHOW_SITES`](../packages/contracts/src/chipshow-sites.ts) 与 `belongsToSite` 校验，`MAIN` 不作 API 枚举。域名精确归属，外站 URL 只作引用或渠道记录。独立语言目录、`csm-sitemap.xml` 不进入英文发布。

### 5.3 FLOWS 可复算，跨期差异可解释

[本地五维引擎](../packages/backend/src/studio/geo-flows-engine.ts) 使用 `FLOW_WEIGHTS`，与 Innflows 导出原分并排展示。以下各比例乘 100 得分，任一维为空则总分为 `null`，不重配权重。

| 维度 | 权重 | 本地口径 |
|---|---:|---|
| FI · Findability Index | 25% | 提及品牌的 NC 实答数 / NC 实答数，BC 不进分母 |
| LO · Leading Orientation | 25% | 65% × 可排名 NC 平均位置分（提及且第一 1、第二或第三 0.6、其余 0）＋ 35% × BC 中提及品牌、有指定事实且全部核实无冲突的回答率 |
| OV · Origin Verification | 20% | 每份实答取最高引用信用再求均值。提及、实体、值、引文与证据一致且无冲突，本站事实源 1，匹配的外部事实源或已核独立佐证 0.5，其余 0。v4 服务传入空 `independent` 集合，域名热度无权加分 |
| WS · Website Structure | 15% | 计划目标页各自 `PASS / 非 NA` 再等权平均。缺审计、无适用项或存在 `GRAY` 则未测 |
| SI · Spread Index | 15% | 至少 5 个绑定概念、已验证发布且满 28 天的去重页。60% × 被引页占比＋40% × 有合格询盘页占比。引用核查或首 28 天询盘覆盖不全则未测 |

**两种样本分开。** `scoreFlows` 按站要求 NC ≥10、BC ≥5、NC ≥ BC、可排名 NC ≥5、引擎 ≥2、实答覆盖 ≥90%。30 道 NC 周测独立报数，不能直接产出完整 FLOWS。若需本地分站评分，US、EU 各另补至少 1 道 NC，每站另设 ≥5 道 BC 并满足其余条件，新增题永不混进固定 30 题。重复轮次保留在 独立测量文件，v4 每期每个 `conceptId × engineId` 只能有一答。

**实例 Diff。** [`compareRuns`](../packages/backend/src/studio/geo-monitor-diff.ts) 保留同站、窗口不重叠、共同计划槽位、各自 `windowEnd` 截点。仅共同槽两期都完整才报告 URL 增失。v5 另按原题、题型、排名资格、模型版本、市场、语言和轮次取共同有效回答，展示配对数、两期缺答、NC 百分点差、BC 冲突和引用域名变化。换口径标记，空交集不计算。点击取 `page_total`，多版本窗口标 `mixed_versions`。询盘经 `attributionEvidence` 传证据 ID，由 `attributedWeek` 核本站同周 `ai ≤ known ≤ valid`，未知不填 0。

### 5.4 从建议到回执的操作合同

**官网修复。** 按 [`evaluate18`](../packages/backend/src/studio/geo-site-audit-18.ts) 的 `ruleIds` 排列。手册给出三类，以下 D1–D6、U1–U6、T1–T6 只代表本仓库。Innflows 规则须保留来源、原编号、标题和证据，按语义核对。未确认对应项一律单列。

| 组 | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| D 可发现 | 搜索与访问许可 | 机器可读导航 | 规范链接与地区版本 | 索引政策 | 静态采购信息 | 页面响应 |
| U 可理解 | 页面实体 | 采购摘要 | 结构化数据 | 规格结构 | 法域工程声明 | 采购咨询入口 |
| T 可信任 | 事实批签 | 商业承诺时效 | 认证溯源 | 品牌身份 | 图片来源与授权 | 标准与定制边界 |

`PASTED_HTML / LOCAL_DRAFT / IMPORTED_SNAPSHOT` 走离线检查。`CONTROLLED_FETCH` 还需解禁、采集授权和 `explicitUserAction=true`。`PASS / NA` 不派修复，`GRAY` 要证据，`PENDING_PM` 要批签，`FAIL` 才出修复草案。基于 `Rule.order` 自动生成下列四段，绑定 `auditId + ruleId + contentHash`。代码无法解决的事实错误只出删改建议，严禁生成虚假证书。

| 四段 | D3 离线示例（假设快照缺规范链接） |
|---|---|
| 技术要点 | 页面只能有一个指向本站已核归属的 canonical |
| 当前现状 | 列明快照时间、目标 URL、提取字段 `facts.canonical` 和实际命中数 0。仅在原文可用时附片段 |
| 优化代码示例 | `<link rel="canonical" href="https://www.chipshow.com/standard-billboard-dimensions-guide/">` |
| 部署方案 | 对快照预览差异，核模板无重复输出，复跑 D3。获准后由发布人执行，验原 URL 和地区回链，异常恢复旧模板。缺回链证据仍为灰色 |

**工坊与逐段 EEAT。** 选主题、地区、体裁、语气、关键词、标题、长度和授权素材，输入粘贴正文、已有快照或获准解析的 URL。文章回到 `/admin/studio/pitch` 及原审稿流。[`generateWrite`](../packages/contracts/src/geo-v4.ts) 只接 `SCHEMA / FAQ / LLMS_TXT` 与事实选择器。候选 URL、Meta Title、Description 须与正文同版。

- `BRAND_RESTRUCTURE`（GEO 品牌提纯重构）按采购问题前置答案、重排依据与限制，保留锁定表达及原有事实。事实修订退回批签流程。
- `FAITHFUL_TRANSLATION`（忠实多语改写）保留段序、语义、否定、数值、单位和限定词。多语稿走 CSM 交接与回译审阅，不新增多语 Blog 出口。
- 两路均由 [`checkContent`](../packages/backend/src/studio/geo-content-policy.ts) 检查 `sourceLine / candidateLine / entityId / factId / value`。每段列经验素材、专业参数、权威来源、可信度及疑点。展示前后差异，可采纳、拒绝、手改和复检。`issues=[]`、`pending=[]` 仍需完整语义核对，不能自动署工程团队名。通过后从同一批准版本导出 Word（.docx）、HTML、Markdown。

**多渠道登记。** 一篇多处，按 `draftId + draftVersion + channel + normalized URL` 去重，记录公开日期、渠道、归属站、实际链接、回执和撤回关系。外部帖独立登记，不写入限定自有域的 `PublishedGeoOutcomeSchema`。自有页复用 [`upsertPublishedGeoOutcome`](../packages/backend/src/studio/studio-geo-outcomes.ts)，须经 `readGeoOutcomeProjection` 核当前已批准、同稿、同版、同 URL 公开发布回执，才计 `published_verified`。下载、人工登记、站外发帖和索引提交均不替代此状态。

**工程图与视频。** 参数、单位、公式、数据修订和模板版本共同决定 SVG 几何、WebP 和分镜关键帧，字幕单独保存。素材库保留来源、衍生图与 WebP 摘要、OCR、EXIF 清理及授权范围。后续视频直出可选首帧、首尾帧或多模态，三者互斥。分镜按 `taskId` 恢复，支持排队、生成、取消、失败、完成和过期。提交前勾选授权并绑定著作权及适用的肖像凭证，生成和导出均核渠道、地域与有效期，缺证拦截该素材。渲染图标明示意，案例与资质只用获准实拍。历史图在 `/images/engineering/`，现有 [媒体校验](../packages/backend/src/geo-gate/media.ts) 要求 `/media/figures/`，登记历史 URL 与规范资产的关系，未通过不得宣称已满足门禁。

**Copilot 与用量。** 上下文仅含当前管理员可读的站点、页面、筛选、`runId / auditId / draftVersion` 和证据引用。解释可回放，写入、付费或永久操作先展示影响、费用和确认卡，交回已有授权流程，过期版本拒绝执行。按完整数据类别导出 Excel/CSV，校验行数、移除敏感值、防公式注入。导出不触发模型。

手册月赠 Basic 99、Pro 2,499 Credit，按自然月重置，实际以账号为准。Iris、文章、图片和视频分别登记发放、冻结、扣减、解冻/退还，Credit 以百分之一为单位。外部积分以供应商流水为准。本地请求、尝试、业务 ID、供应商、模型、输入/输出 Token 数、金额和币种逐笔关联 [`providers/receipts.ts`](../packages/backend/src/providers/receipts.ts)。预算不足调用前拦截，结果未知不自动续买。冻结转扣减只计一次，外部 Credit 与本地 Token 不相加，不用估值填账。

## 6. 六张垂直切片工单与交付顺序

按表中顺序交付，每张可独立从运营入口验收。每个切片先用 `isolated_fixture` 验行为，真实效果只取 `production_measured`。V5-01 至 V5-03 可直接使用现有快照、粘贴内容或隔离样本，无需等待 V5-05 和供应商评分。

| 顺序 | 运营可完成的动作 | 最小验收 |
|---|---|---|
| [V5-01](v5-tickets/V5-01-citation-radar-and-offsite-seeding.md) | Citation Radar 与站外铺设 | 只计 NC，来源可回到原答，五类内容带主站回链。缺原答时不出榜，自动外发 0 |
| [V5-02](v5-tickets/V5-02-audit-18-4part-remediator.md) | 官网 18 项审计与四段修复 | 三站各一页，每页 18 项，D3 离线复检可回退。跨体系错配 0 |
| [V5-03](v5-tickets/V5-03-two-mode-geo-rewriter-and-multichannel-registry.md) | 双模式改写与多渠道登记 | 两模式各一稿、三种导出同版、一稿至少两渠道，第三方登记进入 SI 为 0 |
| [V5-04](v5-tickets/V5-04-iris-grounded-page-copilot-and-excel-export.md) | Iris 式页面 Copilot 与 Excel/CSV | 四类数据按筛选完整导出，数字 100% 可追溯，跨站泄露和未授权扣费 0 |
| [V5-05](v5-tickets/V5-05-brand-kb-manual-lock-and-innflows-sync-bridge.md) | 品牌知识手工锁与 Innflows 回流 | #255 复用，100 题、300 槽逐项核销，20 项事实逐项定位或阻塞。手工锁被覆盖 0 |
| [V5-06](v5-tickets/V5-06-brand-vision-deterministic-svg-and-auth-gate.md) | 确定性 SVG/WebP 与授权门禁 | 四张 1600×900 图可复算，缺权导出 0，回读同版媒体证据 |

**Turn 3 验收路径。** 用 Q03「640 × 480 mm 单箱怎样拼 16:9 整墙」做隔离样例，先识别原答中谁被引用，再修复本站快照的规范页问题，最后生成两种候选并登记渠道。该示例是流程验证，不代表 P01 或本次 Innflows 问卷。Q03 仍属 `provisional`，不计真实提升。新增用例放入现有合同、引擎、集成和 Web 测试。运行 `node scripts/check-production-size.ts --base 2bc8b9f` 及仓库检查。Windows 沙箱内禁启 Chromium / Playwright，浏览器验证在宿主完成。

**依据与复核。** 仓内以 [README](../README.md)、[LIVE](LIVE.md) 和上文源码链接为准。外部材料只读，不随库提交。

- `D:\AGY_Archive\齐普\2026-12\` 下的 `20261212_AIHOT_v5_Innflows_GEO_Dragon_Session/inputs/` 保存 `innflows_v1_7_manual_clean.md`（59 页）与 `innflows_live_recon.json`。
- 同目录 `20261212_Chipshow_GEO_Batch3_Production_Factory/` 含分日清单、`GEO_RELEASE_GATE_REPORT.json` 和 `stage_1220_1224_from_batch3/geo_citation_eval_30q.json`。对照 `20261212_Chipshow_GEO_Batch3_Astra63_LIVE_Release/` 的 `live_deploy_receipt.json`、`live_playwright_qa_receipt.json`、`indexnow_batch3_receipt.json`。
- CTR 与 S1 取 `D:/CHIPSHOW_ANALYTICS/20261212_Astra63_Master_Merged_Release_A2A/01_MASTER_MERGED_PLAN_ZH.md`，差异见上述归档月目录 `20261212_Chipshow_Astra63_Wave1_T01_T04_Execution/t02_rental_module_pilot/46_ID_CANONICAL_AUDIT.md`。事实底本 `D:/aihot_v4_guest_ops_20261211/out/WO-06_ALL_A_EXECUTION/UNIFIED_PM_20_FACTS_SIGNED_20261211.json` 只供定位，交付前按最新批签复核。
- Engine C 与 12.1× 取归档月目录 `20261212_Chipshow_AIHOT_30Day_LinsnLED_Overtake_Spec/SPEC.md`。89.3% 与对照页查 `D:/CHIPSHOW_ANALYTICS/20261212_Astra63_CTR_Blueprint_v2/` 下的 `01_ASTRA63_WEBSITE_CTR_BULLDOZER_PLAYBOOK.md`、`02_CTR_BULLDOZER_PAGE_QUEUE.csv`。
