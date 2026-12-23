// The feed, RSS and model prompts share the same public keys and category descriptions.
import { ACTIVE_PACK, industryFor } from '../site/selected-pack.ts';

const colors = ['indigo', 'turquoise', 'violet', 'orange', 'green'];
export const CATEGORIES = ACTIVE_PACK.slot3Sources.categories.map(({ key, label, section, description }, i) => ({
  key, label, section, guide: description, tagColor: colors[i % colors.length],
}));

export const {
  batchExamples, geo, demandCsvRows, buyerRoles, questionDimensions, writingExample, selectionContext,
  PLAIN_TERMS, TOPIC_TAGS, ENTITY_TAGS, EDITORIAL_ENTITY_IDS, TAG_SYNONYMS, ENTITIES,
  IDENTITY_LEXICON, PUBLISHER_DOMAINS, IDENTITY_CONTEXT_ALIASES, news,
} = industryFor(ACTIVE_PACK);

/**
 * 这个行业最受关注的一类发布（AI 行业是新模型）：日报报头的“N 个新模型”、改分类后修订已出的报告都按它数。
 * category 是类别，tag 是标签，两者都对上才算；unit 接在数字后面。
 * 没有这样一类的行业设成 null，报头就不显示这个数。
 */
export const RELEASE: { category: string; tag: string; unit: string } | null = null;

/**
 * 内容理解一步给每篇资料判的“内容类型”（写在 prompts/content-understanding.md 里，改了类型要同步改那份提示词）。
 * 评分提示词（prompts/selection-score.md）按类型给五个维度不同的权重。
 */
export const ITEM_TYPES = ["product_launch", "tool_or_prompt", "research_paper", "industry_event", "opinion_analysis", "tutorial_explainer"] as const;
/** Old receipts remain replayable; stored rows and their original JSON are never rewritten. */
export const normalizeItemType = (value: unknown): unknown => value === 'model_release' ? 'product_launch' : value;

// ── 标签词表 ────────────────────────────────────────────────────────────────────────────

/** 每篇资料的第一个标签必须是这些“分类标签”之一。 */
export const CATEGORY_TAGS = [
  "产品更新", "软件/固件", "规格变更", "项目交付", "论文/研究", "开源/仓库", "教程/实践", "现象/趋势", "行业观点", "评测/基准", "安全/可靠性", "行业动态", "政策/监管", "其他",
] as const;
