# AIHOT Persona 评分契约

## 目的

这套评分服务内容质量、客户体验和交付准备度。它不宣称 Google、Gemini、ChatGPT 或其他平台的私有权重，也不把模型提及、点击、停留、推荐、询盘和收入合并成一个结果。

## 评分轨道

Gate 0 负责事实、安全、隐私、法域和联系方式冻结规则。触发阻断时不进入加权评分。

Track A 负责内容侧的 Persona 体验。它使用五个维度，每个维度满分 100。

| 维度 | 关注点 |
| --- | --- |
| Evidence quality | 一手来源、锚句、日期、版本和限制条件是否可核验 |
| Answer usefulness | 是否直接回答决策问题，是否给出取舍和阈值 |
| Task completion | 用户能否拿到算例、清单、规格或下一步交付件 |
| Reversibility | 是否说明切换成本、锁定风险、试点和回滚路径 |
| Human care | 是否控制认知负荷，保留未知，避免强迫留资和过度承诺 |

## Persona 权重

| Persona | Evidence | Usefulness | Completion | Reversibility | Human care |
| --- | ---: | ---: | ---: | ---: | ---: |
| Buyer | 25 | 15 | 15 | 25 | 20 |
| Engineer | 30 | 15 | 30 | 15 | 10 |
| Marketing operator | 15 | 25 | 25 | 15 | 20 |

加权结果只有在所有必需维度都有证据时才产生。缺失项不会被填成 0，也不会静默重新分配权重。

## 结果状态

- `proxy_only` 表示确定性结构检查或代理遥测
- `unknown` 表示缺少可靠观测，不能推出正向或负向结论
- `human_confirmed` 表示有可审计的人类确认或业务结果

代理结果最高只能作为临时决策依据。没有完整覆盖时 scorecard 返回 `not_measured`。审核中的完整结果上限为 78，阻断结果为 0。只有人类确认或已校准业务观测才能进入高置信度层。

## Attention 到 Action

后台的人类体验轨道使用四段展示。Attention 可以显示 query fan-out 的结构代理。Comprehension 需要同支柱语料基线。Trust 需要 claim-local 证据核验。Action 需要真实任务完成或销售核准结果。后三项缺少观测时显示 `UNMEASURED`。

## 代理指标边界

跨引擎的均值和离散度只能叫做结构代理或跨镜头差值。它们不能反算成 Action，也不能叫推荐概率。信息增量没有同支柱 baseline 时只能叫 lexical novelty proxy。Goodhart clean rate 只表示规则检测结果，不表示内容真实可信。

## 反作弊要求

- 成对换位结果必须保持反对称
- 空内容和只有脚本的内容必须是 `not_measured`
- 增加装饰表格、重复 FAQ 或无关引用不能提高有效分
- 隐藏 Prompt、伪精度、伪来源和跨品牌内容必须触发阻断或审查
- 评分版本不可为了通过测试而临时放宽

实现入口是 `packages/contracts/src/persona-scoring.ts`。GEO Hub 的人类体验轨道只展示有证据的代理结果，真实结果请通过盲评和销售核准的结果轨道校准。
