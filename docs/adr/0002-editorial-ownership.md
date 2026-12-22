---
status: accepted
date: 2026-12-22
---

# ADR 0002 · 按事实归属组织采编与监测

## 决定

控制规则有唯一实现；操作入口可以有多个。公开内容仍从 publication 读，浏览器仅使用 HTTP。后端边界解析参数、数据库证据和第三方回执，内部使用收窄后的对象。先改权威来源，再把所有真实消费者一次迁完，最后删除重复路径。界面、脚本和异步任务不能为同一事实发明第二种有效状态。

### 分工图

| 事实或行为 | 写入及可用入口 | 依赖方向与验证 |
|---|---|---|
| 信源、原文、提取与去重 | sources、content、articles；管理端选材与 worker 共用 | 取文服从采集开关。已有正文可读，缺失正文不能冒充证据 |
| 选题与备料 | studio-pitch、studio-pitch-v2 调用 studio-pitch-research；studio_recommendations 保存版本 | 研究层不回调流程编排入口。已选素材和稿件引用保持可追溯 |
| 稿件、审批、修订 | studio、studio-review-edits；studio_tasks、studio_drafts | 页面编辑未保存状态不产生批准；原稿与修订按版本检查。保留 confirm 与 return 的既有语义 |
| 付费请求与重放 | providers/receipts、预算与队列；receipts、receipt_attempts | Worker 发起，页面读取不调用付费模型。未知结果先恢复，不自动再买 |
| 工程事实和配图 | interlock、geo-gate、studio-figure-auth；核准事实、绑定表、授权审计 | 模板参数与授权均要绑定同一稿件与版本。交付依赖和账本沿用 [ADR 0001](0001-readonly-snapshot-projection-for-studio-deliverables-and-ledger.md) |
| 交付与线上状态 | studio-publishing、studio-manual-package、WordPress 适配器；audit_log | 手工包、影子草稿、公开回执有不同语义，不能通过生成文件推断已发布 |
| 网站与公开出口 | publication、reports；路由、RSS、API、MCP | 公开读取范围与索引条件由发布层掌握，管理员与访客看到同一公开内容 |
| GEO 与 SEO | contracts/geo-v4、geo-v5 定义数据格式；geo-v4-store 管理按站点保存的 settings 快照 | 导入、对比、引用、审核与导出共用已存的观测，飞书、渠道与广告回执分别核算 |
| 页面导航与表单 | web/app/lib/geo 计算工作区路径，路由负责首读，写入使用管理端请求执行器 | 站点、面板、抽屉、回退在 URL 表达。面板不能反向导入渲染自身的页面 |
| 配置、身份、审计 | backend/config、admin/auth、audit、operations、notify | 服务端核验管理员和 CSRF。有效开关、预算、凭据和回执只在后端使用 |
| 站点与行业 | site、industry，按需组合 modules | 行业模板与站点条款独立，公共引擎不硬编码业务打分门槛 |

## 取舍与复核

把两个版本直接拼成大文件，能使文件间的边消失，却仍把取文、费用、生成和回放耦合。保留编排，移动两代都依赖的实际行为，删除互相调用和重复转发。保留有实际用途的演示、协议入口与恢复流程。完整移除前需要覆盖旧稿、升级、审批、素材、费用及外部回执。

把每个纯函数变成独立服务会扩大调用面。只有两个真实调用方共同依赖的规则或明确的外部协议才抽离。用公开行为核对结果，用依赖图核对方向。读者页状态、后台编辑状态、数据库快照、已发回执分别有独立生命周期。

并行开发以一项可独立交付的业务改动为单位。先确认拥有该规则的文件、受影响调用方和验证入口。多人需要同一合同变动时，由一人完成合同及测试，再按依赖顺序迁移，避免同时修改同一状态定义。