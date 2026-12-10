import type { ChipshowReleaseKey } from '@aihot/contracts/chipshow-sites';

export const siteNames = { GLOBAL: '全球站', US: '美国站', EU: '欧洲站' } satisfies Record<ChipshowReleaseKey, string>;
export const jurisdictions = { GLOBAL: '全球通用', US: '美国', EU: '欧盟', UK: '英国' };
export const licenseNames = { GLOBAL_WEB: '全球站网页', US_WEB: '美国站网页', EU_WEB: '欧洲站网页', US_EU_WEB: '美欧站网页', INTERNAL_ONLY: '仅限内部使用' };

const reasons: Record<string, string> = {
  CJK: '英文稿中含待核对的中日韩文字。', COMPETITOR: '请核对跨品牌引用。',
  QUARANTINED_PATENT: '请移除受限的专利或素材引用。', EMAIL: '请核对并移除非公开邮箱。', PHONE: '请核对并移除私人联系方式。',
  CRM_ID: '稿件中含客户记录编号。', IBAN: '请移除银行账户资料。', OBSOLETE_VOLTAGE: '请复核电压口径。',
  ZERO_DB: '请核对声压测量依据。', INTERNAL_TOKEN: '请将内部记录标记替换为可公开表述。', WWW_EU: '请使用欧洲站的正式域名。',
  DRAFT_MISSING: '找不到所选稿件，请重新选择。', DRAFT_VERSION: '稿件已更新，请核对当前版本。',
  INTERLOCK_REVIEW_MISSING: '请先为本版草稿绑定工程审查记录。', INVALID_DRAFT_DOCUMENT: '请补全稿件和审查记录。',
  DELIVERY_MODE: '请在手动交付模式下核对。', DRAFT_SITE_URL: '目标网址与审查记录不一致。',
  ARTIFACT_MISSING: '请关联已审查的交付版本。', ARTIFACT_VERSION: '稿件内容与签核版本不一致。',
  WORK_ITEM_BLOCKED: '项目有待解决的阻塞项。', WORK_ITEM_DERAILED: '项目已暂停，请复核变更。',
  SITE_URL: '正式网址与站点不匹配。', SITE_OWNERSHIP_CONFLICT: '当前稿件不属于所选站点。',
  PROJECT_SCOPE_MISSING: '请注明内容范围和项目法域。', REGION_TEXT: '请核对正文使用的地区标准。',
  TOPIC_BRIDGE_MISSING: '请关联买家问题及其来源。', TOPIC_BRIDGE_SITE: '买家问题与稿件的站点归属不一致。',
  TOPIC_BRIDGE_STATUS: '买家问题尚待审查。', TOPIC_BRIDGE_READONLY: '题库来源快照待核实。',
  TOPIC_BRIDGE_SIGNAL_SCOPE: '该线索仅限选题，请补充事实出处。', CSM_SOVEREIGNTY_BLOCKED: '链接或模板涉及独立站点的受保护范围。',
  FIGURE_ADOPTION: '采用的配图版本待确认。', FIGURE_LINEAGE: '请核对配图与原图的对应关系。',
  FIGURE_JPG_MISSING: '采用的配图文件缺失。', FIGURE_JPG_HASH: '配图文件与审查版本不一致。',
  MEDIA_LICENSE_SCOPE: '图像授权未覆盖此站点。', MEDIA_DUAL_HASH: '配图的原件或衍生文件校验值不完整。',
  MEDIA_EXIF_NOT_STRIPPED: '请清除图像中的私有拍摄信息。', MEDIA_F7_OCR_CJK: '配图含有待复核的中日韩文字。',
  MEDIA_LINEAGE_MISSING: '请补充配图来源。', MEDIA_QUARANTINED: '图片已被隔离，请更换已授权素材。',
  MEDIA_REGION: '配图地区不符。', MEDIA_SITE_URL: '配图网址归属待核对。', MEDIA_VMS_MISUSE: '请核对交通信息屏素材的使用范围。',
  HREFLANG_INTENT_MISMATCH: '各语言页面回答的问题不一致。', HREFLANG_INVALID_LOCALE: '地区语言标识无效。',
  HREFLANG_INVALID_X_DEFAULT: '默认语言页不唯一。', HREFLANG_MISSING_RETURN: '地区页面缺少返回对方的链接。',
  HREFLANG_MISSING_SELF: '语言版本清单缺少本页。', RELATED_LINK_MISSING: '请补充相关页面或语言版本。',
  RELATED_LINK_SITE: '关联网址不属于目标站点。', RELATED_LINK_CLAIM: '关联链接含有待核实的说明。',
  PUBLIC_DRAFT_URL: '正文含有预览网址，请换为正式链接。', PUBLIC_HEADLINE: '标题或摘要含有待核实的声明。',
  DIRECT_ANSWER: '请用 45–60 个英文词在首段直接回答问题。', ENGINEERING_BASIS: '工程依据需要签核。',
  ENGINEERING_BASIS_PLACEMENT: '请将地区工程前提归入工程说明。', COMMERCIAL_DISCLAIMER: '请调整影响正文阅读的免责套话。',
  WAREHOUSE_STOCK: '库存声明需要与可售记录核对。', CLAIM_BINDING: '请为技术声明关联已核实的依据。',
  CLAIM_CITATION: '请在正文中引用可公开核验的出处。', CLAIM_INVENTORY: '声明清单与当前正文不一致。',
  CLAIM_REGION: '声明依据不适用于这个地区。', CLAIM_SITE: '声明与所选站点不符。', CLAIM_TEXT: '正文与已审查的技术声明不一致。',
  KB_HEALTH: '资料库校验尚未通过。', READABILITY: '请核对正文可读性。', SEO_SCORE: '结构得分未达交付要求。',
  CONVERSION: '请补充采购方继续评估所需的材料。', JSON_LD: '结构化数据格式待修复。', FAQ_PARITY: '问答正文与结构化标记不一致。',
  RICH_FIELDS: '结构化数据缺少必要字段。', VMS_STANDARD_MISUSE: '交通信息屏标准的适用范围待核对。',
  'Connector configuration or energized servicing needs signed physical evidence.': '接线配置或带电检修说明需要签署的工程依据。',
  'The service dimension needs a signed measurement for this configuration.': '请补充此配置的已签核检修尺寸实测记录。',
  'Front extraction needs sign-off for the specified cabinet and frame.': '请核对此箱体和框架的前拆条件并签核。',
  'Servicing or component-replacement claims need signed physical evidence.': '检修或部件更换说明需要签署的工程依据。',
};

export function preflightReason(code: string): string {
  const entry = /^LLMS_(MISSING_)?(GLOBAL|US|EU)(?:_(.+))?$/.exec(code);
  if (entry) {
    const site = siteNames[entry[2] as ChipshowReleaseKey];
    return entry[1] ? site + '缺少机器可读的页面索引。' : site + '的页面索引需复核。' + preflightReason(entry[3]);
  }
  return reasons[code] ?? '此项审查未通过。请下载核对记录查看原始依据。';
}
