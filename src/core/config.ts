import { randomUUID } from 'crypto';
import { isLocalLoopbackEndpoint } from './networkSecurity';

export type RewriteMode =
  | 'auto'
  | 'reframe'
  | 'hundredX'
  | 'align'
  | 'directExec'
  | 'proofread'
  | 'raw';

export const ALL_REWRITE_MODES: RewriteMode[] = [
  'auto',
  'reframe',
  'hundredX',
  'align',
  'directExec',
  'proofread',
  'raw',
];

export interface RewriteModeMeta {
  id: RewriteMode;
  displayName: string;
  shortBadge: string;
  autoRouteShortLabel: string;
  processingStageTitle: string;
  subtitle: string;
  isPotetoMode: boolean;
}

export const REWRITE_MODE_META: Record<RewriteMode, RewriteModeMeta> = {
  auto: {
    id: 'auto',
    displayName: '土豆姐 · 智能自动',
    shortBadge: '土豆姐·自动',
    autoRouteShortLabel: '自动',
    processingStageTitle: '土豆姐·智能路由中',
    subtitle: '直接开口说话，自动识别意图并匹配最合适模式（低置信诚实提醒，绝不装懂）',
    isPotetoMode: true,
  },
  reframe: {
    id: 'reframe',
    displayName: '土豆姐 · 需求重框',
    shortBadge: '土豆姐·重框',
    autoRouteShortLabel: '重框',
    processingStageTitle: '土豆姐·重框中',
    subtitle: '口语大白话 → 高杠杆专业词 + 目标/判据/实证（短句不注水）',
    isPotetoMode: true,
  },
  hundredX: {
    id: 'hundredX',
    displayName: '土豆姐 · 100x 护栏',
    shortBadge: '土豆姐·100x',
    autoRouteShortLabel: '100x',
    processingStageTitle: '土豆姐·100x中',
    subtitle: '性能/架构攻坚 → 拉高上限 + 基线/禁改测试/实证护栏',
    isPotetoMode: true,
  },
  align: {
    id: 'align',
    displayName: '土豆姐 · 先对齐不改码',
    shortBadge: '土豆姐·对齐',
    autoRouteShortLabel: '对齐',
    processingStageTitle: '土豆姐·对齐中',
    subtitle: '复杂想法先让 AI 复述目标与边界，确认前禁止动手改代码',
    isPotetoMode: true,
  },
  directExec: {
    id: 'directExec',
    displayName: '土豆姐 · 直接执行',
    shortBadge: '土豆姐·直出',
    autoRouteShortLabel: '直出',
    processingStageTitle: '土豆姐·精炼中',
    subtitle: '去 AI 味、砍客套废话 → 短平快直接可执行指令',
    isPotetoMode: true,
  },
  proofread: {
    id: 'proofread',
    displayName: '日常 · 轻度纠错',
    shortBadge: '日常纠错',
    autoRouteShortLabel: '日常',
    processingStageTitle: 'AI 润色中',
    subtitle: '保留原话句式，仅去语气词与修正同音错字',
    isPotetoMode: false,
  },
  raw: {
    id: 'raw',
    displayName: '纯原文转写',
    shortBadge: '仅原文',
    autoRouteShortLabel: '原文',
    processingStageTitle: '识别中',
    subtitle: '跳过 AI 处理，原样输出语音转写文本',
    isPotetoMode: false,
  },
};

export type PotetoLowConfidencePolicy = 'reframeWithWarning' | 'keepRawTranscript';

export type TerminalMultilineMode = 'preserveInPotetoMode' | 'flatten' | 'copyOnlyInTerminal';

export type LLMPreset =
  | 'ollama'
  | 'lmStudio'
  | 'moonshot'
  | 'bailian'
  | 'volcArk'
  | 'deepseek'
  | 'custom';

export type LLMThinkingMode =
  | 'auto'
  | 'thinkingDisabled'
  | 'reasoningEffortNone'
  | 'reasoningEffortLow'
  | 'enableThinkingFalse'
  | 'none';

