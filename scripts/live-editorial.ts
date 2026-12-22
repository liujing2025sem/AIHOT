import sharp from 'sharp';
import { sql } from '@aihot/backend/db';
import { createStudioTask, exportStudioTask, receiveStudioTask, reviewStudioDraft, studioDraft } from '@aihot/backend/studio/studio';
import { confirmStudioDelivery, selectStudioCover, studioCovers, uploadStudioCover } from '@aihot/backend/studio/studio-covers';
import { deriveStudioSocial, listStudioSocial, reviewStudioSocial } from '@aihot/backend/admin/studio-social';
import type { Packet } from '@aihot/contracts/studio-handoff';
import { cabinetId, cabinetUrl, powerEvidence, vmsEvidence, vmsId } from './live-materials.ts';

export const actor = 'chipshow-local-demo';
export const adoptedCard = 'live-recommendation-1';
const figureAlt = 'Two horizontal bars compare peak daytime power with dimmed night operation per square meter';
const powerBody = [
  'According to the example cabinet schedule, peak power is 380 W/m2 at 10000 nits and night operation draws 135 W/m2 at 500 nits. Size the electrical service for the peak load, then calculate annual kWh separately for each operating period. Before submitting the sign drawing, confirm front-service access, the local night dimming schedule and the applicable electrical listing for the finished assembly.',
  '## How much electricity will the sign use?',
  '| Operating period | Display luminance | Input power per square meter |\n| --- | --- | --- |\n| Day design peak | 10000 nits | 380 W/m2 |\n| Dimmed night example | 500 nits | 135 W/m2 |',
  '1. Multiply the active area by the watts per square meter for each period.\n2. Multiply by scheduled hours and divide by one thousand to obtain kWh.\n3. Add auxiliary loads and apply the local tariff to the annual total.',
  '## What belongs in the electrical submittal?',
  '- Compare the 100-240 VAC input range with the available branch supply.\n- Request the applicable UL 48 and FCC Part 15 documentation for the specified assembly.\n- Check the 65 mm front-service envelope against the removal path on the cabinet drawing.',
  'Night dimming depends on the ambient sensor and the permitted luminance at the site. Capture the transition during commissioning and keep the meter reading with the approved operating schedule.',
  '[Example cabinet schedule](' + cabinetUrl + ')',
].join('\n\n');

function draftDocument(a: Packet['articles'][number]) {
  const power = a.binding.article_id === cabinetId;
  const quotes = power ? powerEvidence : vmsEvidence;
  return {
    source:a.binding, title_en:power ? 'Outdoor LED Sign Power Consumption and Night Dimming Guide' : 'Highway VMS Luminance and NTCIP 1203 Cabinet Verification',
    title_zh:power ? '户外招牌峰值供电与夜间调光核算' : '交通情报板的消息回读与日夜亮度验收',
    review_zh:power ? '演练样稿。按原页区分白天峰值与夜间运行功耗，全年能耗还需要现场亮灯时段与有效面积。电气文件和检修空间按实际安装图核对。'
      : '演练样稿。回读控制器消息，再比对屏面文字与传感器切换后的亮度，工程人员需确认验收环境。',
    body_en:power ? powerBody : [
      'Verify the NTCIP 1203 message readback before accepting a highway sign. A successful write at the control center confirms only part of the path. Observe the face from the planned viewing position and record the cabinet identifier, controller firmware and ambient sensor state so that another crew can repeat the test.',
      '## Which records belong in the field log?',
      '| Test | Observation | Record |\n| --- | --- | --- |\n| Message activation | Visible text and line breaks | Controller readback |\n| Dusk transition | Luminance at the same angle | Sensor state and meter reading |',
      '## How should a crew verify the cabinet?',
      '1. Load the agreed test message and record its identifier.\n2. Compare the controller readback with the sign face.\n3. Repeat the check after a restart and retain the photos with the acceptance record.',
      'Before closing the panel, check that the maintenance switch is back in its normal position. Document any difference between the agency acceptance plan and the supported message objects.',
      '[Commissioning reference](' + a.binding.url + ')',
    ].join('\n\n'),
    evidence:quotes.map((quote,i) => ({claim:(power ? ['Day and night design loads','Input range and access envelope'] : ['Controller readback','Repeat optical measurement'])[i],quote})),
    figures:power ? [{template:'bar-compare',params:{unit:'W/m2',items:[{label:'Day',value:380},{label:'Night',value:135}]},
      alt_en:figureAlt,caption_en:'Source: example cabinet schedule. Input load per square meter at each luminance setting.',fact_ids:['e1']}] : [],
    questions_zh:[power ? '已按项目当地时段与商业电价核对试算条件吗？' : '现场照片与消息回读使用了同一控制器配置吗？'],
    keyword_hypothesis:power ? 'outdoor LED sign power consumption' : 'variable message sign commissioning',
    meta_description_en:power ? 'Size the sign supply for peak demand, calculate annual energy by dimming period and check the service envelope before submitting cabinet drawings.'
      : 'Compare message readback, observed line breaks and night sensor response when commissioning a roadside variable message sign cabinet.',
  };
}

