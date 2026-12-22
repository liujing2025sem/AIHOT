import { readFile,writeFile,rename } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { escapeUTF8 as escape } from 'entities';
import { config } from '../../packages/backend/src/config.ts';
import { dailyCards } from '../../packages/backend/src/studio/operator-decision-cards.ts';
const {values}=parseArgs({options:{root:{type:'string',default:config.supervisionRoot},geo:{type:'string'},blockers:{type:'string'}}});
const root=values.root;
const json=async(p:string)=>JSON.parse(await readFile(p,'utf8'));
const reconciliation=await json(path.join(root,'live_16pages_reconciliation_v2.json'));
const snapshot=await json(path.join(root,'live_sentinel_snapshot.json'));
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(new Date(snapshot.observedAt));
const geo=values.geo?await json(values.geo):null;
if(geo && (geo.origin!=='production_measured' || geo.day!==day)) throw Error('Evidence day or origin mismatch');
const upstream=values.blockers?await json(values.blockers):null;
if(upstream && (upstream.day!==day || upstream.origin!=='production_measured')) throw Error('Blocker day or origin mismatch');
const pages:Parameters<typeof dailyCards>[1]['pages'] & {id:string;title:string;site:string}[]=reconciliation.pages;
const results:Parameters<typeof dailyCards>[1]['probes']=snapshot.results;
const decision=dailyCards(day,{pages,probes:results,geo:geo?.geo??[],blockers:upstream?.blockers??[]});
const payload={...decision,geo:geo??{coverage:'unavailable'},upstream:upstream??{coverage:'unavailable'},searchThrough:reconciliation.through,observedAt:snapshot.observedAt};
async function write(name:string,value:string) {
  const dest=path.join(root,name),tmp=dest+'.'+process.pid+'.tmp';
  await writeFile(tmp,value);await rename(tmp,dest);
}
await write('operator_daily_cards_today.json',JSON.stringify(payload,null,2)+'\n');
const labels:Record<string,string>={US:'美国站',EU:'欧洲站',MAIN:'主站'};
const byUrl=new Map(reconciliation.pages.map((p:{url:string;title:string})=>[p.url,p.title] as const));
const ok=results.filter(r=>r.state==='live' && r.status===200).length;
const files=results.filter(r=>r.state==='discovery');
const mature=pages.filter(p=>p.windows['T+7'].gsc.status==='RECONCILED').length;
const planned404=results.filter(r=>r.state==='planned' && r.status===404).length;
const metric=(title:string,value:string,caption:string,kind:string)=>`<div class="metric"><span><i class="${kind}"></i>${title}</span><strong>${value}</strong><small>${caption}</small></div>`;
const cards=decision.cards.map(c=>`<article data-id="${escape(c.id)}"><small>优先级 ${c.priority+1} · ${c.count} 项</small><h3>${c.title}</h3><p>${c.body}</p><ul>${c.urls.map(url=>`<li>${escape(String(byUrl.get(url)??new URL(url).pathname))}</li>`).join('')}</ul><button>${c.action}</button><output aria-live="polite"></output></article>`).join('');
function row(p:typeof pages[number]) {
  const g=reconciliation.pages.find((r:{id:string})=>r.id===p.id).windows['T+7'];
  const live=results.find(r=>r.url===p.url);
  const obs=g.gsc.post, intent=g.bq.post;
  return `<section class="row"><div><small>${labels[p.site]}</small><b>${escape(p.title)}</b><small>${escape(new URL(p.url).pathname)}</small></div><div>${live?.status??'待查'} · ${live?.issues.includes('REGION')?'需复核地区表述':'已巡检'}</div><div>展示 ${obs.impressions??'待测'} · 点击 ${obs.clicks??'待测'} · 点击率 ${obs.ctr===null?'待测':(obs.ctr*100).toFixed(2)+'%'}<small>已观测 ${obs.page_days} 个页面日 · 联系意图 ${intent.contact_intents??'待测'} · 七日增量 ${g.gsc.delta?.clicks??'待对账'}</small></div></section>`;
}
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>齐普 SEO/GEO 效果监管与每日三卡运营台</title><style>
*{box-sizing:border-box}body{margin:0;background:#f7f8fa;color:#182821;font:15px/1.55 "Segoe UI","Microsoft YaHei",sans-serif}header{background:white;border-bottom:1px solid #dce2df}header div,main{max-width:1180px;margin:auto;padding:18px 28px}header div{display:flex;justify-content:space-between;align-items:center}header b{color:#00613a;letter-spacing:.09em}small,time{font-size:12px;color:#5a6962}main{padding-block:32px 56px}h1{font-size:clamp(28px,4vw,48px);letter-spacing:-.045em;line-height:1.18;margin:8px 0 25px}h2{font-size:22px;margin:30px 0 14px}h3{font-size:23px;line-height:1.35;margin:5px 0}p{margin:8px 0} .metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:white;border:1px solid #dce2df;border-radius:9px}.metric{padding:18px 20px;border-right:1px solid #e1e7e3}.metric:last-child{border:0}.metric span,.metric small,.row small{display:block}.metric strong{font-size:32px;font-weight:600;display:block;font-variant-numeric:tabular-nums}i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#00613a;margin-right:8px}.amber{background:#bb7618}.grey{background:#85908b}.red{background:#b63c32}article,details,.empty{background:white;border:1px solid #d8e0db;border-radius:9px;padding:18px 22px;margin:10px 0}article{border-left:4px solid #00613a}article[data-id$="P0"]{border-left-color:#ab4036}article ul{padding-left:20px;margin:10px 0}button{font:inherit;font-weight:600;border:0;background:#00613a;color:white;padding:8px 14px;border-radius:5px;cursor:pointer}output{margin-left:8px;font-size:13px}summary{font-weight:600;cursor:pointer}details{margin-top:22px}.row{border-top:1px solid #e0e6e2;display:grid;grid-template-columns:2fr 1fr 1.6fr;gap:14px;padding:12px 0;align-items:center}.row b,.row small{overflow-wrap:anywhere}footer{margin-top:17px;color:#57655d;font-size:13px}@media(max-width:620px){header div,main{padding-inline:15px}.metrics{grid-template-columns:1fr 1fr}.metric{padding:12px}.metric strong{font-size:24px}.row{grid-template-columns:1fr;gap:4px}article,details{padding:14px}time{max-width:45%;text-align:right}h2{margin-top:20px}}
</style><header><div><b>CHIPSHOW　齐普光电</b><time>${day} · 洛杉矶</time></div></header><main><h1>SEO / GEO 效果监管</h1><div class="metrics">
${metric('已上线页面',ok+'/'+pages.length,'可打开的历史页面',ok===pages.length?'':'red')}
${metric('搜索对账',mature+'/'+pages.length,'具备完整七日对比',mature===pages.length?'':'amber')}
${metric('发现入口',files.filter(r=>!r.issues.length).length+'/'+files.length,'三站 AI 阅读入口','')}
${metric('引证抽检',geo?.geo?.length?String(geo.geo.length):'待测',geo?'本次可读取的独立回答 '+geo.geo.length+' 条':'尚未取得同期登记','grey')}
</div><h2>今日待决定 · ${decision.cards.length}</h2>${cards||'<p class="empty">今天没有需要拍板的事项。</p>'}
<details><summary>查看 ${pages.length} 个上线页的搜索与存活明细</summary><p>搜索数据截至 ${reconciliation.through}。表中显示上线次日起实际收到的页面行；缺数保留待测。联系意图按事件计数。</p>${pages.map(row).join('')}</details>
<footer>预定上线的地址中，${planned404} 个仍未开放，已留在待发队列。操作选择只保存在当前浏览器。</footer></main><script>
for(const card of document.querySelectorAll('article')){const key='chipshow/'+card.dataset.id, btn=card.querySelector('button'), out=card.querySelector('output');function show(){if(localStorage.getItem(key)){btn.disabled=true;out.textContent='已加入本机处理清单'}}show();btn.onclick=()=>{localStorage.setItem(key,new Date().toISOString());show()}}
</script></html>`;
await write('00_DASHBOARD.html',html);

