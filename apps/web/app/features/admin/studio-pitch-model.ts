import type { ResearchReport } from '@aihot/contracts/studio-pitch';
import type { useAdminAction } from './action';

export const base = '/api/admin/studio';
export const desk = '/admin/studio/pitch';
export const pitchPath = (id: string) => base + '/pitches/' + encodeURIComponent(id);
export const pitchLink = (id: string) => desk + '?' + new URLSearchParams({ id });
export const taskLink = (id: string) => '/admin/studio?tab=tasks#task-' + encodeURIComponent(id);

export const outputLabels = { auto: '请系统建议', update: '升级已有页', guide: '新长文', short: '短文章' };
export type OutputType = keyof typeof outputLabels;
export type FinalOutput = Exclude<OutputType, 'auto'>;
export const outputChoices: FinalOutput[] = ['update', 'guide', 'short'];
export const isFinalOutput = (value: string): value is FinalOutput => outputChoices.some(choice => choice === value);
export const statusLabels = { unprepared: '待查资料', preparing: '查找资料中', ready: '待确认', insufficient: '待补依据', failed: '资料准备未完成', confirmed: '已确认' };
type Status = keyof typeof statusLabels;

type Brief = { output_type: OutputType; existing_url: string; links: string[] };
export type Material = {
  id: string; title: string; url: string; revision: number | null; published_at: string | null;
  publication_time: string | null; snippet: string; hit_count: number; first_party: boolean; existing_page?: boolean; body_status?: string;
};
export type Section = { id: string; heading: string; evidence: { article_id: string; quote: string }[]; gap: string | null; action: string | null };
export type Title = { title: string; anchor: string; article_id?: string; quote?: string };
type EngineerOption = { id: string; label: string; instruction: string; conservative: boolean };
export type EngineerQuestion = { id: string; question: string; section_ids: string[]; options: EngineerOption[]; withheld_numbers: string[] };
export const coverageLabels = {
  page_good: '旧页已答好', page_weak: '旧页答得弱', direct: '有直接证据',
  calc: '可计算', engineer: '需工程确认', missing: '缺证据',
};
export type CoverageStatus = keyof typeof coverageLabels;
export type Fact = { id: string; kind: string; statement: string; quote?: string; url?: string; attribution?: string; article_id?: string };
export type OperatorFact = { id?: string; subquestion_id?: string; statement: string; attribution: string; url?: string; article_id?: string; quote?: string; verification?: 'source_verified' | 'operator_supplied' };
export type Subquestion = {
  id: string; zh: string; en: string; need: string; answer_shape: string; terms: string[];
  coverage: { status: CoverageStatus; page_paragraphs: string[]; evidence: (string | Partial<Fact>)[]; reason?: string; action?: string };
  demand?: { queries: { query: string; impressions: number; position: number | null }[]; inquiries: number };
};
export const opLabels = { keep: '保留', revise: '改写', insert_after: '新增' };
export type Edit = { op: keyof typeof opLabels; paragraph: string; subquestion?: string; reason?: string; heading?: string; facts?: string[] };
export const additionLabels = { comparison: '增加条件对照表', checklist: '增加买家核对清单', decision_summary: '先给结论与适用条件' };
export type Addition = keyof typeof additionLabels;
type EditorialChoices = { revision: number; selected_title: string; article_ids: string[]; outline: { id: string; heading: string; include: boolean }[]; additions: Addition[]; note: string };
type ScopeOption = { id: string; question: string; includes: string[]; omits: string[]; subquestion_ids: string[] };
export const fragmentLabels = { pending: '待处理', running: '生成中', done: '已完成', unknown: '结果待核对', failed: '未完成' };
export type Fragment = {
  op_index: number; status: keyof typeof fragmentLabels; html_en?: string; zh_review?: string;
  used_facts?: string[]; receipt_id?: string | number | null; error?: string;
};
export type V2 = {
  subquestions: Subquestion[]; facts: Fact[]; paragraphs: { id: string; text: string }[];
  edit_plan: Edit[]; weak_material_ids: string[]; fragments: Fragment[];
  assembled?: { diff: { op: Edit['op']; paragraph: string; before?: string | null; after?: string | null }[]; draft_id?: string | null } | null;
  conclusion?: 'upgrade' | 'no_change';
};
export type Prep = Brief & {
  operator_facts?: OperatorFact[];
  editorial_choices?: EditorialChoices;
  research?: ResearchReport;
  scope_options?: ScopeOption[];
  scope?: { original_question: string; question: string; omitted_questions: string[] };
  model_outcome?: 'unknown'; pending_receipt_id?: number | null;
  question: string; question_en: string; keywords: string[]; materials: Material[]; related_pages: { url: string; title: string }[];
  outline: Section[]; titles: Title[]; hooks: Title[]; engineer_questions: EngineerQuestion[];
  blacklist?: { configured: boolean; blocked: number; pending: number }; error?: string | null;
  link_errors?: { url: string; reason: string }[]; started_at?: string | null;
  v2: V2 | null;
};
export type PitchRow = { site?: string | null; id: string; title: string; status: Status; version: number; task_id: string | null; task_state?: string | null };
export type Pitch = PitchRow & { prep: Prep | null; collectionEnabled: boolean };
type PrepResults = 'question_en' | 'keywords' | 'materials' | 'related_pages' | 'outline' | 'titles' | 'hooks' | 'engineer_questions';
export type PitchResponse = PitchRow & { prep: (Omit<Prep, PrepResults | 'v2'> & Partial<Omit<Pick<Prep, PrepResults>, 'materials'>> &
  Partial<V2> & { workflow_version?: number; materials?: (Material & { body_text?: string | null })[] }) | null };
