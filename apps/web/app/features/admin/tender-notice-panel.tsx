import { useId, useState } from 'react';
import {
  compareNoticeHistory, noticeDeadlineLabel, noticeVersionsSchema, parseNoticeClauses,
  resolveCurrentNoticeClauses, tenderPortals, type NoticeClauses, type NoticeVersions,
} from '@aihot/contracts/tender-notice';
import { useAdminAction } from './action';
import { Button, Input, Select } from './ui';

const probePath='/api/admin/studio/seo-geo/tender-probe';
type NoticeRelation = NonNullable<NoticeVersions[number]['relation']>;
type RelationChoice = '' | NoticeRelation;
const relationLabels: Record<NoticeRelation, string> = {
  original: '原公告',
  addendum: '补遗',
  revision: '修订版',
  superseding: '全面替代重发',
};
function blankVersion() { return {issuedAt:'',text:'',lot:'',relation:'' as RelationChoice}; }
function tryLocalClauses(text: string, lot: string): NoticeClauses | null {
  const trimmed = text.trim();
  if (!trimmed || lot.trim() || trimmed.startsWith('<') || /^"?NoticeId"?,/i.test(trimmed) || /\bLot\s+\d+/i.test(trimmed)) return null;
  if (trimmed.startsWith('{')) {
    try {
      const doc = JSON.parse(trimmed);
      if (Array.isArray(doc?.releases) || Array.isArray(doc?.notices)) return null;
    } catch { return null; }
  }
  try { return parseNoticeClauses(trimmed); } catch { return null; }
}
export function TenderNoticePanel({taskId, versions}: {taskId?:string; versions?:NoticeVersions}) {
  const id=useId();
  const command=useAdminAction();
  const [rows,setRows]=useState(()=>versions?.map(v=>({issuedAt:v.issuedAt,text:JSON.stringify(v.clauses,null,2),lot:'',relation:(v.relation??'') as RelationChoice})) ?? [blankVersion(),blankVersion()]);
  const [error,setError]=useState('');
  const [comparing,setComparing]=useState(false);
  const [preview,setPreview]=useState<NoticeVersions|null>(null);
  const [portal,setPortal]=useState<(typeof tenderPortals)[number]>('TED');
  const [url,setUrl]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  function edit(i:number, patch:Partial<ReturnType<typeof blankVersion>>) {
    setRows(previous=>previous.map((v,n)=>n===i?{...v,...patch}:v));
    setPreview(null);setError('');
  }
  async function compare() {
    setComparing(true);
    setPreview(null);
    setError('');
    try {
      const candidates=[];
      for (const [i,row] of rows.entries()) {
        const versionLabel=i===0?'原公告':'补遗或修订 '+i;
        if(!row.text.trim()) throw Error(versionLabel+'还未粘贴公告条款。');
        let clauses = tryLocalClauses(row.text, row.lot);
        if (!clauses) {
          const result=await command.run<{clauses:NoticeClauses}>('POST',probePath,
            {mode:'offline',text:row.text,...(row.lot.trim() && {lot:row.lot.trim()})},
            {revalidate:false,label:'核对'+versionLabel});
          if(!result) throw Error(versionLabel+'：'+(command.getLastOutcome()?.message ?? '请逐项粘贴公告原文。'));
          clauses = result.clauses;
        }
        candidates.push({issuedAt:row.issuedAt,...(row.relation ? {relation:row.relation} : {}),clauses});
      }
      const parsed=noticeVersionsSchema.safeParse(candidates);
      if(!parsed.success) throw Error('请逐版填写有效的发布日期，并按先后排列；同日多版须填含时区的具体时刻。');
      setPreview(parsed.data);
    } catch(e) {
      setError(e instanceof Error ? e.message : '公告无法核对');
    } finally {
      setComparing(false);
    }
  }
  async function probe() {
    const lot=rows.at(-1)?.lot.trim();
    const result=await command.run<{clauses:NoticeClauses}>('POST',probePath,
      {mode:'online',portal,url,confirmed,...(lot && {lot})},{revalidate:false,label:'单源试读',success:'已试读，请核对条款后应用。'});
    setConfirmed(false);
    if(result) edit(rows.length-1,{text:JSON.stringify(result.clauses,null,2)});
  }
  const effectiveClauses = preview ? resolveCurrentNoticeClauses(preview) : null;
  const effectiveDeadline = effectiveClauses?.deadline
    ? noticeDeadlineLabel(effectiveClauses.deadline, effectiveClauses.timezone)
    : null;
  return <details className="min-w-0 rounded-card border border-line p-4">
    <summary className="cursor-pointer font-semibold">公告与补遗核对</summary>
    <div className="mt-4 grid min-w-0 gap-3 text-sm">
      <p>按发布时间粘贴同一项目、同一标段的公告原文、网页源码或官方数据。也可按「采购范围：原文」「截标时间：原文」逐项粘贴。补遗只填变动项。</p>
      {rows.map((row,i)=><fieldset className="grid min-w-0 gap-2" key={i} disabled={comparing}>
        <legend className="font-semibold">{i===0?'原公告':'补遗或修订 '+i}</legend>
        <label>发布日期或带时区的时刻<Input value={row.issuedAt} placeholder="YYYY-MM-DD" onChange={e=>edit(i,{issuedAt:e.target.value})}/></label>
        <label>版本关系<Select value={row.relation} onChange={e=>edit(i,{relation:e.target.value as RelationChoice})}>
          {i===0 ? <>
            <option value="">原公告（默认）</option>
            <option value="original">原公告 (original)</option>
          </> : <>
            <option value="">补遗/局部更新（默认继承未改条款）</option>
            <option value="addendum">补遗 (addendum)</option>
            <option value="revision">修订版 (revision)</option>
            <option value="superseding">全面替代重发 (superseding)</option>
          </>}
        </Select></label>
        <label>标段编号（多标段公告填写）<Input value={row.lot} onChange={e=>edit(i,{lot:e.target.value})}/></label>
        <label htmlFor={id+'-clause-'+i}>公告条款</label>
        <textarea id={id+'-clause-'+i} className="block w-full rounded-card border border-line bg-surface p-2" rows={3} value={row.text} onChange={e=>edit(i,{text:e.target.value})}/>
      </fieldset>)}
      <div className="flex flex-wrap gap-2">
        <Button disabled={comparing || rows.length>=12} onClick={()=>{setRows([...rows,blankVersion()]);setPreview(null)}}>添加下一版</Button>
        {rows.length>Math.max(2,versions?.length??0) && <Button disabled={comparing} onClick={()=>{setRows(rows.slice(0,-1));setPreview(null)}}>移除末尾新增版本</Button>}
        <Button busy={comparing} disabled={command.isPending('单源试读')} onClick={compare}>离线比较</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {preview && <div aria-live="polite">
        {effectiveDeadline && <p className="font-medium">当前有效截标：{effectiveDeadline}</p>}
        {compareNoticeHistory(preview).map(diff=><section key={diff.issuedAt}>
          <h3 className="font-semibold">{diff.issuedAt}{diff.relation ? `（${relationLabels[diff.relation]}）` : ''}</h3>
          {diff.changes.length ? <ul className="break-words">{diff.changes.map(c=><li key={c.field}>{c.label}：{c.before??'未列出'} → {c.after??'已撤回'}</li>)}</ul> : <p>已核对字段无变化</p>}
        </section>)}
        {taskId && <Button busy={command.busy} onClick={()=>command.run('POST','/api/admin/studio/tasks/'+encodeURIComponent(taskId)+'/materials',
          {project_context:{tenderNoticeVersions:preview}},{label:'应用补遗',success:'公告版本已保存，项目资料已重新核对。'})}>应用到当前项目</Button>}
      </div>}
      <details><summary>从单一门户试读最新一版</summary>
        <div className="mt-2 grid gap-2">
          <label>采购门户<Select value={portal} onChange={e=>{setPortal(e.target.value as typeof portal);setConfirmed(false)}}>{tenderPortals.map(p=><option key={p}>{p}</option>)}</Select></label>
          <label>公告官网网址<Input value={url} type="url" onChange={e=>{setUrl(e.target.value);setConfirmed(false)}}/></label>
          <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 确认单次读取此网址并填入最后一版</label>
          <Button busy={command.isPending('单源试读')} disabled={comparing || !confirmed || !url.trim()} onClick={probe}>试读此公告</Button>
        </div>
      </details>
    </div>
  </details>;
}
