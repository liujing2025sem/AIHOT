import { batchExamples } from './batch-examples.ts';
// Curated vocabulary and news classifiers for this pack only. Category labels live in pack.json.
import { geoFor } from './geo.ts';
import type { IndustryProfile } from '../../../industry/profile.ts';

const PLAIN_TERMS: readonly string[] = ["led", "ic", "smd", "dip", "cob", "mip", "pwm", "hdr", "vms", "dooh", "ar", "vr", "api", "ceo", "ipo"];

/** 可选的主题标签。 */
const TOPIC_TAGS = [
  "LED控制系统", "LED封装", "LED驱动IC", "LED电源", "LED箱体", "户外LED显示", "LED采购选型", "LED项目案例", "LED安装维护", "LED可靠性", "LED功耗", "租赁显示", "虚拟拍摄", "DOOH", "consumer-display", "近眼显示",
] as const;

/** 可选的实体标签（公司、机构、平台）。 */
const ENTITY_TAGS = ["Chipshow", "NovaStar", "Nationstar", "Kinglight", "Macroblock", "MEAN WELL", "Colorlight", "Chipone", "CZCL", "G-energy", "Huidu", "Daktronics", "OAAA", "LEDinside", "AMD", "NVIDIA", "Google", "Meta", "Microsoft"] as const;
/** Active extraction vocabulary; the full entity registry below also reads historic AI-industry data. */
const EDITORIAL_ENTITY_IDS = ['chipshow','novastar','nationstar','kinglight','macroblock','meanwell','colorlight','chipone','czcl','g-energy','huidu','daktronics','oaaa','ledinside','amd','nvidia','google','meta','microsoft'] as const;

/** 模型常写的近义词，统一成词表里的写法。 */
const TAG_SYNONYMS: Readonly<Record<string, string>> = {
  "教程/玩法": "教程/实践", "技巧/最佳实践": "教程/实践", "合作/生态": "行业动态", "融资/收购": "行业动态", "公司动态": "行业动态",
  合作: "行业动态", 生态: "行业动态", 融资: "行业动态", 收购: "行业动态", 投资: "行业动态", 并购: "行业动态",
  政策: "政策/监管", 监管: "政策/监管", 法规: "政策/监管", 安全: "安全/可靠性", 可靠性: "安全/可靠性",
  论文: "论文/研究", 研究: "论文/研究", paper: "论文/研究", papers: "论文/研究",
  "open-source": "开源/仓库", 开源: "开源/仓库", 仓库: "开源/仓库", repo: "开源/仓库",
  教程: "教程/实践", 玩法: "教程/实践", 指南: "教程/实践", 技巧: "教程/实践", 最佳实践: "教程/实践", 实践: "教程/实践",
  产品: "产品更新", 更新: "产品更新", 发布: "产品更新", 型号发布: "产品更新", 软件: "软件/固件", 固件: "软件/固件", 规格更新: "规格变更", 项目: "项目交付", 趋势: "现象/趋势", 现象: "现象/趋势", 观点: "行业观点",
  工程工具: "教程/实践", 行业: "行业动态", 动态: "行业动态",
  // Compatibility when replaying old structured receipts. New prompts do not offer these labels.
  模型发布: "产品更新", 大佬观点: "行业观点", "安全/对齐": "安全/可靠性", "非AI/通用工具": "其他", 非ai: "其他", "non-ai": "其他",
  诺瓦星云: "NovaStar", 国星光电: "Nationstar", 晶台光电: "Kinglight", 聚积科技: "Macroblock", 聚積科技: "Macroblock", 明纬: "MEAN WELL", 明緯: "MEAN WELL", meanwell: "MEAN WELL", 卡莱特: "Colorlight", 集创北方: "Chipone", 灰度科技: "Huidu",
};

// ── 公司与主体 ──────────────────────────────────────────────────────────────────────────

/**
 * 主体主题（公司、机构、媒体）：id → 显示名、卡片上显示的标签（null 表示只用 entity:<id> 归类）、别名。
 * aliases 给结构抽取模型看；orgNames 是这家公司发消息时开头用的组织名（公司、实验室、团队），
 * 在它自己的主题页上读者知道说的是谁，可以省去；otherNames 是公司的其他称呼（官方账号名、子品牌）。
 * 所有这些名字都用来认出说的是哪家公司，比如把事实的主体对到发布方。
 */
