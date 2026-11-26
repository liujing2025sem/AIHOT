import { useId, useState } from 'react';
import { compareNoticeHistory, noticeVersionsSchema, parseNoticeClauses, tenderPortals, type NoticeClauses, type NoticeVersions } from '@aihot/contracts/tender-notice';
import { useAdminAction } from './action';
import { Button, Input, Select } from './ui';

function blankVersion() { return {issuedAt:'',text:''}; }
export function TenderNoticePanel({taskId, versions}: {taskId?:string; versions?:NoticeVersions}) {
  const id=useId();
  const command=useAdminAction();
  const [rows,setRows]=useState(()=>versions?.map(v=>({issuedAt:v.issuedAt,text:JSON.stringify(v.clauses,null,2)})) ?? [blankVersion(),blankVersion()]);
  const [error,setError]=useState('');
  const [preview,setPreview]=useState<NoticeVersions|null>(null);
  const [portal,setPortal]=useState<(typeof tenderPortals)[number]>('TED');
  const [url,setUrl]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  function edit(i:number, patch:Partial<ReturnType<typeof blankVersion>>) {
    setRows(previous=>previous.map((v,n)=>n===i?{...v,...patch}:v));
    setPreview(null);setError('');
  }
  function compare() {
    try {
      const parsed=noticeVersionsSchema.safeParse(rows.map(row=>({issuedAt:row.issuedAt,clauses:parseNoticeClauses(row.text)})));
      if(!parsed.success) throw Error('请逐版填写有效的发布日期，并按先后排列；同日多版须填含时区的具体时刻。');
      setPreview(parsed.data);setError('');
    } catch(e) {setPreview(null);setError(e instanceof Error ? e.message : '公告无法核对');}
  }
  async function probe() {
    const result=await command.run<{clauses:NoticeClauses}>('POST','/api/admin/studio/seo-geo/tender-probe',
      {mode:'online',portal,url,confirmed},{revalidate:false,label:'单源试读',success:'已试读，请核对条款后应用。'});
    setConfirmed(false);
    if(result) edit(rows.length-1,{text:JSON.stringify(result.clauses,null,2)});
  }
  return <details className="min-w-0 rounded-card border border-line p-4">
    <summary className="cursor-pointer font-semibold">公告与补遗核对</summary>
    <div className="mt-4 grid min-w-0 gap-3 text-sm">
      <p>同一项目、同一标段按发布时间顺序粘贴。每行填写字段名和原文，可用截标时间、原始时区、标段、采购范围、电气要求、结构要求、EMC 要求、UL 要求。补遗只填变动项；明确撤回的条款可用 JSON 的 null 表示。</p>
      {rows.map((row,i)=><fieldset className="grid min-w-0 gap-2" key={i}>
        <legend className="font-semibold">{i===0?'原公告':'补遗或修订 '+i}</legend>
        <label>发布日期或带时区的时刻<Input value={row.issuedAt} placeholder="YYYY-MM-DD" onChange={e=>edit(i,{issuedAt:e.target.value})}/></label>
        <label htmlFor={id+'-clause-'+i}>公告条款</label>
        <textarea id={id+'-clause-'+i} className="block w-full rounded-card border border-line bg-surface p-2" rows={3} value={row.text} onChange={e=>edit(i,{text:e.target.value})}/>
      </fieldset>)}
      <div className="flex flex-wrap gap-2">
        <Button disabled={rows.length>=12} onClick={()=>{setRows([...rows,blankVersion()]);setPreview(null)}}>添加下一版</Button>
        {rows.length>Math.max(2,versions?.length??0) && <Button onClick={()=>{setRows(rows.slice(0,-1));setPreview(null)}}>移除末尾新增版本</Button>}
        <Button onClick={compare}>离线比较</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {preview && <div aria-live="polite">{compareNoticeHistory(preview).map(diff=><section key={diff.issuedAt}>
        <h3 className="font-semibold">{diff.issuedAt}</h3>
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
          <Button busy={command.busy} disabled={!confirmed || !url.trim()} onClick={probe}>试读此公告</Button>
        </div>
      </details>
    </div>
  </details>;
}
