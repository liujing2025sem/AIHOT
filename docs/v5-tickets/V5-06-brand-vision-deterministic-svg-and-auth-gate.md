# V5-06 · 品牌视界确定性 SVG 与授权门禁

**交付目标。** 运营选一个已批工程问题，预览计算式、图表和证据，导出同版 SVG、WebP 与可用于分镜的关键帧。Innflows Brand Vision 已解锁，本工单保持外部生成与积分消耗为 0。遵守[主 PRD](../aihot-v5-innflows-geo-prd.md) §3、§5。

## 图表与事实

| 首批样板 | 输入与验收重点 |
|---|---|
| MAIN 整箱适配 | 10 × 5 m 开口、960 mm 方箱，框内 50 箱和全覆盖 66 箱分列，尺寸画到同一比例尺 |
| MAIN COEX 端口 | 读取实机版本、像素、位深、帧率与单口容量。以整箱分配，缺条件不推导兼容性 |
| US 项目证据 | 按本站批签区分场地供电和型号额定输入，禁止 `110V`，不画无依据的施工接线 |
| EU 商用范围 | 只展示对应商业用途与证据。道路 VMS 图层不得混入，UK 单列，缺证不写现货 |

## 实施边界

1. **入口**　在原稿配图页按 `draftId + draftVersion + artifactId` 读 [`readBoundClaims / readBoundMediaAssets`](../../packages/backend/src/geo-gate/bindings.ts)。服务端核 `PM-F01..F20` 的适用项、单位、修订、区域和来源。只接受模板及事实 ID，不接受客户端传来的批准值、任意 SVG 或远程素材。
2. **确定性输出**　同一输入生成计算结果、几何坐标、可见表格、英文 ALT、图注和 `ImageObject`。SVG 画布与 WebP 均为 **1600×900**。固定字体、排版、舍入和编码选项，转义文本，禁脚本和外部引用。复用 [现有 `sharp` 路径](../../packages/backend/src/studio/outdoor-cslim-draft-pack.ts) 栅格化及 [`fileInventory`](../../packages/backend/src/studio/draft-pack-assembler.ts) 核对产物。现有 [`buildFigure`](../../packages/backend/src/studio/studio-figures.ts) 会开浏览器，不能在 Windows 沙箱中调用该路径。
3. **授权**　操作人勾选用途，后端在生成、交付两处核对素材来源、著作权、适用的肖像授权、市场、渠道、期限及当前版本。使用 `provenanceId`、`rightsId` 回查授权证据，单有勾选或 ID 不能放行。缺证、过期、撤销、隔离或使用范围不符，阻止该素材进入交付。示意图不能作案例实拍、认证或测试报告。
4. **交付**　源、衍生图、WebP、JSON-LD 摘要、OCR、EXIF 清理与隔离状态交 [`mediaLineageFailures`](../../packages/backend/src/geo-gate/media.ts) 和 `evaluateRelease`。历史 `/images/engineering/` URL 仅登记关联，不能绕过 `/media/figures/` 的 JPG/WebP 成对校验。离线图包与可发布媒体分开。分镜只输出可复算的关键帧、字幕、时间码和授权引用，不提交视频生成任务。

## 验收

- 四套输入在固定依赖及字体下各渲染两次，几何、结果、模板及文件摘要一致。四张图的数值与表格、正文、字幕一致，显示完整，无文字重叠和越界。交付前在宿主核 1440 与 390 视口。
- 640 × 480 mm 单箱 4:3，4 列 × 3 行才得到 16:9。把单箱误标为 16:9 必须失败。未授权肖像、撤权后旧包、跨站图、商业页道路图、伪装实拍均不可交付。
- 可在原稿中撤选并重算交付确认。失败只影响相关素材，保留原稿历史。无浏览器依赖的渲染测试加入 [原有引擎用例](../../tests/geo-v4-engines.standalone.test.ts)，交付路径复用 [集成](../../tests/geo-v4-integration.test.ts) 和 [手工包测试](../../apps/web/tests/studio-manual-delivery.test.ts)。