const ENTITIES: Record<string, { name: string; displayTag: string | null; aliases: string[]; orgNames?: string[]; otherNames?: string[] }> = {
  chipshow: { name: "Chipshow / 齐普", displayTag: null, aliases: ["Chipshow", "齐普光电", "齐普"], orgNames: ["Chipshow", "齐普光电", "齐普"] },
  novastar: { name: "NovaStar / 诺瓦星云", displayTag: null, aliases: ["NovaStar", "诺瓦星云", "诺瓦"], orgNames: ["NovaStar", "诺瓦星云", "诺瓦"] },
  nationstar: { name: "Nationstar / 国星光电", displayTag: null, aliases: ["Nationstar", "国星光电", "国星"], orgNames: ["Nationstar", "国星光电", "国星"] },
  kinglight: { name: "Kinglight / 晶台光电", displayTag: null, aliases: ["Kinglight", "晶台光电", "晶台"], orgNames: ["Kinglight", "晶台光电", "晶台"] },
  macroblock: { name: "Macroblock / 聚积科技", displayTag: null, aliases: ["Macroblock", "聚积科技", "聚積科技"], orgNames: ["Macroblock", "聚积科技", "聚積科技"] },
  meanwell: { name: "MEAN WELL / 明纬", displayTag: null, aliases: ["MEAN WELL", "MEANWELL", "明纬", "明緯"], orgNames: ["MEAN WELL", "明纬", "明緯"] },
  colorlight: { name: "Colorlight / 卡莱特", displayTag: null, aliases: ["Colorlight", "卡莱特"], orgNames: ["Colorlight", "卡莱特"] },
  chipone: { name: "Chipone / 集创北方", displayTag: null, aliases: ["Chipone", "集创北方"], orgNames: ["Chipone", "集创北方"] },
  czcl: { name: "CZCL / 创联", displayTag: null, aliases: ["CZCL", "创联"], orgNames: ["CZCL", "创联"] },
  "g-energy": { name: "G-energy / 巨能伟业", displayTag: null, aliases: ["G-energy", "巨能伟业"], orgNames: ["G-energy", "巨能伟业"] },
  huidu: { name: "Huidu / 灰度科技", displayTag: null, aliases: ["Huidu", "灰度科技"], orgNames: ["Huidu", "灰度科技"] },
  oaaa: { name: "OAAA / 户外广告协会", displayTag: null, aliases: ["OAAA"], orgNames: ["OAAA"] },
  ledinside: { name: "LEDinside / 行业媒体", displayTag: null, aliases: ["LEDinside"], orgNames: ["LEDinside"] },
  daktronics: { name: "Daktronics / 达科", displayTag: null, aliases: ["Daktronics", "达科电子"], orgNames: ["Daktronics", "达科电子"] },
  "world-labs": { name: "World Labs", displayTag: null, aliases: ["World Labs"] },
  "thinking-machines": { name: "Thinking Machines Lab", displayTag: null, aliases: ["Thinking Machines"] },
  amd: { name: "AMD", displayTag: null, aliases: ["AMD", "Advanced Micro Devices"] },
  openai: { name: "OpenAI", displayTag: "OpenAI", aliases: ["OpenAI", "ChatGPT", "Sora", "Codex", "GPT"], orgNames: ["OpenAI"], otherNames: ["OpenAI Developers"] },
  anthropic: { name: "Anthropic", displayTag: "Anthropic", aliases: ["Anthropic", "Claude"], orgNames: ["Anthropic"], otherNames: ["Claude Code"] },
  google: { name: "Google", displayTag: "Google", aliases: ["Google", "DeepMind", "Gemini", "谷歌"], orgNames: ["Google DeepMind", "Google Research", "Google", "DeepMind", "谷歌"], otherNames: ["Google AI", "Google Labs", "Google Cloud"] },
  deepseek: { name: "DeepSeek", displayTag: "DeepSeek", aliases: ["DeepSeek", "深度求索"], orgNames: ["DeepSeek", "深度求索"] },
  qwen: { name: "千问 Qwen", displayTag: null, aliases: ["Qwen", "通义", "阿里"], orgNames: ["通义千问", "通义实验室", "阿里巴巴", "阿里云", "阿里", "Qwen Team", "Qwen", "Alibaba"], otherNames: ["千问", "千问APP", "Alibaba Cloud"] },
  kimi: { name: "Kimi / 月之暗面", displayTag: null, aliases: ["Kimi", "月之暗面", "Moonshot"], orgNames: ["Moonshot AI", "月之暗面", "Kimi"] },
  minimax: { name: "MiniMax", displayTag: null, aliases: ["MiniMax", "海螺"], orgNames: ["MiniMax", "稀宇科技"] },
  zhipu: { name: "智谱 GLM", displayTag: null, aliases: ["智谱", "GLM", "Z.ai"], orgNames: ["智谱AI", "智谱", "Zhipu AI", "Z.ai"], otherNames: ["Zhipu"] },
  xai: { name: "xAI", displayTag: "xAI", aliases: ["xAI", "Grok"], orgNames: ["SpaceX Super Intelligence", "SpaceXAI", "SpaceXSI", "xAI"], otherNames: ["Grok Bot"] },
  meta: { name: "Meta", displayTag: "Meta", aliases: ["Meta", "Llama"], orgNames: ["Meta Superintelligence Labs", "Meta AI", "Meta"], otherNames: ["AI at Meta", "Muse"] },
  microsoft: { name: "Microsoft", displayTag: "Microsoft", aliases: ["Microsoft", "微软", "Copilot"], orgNames: ["Microsoft Research", "Microsoft AI", "Microsoft", "微软"] },
  nvidia: { name: "NVIDIA", displayTag: null, aliases: ["NVIDIA", "英伟达"], orgNames: ["NVIDIA", "英伟达"] },
  "hugging-face": { name: "Hugging Face", displayTag: "Hugging Face", aliases: ["Hugging Face"], orgNames: ["Hugging Face", "HuggingFace"] },
  cursor: { name: "Cursor", displayTag: null, aliases: ["Cursor", "Anysphere"], orgNames: ["Cursor"] },
  openrouter: { name: "OpenRouter", displayTag: null, aliases: ["OpenRouter"], orgNames: ["OpenRouter"] },
};

