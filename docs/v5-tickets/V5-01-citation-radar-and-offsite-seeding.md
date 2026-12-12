# V5-01 · Citation Radar 与站外引用铺设

**Turn 3 首张工单。** 运营从「可见度洞察 → 选择监测期 → 引用来源」找到某个模型常引的站点，点开原答核查，生成一份有主站回链的站外选题。只交付建议和证据，不对外发帖。遵守[主 PRD](../aihot-v5-innflows-geo-prd.md) §3、§5。

## 实施边界

- **数据入口**　复用 [`readRun`](../../packages/backend/src/studio/geo-v4-service.ts) 所用的分站 `Run`。拟在 [管理路由](../../apps/api/src/routes/admin-studio-seo-geo.ts) 增加只读 `GET /api/admin/studio/seo-geo/v4/:site/runs/:id/citation-radar`。沿用管理员校验、`geoSite`、`geoId` 和 `readSiteState`。不从客户端收域名权重或品牌归属，不新建表、快照、缓存或队列。
- **计算**　在 `packages/backend/src/studio/geo-citation-radar.ts` 实现纯投影。以 `plan.concepts[].track` 选 NC，按 `engineId` 与主题分组。每个回答内用 [`canonicalUrl`](../../packages/contracts/src/geo-v4.ts) 去重，保留业务参数、原 URL、原答位置、题号、引文及可用的 `factId`。无有效引用时域名份额为空。实答覆盖率与引用份额分开。
- **归属**　按 [`CHIPSHOW_SITES`](../../packages/contracts/src/chipshow-sites.ts) 认自有域并分 MAIN/US/EU。自有子域或语言目录不列为独立媒体。竞品按同版已核域名匹配，严禁字符串包含匹配。`Run` 没有历史竞品快照，旧版无法还原时标「待分类」，不得套用当前竞品表。品牌自投与独立稿分列，未知不算独立背书。
- **排序**　返回每模型的计划/实答/缺答数、总引用数及每域的次数、份额、覆盖题数、页面与证据。分母为本模型同窗同筛选全部 NC 去重引用次数，含自有和竞品。第三方按份额、不同题数、可核引文数降序，最后按域名稳定排序。优先卡每模型最多 3 个，明细保留全量。沿用 [`breakdown`](../../packages/backend/src/studio/geo-monitor-diff.ts) 的回答计数展示，不替换其分母或写入 `citationCredit`。
- **交付**　在 [洞察界面](../../apps/web/app/features/admin/geo-v4-views.tsx) 下钻「模型 → 域名 → 页面 → 问题与原答」。选择 YouTube 全字幕工程视频、GitHub 开源算例、LinkedIn 深文、Reddit 排障或 Medium/行业媒体。导出 Markdown 选题，含原问、引用缺口、证据、品牌披露、`https://www.chipshow.com/` 和发布后 24/48/72 小时复查项。外链只展示，禁止预抓取。

## 验收

1. 同引擎隔离样本中，NC 甲引 A 页两次（含 UTM 变体）和自有页一次，NC 乙引 A 域另一页一次，BC 丙只引 B。应得 **A 为 2/3、覆盖 2 题，自有 1/3，B 不进榜**。第二引擎独立统计。可逐项回到原答。
2. #255 仅有 300/300 进度时显示「等待原答」，不能展示域名排名。空引用、无答、无对应期、错站分别验证。Perplexity 不从 AI Overview 换名。近似主机名不能取得自有身份。
3. 五类选题都导向 MAIN，重复查看不写库、不计费、不访问官网。外部原始链接无 `factId` 时由 V5-05 做预览，不造引文，不走只接受目标页的 `/citation-batches`。

在 [引擎测试](../../tests/geo-v4-engines.standalone.test.ts)、[集成测试](../../tests/geo-v4-integration.test.ts) 和 [工作台测试](../../apps/web/tests/geo-v4.test.ts) 验证。移除入口与投影即可退回原始监测明细。
