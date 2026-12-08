type Page = {url:string; windows:Record<string,{gsc:{status:string;post:{impressions:number|null;ctr:number|null}}}>};
type Probe = {url:string;state:'planned'|'live'|'discovery';status:number|null;issues:string[];attempts?:number;first?:{issues:string[]}};
type Geo = {key?:string;url:string;issues:string[];record:{status:string}|null};
type Blocker = {url:string;published:boolean;reason:'WRONG_SPEC'|'UNAUTHORIZED_MEDIA'|'MISSING_FACT'|'RETRY_RECOVERED'};
type Inputs = {pages:Page[];probes:Probe[];geo:Geo[];blockers:Blocker[]};
const copy=[
  ['优先修复公开页面','买家可能打不开页面，或看到有误的内容；请核对受影响的页面。','列入优先修复清单'],
  ['调整搜索结果里的标题','这些页面有较多展示，但点击偏少。请先审阅标题是否回答买家的问题。','列入标题修改清单'],
  ['补充买家能引用的证据','抽查发现回答漏引、引错页面或写错规格。请核对原文并准备修订。','列入引证复核清单'],
];

export function dailyCards(day:string,input:Inputs) {
  const groups=copy.map(()=>new Map<string,string>());
  const log:{key:string;reason:string}[]=[];
  function event(priority:number,url:string,reason:string,sample='') {
    const key=url+'#'+reason+sample;
    if(priority<0) log.push({key,reason});
    else groups[priority].set(key,url);
  }
  for(const row of input.probes) {
    if(row.first && !row.issues.length) event(-1,row.url,'RETRY_RECOVERED');
    for(const issue of row.issues) {
    const quiet=(row.state==='planned' && issue==='HTTP_404') || ['TIMEOUT','NETWORK_ERROR','HTTP_429'].includes(issue) || (/^HTTP_5/.test(issue) && (row.attempts??1)<2);
    event(quiet?-1:0,row.url,issue);
    }
  }
  for(const b of input.blockers) event(b.published && ['WRONG_SPEC','UNAUTHORIZED_MEDIA'].includes(b.reason)?0:-1,b.url,b.reason);
  const mature=input.pages.filter(p=>p.windows['T+7'].gsc.status==='RECONCILED');
  // Prioritize the top exposure quartile within this roster; CTR is clicks/impressions.
  const exposure=mature.map(p=>p.windows['T+7'].gsc.post.impressions??0).sort((a,b)=>a-b);
  for(const p of input.pages) {
    const g=p.windows['T+7'].gsc;
    if(g.status!=='RECONCILED') event(-1,p.url,g.status);
    else if(g.post.impressions && g.post.impressions>=exposure[Math.floor(exposure.length*.75)] && g.post.ctr!==null && g.post.ctr<.01) event(1,p.url,'LOW_CTR');
  }
  for(const g of input.geo) {
    for(const issue of g.issues) event(issue==='MISSING_TRUTH'?-1:2,g.url,issue,g.key);
    if(g.record && g.record.status!=='cited') event(2,g.url,'MISSING_CITATION',g.key);
  }
  const cards=groups.flatMap((group,priority)=>{
    if(!group.size) return [];
    const [title,body,action]=copy[priority];
    return [{id:day+'-team-P'+priority,priority,title,body,action,count:group.size,urls:[...new Set(group.values())].sort(),evidence:[...group.keys()].sort()}];
  });
  return {day,timezone:'America/Los_Angeles',cards,log};
}
