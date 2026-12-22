import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAdminAction } from './action';
import { Badge, Button, Card, Field, Input, Select, Textarea } from './ui';
import {
  base, desk, pitchPath, pitchLink, taskLink, outputLabels, type OutputType, outputChoices, isFinalOutput,
  statusLabels, type Prep, type PitchRow, type SavedQuestion, type Preview, type Run, muted, linkClass,
  warning, redactionLabels
} from './studio-pitch-model';

export function httpUrl(value: string) {
  const url = URL.parse(value);
  return url && (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password ? url.href : '';
}

export function SourceLink({ url, title }: { url: string; title: string }) {
  const href = httpUrl(url);
  return href ? <a href={href} target="_blank" rel="noreferrer" className={linkClass}>{title}</a> : <span className="break-all">{title}</span>;
}

function parseLinks(input: string) {
  return [...new Set(input.split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
}

function briefError(output: OutputType, existingUrl: string, links: string[]) {
  if (output === 'update' && !existingUrl) return '升级已有页时，请填写已有页面 URL。';
  if (existingUrl && !httpUrl(existingUrl)) return '已有页面 URL 应以 http:// 或 https:// 开头。';
  if (links.length > 3) return '最多填写 3 条线索链接。';
  if (links.some(link => !httpUrl(link))) return '每条线索都应是完整的 http:// 或 https:// 链接。';
  return '';
}

function BriefFields({ output, setOutput, url, setUrl, links, setLinks, disabled }: {
  output: OutputType; setOutput: (value: OutputType) => void; url: string; setUrl: (value: string) => void;
  links: string; setLinks: (value: string) => void; disabled: boolean;
}) {
  return <fieldset disabled={disabled} className="min-w-0 space-y-4">
    <Field label="产出类型">
      <Select aria-label="产出类型" value={output} onChange={e => setOutput(isFinalOutput(e.target.value) ? e.target.value : 'auto')}>
        <option value="auto">{outputLabels.auto}</option>
        {outputChoices.map(choice => <option key={choice} value={choice}>{outputLabels[choice]}</option>)}
      </Select>
    </Field>
    <Field label={'已有页面 URL' + (output === 'update' ? '（必填）' : '（可选）')}>
      <Input type="url" aria-label="已有页面 URL" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" />
    </Field>
    <Field label="公开线索链接（可选）" hint="每行一个，最多 3 个。只填可用于采编的公开页面或 PDF。">
      <Textarea aria-label="公开线索链接" rows={2} value={links} onChange={e => setLinks(e.target.value)} />
    </Field>
  </fieldset>;
}

export function History({ rows, activeId }: { rows: PitchRow[]; activeId?: string }) {
  return <Card title="已保存的买家问题">
    {rows.length ? <ul className="max-h-80 divide-y divide-line overflow-y-auto">
      {rows.map(row => <li key={row.id} className="flex min-w-0 flex-wrap items-start gap-2 py-2 first:pt-0 last:pb-0">
        <Link to={pitchLink(row.id)} aria-current={activeId === row.id ? 'page' : undefined}
          className="min-w-24 flex-1 break-words text-sm text-accent aria-[current=page]:font-semibold">{row.title}</Link>
        <Badge tone={row.status === 'insufficient' || row.status === 'failed' ? 'warn' : 'muted'}>{statusLabels[row.status]}</Badge>
      </li>)}
    </ul> : <p className={muted}>保存的买家问题会显示在这里。</p>}
  </Card>;
}

export function NewPitch({ question, missing }: { question: SavedQuestion | null; missing: boolean }) {
  const { state } = useLocation();
  const suggestion = typeof state?.geoTopic === 'string' ? state.geoTopic : '';
  const [raw, setRaw] = useState(question?.document.question ?? suggestion);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checked, setChecked] = useState(false);
  const suggestedUrl = typeof state?.geoSourceUrl === 'string' ? httpUrl(state.geoSourceUrl) : '';
  const originalUrl = question ? question.document.existing_url : suggestedUrl;
  const [output, setOutput] = useState<OutputType>(originalUrl ? 'update' : 'auto');
  const [url, setUrl] = useState(originalUrl ?? '');
  const [links, setLinks] = useState('');
  const { run, busy, pending } = useAdminAction();
  const navigate = useNavigate();
  const parsedLinks = parseLinks(links);
  const error = briefError(output, url.trim(), parsedLinks);
  const blocked = missing || question?.document.active === false;
  const questionError = preview && (preview.text.trim().length < 4 || preview.text.trim().length > 1000)
    ? '脱敏后的题目需有 4 至 1000 个字符。请修改后重新预览。' : '';

  async function redact() {
    setChecked(false);
    setPreview(null);
    const result = await run<Preview>('POST', base + '/pitch/redact', { question: raw }, { revalidate: false });
    if (result) setPreview(result);
  }

  async function save() {
    if (!preview || !checked || blocked || error || questionError) return;
    const result = await run<{ id: string; reused: boolean; task_id?: string | null }>('POST', base + '/pitches', {
      question: preview.text.trim(), privacy_confirmed: true, output_type: output, existing_url: url.trim(), links: parsedLinks,
      ...(question ? { question_id: question.id } : {}),
    }, { revalidate: false });
    if (!result) return;
    setRaw('');
    setPreview(null);
    setChecked(false);
    navigate(result.task_id ? taskLink(result.task_id) : pitchLink(result.id));
  }

  return <div className="space-y-4">
    <Card title="写下要回答的问题">
      {blocked ? <p role="alert" className={warning}>{missing ? '问题地图里找不到这条记录。' : '这条问题已暂停。'} <Link to={desk} className="text-accent">另写一个题目</Link></p> :
        <div className="space-y-4">
          {question && <p className={muted}>已从问题地图带入题目，可以修改后再预览。</p>}
          <Field label="买家问题" hint="先检查姓名、邮箱等客户信息，再保存处理后的问题。">
            <Textarea aria-label="买家问题" disabled={busy} maxLength={4000} value={raw} onChange={e => { setRaw(e.target.value); setPreview(null); setChecked(false); }}
              placeholder="输入一个客户问题，或写下你希望文章回答的问题" />
          </Field>
          <Button tone={preview ? 'secondary' : 'primary'} disabled={busy || !raw.trim()} busy={pending === 'POST ' + base + '/pitch/redact'} onClick={() => void redact()}>检查客户信息</Button>
          {preview && <div className="space-y-2 rounded-control bg-bg-sunk p-3">
            <p className="text-sm font-semibold">检查后的问题</p>
            <p className="whitespace-pre-wrap break-words text-sm">{preview.text || '没有可保存的内容。'}</p>
            <p className={muted}>{preview.redactions.length ? preview.redactions.map(item => (redactionLabels[item.kind] ?? item.kind) + ' ' + item.count + ' 处').join(' · ') : '未识别到需要替换的内容。'} 如仍有客户信息，请先改写原话，再重新预览。</p>
            {questionError && <p className={warning}>{questionError}</p>}
            <label htmlFor="pitch-privacy-confirmed" className="flex min-h-12 items-start gap-2 py-3 text-sm">
              <input id="pitch-privacy-confirmed" type="checkbox" className="mt-1" checked={checked} disabled={busy || !!questionError} onChange={e => setChecked(e.target.checked)} />
              已核对，可以保存这个问题
            </label>
          </div>}
        </div>}
    </Card>
    {!blocked && checked && <Card title="文章设置">
      <BriefFields output={output} setOutput={setOutput} url={url} setUrl={setUrl} links={links} setLinks={setLinks} disabled={busy} />
      {error && <p className="mt-3 text-sm text-ink-3">{error}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button tone="primary" disabled={busy || !checked || !!error} onClick={() => void save()}>保存并查找资料</Button>
        <p className={muted}>同时准备文章大纲。</p>
      </div>
    </Card>}
  </div>;
}

export function Reprepare({ pitch, prep, run, busy }: { pitch: PitchRow; prep: Prep; run: Run; busy: boolean }) {
  const [output, setOutput] = useState<OutputType>(prep.output_type);
  const [url, setUrl] = useState(prep.existing_url);
  const [links, setLinks] = useState(prep.links.join('\n'));
  const parsed = parseLinks(links);
  const error = briefError(output, url.trim(), parsed);
  return <Card title="自选补充（不影响继续）">
    <details>
      <summary className="cursor-pointer text-sm font-medium text-accent">补参考链接或调整设置（选填）</summary>
      <div className="mt-4 space-y-3">
        {!!prep.link_errors?.length && <ul aria-label="未能读取的链接" className="space-y-2">
          {prep.link_errors.map(({ url, reason }) => <li key={url} className={warning}><span className="break-all">{url}</span> · {reason}</li>)}
        </ul>}
        <BriefFields output={output} setOutput={setOutput} url={url} setUrl={setUrl} links={links} setLinks={setLinks} disabled={busy} />
        {prep.related_pages.length > 0 && <div className="space-y-2">
          <p className={muted}>也可以把相近页面用作升级目标：</p>
          {prep.related_pages.filter(page => httpUrl(page.url)).map(page => <div key={page.url} className="flex flex-wrap items-center gap-2">
            <SourceLink url={page.url} title={page.title || page.url} />
            <Button size="sm" disabled={busy} onClick={() => { setUrl(page.url); setOutput('update'); }}>用作已有页面</Button>
          </div>)}
        </div>}
        {error && <p className={muted}>{error}</p>}
        <p className={muted}>重新备料会由后台再次调用模型，并更新当前的素材、大纲和标题候选。</p>
        <Button disabled={busy || !!error} onClick={() => void run('PATCH', pitchPath(pitch.id), {
          version: pitch.version, links: parsed, output_type: output, existing_url: url.trim(),
        }, { success: '已请求重新备料。' })}>重新备料（调用模型）</Button>
      </div>
    </details>
  </Card>;
}
