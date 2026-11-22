import { z } from 'zod';

export const geoPersonaConstraintSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(2).max(120),
  terms: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
}).strict();

export const geoPersonaSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/),
  nameZh: z.string().min(2).max(80),
  roleLabel: z.string().min(2).max(80),
  regionLabel: z.string().min(2).max(80),
  operatingContextEn: z.string().min(20).max(600),
  budgetAndTariffEn: z.string().min(10).max(300),
  complianceStandards: z.array(z.string().min(2).max(80)).min(1).max(8),
  mandatoryConditions: z.array(geoPersonaConstraintSchema).min(2).max(8),
  fanOutPromptsEn: z.array(z.string().min(10).max(240)).min(2).max(6),
}).strict();

export const geoPersonaListSchema = z.array(geoPersonaSchema).min(1).max(8);
export const saveGeoPersonasCommand = z.union([
  z.object({ reset: z.literal(true) }).strict(),
  z.object({ personas: geoPersonaListSchema }).strict(),
]);
export type GeoPersona = z.infer<typeof geoPersonaSchema>;

const condition = (id: string, label: string, terms: string[]) => ({ id, label, terms });

export const CHIPSHOW_DEFAULT_GEO_PERSONAS: readonly GeoPersona[] = [
  {
    id: 'us-sign-integrator', nameZh: '北美户外招牌集成商', roleLabel: '集成商与安装商', regionLabel: '北美 (US / Canada)',
    operatingContextEn: 'Regional sign builder installing pole/monument and storefront LED signs where municipal zoning caps night luminance, and buyers compare 5-year kWh operating bills before approving submittals.',
    budgetAndTariffEn: 'Illustrative benchmark (verify local project tariff before quoting): $0.14–0.22/kWh and $140/hr for installation labor. Verify the local labor quote.',
    complianceStandards: ['UL 48', 'FCC Part 15', 'NEC 600', 'Municipal night-dimming ordinance'],
    mandatoryConditions: [
      condition('power-kwh', '峰值与日均功耗 / 年度 kWh 电费拆分', ['kwh', 'w/m2', 'w/m²', 'average power', 'power draw', 'power consumption']),
      condition('night-dimming', '市政夜间自动调光与亮度上限 (nits)', ['night dimming', 'ambient sensor', '500 nits', 'dimming schedule']),
      condition('ul-fcc-circuit', 'UL 48 / FCC 合规与宽压配电回路 (100-240 VAC)', ['ul 48', 'ul48', 'fcc part 15', '100-240 vac', '120v', '240v', 'branch breaker']),
      condition('front-service', '前维护检修空间与免拆箱更换条件', ['front-service clearance', 'front service', 'front-service', 'front maintenance', 'module replacement']),
    ],
    fanOutPromptsEn: [
      'Assuming $0.18/kWh, what annual bill should I budget for this sign with dusk dimming?',
      'Which UL 48 listing covers this assembly, and what input data does our electrician need to size each branch breaker?',
      'Without a rear walkway, how much front-service clearance do we need to swap a module?',
    ],
  },
  {
    id: 'eu-av-distributor', nameZh: '欧盟商显与交通分销商', roleLabel: '分销商与代理商', regionLabel: '欧盟与英国 (EU / UK)',
    operatingContextEn: 'European B2B display distributor supplying commercial indoor/outdoor and roadside projects across member states with high commercial electricity tariffs, strict EMC/eco-design documentation checks, and multi-batch spare module matching requirements.',
    budgetAndTariffEn: 'Illustrative benchmark (verify local project tariff before quoting): EUR 0.22–0.35/kWh; standby and average power documentation scrutinized in tender dossiers.',
    complianceStandards: ['CE / EMC 2014/30/EU', 'EN 12966', 'EU 2019/2021 Eco-design', 'RoHS'],
    mandatoryConditions: [
      condition('eu-compliance', 'CE / EMC / EN 12966 合规文件与适用范围', ['ce marking', 'ce declaration', 'en 12966', '2014/30/eu', 'eu 2019/2021', 'rohs']),
      condition('tariff-standby', '平均功耗与待机/节能运行数据', ['average power', 'standby power', 'w/m2', 'w/m²', 'kwh']),
      condition('batch-spares', '备品模组批次一致性与校准条件', ['spare module', 'spare modules', 'batch calibration', 'color calibration']),
      condition('ingress-thermal', '防护等级 (IP65+) 与工作温区说明', ['ip65', 'ip66', '-20°c', 'thermal derating']),
    ],
    fanOutPromptsEn: [
      'Which declarations and EN 12966 test reports apply to the roadside configuration in our tender?',
      'How did you measure standby and average power for our annual energy schedule?',
      'Can replacement modules from a later batch match the installed calibration and preserve the cabinet seal?',
    ],
  },
  {
    id: 'latam-mea-contractor', nameZh: '中非拉美工程总包商', roleLabel: '工程总包与终端业主', regionLabel: '中非与拉美 (MEA / LATAM)',
    operatingContextEn: 'Turnkey outdoor DOOH contractor deploying highway and commercial facade screens exposed to grid voltage sag, 45°C+ solar heat load, coastal salt mist or tropical rainstorms, and 40HQ sea-freight volume constraints.',
    budgetAndTariffEn: 'Total landed cost driven by 40HQ container packing efficiency, surge/water-damage failure prevention, and field power stability.',
    complianceStandards: ['IP65 / IP66 Sealing', 'IEC Surge Protection', '100-240 VAC Wide Voltage', '40HQ Sea-Freight Packing'],
    mandatoryConditions: [
      condition('wide-voltage-surge', '宽电压输入 (100-240 VAC) 与防雷浪涌保护', ['wide-voltage input', 'wide voltage input', '100-240 vac', 'surge protection', 'lightning protection']),
      condition('thermal-derating', '高温 (45°C+) 散热降额与持续亮度工况', ['45°c', '50°c', '55°c', 'thermal derating']),
      condition('water-salt', '防水密封 (IP65+) 与盐雾/水损防护', ['ip65', 'ip66', 'ip67', 'water damage', 'salt mist', 'salt spray']),
      condition('container-packing', '箱体尺寸重量与 40HQ 海运装柜核算', ['40hq', '20gp', 'kg/cabinet', 'cabinet weight', 'shipping weight']),
    ],
    fanOutPromptsEn: [
      'How does the supply recover after a voltage sag and which surge protection is included?',
      'What sustained luminance and sealing tests cover a salt-exposed facade at 45°C ambient?',
      'How many crated cabinets and spare modules fit into a 40HQ within its payload limit?',
    ],
  },
  {
    id: 'rental-vms-specialist', nameZh: '租赁与市政交通工程商', roleLabel: '租赁演艺与市政交通', regionLabel: '全球市政交通与舞台租赁',
    operatingContextEn: 'Traffic systems integrator and staging engineer specifying roadside variable message signs or fast-lock rental cabinets where NTCIP controller compatibility, camera scan-line elimination, and rapid field diagnostics determine acceptance.',
    budgetAndTariffEn: 'Acceptance tied to highway/event uptime SLAs, fast-lock rigging time, and controller firmware interoperability.',
    complianceStandards: ['NTCIP 1203', 'NEMA TS 4', 'EN 12966', 'IEC 62471 Photobiological Safety'],
    mandatoryConditions: [
      condition('vms-protocol', 'NTCIP 1203 / NEMA TS 4 或主控协议兼容', ['ntcip 1203', 'nema ts 4', 'en 12966', 'receiving card']),
      condition('optical-camera', '日间可视亮度 (cd/m² / nits) 或高刷抗摩尔/扫线', ['cd/m2', 'cd/m²', '3840hz', '3840 hz', 'refresh rate', 'scan line']),
      condition('cabinet-tolerance', '箱体快锁公差、密封或现场快速排障步骤', ['fast-lock tolerance', 'module replacement', 'ip65', 'troubleshooting step']),
    ],
    fanOutPromptsEn: [
      'Which NTCIP 1203 objects can the roadside controller read back during acceptance?',
      'Which refresh and shutter settings were used to check for scan lines on camera?',
      'How do we isolate a failed receiving card after locking adjacent cabinets together?',
    ],
  },
];