export interface LLMVendorMeta {
  preset: LLMPreset;
  group: '本地离线' | '国内主流' | '自定义';
  title: string;
  shortBadge: string;
  defaultBaseURL: string;
  defaultModel: string;
  recommendedModels: string[];
  isLocal: boolean;
  defaultTimeoutSeconds: number;
  hint: string;
}

export const LLM_VENDORS: LLMVendorMeta[] = [
  {
    preset: 'ollama',
    group: '本地离线',
    title: 'Ollama（本地 OpenAI 兼容）',
    shortBadge: 'Ollama',
    defaultBaseURL: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
    recommendedModels: ['qwen2.5:14b', 'qwen2.5:7b', 'deepseek-r1:8b'],
    isLocal: true,
    defaultTimeoutSeconds: 20,
    hint: '连接本机 Ollama 服务（127.0.0.1:11434），无需 API Key。',
  },
  {
    preset: 'lmStudio',
    group: '本地离线',
    title: 'LM Studio（本地 OpenAI 兼容）',
    shortBadge: 'LM Studio',
    defaultBaseURL: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    recommendedModels: ['local-model'],
    isLocal: true,
    defaultTimeoutSeconds: 20,
    hint: '连接本机 LM Studio Local Server（127.0.0.1:1234），无需 API Key。',
  },
  {
    preset: 'moonshot',
    group: '国内主流',
    title: 'Kimi（Moonshot）',
    shortBadge: 'Kimi',
    defaultBaseURL: 'https://api.moonshot.cn/v1',
    defaultModel: 'kimi-k3.2-flash',
    recommendedModels: ['kimi-k3.2-flash', 'kimi-k3', 'kimi-k3.1-pro'],
    isLocal: false,
    defaultTimeoutSeconds: 30,
    hint: 'Moonshot 开放平台 API Key，K3 系列自动适配低思考与固定温度。',
  },
  {
    preset: 'bailian',
    group: '国内主流',
    title: '阿里云百炼（通义千问）',
    shortBadge: '阿里云百炼',
    defaultBaseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen3.8-flash',
    recommendedModels: ['qwen3.8-flash', 'qwen-plus'],
    isLocal: false,
    defaultTimeoutSeconds: 15,
    hint: '阿里云 DashScope OpenAI 兼容模式。',
  },
  {
    preset: 'volcArk',
    group: '国内主流',
    title: '火山引擎（方舟）',
    shortBadge: '火山引擎',
    defaultBaseURL: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'deepseek-v4-1-flash-261214',
    recommendedModels: ['deepseek-v4-1-flash-261214'],
    isLocal: false,
    defaultTimeoutSeconds: 15,
    hint: '火山方舟推理接入点或托管模型。',
  },
  {
    preset: 'deepseek',
    group: '国内主流',
    title: 'DeepSeek',
    shortBadge: 'DeepSeek',
    defaultBaseURL: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    recommendedModels: ['deepseek-chat', 'deepseek-flash'],
    isLocal: false,
    defaultTimeoutSeconds: 15,
    hint: 'DeepSeek 官方直连 API。',
  },
  {
    preset: 'custom',
    group: '自定义',
    title: '自定义 OpenAI 兼容接口',
    shortBadge: '自定义',
    defaultBaseURL: '',
    defaultModel: '',
    recommendedModels: [],
    isLocal: false,
    defaultTimeoutSeconds: 20,
    hint: '支持任意 OpenAI 兼容中转站或局域网代理（外网强制 HTTPS，本地回环允许 HTTP）。',
  },
];

export function isLocalLLMPreset(preset: LLMPreset): boolean {
  return preset === 'ollama' || preset === 'lmStudio';
}

export interface LLMProfile {
  id: string;
  name: string;
  enabled: boolean;
  preset: LLMPreset;
  baseURL: string;
  apiKey: string;
  model: string;
  thinkingMode: LLMThinkingMode;
  timeoutSeconds: number;
}

