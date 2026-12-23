import { useEffect, useState, type FormEvent } from 'react';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { useAdminAction, useAdminMe } from './action';
import { geoApi, readGeo } from '../../lib/geo';
import type { Site } from '@aihot/contracts/geo-v4';
import { visualTemplates, visionSelection, visionTemplate, type VisionContext, type VisionPreview, type VisionSelection } from '@aihot/contracts/geo-v5';

type Props = { site: Site; draftId: string; draftVersion: number };
type Asset = VisionContext['assets'][number];
const value = (f: FormData, key: string) => String(f.get(key) ?? '').trim();
const failures: Record<string, string> = {
  FIGURE_ADOPTION: '请先采用当前版本的配图', MEDIA_LICENSE_SCOPE: '图片许可未覆盖本站', MEDIA_VMS_MISUSE: '仅限道路信息屏选题',
  MEDIA_AUTH_MISSING: '未登记授权', MEDIA_AUTH_BINDING: '授权与稿件版本不符', MEDIA_AUTH_PURPOSE: '用途未获批准',
  MEDIA_AUTH_EXPIRED: '授权已到期', MEDIA_AUTH_REVOKED: '授权已撤销', MEDIA_AUTH_SCOPE: '授权地区不符',
  MEDIA_AUTH_SCHEMATIC_ONLY: '需使用工程示意图', MEDIA_AUTH_PORTRAIT: '缺少肖像许可', FIGURE_LINEAGE: '素材版本不匹配',
};

export function EngineeringVision(props: Props) {
  const { site, draftId, draftVersion } = props;
  const [context, setContext] = useState<VisionContext>();
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const asset = context?.assets[index];
  const canRender = visionTemplate.options.some(t => visualTemplates[t].site === site);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setContext(undefined);
    setError('');
    const q = new URLSearchParams({ draftId, draftVersion: String(draftVersion) });
    readGeo<VisionContext>(site, '/vision?' + q, controller.signal).then(
      v => { if (!controller.signal.aborted) setContext(v); },
      e => { if (!controller.signal.aborted) setError(e.message); },
    );
    return () => controller.abort();
  }, [site, draftId, draftVersion, reload, open]);
  return <details className="geo-surface geo-section geo-v5" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{canRender ? '工程图与分镜 · 核对授权并下载' : '素材使用授权'}</summary>
    {error && <p role="alert">{error}</p>}
    {open && !context && !error && <p role="status">正在读取稿件与批准资料…</p>}
    {context && (asset ? <>
      <label>本版素材<select value={index} onChange={e => setIndex(Number(e.target.value))}>
        {context.assets.map((a,i) => <option key={a.assetId} value={i}>{a.assetId}</option>)}
      </select></label>
      <RightsPanel key={asset.assetId} asset={asset} context={context} refresh={() => setReload(n => n + 1)}/>
      {!asset.failures.length && canRender && <VisionBuilder context={context} asset={asset} key={asset.assetId}/>}
    </> : <p>当前版本还没有绑定工程示意图。</p>)}
  </details>;
}

function RightsPanel({ context, asset, refresh }: { context: VisionContext; asset: Asset; refresh: () => void }) {
  const action = useAdminAction();
  const [error, setError] = useState('');
  const { draftId, draftVersion, site, artifactId } = context;
  const { grant, assetId, provenanceId, rightsId } = asset;
  const active = grant && !grant.revokedAt && !asset.failures.includes('MEDIA_AUTH_EXPIRED');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const expiry = value(form,'expires');
    const body = active ? { draftId, draftVersion, artifactId, assetId, rightsId: grant.rightsId, reason: value(form,'reason') } :
      { draftId, draftVersion, artifactId, assetId, provenanceId, rightsId, sourceSha256: asset.sourceSha256,
        owner: value(form,'owner'), evidenceRef: value(form,'reference'), evidenceSha256: value(form,'proof'),
        expiresAt: expiry ? new Date(expiry).toISOString() : null, purposes: form.has('storyboard') ? ['web','storyboard'] : ['web'],
        licenseScope: asset.scope, portrait: 'not_applicable', confirmed: form.has('confirmed') };
    const result = await action.run('POST', geoApi(site) + '/vision/' + (active ? 'revoke' : 'rights'), body,
      { revalidate: false });
    if (result) refresh();
    else setError(action.getLastOutcome()?.message ?? '授权登记未完成。');
  }
  return <>
    <p>稿件 v{draftVersion} · {asset.scope} · {asset.failures.map(code => failures[code] ?? code).join('、') || '授权记录匹配'}</p>
    {!rightsId || !provenanceId ? <p>请先在原稿工程资料中关联来源和授权编号，再重新批准。</p> :
      <details><summary>{active ? '查看或撤销授权' : '登记已核验的授权原件'}</summary>
        <p>来源 {provenanceId} · 授权 {rightsId}</p>
        <form onSubmit={submit}>
          {active ? <>
            <p>权利人 {grant.owner} · 证据 {grant.evidenceRef} · {grant.expiresAt ?? '无固定到期日'}</p>
            <label>撤销原因<input name="reason" required/></label>
          </> : <>
            <label>权利人<input name="owner" required/></label>
            <label>原件登记编号<input name="reference" required/></label>
            <label>授权原件 SHA-256<input name="proof" pattern="[a-f0-9]{64}" required/></label>
            <label>到期时间（有期限时必填）<input name="expires" type="datetime-local"/></label>
            <label><input type="checkbox" name="storyboard"/> 同时授权制作分镜关键帧</label>
            <label><input type="checkbox" required name="confirmed"/> 已核验原件、著作权、网站使用范围和有效期，图中无人物</label>
          </>}
          <button className="geo-primary" disabled={action.busy}>{active ? '确认撤销并停止下载' : '登记授权'}</button>
        </form>
      </details>}
    {error && <p role="alert">{error}</p>}
  </>;
}

