export type DirectionId = 'answer' | 'scenario' | 'compare';
export type CoverAngle = 'product' | 'scene' | 'diagram';

export type SourceParagraph = {
  id: string;
  text: string;
  highlight?: string;
  reason?: string;
  suggestion?: string;
};

export type DemoArticle = {
  id: string;
  title: string;
  titleEn: string;
  type: '升级旧页' | '采购指南' | '技术解释' | '行业快报';
  reader: string;
  question: string;
  answer: string;
  opportunity: string;
  effort: number;
  priority: number;
  reason: string;
  directions: Record<DirectionId, { label: string; reason: string; outline: string[] }>;
  original: string;
  patch: string;
  narrowerQuestion: string;
  omitted: string;
  evidence: string;
  checklist: string[];
  body: { heading: string; text: string }[];
  sourcePage?: { url: string; label: string; paragraphs: SourceParagraph[] };
};

export type BatchPreviewExamples = {
  articles: DemoArticle[];
  coverBriefs: Record<string, Record<CoverAngle, string>>;
};