/**
 * 身份词典：摘要和标题里出现的公司，必须在原文里也出现过，否则退回原标题、丢掉摘要（防止模型张冠李戴）。
 * 行业没有这个问题时可以留空数组。
 */
const IDENTITY_LEXICON: ReadonlyArray<{ id: string; name: string; patterns: RegExp[] }> = [
  { id: "chipshow", name: "Chipshow / 齐普", patterns: [/\bchipshow\b/i, /齐普光电|齐普/u] },
  { id: "novastar", name: "NovaStar / 诺瓦星云", patterns: [/\bnovastar\b/i, /(?<!卡萨)诺瓦(?!克)(?:星云)?/u] },
  { id: "nationstar", name: "Nationstar / 国星光电", patterns: [/\bnationstar\b/i, /(?<!中)国星(?:光电)?/u] },
  { id: "kinglight", name: "Kinglight / 晶台光电", patterns: [/\bkinglight\b/i, /晶台(?:光电)?/u] },
  { id: "macroblock", name: "Macroblock / 聚积科技", patterns: [/\bmacroblock\b/i, /聚[积積]科技/u] },
  { id: "meanwell", name: "MEAN WELL / 明纬", patterns: [/\bmeanwell\b/i, /\bMEAN\s+WELL\b/, /\bMean\s+Well\b/, /明[纬緯]/u] },
  { id: "colorlight", name: "Colorlight / 卡莱特", patterns: [/\bcolorlight\b/i, /卡莱特/u] },
  { id: "chipone", name: "Chipone / 集创北方", patterns: [/\bchipone\b/i, /集创北方/u] },
  { id: "czcl", name: "CZCL / 创联", patterns: [/\bczcl\b/i, /创联(?!合|名|盟)/u] },
  { id: "g-energy", name: "G-energy / 巨能伟业", patterns: [/\bg-energy\b/i, /巨能伟业/u] },
  { id: "huidu", name: "Huidu / 灰度科技", patterns: [/\bhuidu\b/i, /灰度科技/u] },
  { id: "oaaa", name: "OAAA / 户外广告协会", patterns: [/\boaaa\b/i] },
  { id: "ledinside", name: "LEDinside / 行业媒体", patterns: [/\bledinside\b/i] },
  { id: "daktronics", name: "Daktronics / 达科", patterns: [/\bdaktronics\b/i, /达科电子/u] },
  { id: "openai", name: "OpenAI", patterns: [/openai|chatgpt|\bgpt-?[o\d]|\bsora\b|\bcodex\b/i] },
  { id: "anthropic", name: "Anthropic", patterns: [/anthropic|\bclaude\b/i, /\b(?:opus|sonnet|haiku)\s*\d+(?:[.\-]\d+)*\b/i, /\bfable\s*\d+(?:[.\-]\d+)*\b|\bmythos\b/i] },
  { id: "google", name: "Google / Gemini", patterns: [/google|deepmind|\bgemini\b|notebooklm|\bveo\s?\d|\bAlphaFold\b|\bAMIE\b/i] },
  { id: "deepseek", name: "DeepSeek", patterns: [/deepseek|深度求索/i] },
  { id: "xai", name: "xAI / Grok", patterns: [/\bxai\b|\bgrok\b/i] },
  { id: "meta", name: "Meta / Llama", patterns: [/\bMeta\b/, /\bmeta\s?ai\b|\bllama\b/i] },
  { id: "microsoft", name: "Microsoft / Copilot", patterns: [/microsoft|copilot|微软/i] },
  { id: "nvidia", name: "NVIDIA", patterns: [/nvidia|英伟达|\bnemotron\b|\bnemo\b|\bblackwell\b|\brubin(?:\s+ultra)?\b|\bcuda\b/i] },
  { id: "qwen", name: "千问 Qwen", patterns: [/\bqwen|通义|千问/i] },
  { id: "hugging-face", name: "Hugging Face", patterns: [/hugging\s?face/i] },
  { id: "cursor", name: "Cursor", patterns: [/\bCursor\b/] },
  { id: "kimi", name: "Kimi / 月之暗面", patterns: [/\bkimi\b|月之暗面|\bmoonshot\s?ai\b/i] },
  { id: "openrouter", name: "OpenRouter", patterns: [/openrouter/i] },
  { id: "minimax", name: "MiniMax", patterns: [/minimax/i] },
  { id: "zhipu", name: "智谱 GLM", patterns: [/智谱|\bglm-?[4-9]/i] },
  { id: "hunyuan", name: "腾讯混元", patterns: [/混元|hunyuan/i] },
  { id: "doubao", name: "字节豆包", patterns: [/豆包|doubao|字节跳动|bytedance/i] },
  { id: "mistral", name: "Mistral", patterns: [/mistral/i] },
  { id: "perplexity", name: "Perplexity", patterns: [/\bPerplexity\b/] },
  { id: "runway", name: "Runway", patterns: [/\brunway\b/i] },
  { id: "suno", name: "Suno", patterns: [/\bsuno\b/i] },
  { id: "midjourney", name: "Midjourney", patterns: [/midjourney/i] },
  { id: "stability-ai", name: "Stability AI", patterns: [/stability\s?ai/i] },
  { id: "elevenlabs", name: "ElevenLabs", patterns: [/eleven\s?labs/i] },
  { id: "vllm", name: "vLLM", patterns: [/\bvllm\b/i] },
  { id: "ollama", name: "Ollama", patterns: [/\bollama\b/i] },
  { id: "windsurf", name: "Windsurf", patterns: [/windsurf/i] },
  { id: "devin", name: "Devin", patterns: [/\bdevin\b/i] },
  { id: "manus", name: "Manus", patterns: [/\bmanus\b/i] },
  { id: "apple", name: "Apple AI", patterns: [/\bapple\s?(intelligence|silicon|ai)\b|苹果(智能|\s?AI)/i] },
  { id: "amazon", name: "Amazon / AWS", patterns: [/amazon|\baws\b|亚马逊/i] },
  { id: "baidu", name: "百度文心", patterns: [/百度|baidu|文心|\bernie\s?bot\b/i] },
];