export function hasValidLLMCredentials(profile: LLMProfile): boolean {
  const base = profile.baseURL.trim();
  const model = profile.model.trim();
  if (!base || !model) return false;
  if (isLocalLLMPreset(profile.preset) || isLocalLoopbackEndpoint(base)) {
    return true;
  }
  return Boolean(profile.apiKey.trim());
}

export type ASRProviderKind = 'openAIWhisper' | 'localCli';

export interface ASRProfile {
  id: string;
  name: string;
  enabled: boolean;
  kind: ASRProviderKind;
  baseURL: string;
  apiKey: string;
  model: string;
  language: string;
  timeoutSeconds: number;
  /** For `localCli` on Windows: path to `whisper-cli.exe` / `sherpa-onnx-offline.exe` */
  cliBinaryPath: string;
  /** Arguments template containing `{wav}` placeholder, e.g. `-m C:\\models\\ggml-small.bin -f {wav} --no-timestamps` */
  cliArgsTemplate: string;
}

export function hasValidASRCredentials(profile: ASRProfile): boolean {
  if (profile.kind === 'localCli') {
    return Boolean(profile.cliBinaryPath.trim());
  }
  const base = profile.baseURL.trim();
  const model = profile.model.trim();
  if (!base || !model) return false;
  if (isLocalLoopbackEndpoint(base)) return true;
  return Boolean(profile.apiKey.trim());
}

export interface TriggerConfig {
  primaryHotkey: string;
  rawHotkey: string;
}

export interface BehaviorConfig {
  pasteRestoreDelayMs: number;
  copyToClipboardWhenNoTextInput: boolean;
  terminalMultilineMode: TerminalMultilineMode;
  showElapsedTime: boolean;
  launchAtLogin: boolean;
}

export interface PotetoConfig {
  activeMode: RewriteMode;
  temperature: number;
  maxTokens: number;
  customSkillDirectory: string;
  autoSwitchForNonCodingApps: boolean;
  customGlossary: string;
  lowConfidencePolicy: PotetoLowConfidencePolicy;
}

export const DEFAULT_POTETO_GLOSSARY =
  'DotSay, poteto-distilled, cua-driver, Cursor, Claude Code, Antigravity, SenseVoice, Ollama, LM Studio';

export const DEFAULT_PROOFREAD_PROMPT =
  '去除无义语气词（嗯、呃、啊等）与明显口吃重复。';

export interface LLMPipelineConfig {
  enabled: boolean;
  systemPrompt: string;
  profiles: LLMProfile[];
}

export interface AppConfig {
  version: number;
  trigger: TriggerConfig;
  behavior: BehaviorConfig;
  asrProfiles: ASRProfile[];
  llmPipeline: LLMPipelineConfig;
  poteto: PotetoConfig;
}

export function createDefaultLLMProfile(preset: LLMPreset): LLMProfile {
  const meta = LLM_VENDORS.find((v) => v.preset === preset) ?? LLM_VENDORS[LLM_VENDORS.length - 1];
  return {
    id: randomUUID(),
    name: meta.shortBadge === '自定义' ? '自定义模型' : `${meta.shortBadge} ${meta.defaultModel}`.trim(),
    enabled: true,
    preset: meta.preset,
    baseURL: meta.defaultBaseURL,
    apiKey: '',
    model: meta.defaultModel,
    thinkingMode: 'auto',
    timeoutSeconds: meta.defaultTimeoutSeconds,
  };
}

export function createDefaultASRProfiles(): ASRProfile[] {
  return [
    {
      id: randomUUID(),
      name: '本地 Whisper Server（127.0.0.1:8178）',
      enabled: true,
      kind: 'openAIWhisper',
      baseURL: 'http://127.0.0.1:8178/v1',
      apiKey: '',
      model: 'whisper-1',
      language: 'zh',
      timeoutSeconds: 30,
      cliBinaryPath: '',
      cliArgsTemplate: '',
    },
    {
      id: randomUUID(),
      name: '本地 whisper-cli.exe（离线 CLI）',
      enabled: false,
      kind: 'localCli',
      baseURL: '',
      apiKey: '',
      model: 'ggml-small.bin',
      language: 'zh',
      timeoutSeconds: 45,
      cliBinaryPath: 'C:\\Tools\\whisper.cpp\\whisper-cli.exe',
      cliArgsTemplate: '-m C:\\Tools\\whisper.cpp\\ggml-small.bin -l zh -nt -f {wav}',
    },
  ];
}

