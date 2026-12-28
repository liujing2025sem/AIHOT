import { z } from 'zod';

export const roomPath = '/admin/blind-review';
export const criteria = {
  accuracy: '事实准确性',
  expertise: '专业性',
  clarity: '可读性',
  value: '采购价值',
  brand: '品牌表达',
};
export const verdicts = { a: 'A 稿', tie: '持平', b: 'B 稿' };
const choice = z.enum(['a', 'tie', 'b']);
export const ballot = z
  .object({
    accuracy: choice,
    expertise: choice,
    clarity: choice,
    value: choice,
    brand: choice,
  })
  .strict();

export type Choices = z.infer<typeof ballot>;
export type Basis = { title: string; url: string; excerpt: string; version: number; publishedAt: string | null };
export type Briefing = {
  question: string;
  sources: Basis[];
  kind: 'signals' | 'draft';
};
export type ReviewSummary = {
  id: string;
  question: string;
  prepared: boolean;
  voted: boolean;
  mine: boolean;
  date: string;
};
export type Review = {
  id: string;
  packet: Briefing;
  code: string;
  mine: boolean;
  practice: boolean;
  bodies: [string, string] | null;
  result: null | {
    names: [string, string];
    choices: Choices;
    independent: number;
    counts: Record<keyof Choices, Record<Choices['brand'], number>>;
  };
};
export type BriefSelection = { kind: 'signals'; ids: string[] } | { kind: 'draft'; id: string };
export type ReviewPage = {
  history: ReviewSummary[];
  review: Review | null;
  preview: null | { selection: BriefSelection; sources: Basis[]; stamp: string };
};