/** 这些域名上的文章，发布方就是对应的公司（托管平台如 GitHub、arXiv 不算）。 */
const PUBLISHER_DOMAINS: ReadonlyArray<{ entityId: string; domains: readonly string[] }> = [
  { entityId: "novastar", domains: ["novastar.tech"] },
  { entityId: "nationstar", domains: ["nationstar.com"] },
  { entityId: "kinglight", domains: ["kinglight.com"] },
  { entityId: "macroblock", domains: ["mblock.com.tw"] },
  { entityId: "meanwell", domains: ["meanwell.com"] },
  { entityId: "daktronics", domains: ["daktronics.com"] },
  { entityId: "openai", domains: ["openai.com"] },
  { entityId: "anthropic", domains: ["anthropic.com", "claude.com"] },
  { entityId: "google", domains: ["deepmind.google", "ai.google", "blog.google"] },
  { entityId: "deepseek", domains: ["deepseek.com"] },
  { entityId: "xai", domains: ["x.ai"] },
  { entityId: "meta", domains: ["ai.meta.com"] },
  { entityId: "microsoft", domains: ["microsoft.com"] },
  { entityId: "nvidia", domains: ["nvidia.com"] },
  { entityId: "qwen", domains: ["qwen.ai"] },
  { entityId: "cursor", domains: ["cursor.com"] },
  { entityId: "openrouter", domains: ["openrouter.ai"] },
];