function VisionBuilder({ context, asset }: { context: VisionContext; asset: Asset }) {
  const action = useAdminAction();
  const me = useAdminMe();
  const templates = visionTemplate.options.filter(t => visualTemplates[t].site === context.site);
  const [template, setTemplate] = useState(templates[0]);
  const [preview, setPreview] = useState<{ selection: VisionSelection; result: VisionPreview }>();
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const base = geoApi(context.site) + '/vision/';
  async function render(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const { draftId, draftVersion, artifactId } = context;
    const selection = visionSelection.parse({ draftId, draftVersion, artifactId, assetId: asset.assetId,
      template, factIds: form.getAll('fact'), purpose: form.get('purpose') });
    setError('');
    const result = await action.run<VisionPreview>('POST', base + 'preview', selection, { revalidate: false });
    if (result) setPreview({ selection, result });
    else setError(action.getLastOutcome()?.message ?? '无法生成当前工程图。');
  }
  async function download() {
    if (!preview) return;
    setDownloading(true);
    try {
      const response = await fetch(base + 'download', { method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-csrf-token': me.csrf },
        body: JSON.stringify({ selection: preview.selection, signature: preview.result.signature }) });
      if (!response.ok || !response.headers.get('content-type')?.includes('application/zip'))
        throw Error('授权或成品版本未通过复核，请重新打开工程图核对。');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = `${ACTIVE_PACK.packId}-engineering.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch (e) {
      setPreview(undefined);
      setError(e instanceof Error ? e.message : '工程包下载失败。');
    } finally {
      setDownloading(false);
    }
  }
  return <>
    <form onSubmit={render} onChange={() => setPreview(undefined)}>
      <fieldset disabled={action.busy || downloading} className="geo-v5-grid">
        <label>图表类型<select value={template} onChange={e => setTemplate(visionTemplate.parse(e.target.value))}>
          {templates.map(t => <option key={t} value={t}>{visualTemplates[t].name}</option>)}</select></label>
        <label>授权用途<select name="purpose"><option value="web">网页配图</option>
          {asset.grant?.purposes.includes('storyboard') && <option value="storyboard">分镜关键帧</option>}</select></label>
        {visualTemplates[template].fields.map(label => <label key={label}>{label}
          <select name="fact" required defaultValue=""><option disabled value="">选择已批签事实</option>
            {context.facts.map(f => <option key={f.id} value={f.id}>{f.field} · {f.value}</option>)}</select></label>)}
        <button disabled={!context.facts.length} className="geo-primary">计算并预览</button>
      </fieldset>
    </form>
    {!context.facts.length && <p>当前稿件没有可用于绘图的已批准事实。</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <figure><img width={1600} height={900} alt={preview.result.alt} src={preview.result.image}/>
      <figcaption>{preview.result.caption}</figcaption>
      <table><tbody>{preview.result.rows.map(([name, detail]) => <tr key={name}><th>{name}</th><td>{detail}</td></tr>)}</tbody></table>
      <button className="geo-primary" disabled={downloading} onClick={download}>复核授权并下载工程包</button>
    </figure>}
  </>;
}
