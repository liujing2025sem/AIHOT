// Local operator rehearsal. The completion receipt makes reruns preserve edits, withdrawals and review decisions.
import { sql, closeDb, type Tx } from '@aihot/backend/db';
import { audit } from '@aihot/backend/audit';
import { importDemandCsv } from '@aihot/backend/studio/studio-demand';
import { demandCsvFields, demandCsvOptions } from '@aihot/backend/studio/studio-demand-csv';
import { questionSchema } from '@aihot/backend/admin/studio-questions';
import { chipshowSemrushBaselineTopics } from '@aihot/backend/studio/studio-seo-geo';
import { assertLocalEnvironment } from './live-runtime.ts';
import { seedIndustrySources } from './seed.ts';
import { cabinetUrl, releaseMaterials, seedMaterials } from './live-materials.ts';
import { actor, seedEditorial } from './live-editorial.ts';

async function seedPlanning() {
  const roles = demandCsvOptions.role;
  const imported = await sql`SELECT kind FROM studio_import_batches WHERE created_by=${actor}`;
  if (!imported.some(b => b.kind === 'inquiry')) {
    const rows = [
      ['北美',roles[0],'户外招牌','供电','峰值负载与日均电耗怎样分别计算？'],
      ['北美',roles[0],'门店立柱屏','检修','前维护抽出模组需要多大空间？'],
      ['欧洲',roles[1],'路侧屏招标','合规','哪些电磁兼容文件覆盖整机配置？'],
      ['欧洲',roles[1],'连锁商显','备件','后续批次模组如何匹配色温？'],
      ['中非拉美',roles[2],'沿海大屏','密封','暴雨后应先查哪些进水路径？'],
      ['中非拉美',roles[2],'户外广告','物流','海运装柜如何预留备件体积？'],
      ['亚太',roles[3],'舞台租赁','控制软件','替换接收卡后怎样恢复映射？'],
      ['亚太',roles[3],'道路诱导','验收','现场怎样回读交通消息？'],
    ];
    const csv = [demandCsvFields.join(','),...rows.map(([region,role,scenario,tag,question]) =>
      ['2026-W44',region,'网站',role,'LED 商显演练',scenario,tag,question,'未知'].join(','))].join('\n');
    await importDemandCsv({csv},actor);
  }
  const topics = chipshowSemrushBaselineTopics();
  await sql.begin(async tx => {
    // The documented baseline includes unknown volumes. Keep them null in this imported snapshot.
    const batchId = 'live-semrush-us-20261017';
    const [batch] = await tx`INSERT INTO studio_import_batches(id,kind,row_count,created_by)
      VALUES(${batchId},'semrush',${topics.length},${actor}) ON CONFLICT DO NOTHING RETURNING id`;
    for (const [i,{signal:s,title}] of topics.entries()) {
      if (batch) await tx`INSERT INTO studio_search_signals(id,batch_id,record)
        VALUES(${'live-search-'+(i+1)},${batchId},${tx.json(s)})`;
      const id = 'live-question-'+(i+1), tutorial = i === 3;
      const document = questionSchema.parse({question:title,question_en:'Which procurement conditions apply to '+s.query+'?',
        roles:[roles[[0,2,3,0,2,1][i]!]!],scenario:['户外招牌','户外媒体','公路交通','实机调试','沿海箱体','室内商显'][i],
        dimension:['费用','费用','场景','控制软件','维护','部件'][i],existing_url:i === 0 ? cabinetUrl : i < 3 ? s.page : '',
        keywords:[s.query],keywords_en:[s.query],keywords_zh:[['电费','招牌报价','交通情报板','实机步骤','水损','封装'][i]!],
        content_type:tutorial?'tutorial':'explainer',requires_first_party:tutorial,demand_evidence:[{type:'semrush',reference:s.period}]});
      await tx`INSERT INTO studio_questions(id,document,created_by,updated_by) VALUES(${id},${tx.json(document)},${actor},${actor}) ON CONFLICT DO NOTHING`;
      if (![0,3,5].includes(i)) continue;
      const key = 'live-recommendation-'+(i+1);
      const doc = {key,trigger:'C',question_id:id,article_id:null,article_revision:null,title,change:'Semrush US 研究快照 · '+s.query,
        evidence:[{url:s.page,date:null,revision:null,query:s.query}],reason:'按买家问题补齐采购与项目验收材料。',
        action:i===0?'update_page':tutorial?'new_tutorial':'new_explainer',channels:['blog','social'],existing_url:document.existing_url,
        requires_first_party:tutorial,needs_material:i!==0,demand_mentions:0,priority:3};
      await tx`INSERT INTO studio_recommendations(id,input_key,question_id,document,updated_by)
        VALUES(${key},${key},${id},${tx.json(doc)},${actor}) ON CONFLICT DO NOTHING`;
    }
    await tx`INSERT INTO settings(key,value,updated_by) VALUES('studio.recommendations.weekly_limit','8',${actor}),
      ('studio.recommendations.lookback_days','30',${actor}) ON CONFLICT DO NOTHING`;
  });
}

