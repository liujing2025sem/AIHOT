import { randomUUID } from 'node:crypto';
import { upsertMaterial } from '@aihot/backend/content/materials';
import { sql } from '@aihot/backend/db';
import { computeHotRanking } from '@aihot/backend/events/hot';
import { publishArticle } from '@aihot/backend/publication/publish';
import { piiCode } from '@aihot/backend/studio/studio-demand-csv';

export const cabinetId = 'art-chipshow-6098-cabinet';
export const clearanceId = 'art-chipshow-6098-clearance';
export const cabinetUrl = 'https://www.chipshow.com/blog/outdoor-led-power-guide/';
export const clearanceUrl = 'https://www.chipshow.com/blog/led-cabinet-service-clearance-6098/';
export const powerEvidence = [
  'Day: 380 W/m2 at 10000 nits. Night: 135 W/m2 at 500 nits.',
  'The sample drawing shows 65 mm of front-service clearance and a 100-240 VAC input.',
];
export const vmsEvidence = [
  'Record the NTCIP 1203 message readback before disconnecting the local test terminal.',
  'Repeat the luminance reading after the ambient sensor switches the display to its night setting.',
];

type Article = {key:string; source:string; entity:string; url:string; title:string; zh:string; summary:string; body:string;
  category:string; tags:string[]; story?:number};