export function createDefaultAppConfig(): AppConfig {
  return {
    version: 1,
    trigger: {
      primaryHotkey: 'Alt+Space',
      rawHotkey: 'Alt+Shift+Space',
    },
    behavior: {
      pasteRestoreDelayMs: 250,
      copyToClipboardWhenNoTextInput: true,
      terminalMultilineMode: 'preserveInPotetoMode',
      showElapsedTime: true,
      launchAtLogin: false,
    },
    asrProfiles: createDefaultASRProfiles(),
    llmPipeline: {
      enabled: true,
      systemPrompt: DEFAULT_PROOFREAD_PROMPT,
      profiles: [createDefaultLLMProfile('moonshot'), createDefaultLLMProfile('ollama')],
    },
    poteto: {
      activeMode: 'auto',
      temperature: 0.25,
      maxTokens: 1536,
      customSkillDirectory: '',
      autoSwitchForNonCodingApps: true,
      customGlossary: DEFAULT_POTETO_GLOSSARY,
      lowConfidencePolicy: 'reframeWithWarning',
    },
  };
}

export function normalizeAppConfig(raw: Partial<AppConfig> | null | undefined): AppConfig {
  const base = createDefaultAppConfig();
  if (!raw || typeof raw !== 'object') return base;

  const activeMode = ALL_REWRITE_MODES.includes(raw.poteto?.activeMode as RewriteMode)
    ? (raw.poteto!.activeMode as RewriteMode)
    : base.poteto.activeMode;

  const rawTemp = typeof raw.poteto?.temperature === 'number' ? raw.poteto.temperature : base.poteto.temperature;
  const rawMax = typeof raw.poteto?.maxTokens === 'number' ? raw.poteto.maxTokens : base.poteto.maxTokens;
  const rawDelay =
    typeof raw.behavior?.pasteRestoreDelayMs === 'number'
      ? raw.behavior.pasteRestoreDelayMs
      : base.behavior.pasteRestoreDelayMs;

  return {
    version: 1,
    trigger: {
      primaryHotkey: typeof raw.trigger?.primaryHotkey === 'string' ? raw.trigger.primaryHotkey : base.trigger.primaryHotkey,
      rawHotkey: typeof raw.trigger?.rawHotkey === 'string' ? raw.trigger.rawHotkey : base.trigger.rawHotkey,
    },
    behavior: {
      pasteRestoreDelayMs: Math.max(80, Math.min(1200, Math.round(rawDelay))),
      copyToClipboardWhenNoTextInput:
        typeof raw.behavior?.copyToClipboardWhenNoTextInput === 'boolean'
          ? raw.behavior.copyToClipboardWhenNoTextInput
          : base.behavior.copyToClipboardWhenNoTextInput,
      terminalMultilineMode:
        raw.behavior?.terminalMultilineMode === 'flatten' ||
        raw.behavior?.terminalMultilineMode === 'copyOnlyInTerminal' ||
        raw.behavior?.terminalMultilineMode === 'preserveInPotetoMode'
          ? raw.behavior.terminalMultilineMode
          : base.behavior.terminalMultilineMode,
      showElapsedTime:
        typeof raw.behavior?.showElapsedTime === 'boolean' ? raw.behavior.showElapsedTime : base.behavior.showElapsedTime,
      launchAtLogin:
        typeof raw.behavior?.launchAtLogin === 'boolean' ? raw.behavior.launchAtLogin : base.behavior.launchAtLogin,
    },
    asrProfiles: Array.isArray(raw.asrProfiles) ? raw.asrProfiles : base.asrProfiles,
    llmPipeline: {
      enabled: typeof raw.llmPipeline?.enabled === 'boolean' ? raw.llmPipeline.enabled : base.llmPipeline.enabled,
      systemPrompt:
        typeof raw.llmPipeline?.systemPrompt === 'string' ? raw.llmPipeline.systemPrompt : base.llmPipeline.systemPrompt,
      profiles: Array.isArray(raw.llmPipeline?.profiles) ? raw.llmPipeline.profiles : base.llmPipeline.profiles,
    },
    poteto: {
      activeMode,
      temperature: Math.min(0.6, Math.max(0.1, rawTemp)),
      maxTokens: Math.min(4096, Math.max(512, Math.round(rawMax))),
      customSkillDirectory:
        typeof raw.poteto?.customSkillDirectory === 'string' ? raw.poteto.customSkillDirectory : '',
      autoSwitchForNonCodingApps:
        typeof raw.poteto?.autoSwitchForNonCodingApps === 'boolean'
          ? raw.poteto.autoSwitchForNonCodingApps
          : base.poteto.autoSwitchForNonCodingApps,
      customGlossary:
        typeof raw.poteto?.customGlossary === 'string' ? raw.poteto.customGlossary : base.poteto.customGlossary,
      lowConfidencePolicy:
        raw.poteto?.lowConfidencePolicy === 'keepRawTranscript' ? 'keepRawTranscript' : 'reframeWithWarning',
    },
  };
}

