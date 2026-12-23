import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router';
import { readJson, writeRaw } from '../../lib/local-state';
import { useAdminAction } from './action';
import { Badge, Button, Card, Field, Input, Select, Textarea } from './ui';
import {
  base, desk, pitchPath, pitchLink, taskLink, outputLabels, type OutputType, outputChoices, isFinalOutput,
  statusLabels, type Prep, type PitchRow, type SavedQuestion, type Preview, type Run, muted,
  warning, redactionLabels
} from './studio-pitch-model';

import { SourceLink } from './material-source';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { scanDecodedPii } from '@aihot/contracts/provenance';
import { publicPitchUrl } from '@aihot/contracts/studio-pitch';

const GEO_HANDOFF_KEY = 'aihot:pitch-geo-handoff:v1:' + ACTIVE_PACK.packId;
const GEO_HANDOFF_TTL_MS = 30 * 60 * 1000;

type GeoHandoff = { key: string; site: string; geoTopic: string; geoSourceUrl: string; savedAt: number };

function readGeoHandoff(): GeoHandoff | null {
  const raw = readJson(GEO_HANDOFF_KEY, 'session');
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<GeoHandoff>;
  if (typeof item.key !== 'string' || typeof item.geoTopic !== 'string' || !item.geoTopic.trim()
    || typeof item.savedAt !== 'number' || !Number.isFinite(item.savedAt) || Date.now() - item.savedAt > GEO_HANDOFF_TTL_MS) {
    writeRaw(GEO_HANDOFF_KEY, null, 'session');
    return null;
  }
  return {
    key: item.key,
    site: typeof item.site === 'string' ? item.site : '',
    geoTopic: item.geoTopic,
    geoSourceUrl: typeof item.geoSourceUrl === 'string' ? publicPitchUrl(item.geoSourceUrl) : '',
    savedAt: item.savedAt,
  };
}

function saveGeoHandoff(key: string, site: string, geoTopic: string, geoSourceUrl: string) {
  const record: GeoHandoff = { key, site, geoTopic, geoSourceUrl: publicPitchUrl(geoSourceUrl), savedAt: Date.now() };
  writeRaw(GEO_HANDOFF_KEY, JSON.stringify(record), 'session');
}

function clearGeoHandoff() {
  writeRaw(GEO_HANDOFF_KEY, null, 'session');
}

function parseLinks(input: string) {
  return [...new Set(input.split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
}

function briefError(output: OutputType, existingUrl: string, links: string[]) {
  if (output === 'update' && !existingUrl) return '升级已有页时，请填写已有页面 URL。';
  if (existingUrl && !publicPitchUrl(existingUrl)) return '已有页面 URL 应以 http:// 或 https:// 开头，不能含账号、密钥或个人信息。';
  if (links.length > 3) return '最多填写 3 条线索链接。';
  if (links.some(link => !publicPitchUrl(link))) return '每条线索都应是完整的 http:// 或 https:// 链接，不能含账号、密钥或个人信息。';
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
        {row.site && <bdi className={muted}>{row.site}</bdi>}
        <Badge tone={row.status === 'insufficient' || row.status === 'failed' ? 'warn' : 'muted'}>{statusLabels[row.status]}</Badge>
      </li>)}
    </ul> : <p className={muted}>保存的买家问题会显示在这里。</p>}
  </Card>;
}

