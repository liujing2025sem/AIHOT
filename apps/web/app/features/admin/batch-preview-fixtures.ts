import { batchExamples } from '@aihot/industry/taxonomy';
import type { CoverAngle, DemoArticle } from '@aihot/industry/batch-examples';
import type { ReviewChoice } from './batch-session.ts';
export type { DemoArticle, SourceParagraph } from '@aihot/industry/batch-examples';

export const demoArticles = batchExamples?.articles ?? [];

export function demoArticleTitle(article: DemoArticle, reviewChoice: ReviewChoice | null): string {
  return reviewChoice === 'narrow' ? `Buyer Checklist: ${article.titleEn}` : article.titleEn;
}

export const demoCatalog = Object.fromEntries(demoArticles.map(article => [article.id, article]));
export const defaultBatchIds = demoArticles.filter(article => article.id !== 'hot-topic')
  .sort((a, b) => b.priority - a.priority || a.effort - b.effort).map(article => article.id);

export const coverAngleLabels: Record<CoverAngle, string> = { product: '产品细节', scene: '使用场景', diagram: '结构示意' };
export function coverSuggestion(article: DemoArticle, angle: CoverAngle): string {
  return batchExamples?.coverBriefs[article.id]?.[angle] ?? '提供主体清晰、拥有使用授权的图片素材。';
}