const CASUAL_PROCESS_NAMES = new Set([
  'wechat',
  'wechat.exe',
  'weixin',
  'weixin.exe',
  'qq',
  'qq.exe',
  'tim',
  'tim.exe',
  'feishu',
  'feishu.exe',
  'lark',
  'lark.exe',
  'dingtalk',
  'dingtalk.exe',
  'telegram',
  'telegram.exe',
  'whatsapp',
  'whatsapp.exe',
  'discord',
  'discord.exe',
  'outlook',
  'outlook.exe',
  'hxoutlook',
  'hxoutlook.exe',
  'notepad',
  'notepad.exe',
  'messages',
  'mail',
  'notes',
]);

const CASUAL_APP_NAMES = new Set([
  '微信',
  'wechat',
  'qq',
  '飞书',
  'lark',
  '钉钉',
  'dingtalk',
  '信息',
  'messages',
  '邮件',
  'mail',
  '备忘录',
  'notes',
  '记事本',
  'notepad',
  'telegram',
  'whatsapp',
  'discord',
]);

export function isCasualMessagingApp(processName?: string | null, appName?: string | null): boolean {
  const proc = (processName ?? '').trim().toLowerCase();
  const name = (appName ?? '').trim().toLowerCase();
  if (proc && CASUAL_PROCESS_NAMES.has(proc)) return true;
  if (name && CASUAL_APP_NAMES.has(name)) return true;
  return false;
}

const TERMINAL_PROCESS_NAMES = new Set([
  'windowsterminal',
  'windowsterminal.exe',
  'wt',
  'wt.exe',
  'pwsh',
  'pwsh.exe',
  'powershell',
  'powershell.exe',
  'cmd',
  'cmd.exe',
  'conhost',
  'conhost.exe',
  'wezterm-gui',
  'wezterm-gui.exe',
  'alacritty',
  'alacritty.exe',
  'mintty',
  'mintty.exe',
  'tabby',
  'tabby.exe',
  'hyper',
  'hyper.exe',
  'terminal',
  'iterm2',
  'ghostty',
]);

export function isTerminalApp(processName?: string | null, appName?: string | null): boolean {
  const proc = (processName ?? '').trim().toLowerCase();
  const name = (appName ?? '').trim().toLowerCase();
  if (proc && TERMINAL_PROCESS_NAMES.has(proc)) return true;
  if (name.includes('terminal') || name.includes('powershell') || name.includes('命令提示符') || name.includes('终端')) {
    return true;
  }
  return false;
}
