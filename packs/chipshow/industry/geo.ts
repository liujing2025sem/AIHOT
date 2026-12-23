import type { ActivePackManifest } from '@aihot/contracts/industry-pack';
import type { GeoProfile } from '../../../industry/profile.ts';

export function geoFor(pack: ActivePackManifest, roles: readonly string[]): GeoProfile {
  const kb = pack.slot4Editorial.kbSyncLabels;
  const own = pack.slot1Identity.primaryCanonicalOrigin;
  if (!own) throw new Error('Configured GEO examples require an owned website');
  const ownRoot = own.replace(/\/$/, '') + '/', competitor = 'https://example.org/';
  const seeds = pack.slot2Strategy.baselineSeedSamples;
  const sample = '[基线样本 2026-10/11]';
  const snapshot = '[Semrush 调研快照 2026-10-17]';
  return {
    questions: {
      defend_lead: {role: roles[3], scenario: '交通与户外 DOOH', dimension: '场景', term: '交通诱导屏', english: 'traffic sign'},
      direct_tutorial: {tutorial: true, role: roles[0], scenario: '控制系统实机调试', dimension: '控制软件', term: '控制软件', english: 'receiving card'},
      blue_ocean: {role: roles[2], scenario: '户外招牌运营与合规', dimension: '费用', term: '运营工况', english: 'operating conditions'},
      component_selection: {role: roles[1], scenario: '商显器件与选型', dimension: '部件', term: '器件选型', english: 'display components'},
    },
    productChecks: [
      kb.cmaxCabinet, kb.cmaxWeight, '前维护与包装', '会议屏控制器搭配', kb.cslimPower,
      kb.cslimBrightness, '美国项目供电', '商业显示与道路信息屏边界', 'C-FIT 系列型号', kb.csmartScope,
      '安装净重与运输毛重', '额定功率和能耗情景', '前后防护与检修', '美国合规材料', '欧洲合规材料',
      '区域交期与库存', '节假日排产', '老化测试与同批备件', '质保和报价响应', '调光与户外产品范围',
    ],
    graphics: [
      { id: 'cabinet_fit', name: '整箱适配', site: 'global', fields: ['开口尺寸（m）', '单箱尺寸（mm）'] },
      { id: 'port_load', name: pack.slot4Editorial.controllerVersionCheck.portCardLabel, site: 'global', fields: ['控制器版本', '单箱分辨率（px）', '整墙箱数', '每口像素上限（px）', '位深（bit）', '帧率（Hz）'] },
      { id: 'us_power', name: '场地与型号供电对照', site: 'us', fields: ['美国场地供电', '型号额定输入'] },
      { id: 'eu_scope', name: '商业项目适用范围', site: 'eu', fields: ['商用场景', '欧盟项目范围'] },
    ],
    baseline: {
      label: snapshot,
      period: '2026-10-17 US ' + snapshot,
      topics: [
        ['digital billboard annual operating costs breakdown', ownRoot, 31, 720, '户外广告牌怎样按功耗和电价拆分年度运营成本？', true],
        ['led billboard cost', ownRoot, 5, null, '户外广告牌采购报价应包含哪些项目？', false],
        ['variable message sign', ownRoot, 4, 320, '交通 VMS 要核对哪些显示与验收条件？', false],
        [seeds.semrushSeedQuery, competitor, 1, null, seeds.semrushSeedQuestionZh, true],
        ['led screen water damage', competitor, 9, 880, '户外显示屏出现水损时要核对哪些防护条件？', false],
        [seeds.semrushTopicQuery, competitor, 17, 260, '封装选型怎样匹配观看距离和检修条件？', false],
      ],
      inquiryRows: [
        ['北美',roles[0],'户外招牌','前维护','安装前要预留多大检修空间？'],
        ['欧洲',roles[3],'交通 VMS','合规','诱导屏验收要核对哪些标准？'],
        ['中非拉美',roles[1],'户外 DOOH','海运','装柜前要核对哪些箱体尺寸？'],
        ['亚太',roles[0],'控制室与舞台','控制软件','怎样核对接收卡与软件版本？'],
        ['北美',roles[2],'户外招牌','电费','怎样按亮灯时段试算电费？'],
        ['欧洲',roles[2],'户外 DOOH','夜间亮度','怎样核对夜间调光条件？'],
      ].map(([region,role,scenario,tag,q]) =>
        ['2026-W44',region,'未知',role,'LED 显示屏 ' + sample,scenario,tag,sample + ' ' + q,'未知'].join(',')),
    },
  };
}