async function cover(id:string, version:number) {
  let state = (await studioCovers(id))!;
  if (!state.candidates.length) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675"><rect width="1200" height="675" fill="#112d36"/>'
      + '<g fill="#f4fbf9" font-family="Arial"><text x="76" y="110" font-size="48">Outdoor sign design loads</text>'
      + '<text x="76" y="208" font-size="30">Day / 380 W/m²</text><text x="76" y="390" font-size="30">Night / 135 W/m²</text>'
      + '<text x="76" y="587" font-size="24">Example cabinet schedule · input power per square meter</text></g>'
      + '<path d="M76 240h950v70H76z" fill="#77d6b9"/><path d="M76 422h337.5v70H76z" fill="#aacfe9"/></svg>';
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    state = (await uploadStudioCover(id,{version,revision:state.revision,fileName:'cabinet-design-loads.png',
      dataUrl:'data:image/png;base64,'+png.toString('base64'),alt_en:figureAlt,caption_en:'Peak and dimmed cabinet input loads for the example schedule.'},actor))!;
  }
  if (!state.selectedHash) state = (await selectStudioCover(id,{version,revision:state.revision,hash:state.candidates[0]!.hash},actor))!;
  if (!state.confirmed) await confirmStudioDelivery(id,{version,revision:state.revision},actor);
}

const confirmations = (items: {confirmable:boolean; id:string; fingerprint:string}[]) =>
  items.filter(i => i.confirmable).map(i => ({issueId:i.id,fingerprint:i.fingerprint}));

export async function seedEditorial() {
  const taskId = await sql.begin(async tx => {
    const [card] = await tx`SELECT task_id,question_id,document FROM studio_recommendations WHERE id=${adoptedCard} FOR UPDATE`;
    if (card.task_id) return String(card.task_id);
    const task = await createStudioTask({article_ids:[cabinetId,vmsId],writing:{site:'chipshow.com',target_url:cabinetUrl,page_type:'Choose Guides'},
      planning_context:{card_id:adoptedCard,question_id:card.question_id,action:'update_page',question:card.document.title,
        existing_url:cabinetUrl,requires_first_party:false}},actor,tx);
    await tx`UPDATE studio_recommendations SET task_id=${task.id},status='adopted',updated_by=${actor} WHERE id=${adoptedCard}`;
    return task.id;
  });
  const [task] = await sql`SELECT state FROM studio_tasks WHERE id=${taskId}`;
  if (task.state !== 'received') {
    const {request} = (await exportStudioTask(taskId))!;
    const result = await receiveStudioTask(taskId,{task_id:taskId,run_id:'local-example',producer:{agent_id:actor,model:null,input_files:['request.json']},
      decisions:request.articles.map(a => ({article_id:a.binding.article_id,decision:'KEEP',reason_zh:'逐项核对现场验收工况。'})),
      drafts:request.articles.map(draftDocument)},actor);
    if (result?.state !== 'received') throw Error('Draft reception blocked: '+JSON.stringify(result?.gate?.findings));
  }
  const drafts = await sql`SELECT id,article_id FROM studio_drafts WHERE task_id=${taskId}`;
  for (const d of drafts) {
    let row = (await studioDraft(d.id))!;
    if (row.status === 'draft') {
      await reviewStudioDraft(d.id,{version:row.version,action:'submit'},actor);
      row = (await studioDraft(d.id))!;
    }
    if (d.article_id !== cabinetId) continue;
    if (row.status === 'in_review') {
      await reviewStudioDraft(d.id,{version:row.version,action:'approve',english_reviewed:true,
        confirmations:confirmations(row.issues.items),note:'本地演练，核对来源与适用条件。'},actor);
      row = (await studioDraft(d.id))!;
    }
    await cover(d.id,row.version);
    const posts = await listStudioSocial(d.id);
    for (const platform of ['linkedin','facebook']) {
      const post = posts.find(p => p.document.platform === platform && p.created_by === actor)
        ?? await deriveStudioSocial({draft_id:d.id,platform,language:'en',blog_url:cabinetUrl},actor);
      if (platform === 'linkedin' && post.status === 'draft' && post.updated_by === actor) {
        await reviewStudioSocial(post.id,{action:'approve',version:post.version,confirmations:confirmations(post.issues.items)},actor);
      }
    }
  }
  return {taskId,draftId:String(drafts.find(d => d.article_id === cabinetId)!.id)};
}
