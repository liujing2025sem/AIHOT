import { useEffect, useState } from 'react';
import { ACTIVE_PACK } from '@aihot/site/pack';
import type { SourceCatalogResponse } from '@aihot/contracts/source-catalog';
import { energyCostBlock, interfaceMatrix, projectOpportunityCard, tariffs, type EnergyInputs } from '@aihot/contracts/studio-customer-assets';
import { CopyActionButton } from './ui';

const fields: [keyof EnergyInputs,string][] = [
  ['peak','整屏满载 kW'],['dayKw','白天运行 kW'],['nightKw','调光后夜间 kW'],['dayHours','白天小时/日'],
  ['nightHours','夜间小时/日'],['days','运行天数/年'],['years','测算年数'],['rate','每 kWh 电价'],
  ['capital','初始投入（可选）'],['annualService','每年维护费（可选）'],
];
export function CustomerAssets() {
  if (!ACTIVE_PACK.slot4Editorial.energyBudgetHeading || !ACTIVE_PACK.slot3Sources.editorialSourceIds.length) return null;
  return <EnergyAndProcurement />;
}

function EnergyAndProcurement() {
  const [open,setOpen]=useState(false);
  const [samples,setSamples]=useState<SourceCatalogResponse['procurementExamples']>([]);
  const [error,setError]=useState(false);
  const [key,setKey]=useState('NA-EX-METRO4683');
  const [region,setRegion]=useState<keyof typeof tariffs>('US');
  const [siteRate,setSiteRate]=useState(false);
  const [format,setFormat]=useState<'markdown'|'html'>('markdown');
  const [values,setValues]=useState<Partial<Record<keyof EnergyInputs,string>>>({days:'365',years:'1',rate:String(tariffs.US.rate)});
  useEffect(()=>{
    if (!open || samples.length) return;
    const controller=new AbortController();
    setError(false);
    fetch('/api/admin/sources/catalog?tab=tenders',{signal:controller.signal}).then(async r=>{
      if(!r.ok) throw new Error();
      const data:SourceCatalogResponse=await r.json();
      if(!Array.isArray(data.procurementExamples)) throw new Error();
      setSamples(data.procurementExamples);
    }).catch(()=>{if(!controller.signal.aborted)setError(true)});
    return ()=>controller.abort();
  },[open,samples.length]);
  const sample=samples.find(s=>s.key===key)??samples[0];
  const opportunity=sample && projectOpportunityCard(sample);
  const matrix=sample ? interfaceMatrix([sample]) : null;
  const numeric = Object.fromEntries(fields.map(([k])=>[k, values[k]?.trim() ? Number(values[k]) : k==='annualService'||k==='capital' ? undefined : NaN])) as EnergyInputs;
  const partialCost=(numeric.capital===undefined)!==(numeric.annualService===undefined);
  const energy=energyCostBlock(numeric,region,format,siteRate);
  return <details className="min-w-0 rounded-card border border-line p-4" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">客户投标资料与运行成本</summary>
    {open && <div className="mt-4 grid min-w-0 grid-cols-1 gap-4">
      <section><h3 className="font-semibold">项目机会卡</h3>
        {samples.length>0 && <label>采购实例 <select aria-label="采购实例" className="max-w-full" value={sample?.key} onChange={e=>setKey(e.target.value)}>
          {samples.map(s=><option key={s.key} value={s.key}>{s.buyerBriefEn?.project??s.title}</option>)}</select></label>}
        {error && <p role="status">采购目录读取失败。重新展开可再试。</p>}
        <CopyActionButton label="复制英文机会卡" disabled={!opportunity} text={opportunity??''}/></section>
      <section><h3 className="font-semibold">设备与施工责任分工</h3>
        <p>覆盖厂家、集成商、建设方的电气、结构、检修和消防接口。</p>
        <CopyActionButton label="复制英文责任矩阵" disabled={!matrix} text={matrix??''}/></section>
      <section><h3 className="font-semibold">用电与夜间调光成本</h3>
        <label>参考地区 <select value={region} onChange={e=>{const r=e.target.value as typeof region;setRegion(r);setSiteRate(false);setValues({...values,rate:String(tariffs[r].rate)})}}>
          <option value="US">美国商业用电 · USD</option><option value="EU">欧盟 IB（20–499 MWh/年） · EUR</option>
          <option value="EU_IC">欧盟 IC（大型场馆，500–1,999 MWh/年） · EUR</option></select></label>
        <p className="text-xs text-ink-3">{tariffs[region].label} · <a href={tariffs[region].url} target="_blank" rel="noopener noreferrer">查看电价来源</a>。可改填当地电价。</p>
        <div className="my-3 grid grid-cols-2 gap-2 md:grid-cols-3">{fields.map(([k,label])=><label key={k} className="min-w-0 text-sm">{label}
          <input aria-label={label} className="block w-full min-w-0 rounded-control border border-line bg-transparent px-2" type="number" min="0" step="any" value={values[k]??''}
            onChange={e=>{setValues({...values,[k]:e.target.value});if(k==='rate')setSiteRate(true)}}/></label>)}</div>
        <label>导出格式 <select value={format} onChange={e=>setFormat(e.target.value as typeof format)}><option value="markdown">Markdown</option><option value="html">HTML</option></select></label>
        <CopyActionButton label="复制英文成本表" disabled={!energy} text={energy??''}/>
        {energy ? <p role="status">年耗电量 {((numeric.dayKw*numeric.dayHours+numeric.nightKw*numeric.nightHours)*numeric.days).toFixed(2)} kWh</p>
          : <p className="text-xs text-ink-3">{partialCost?'计算总持有成本需同时填写初始投入与维护费。':'填入实测功率和运行时数，昼夜合计最多 24 小时，运行功率不能高于满载。'}</p>}
      </section>
    </div>}
  </details>;
}