export type SavedQuestion = { id: string; document: { question: string; existing_url: string; active: boolean } };
export type Preview = { text: string; redactions: { kind: string; count: number }[] };
export type Answer = { question_id: string; choice: string; note: string };
export type Engineer = { mode: 'conservative' | 'engineer'; name: string; reply: string; answers: Answer[] };
export type Run = ReturnType<typeof useAdminAction>['run'];

export const muted = 'text-sm leading-6 text-ink-3';
export const linkClass = 'break-all text-sm text-accent underline underline-offset-2';
export const warning = 'rounded-control bg-amber/10 p-3 text-sm leading-6 text-ink';
export const redactionLabels: Record<string, string> = {
  email: '邮箱', phone: '电话', url: '网址', domain: '域名', name: '姓名', person: '姓名', company: '公司名',
};

export function readPrep(raw: PitchResponse['prep']): Prep | null {
  if (!raw) return null;
  const { workflow_version, subquestions, facts, paragraphs, edit_plan, weak_material_ids, fragments, assembled, conclusion } = raw;
  return {
    question: raw.question, output_type: raw.output_type, existing_url: raw.existing_url, links: raw.links,
    model_outcome:raw.model_outcome,pending_receipt_id:raw.pending_receipt_id,
    editorial_choices: raw.editorial_choices, research: raw.research, scope_options: raw.scope_options, scope: raw.scope,
    operator_facts: raw.operator_facts,
    blacklist: raw.blacklist, error: raw.error, link_errors: raw.link_errors, started_at: raw.started_at,
    question_en: raw.question_en ?? '', keywords: raw.keywords ?? [], related_pages: raw.related_pages ?? [],
    outline: raw.outline ?? [], titles: raw.titles ?? [], hooks: raw.hooks ?? [], engineer_questions: raw.engineer_questions ?? [],
    materials: (raw.materials ?? []).map(({ id, title, url, revision, published_at, publication_time, snippet, hit_count, first_party, existing_page, body_status }) =>
      ({ id, title, url, revision, published_at, publication_time, snippet, hit_count, first_party, existing_page, body_status })),
    v2: workflow_version === 2 ? {
      subquestions: subquestions ?? [], facts: facts ?? [], paragraphs: (paragraphs ?? []).map(({ id, text }) => ({ id, text })), edit_plan: edit_plan ?? [],
      weak_material_ids: weak_material_ids ?? [], fragments: fragments ?? [], conclusion,
      assembled: assembled && { draft_id: assembled.draft_id, diff: assembled.diff.filter(change => change.op !== 'keep') },
    } : null,
  };
}
