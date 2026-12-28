# 集合页交付复核 · 从产品分页到选型正文

2026-12-24 · [AIHOT #37](https://github.com/liujing2025sem/AIHOT/issues/37) · [返回操作手册](operator-guide.md)

**后续复验**　15 页中 13 页的两个空模块已收起。C-Fit Easy 和 C-Trans 有空标题等子元素，已得到新规则仍留白。见[分批复验和反例](reviews/collection-empty-sections-20261224.md)、[离线回放](examples/collection-empty-sections.html)及 [AIHOT 检测 #38](https://github.com/liujing2025sem/AIHOT/issues/38)。以下保留初检现场。

**网站已加空模块自动隐藏，访客缓存仍需复查。** 在[户外固定屏集合页](https://www.chipshow.com/product-category/outdoor-led-display/)，原截图中分页下方出现浅绿、白色两段空白，读者容易在看到选型指南前停止滚动。优化后的截图里两段空白消失，正文和目录保留。两图滚动位置不同，应以分页和正文为参照。没有数据能据此判断询盘或流量变化。

## 为什么会留白

12 月 18 日和 23 日的页面存档中，产品列表与正文之间一直有两个可选区块。推荐产品轮播没有商品卡片但仍输出标题容器和控制按钮，图文列表也为空。按[主题样式](https://www.chipshow.com/wp-content/themes/chipshow/assets/css/yg-style.css)估算，桌面端两个外层各保留上下 80 px 内边距，推荐区空标题还留 40 px 下边距，合计约 360 CSS px。这个估算只算额外占位，不能当作截图实测值或验收阈值。

当前样本页的 `cs-collection-sections-css` 在 `#main` 内分别判断两个内容容器。没有后代元素时隐藏整个外层，间距和背景一起消失。

| 可选区块 | 判断范围 | 正常恢复条件 |
|---|---|---|
| 推荐产品 `.yg-recommend-product` | `.swiper-wrapper *` | 后台配置的产品卡片渲染到轮播内 |
| 图文 `.yg-image-with-text` | `.yg-item-wrapper *` | 后台配置的图文项渲染到列表内 |

离线按页面选择器模拟加一项、删空，两区可独立解除和重新命中隐藏条件。插入 `<p><br></p>` 也会解除隐藏，说明空标签可能被误当作内容。现场再现时先检查实际输出，避免靠补文案、负边距或全局去掉段距掩盖问题。

## 本次抽查

北京时间 09:47–09:48，从 12 月 23 日巡检存档选取 9 个同结构样本，匿名读取常规网址。以下记录只反映当次返回的 HTML，不能代替浏览器实测。

| 常规网址返回的隐藏规则 | 样本 |
|---|---|
| 两条均有 | [户外固定屏](https://www.chipshow.com/product-category/outdoor-led-display/)、[透明网格屏](https://www.chipshow.com/product-category/transparent-mesh-led-display/) |
| 缓存命中但缺少两条规则，待复查 | [室内固定屏](https://www.chipshow.com/product-category/indoor-led-display/)、[租赁舞台屏](https://www.chipshow.com/product-category/rental-stage-led-display/)、[C-Max](https://www.chipshow.com/product-category/indoor-led-display/c-max-commercial-indoor-led-display/)、[C-Smart](https://www.chipshow.com/product-category/outdoor-led-display/c-smart-series/)、[C-Rock](https://www.chipshow.com/product-category/rental-stage-led-display/c-rock-seires-premium-touring-led-display/)、[碳纤维屏](https://www.chipshow.com/product-category/rental-stage-led-display/carbon-fiber-led-display/)、[C-Shine Plus](https://www.chipshow.com/product-category/rental-stage-led-display/c-shine-plus-rental-led-display/) |

后 7 页加诊断参数后均返回两条规则，缓存状态从 `HIT` 变为 `DYNAMIC`。优先排查旧缓存。带参数的结果不能替代普通访客访问，也不能推断所有缓存节点或所有集合页都受影响。

## 每次交付怎么查

1. **先看访客版本。** 匿名打开不带诊断参数的常规网址，在 1440×900 和 390×844 下从分页滑到正文。保留正常段距，确认中间无空色块，筛选、翻页、目录跳转和询盘入口可用。无需提交表单。
2. **在预览环境切换内容。** 两区都空时均不占位。分别只填推荐产品、只填图文时仅对应区恢复。两区都有内容时都显示，再次清空后重新收起。空格、空段落和轮播控件不应撑开空区，有效纯图片应保留。动态加载完成后再检查一次。
3. **排查差异。** 常规页与诊断页不一致时，记下网址、时间、缓存状态，交网站维护方按授权处理对应网址，再回到常规页复测。若版本一致仍留白，检查内容容器、外层实际高度及生效样式。
4. **分开登记。** 工作台的“已核验发布”核对稿件版本、网址和发布回执。版式另记“通过 / 需处理 / 待复核”，附网址、视口、内容状态、时间和同视口截图。缺视觉证据时保留待复核，不改变发布权限和审批流程。