export function NewPitch({ question, missing, generationReady, collectionEnabled }: { question: SavedQuestion | null; missing: boolean; generationReady: boolean; collectionEnabled: boolean }) {
  const { key: locationKey, state } = useLocation();
  const navigation = useNavigationType();
  const stateRecord = state && typeof state === 'object' ? state as Record<string, unknown> : null;
  const stateSite = typeof stateRecord?.geoSite === 'string' ? stateRecord.geoSite : '';
  const stateTopic = typeof stateRecord?.geoTopic === 'string' ? stateRecord.geoTopic : '';
  const stateUrl = typeof stateRecord?.geoSourceUrl === 'string' ? publicPitchUrl(stateRecord.geoSourceUrl) : '';
  const originalUrl = question ? question.document.existing_url : '';
  const [raw, setRaw] = useState(question?.document.question ?? '');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checked, setChecked] = useState(false);
  const [output, setOutput] = useState<OutputType>(originalUrl ? 'update' : 'auto');
  const [url, setUrl] = useState(originalUrl ?? '');
  const [links, setLinks] = useState('');
  const [geoSite, setGeoSite] = useState<string | null>(null);
  const fromGeo = geoSite !== null;
  const { run, busy, pending } = useAdminAction();
  const navigate = useNavigate();
  const parsedLinks = parseLinks(links);
  const error = briefError(output, url.trim(), parsedLinks);
  const blocked = missing || question?.document.active === false;
  const questionError = preview && (preview.text.trim().length < 4 || preview.text.trim().length > 1000)
    ? '脱敏后的题目需有 4 至 1000 个字符。请修改后重新预览。' : '';

  useEffect(() => {
    if (question || missing) return;
    if (stateTopic.trim()) {
      if (scanDecodedPii(stateTopic).length) clearGeoHandoff();
      else saveGeoHandoff(locationKey, stateSite, stateTopic, stateUrl);
      setRaw(stateTopic);
      setUrl(stateUrl);
      setOutput(stateUrl ? 'update' : 'auto');
      setPreview(null);
      setChecked(false);
      setGeoSite(stateSite);
      return;
    }
    const saved = readGeoHandoff();
    // React Router may assign a fresh key when the browser restores a document without history state.
    const reloaded = navigation === 'POP' && performance.getEntriesByType('navigation').some(
      entry => entry instanceof PerformanceNavigationTiming && entry.type === 'reload' && entry.name === window.location.href);
    if (saved && (saved.key === locationKey || reloaded)) {
      setRaw(saved.geoTopic);
      setUrl(saved.geoSourceUrl);
      setOutput(saved.geoSourceUrl ? 'update' : 'auto');
      setPreview(null);
      setChecked(false);
      setGeoSite(saved.site);
      return;
    }
    if (saved) clearGeoHandoff();
    setRaw('');
    setUrl('');
    setOutput('auto');
    setPreview(null);
    setChecked(false);
    setGeoSite(null);
  }, [locationKey, navigation, stateSite, stateTopic, stateUrl, question?.id, missing]);

  function clearDraft() {
    clearGeoHandoff();
    setRaw('');
    setUrl('');
    setOutput('auto');
    setLinks('');
    setPreview(null);
    setChecked(false);
    setGeoSite(null);
    if (stateTopic) navigate(desk, { replace: true, state: null });
  }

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
      ...(geoSite ? { site: geoSite } : {}),
      ...(!generationReady ? { save_only: true } : {}),
      ...(question ? { question_id: question.id } : {}),
    }, { revalidate: false });
    if (!result) return;
    clearGeoHandoff();
    setRaw('');
    setPreview(null);
    setChecked(false);
    setGeoSite(null);
    navigate(result.task_id ? taskLink(result.task_id) : pitchLink(result.id), { replace: fromGeo });
  }

  return <div className="space-y-4">
    <Card title="写下要回答的问题">
      {blocked ? <p role="alert" className={warning}>{missing ? '问题地图里找不到这条记录。' : '这条问题已暂停。'} <Link to={desk} className="text-accent">另写一个题目</Link></p> :
        <div className="space-y-4">
          {question && <p className={muted}>已从问题地图带入题目，可以修改后再预览。</p>}
          {fromGeo && !question && <p className="flex flex-wrap items-center justify-between gap-2 text-xs leading-6 text-ink-3">
            <span>已从 GEO 监测带入选题{geoSite && <>，目标站 <bdi>{geoSite}</bdi></>}。刷新本页可继续。</span>
            <button type="button" className="cursor-pointer font-medium text-accent underline underline-offset-2" onClick={clearDraft}>清空带入</button>
          </p>}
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
        <Button tone="primary" disabled={busy || !checked || !!error} onClick={() => void save()}>{!generationReady ? '保存问题' : collectionEnabled ? '保存并查找资料' : '保存并核对已有资料'}</Button>
        <p className={muted}>{!generationReady ? '当前模型已暂停，仅保存问题记录，不会调用模型或生成大纲。' : collectionEnabled ? '同时准备文章大纲。' : '采集已暂停。仅使用现有资料，准备大纲会调用模型。'}</p>
      </div>
    </Card>}
  </div>;
}

export function Reprepare({ pitch, prep, run, busy, generationReady = true }: { pitch: PitchRow; prep: Prep; run: Run; busy: boolean; generationReady?: boolean }) {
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
          {prep.related_pages.filter(page => publicPitchUrl(page.url)).map(page => <div key={page.url} className="flex flex-wrap items-center gap-2">
            <SourceLink url={page.url} title={page.title || page.url} />
            <Button size="sm" disabled={busy} onClick={() => { setUrl(page.url); setOutput('update'); }}>用作已有页面</Button>
          </div>)}
        </div>}
        {error && <p className={muted}>{error}</p>}
        <p className={muted}>{generationReady
          ? '重新备料会由后台再次调用模型，并更新当前的素材、大纲和标题候选。'
          : '当前模型已暂停，暂不可重新备料（调用模型）；开启模型连接后再试。'}</p>
        <Button disabled={busy || !generationReady || !!error} onClick={() => void run('PATCH', pitchPath(pitch.id), {
          version: pitch.version, links: parsed, output_type: output, existing_url: url.trim(),
        }, { success: '已请求重新备料。' })}>重新备料（调用模型）</Button>
      </div>
    </details>
  </Card>;
}