const articles: Article[] = [
  {key:'receiver-map', source:'NovaStar', entity:'novastar', url:'https://www.novastar.tech/support/',
    title:'Receiving card mapping after a module swap', zh:'接收卡换板后怎样复查箱体映射',
    summary:'用单色测试帧核对模组地址、走线方向与备份文件，区分控制端映射错误和接插件错位。',
    body:'Before changing a receiving card, save the working cabinet map and mark the first data input on the wiring diagram. Send a single illuminated tile around the perimeter and compare its physical position with the logical address. A mirrored row can indicate the wrong cable order even when the signal indicator is green. Keep the known-good configuration alongside the replacement card record. Repeat the test from the redundant input and photograph the final pattern for the service handover.',
    category:'control-software', tags:['LED控制系统','LED安装维护'], story:0},
  {key:'scan-driver', source:'Macroblock', entity:'macroblock', url:'https://www.mblock.com.tw/en/news',
    title:'Driver scan timing under a gray ramp', zh:'灰阶斜坡测试区分驱动扫描与相机快门条纹',
    summary:'同一测试图依次改变快门和驱动设置，记录暗部台阶及条纹位置，保留可复查的对照条件。',
    body:'A gray ramp reveals low-level steps that disappear in a full-white screenshot. Lock camera exposure and repeat the capture with a second shutter interval before changing any drive register. Record the scan ratio, row order, current setting and bit depth for each pass. Banding that moves only with shutter timing belongs in the camera acceptance record. A stationary error at the same module boundary calls for an electrical check at the driver board instead.',
    category:'components-ics',tags:['LED驱动IC','LED控制系统'],story:0},
  {key:'bin-match', source:'Nationstar',entity:'nationstar',url:'https://www.nationstar.com/',
    title:'Outdoor package binning for spare modules',zh:'户外备件换批前核对灯珠分档',
    summary:'记录色坐标分档和校准系数，分别检查正视与斜视色差，防止把同一订货型号当作同一批次。',
    body:'Store the package bin and production lot with each spare module. A common part number alone does not establish that adjacent modules will match across a large outdoor face. Set the same drive current and compare the reference white point both on axis and from the intended pedestrian angle. Keep the original calibration coefficients with the replacement record. A visual mismatch confined to off-axis views can remain after an on-axis recalibration and deserves a separate acceptance decision.',
    category:'components-ics',tags:['LED封装','户外LED显示'],story:1},
  {key:'gasket-check',source:'Kinglight',entity:'kinglight',url:'https://en.kinglight.com/category/blog/news',
    title:'Gasket inspection after changing an outdoor module',zh:'户外模组拆装后怎样检查密封压痕',
    summary:'用压痕连续性定位角部翘起，检查排水路径后再通电，建立换件前后照片记录。',
    body:'Disconnect the affected cabinet before removing a module from its face. Dust on the gasket or an uneven latch can interrupt the compressed seal even when the front appears flush. Inspect the corners and the cable entry separately, then record the seating pattern under even lighting. Document the drain path without plugging the outlet. A component package rating alone does not establish the ingress rating of the assembled cabinet after a field repair.',
    category:'displays-projects',tags:['LED封装','LED安装维护'],story:1},
  {key:'supply-heat',source:'MEAN WELL',entity:'meanwell',url:'https://www.meanwell.com/',
    title:'Power supply derating in a sunlit enclosure',zh:'封闭箱体电源选型需核对进风温度',
    summary:'把机柜进风点与电源降额曲线对应，留存负载波形和线束温升，便于重新核算余量。',
    body:'Measure air temperature at the supply inlet after the enclosure has reached steady state. Outside air temperature alone can understate the thermal load behind a sunlit sign face. Use the curve for the exact supply variant and mounting orientation. Record output load, input voltage and fan state with the measurement. When multiple supplies share a branch, check simultaneous startup against the protective device data separately from the steady operating current.',
    category:'components-ics',tags:['LED电源','LED采购选型'],story:2},
  {key:'meter-plane',source:'DOE SSL / IES',entity:'doe-ssl',url:'https://www.energy.gov/cmei/ssl/solid-state-lighting',
    title:'Separating display luminance from incident light',zh:'现场亮度复测先分清屏面与测量平面',
    summary:'分别记录观察方向的亮度与测点照度，再按环境亮度分组复测夜间调光。',
    body:'The luminance of the emitting face and the illuminance at an observation point answer different questions. Log instrument mode, viewing angle, meter distance and ambient background before comparing two measurements. Fix the image content so that automatic brightness limiting does not change the result between readings. For a night setting, wait for the sensor delay and repeat the same reading. Preserve the meter record with the aiming diagram for a later site visit.',
    category:'displays-projects',tags:['户外LED显示','LED项目案例'],story:2},
  {key:'traffic-readback',source:'FHWA / NTCIP',entity:'ntcip',url:'https://www.ntcip.org/',
    title:'Roadside message readback during VMS commissioning',zh:'交通可变信息板验收先回读消息再测亮度',
    summary:'分别核对中心下发、控制器回读和屏面显示，保存夜间传感器切换前后的观测条件。',
    body:vmsEvidence.join(' ')+' A message accepted by the control center can still render with the wrong line breaks at the sign. Compare the requested text with the controller memory and with an observation of the face. Keep the identifier and firmware revision with the test log. The return path should be checked after a restart as well as during normal operation. Route acceptance depends on the selected object support and the agency test plan.',
    category:'displays-projects',tags:['LED控制系统','LED项目案例']},
  {key:'dusk-schedule',source:'IES',entity:'ies',url:'https://www.ies.org/standards/',
    title:'Auditing dusk transitions in a billboard energy schedule',zh:'用分时运行记录核算广告牌调光后的耗电量',
    summary:'将屏面面积、日电耗和亮灯时长逐项拆开，以现场电表复核夜间时段的预算偏差。',
    body:'Take separate meter readings before and after the dusk transition. The full-white design load is useful for the electrical schedule, while the time-weighted measured load drives the energy budget. Write down the active face area and the number of hours at each setting. A fixed cabinet fan and a player can continue drawing power while the face is dimmed. Include those auxiliary loads once and compare the calculated total with a complete billing interval.',
    category:'market-dooh',tags:['户外LED显示','LED采购选型']},
];

export const vmsId = 'art-live-traffic-readback';
const storyTitles = ['控制系统调试中的映射与扫描检查','户外显示模组换件与密封验收','户外招牌的供电与光学工况'];

