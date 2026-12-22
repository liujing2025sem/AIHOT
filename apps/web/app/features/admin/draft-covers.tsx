import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, ImagePlus, Check } from 'lucide-react';
import { useAdminAction } from './action';
import { OPERATOR_STATUS_COPY } from './operator-status-copy';
import { Badge, Button, Card, Field, Input, Textarea } from './ui';

type Cover = { hash: string; fileName: string; alt_en: string; caption_en: string; width: number; height: number; src: string };
type CoverState = { revision: number; selectedHash: string | null; candidates: Cover[]; confirmed: boolean; confirmedVersion: number | null };
type CoverInput = { file: File | null; alt: string; caption: string };
type CoverEditState = { dirty: boolean; busy: boolean };

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(Error('图片读取失败，请重新选择文件。'));
    reader.onerror = () => reject(Error('图片读取失败，请重新选择文件。'));
    reader.readAsDataURL(file);
  });
}

/** Uses the original draft's media state and original session; no parallel draft storage. */
export function DraftCovers({ id, version, approved, disabled, stage, onDelivery, onReview, onEditStateChange }: {
  id: string; version: number; approved: boolean; disabled: boolean;
  stage: 'cover' | 'delivery'; onDelivery: () => void; onReview: () => void;
  onEditStateChange?: (state: CoverEditState) => void;
}) {
  const [state, setState] = useState<CoverState | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [input, setInput] = useState<CoverInput>({ file: null, alt: '', caption: '' });
  const inputRef = useRef(input);
  const editState = useRef<CoverEditState>({ dirty: false, busy: false });
  const { file, alt, caption } = input;
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const mounted = useRef(true);
  const { run, busy: actionBusy } = useAdminAction();
  useLayoutEffect(() => {
    mounted.current = true;
    onEditStateChange?.(editState.current);
    // Clear the old instance before the replacement can receive an input event.
    return () => { mounted.current = false; onEditStateChange?.({ dirty: false, busy: false }); };
  }, [onEditStateChange]);
  function report(state: CoverEditState) {
    editState.current = state;
    onEditStateChange?.(state);
  }
  function changeInput(patch: Partial<CoverInput>) {
    const next = { ...inputRef.current, ...patch };
    inputRef.current = next;
    // A navigation event can arrive before effects run. Publish protection in the input event.
    report({ ...editState.current, dirty: next.file !== null || next.alt.length > 0 || next.caption.length > 0 });
    setInput(next);
  }
  async function write<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (editState.current.busy) return;
    report({ ...editState.current, busy: true });
    try { return await action(); }
    finally { if (mounted.current) report({ ...editState.current, busy: false }); }
  }
  const busy = disabled || loading || reading || actionBusy;
  const endpoint = `/api/admin/studio/drafts/${encodeURIComponent(id)}`;
  const load = useCallback(async (signal?: AbortSignal, savedCandidate = false) => {
    setLoading(true);
    const message = savedCandidate ? '封面候选已保存，列表暂未刷新。请重新读取封面。' : '封面状态暂时无法读取。请重新读取，已保存的正文仍在。';
    try {
      const response = await fetch(endpoint + '/covers', { credentials: 'same-origin', cache: 'no-store', signal });
      if (!response.ok) throw Error(message);
      const result: CoverState = await response.json();
      if (mounted.current && !signal?.aborted) {
        setState(prev => {
          if (!prev && !editState.current.dirty) setUploadOpen(!result.selectedHash);
          return result;
        });
        setError('');
      }
      return true;
    } catch (reason) {
      if (mounted.current && !signal?.aborted) setError(savedCandidate ? message : reason instanceof Error ? reason.message : message);
      return false;
    } finally { if (mounted.current && !signal?.aborted) setLoading(false); }
  }, [endpoint]);
  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    void load(controller.signal);
    return () => { mounted.current = false; controller.abort(); };
  }, [load, version]);

  async function upload() {
    const { file, alt, caption } = inputRef.current;
    if (!file || !state || busy || uploading.current || editState.current.busy) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('请选择 JPG、PNG 或 WebP 图片。'); return; }
    if (file.size > 4 * 1024 * 1024) { setError('图片超过 4 MB，请压缩后重新选择。'); return; }
    uploading.current = true;
    setReading(true); setError('');
    let saved: CoverState | null | undefined;
    try {
      saved = await write(async () => {
        const dataUrl = await readFile(file);
        if (!mounted.current) return;
        const result = await run<CoverState>('POST', endpoint + '/covers', { version, revision: state.revision, fileName: file.name, dataUrl, alt_en: alt.trim(), caption_en: caption.trim() }, { success: '已加入封面候选，请选择是否采用。', revalidate: false });
        if (!mounted.current) return;
        if (result) { setState(result); changeInput({ file: null, alt: '', caption: '' }); if (fileInput.current) fileInput.current.value = ''; }
        return result;
      });
    } catch (reason) { if (mounted.current) setError(reason instanceof Error ? reason.message : '图片上传未完成，请重试。'); }
    finally { uploading.current = false; if (mounted.current) setReading(false); }
    if (saved !== undefined && mounted.current) {
      const loaded = await load(undefined, !!saved);
      if (!saved && loaded && mounted.current) setError('本次上传尚未确认，图片和说明已保留。请核对候选后再上传；若稿件已更新，请先核对正文版本。');
    }
  }
  async function select(hash: string | null) {
    if (!state || busy) return;
    const saved = await write(() => run('POST', endpoint + '/cover-selection', { version, revision: state.revision, hash }, { success: hash ? '已采用封面，请在手工交付中确认当前成品。' : '已改为无封面交付，请确认当前成品。', revalidate: false }));
    if (saved) {
      if (!editState.current.dirty) setUploadOpen(!hash);
      await load();
    }
  }
  async function remove(hash: string) {
    if (!state || busy || state.selectedHash === hash) return;
    const saved = await write(() => run('DELETE', endpoint + '/covers/' + encodeURIComponent(hash), { version, revision: state.revision }, { success: '候选已移除。', revalidate: false }));
    if (saved) await load();
  }
  const selected = state?.candidates.find(cover => cover.hash === state.selectedHash);
  const candidates = state ? [...state.candidates].sort((a, b) => Number(b.hash === state.selectedHash) - Number(a.hash === state.selectedHash)) : [];
  const confirmed = !!state?.confirmed && state.confirmedVersion === version;
  return <div className="space-y-5">
    {error && <div role="alert" className="rounded-control border border-hot/20 bg-hot-soft p-4 text-sm leading-6"><p>{error}</p><Button className="mt-3" disabled={loading} onClick={() => void load()}>重新读取封面</Button></div>}
    {loading && !state && <p role="status" className="p-4 text-sm text-ink-3">正在读取当前稿件的封面…</p>}
    {stage === 'cover' && <>
      {state && <Card title={selected ? '本次封面' : '选择本次封面'} right={<Badge tone={selected ? 'ok' : 'muted'}>{selected ? '已选 1 张' : '暂不带封面'}</Badge>}>
        <div className="mb-5 flex flex-wrap gap-3"><Button tone={selected ? 'primary' : 'secondary'} disabled={busy} onClick={onDelivery}>检查交付文件</Button>{state.selectedHash && <Button disabled={busy} onClick={() => void select(null)}>去掉本次封面</Button>}</div>
        {candidates.length ? <div className="draft-cover-candidates">{candidates.map(cover => <article key={cover.hash} className="draft-cover-candidate" data-selected={state.selectedHash === cover.hash}>
          <img src={cover.src} alt={cover.alt_en} width={cover.width} height={cover.height} loading="lazy" />
          <div><h3>{cover.fileName}</h3><p lang="en">{cover.alt_en}</p>{cover.caption_en && <p lang="en" className="text-ink-3">{cover.caption_en}</p>}<p className="text-xs text-ink-3">{cover.width} × {cover.height} 像素</p><div className="mt-3 flex flex-wrap items-center gap-3"><Button tone={state.selectedHash === cover.hash ? 'secondary' : 'primary'} disabled={busy || state.selectedHash === cover.hash} onClick={() => void select(cover.hash)}>{state.selectedHash === cover.hash ? <><Check aria-hidden="true" />当前采用</> : '采用这张'}</Button><a className="text-sm text-accent" href={cover.src} download={cover.fileName}>下载图片</a>{state.selectedHash !== cover.hash && <Button disabled={busy} onClick={() => void remove(cover.hash)}>移除候选</Button>}</div></div>
        </article>)}</div> : <p className="text-sm leading-7 text-ink-3">上传封面，或直接交付正文，之后再配图。</p>}
      </Card>}
      {state && <details open={uploadOpen} className="rounded-panel bg-surface ring-1 ring-line">
        <summary onClick={event => { event.preventDefault(); setUploadOpen(open => !open); }} className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">{selected ? '添加或替换封面' : '上传封面候选'}</summary>
        <div className="border-t border-line p-4">
          <p className="mb-4 text-sm leading-7 text-ink-3">上传后点击“采用这张”，将图片加入正文版本 {version} 的成品。</p>
          <div className="draft-cover-upload">
            <Field label="图片文件" hint="JPG、PNG 或 WebP，最大 4 MB。最多保留 8 张候选。"><Input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} aria-label="封面图片文件" onChange={event => { changeInput({ file: event.target.files?.[0] ?? null }); setError(''); }} /></Field>
            <Field label="图片说明（英文 ALT）" hint="用英文描述图片中实际呈现的内容。"><Input aria-label="封面图片说明（英文 ALT）" value={alt} maxLength={500} disabled={busy} onChange={event => changeInput({ alt: event.target.value })} placeholder="例如：Outdoor LED display mounted on a building" /></Field>
            <Field label="英文图注（选填）"><Textarea aria-label="封面英文图注" value={caption} maxLength={1000} rows={2} disabled={busy} onChange={event => changeInput({ caption: event.target.value })} /></Field>
          </div>
          <Button className="mt-4" disabled={busy || !file || !alt.trim() || state.candidates.length >= 8} onClick={() => void upload()}><ImagePlus aria-hidden="true" />{reading || actionBusy ? '正在保存候选…' : '上传为候选'}</Button>
          {state.candidates.length >= 8 && <p className="mt-3 text-sm leading-7 text-ink-3">已有 8 张候选。移除一张未采用的候选后，可以继续上传。</p>}
        </div>
      </details>}
    </>}
    {stage === 'delivery' && state && <Card title="确认当前成品" right={<Badge tone={confirmed ? 'ok' : 'warn'}>{confirmed ? '成品已确认' : '待确认成品'}</Badge>}>
      <div className="draft-delivery-summary">
        {selected && <img src={selected.src} alt={selected.alt_en} width={selected.width} height={selected.height} />}
        <div><p className="text-lg font-semibold">正文版本 {version}</p><p className="mt-2 text-sm leading-7">{approved ? '当前正文已获人工批准。' : '当前正文尚未获人工批准，请先完成审稿。'}</p><p className="mt-1 text-sm leading-7 text-ink-3">{selected ? `采用封面：${selected.fileName}` : '本次不带封面。运营可在网站上传时另行配图。'}</p>{selected && <p lang="en" className="mt-2 text-sm leading-7 text-ink-3">{selected.alt_en}</p>}</div>
      </div>
      {(!approved || !confirmed) && <p role="status" className="mt-4 rounded-control border border-amber/30 bg-amber-soft px-3.5 py-2.5 text-sm leading-6 text-amber-ink">{OPERATOR_STATUS_COPY.draftPendingConfirmation}</p>}
      {!approved ? <Button className="mt-5" onClick={onReview}>返回审稿</Button> : !confirmed ? <Button className="mt-5" tone="primary" disabled={busy} onClick={async () => { const saved = await write(() => run('POST', endpoint + '/delivery-confirmation', { version, revision: state.revision }, { success: '当前正文与封面已确认为同一成品，可以下载交付包。' })); if (saved) await load(); }}>确认当前成品</Button> : <a className={'draft-bundle-download' + (busy ? ' pointer-events-none opacity-50' : '')} aria-disabled={busy || undefined} tabIndex={busy ? -1 : undefined} href={`${endpoint}/export?format=bundle&version=${version}&coverRevision=${state.revision}`}><Download aria-hidden="true" />下载交付包</a>}
      <p className="mt-3 text-sm leading-7 text-ink-3">交付包用于运营手工上传。下载后仍保留当前审核状态，发布记录由实际发布结果确定。</p>
    </Card>}
  </div>;
}