/** 原文里的这些写法也算提到了对应公司。 */
const IDENTITY_CONTEXT_ALIASES: ReadonlyArray<{ entityId: string; pattern: RegExp }> = [
  { entityId: "meta", pattern: /@AIatMeta\b/i },
  { entityId: "zhipu", pattern: /\bZhipu(?:\s+AI\b|['’]s\b)/i },
];

const component = /\b(?:driver\s+ics?|led\s+drivers?|integrated\s+circuits?|ics?|led\s+(?:chips?|packages?|beads?)|power\s+suppl(?:y|ies)|receiv(?:er|ing)\s+cards?|send(?:er|ing)\s+cards?|video\s+processors?|display\s+controllers?|controller\s+(?:cards?|firmware)|SMD|COB|MiP|microLED\s+chips?)\b|驱动芯片|驱动\s*IC|灯珠|封装|电源|芯片|接收卡|发送卡|视频处理器|控制器|箱体材料/iu;
const versionContext = /\b(?:NovaLCT|ViPlex|LEDVISION|LEDSETTING|LEDStudio|HDPlayer|firmware|software|release notes)\b|固件|软件|版本更新/iu;

const buyerRoles = ['集成商/安装商/招牌制作商', '分销商/代理商', '终端业主/广告媒体主', '租赁公司/政府与交通', '未知'];
export const industryFor: IndustryProfile = pack => ({
  batchExamples, geo: geoFor(pack, buyerRoles),
  demandCsvRows: '2026-W45,欧洲,网站,集成商/安装商/招牌制作商,户外LED显示屏,户外招牌,系统配套与安装|交付与运输,安装前需要核对哪些配套条件？,A\r\n'
  + '2026-W45,未知,其他,未知,LED显示屏,室内商显,选型,怎样按使用场景选择显示方案？,未知\r\n',
  buyerRoles,
  questionDimensions: ['场景', '部件', '工况', '费用', '维护', '供货', '控制软件'],
  writingExample: { file: 'led-rule-examples.json', handoff: 'LED_RULE_EXAMPLES.json' },
  selectionContext: '汽车座舱背光不等于商用直显屏。混合产品组合按正文实际判断，不把部件参数写成整屏实测。',
  PLAIN_TERMS, TOPIC_TAGS, ENTITY_TAGS, EDITORIAL_ENTITY_IDS, TAG_SYNONYMS, ENTITIES,
  IDENTITY_LEXICON, PUBLISHER_DOMAINS, IDENTITY_CONTEXT_ALIASES,
  news: {
    projects: /\b(?:stadium|billboard)\b|亮屏|球场/iu,
    component, versionContext,
    versionMarker: /(?:\b(?:version|release|firmware|NovaLCT|ViPlex|LEDVISION|LEDSETTING|LEDStudio|HDPlayer)|版本号?|固件)[\s:：.-]*$/i,
    upstreamCategories: ['components-ics', 'control-software'],
  },
});