export async function seedMaterials() {
  await sql.begin(async tx => {
    if ((await tx`SELECT 1 FROM settings WHERE key='studio.live_seed.materials'`).length) return;
    const stories = [];
    for (const title of storyTitles) {
      const [story] = await tx`INSERT INTO stories(public_id,title,origin) VALUES(${randomUUID()},${title},'manual') RETURNING id`;
      stories.push(story.id);
    }
    for (const [i,a] of articles.entries()) {
      const source = 'live-led-' + a.entity, id = 'art-live-' + a.key;
      const at = new Date(Date.now() - (2 + 4*i) * 3600_000);
      const body = a.body + '\n\n现场演练记录：' + a.summary;
      if (piiCode([a.title,a.zh,body].join('\n'))) throw Error('Invalid demo article ' + id);
      await tx`INSERT INTO sources(id,name,kind,tier,first_party,owner_entity_id,participation_mode,enabled,site_fulltext,syndicate_fulltext,last_ok_at)
        VALUES(${source},${a.source+' · 工程演练'},'external','T1',true,${a.entity},'editorial',false,false,false,now()) ON CONFLICT DO NOTHING`;
      await upsertMaterial({id,identityKey:id,sourceId:source,url:a.url,title:a.title,bodyText:body,bodyStatus:'ok',language:'en',
        via:'import',publishedAt:at,discoveredAt:at},tx);
      await tx`INSERT INTO analyses(article_id,input_revision,origin,relevance,category,tags,title_zh,summary_zh,reason_zh,score,selected,output)
        VALUES(${id},1,'rule','pass',${a.category},${[...a.tags,'entity:'+a.entity]},${a.zh},${a.summary},${'可用于采购验收：'+a.summary},
          ${94-i},true,${tx.json({scope:'single',itemType:'tutorial_explainer'})})`;
      await tx`UPDATE articles SET processing_state='analyzed',grouping_status='complete',grouped_at=${at} WHERE id=${id}`;
      if (a.story !== undefined) {
        const story = stories[a.story];
        const [fact] = await tx`INSERT INTO facts(public_id,story_id,title,occurred_at,manual) VALUES(${'fact-'+a.key},${story},${a.zh},${at},true) RETURNING id`;
        await tx`INSERT INTO fact_articles(fact_id,article_id,role) VALUES(${fact.id},${id},'report')`;
        await tx`INSERT INTO story_signals(story_id,article_id,participant_key,source_id,kind,observed_at)
          VALUES(${story},${id},${'owner:'+a.entity},${source},'editorial',${at})`;
        await tx`UPDATE stories SET first_report_at=least(first_report_at,${at}),latest_at=greatest(latest_at,${at}) WHERE id=${story}`;
      }
    }
    const source = 'studio-reference-pages', at = new Date(Date.now() - 90 * 86400_000);
    await tx`INSERT INTO sources(id,name,kind,tier,first_party,enabled,site_fulltext,syndicate_fulltext)
      VALUES(${source},'Chipshow 页面参考','external','T1',true,false,false,false) ON CONFLICT DO NOTHING`;
    const referenceText = 'Local design example. Compare the active face area with the electrical schedule before calculating annual energy. Separate the night setting from full-white peak load. Check the specified input range against the branch drawing and confirm which assembly the UL 48 and FCC Part 15 documents cover. Use the dimensioned access drawing to check the module removal path.';
    for (const [id,url,title,body] of [
      [cabinetId,cabinetUrl,'Outdoor sign power and night dimming',powerEvidence.join(' ')+' '+referenceText],
      [clearanceId,clearanceUrl,'6098 cabinet service clearance','For the sample installation the module lifts forward before the retaining cable is released. '+powerEvidence[1]+' Check the clearance against the tool envelope as well as the module depth. '+referenceText],
    ]) await upsertMaterial({id,identityKey:id,sourceId:source,url,title,via:'import',bodyText:body,bodyStatus:'ok',language:'en',publishedAt:at,discoveredAt:at},tx);
    await tx`INSERT INTO settings(key,value,updated_by) VALUES('studio.live_seed.materials','true','local-demo')`;
  });
}

export async function releaseMaterials() {
  const rows = await sql<{id:string; published_at:Date}[]>`SELECT id,published_at FROM articles WHERE id IN ${sql(articles.map(a=>'art-live-'+a.key))} ORDER BY published_at`;
  for (const row of rows) await publishArticle(row.id,{releasedAt:row.published_at});
  await computeHotRanking();
}