async function seedReceipts(tx:Tx, taskId:string, draftId:string) {
  const blocked = 'task-live-blocked-demo';
  await tx`INSERT INTO studio_tasks(id,request,state,created_by) SELECT ${blocked},
    jsonb_set(request-'editorial_plan','{task_id}',to_jsonb(${blocked}::text)),'blocked',${actor} FROM studio_tasks WHERE id=${taskId} ON CONFLICT DO NOTHING`;
  const rows = [
    ['exclusive','studio_revision','studio-draft:'+draftId+':rev-1','0.420000','CNY','actual','received'],
    ['sharedTask','studio_editorial','studio-task:'+taskId,'1.200000','CNY','actual','received'],
    ['sharedPitch','studio_prepare','studio-pitch:live-recommendation-1:v1','0.080000','CNY','estimated','received'],
    ['unverified','studio_fragment','studio-draft:'+draftId+':frag-1',null,null,null,'unknown'],
    ['orphan','studio_editorial','studio-task:'+blocked,'0.310000','CNY','actual','failed'],
    ['nonStudioPipeline','editorial_analyze','art-live-receiver-map','0.015000','USD','actual','received'],
  ] as const;
  for (const [key,purpose,subject,cost,currency,basis,status] of rows) {
    const [receipt] = await tx`INSERT INTO receipts(logical_key,service,purpose,subject,origin,status,cost,currency,cost_basis,attempts)
      VALUES(${'live-demo:'+key},'local-example',${purpose},${subject},'imported',${status},${cost},${currency},${basis},1)
      ON CONFLICT (logical_key) DO NOTHING RETURNING id`;
    if (receipt) await tx`INSERT INTO receipt_attempts(receipt_id,attempt,service,origin,status,cost,currency,cost_basis,finished_at)
      VALUES(${receipt.id},1,'local-example','imported',${status},${cost},${currency},${basis},now())`;
  }
}

try {
  assertLocalEnvironment();
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.live_seed.v2'))`;
    if ((await tx`SELECT 1 FROM settings WHERE key='studio.live_seed.v2'`).length) {
      console.log('Local workspace already seeded.'); return;
    }
    await seedIndustrySources();
    await seedMaterials();
    await seedPlanning();
    const {taskId,draftId} = await seedEditorial();
    await releaseMaterials();
    await seedReceipts(tx,taskId,draftId);
    await tx`INSERT INTO settings(key,value,updated_by) VALUES('studio.live_seed.v2',${tx.json({taskId,draftId})},${actor})`;
    await audit(actor,'studio.live_workspace.seed','studio-live:workspace',null,null,{taskId,draftId},{db:tx});
    console.log('Local workspace seeded. Approved draft: /admin/studio/drafts/'+draftId);
  });
} finally { await closeDb(); }
