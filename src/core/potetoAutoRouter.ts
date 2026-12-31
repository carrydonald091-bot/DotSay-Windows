import {
  isCasualMessagingApp,
  PotetoConfig,
  PotetoLowConfidencePolicy,
  REWRITE_MODE_META,
  RewriteMode,
} from './config';

export type PotetoRouteConfidence = 'high' | 'medium' | 'low' | 'unverified';

export const CONFIDENCE_LABELS: Record<PotetoRouteConfidence, string> = {
  high: '高置信',
  medium: '中置信',
  low: '低置信',
  unverified: '未标定',
};

export type PotetoAutoPreRouteDecision =
  | { kind: 'emptyOrNoise'; reason: string }
  | { kind: 'directRaw'; cleanedText: string; reason: string }
  | { kind: 'directProofread'; reason: string }
  | { kind: 'llmAutoRoute'; candidateModes: RewriteMode[] };

export interface PotetoAutoRouteOutcome {
  selectedMode: RewriteMode;
  confidence: PotetoRouteConfidence;
  candidates: RewriteMode[];
  reason: string;
  rewrittenText: string;
  usedLowConfidenceFallback: boolean;
  historyBadge: string;
  hudWarningMessage: string | null;
  hudSuccessPrefix: string;
}

export const LLM_AUTO_CANDIDATE_MODES: RewriteMode[] = [
  'reframe',
  'hundredX',
  'align',
  'directExec',
  'proofread',
];

const FILLER_TOKENS = new Set([
  '嗯',
  '呃',
  '啊',
  '哦',
  '哎',
  '诶',
  '唉',
  '唔',
  '哈',
  '嘛',
  '那个',
  '就是',
  '然后',
  'um',
  'uh',
  'er',
  'ah',
  'oh',
  'hmm',
  'mm',
  'mmhmm',
]);

const CHINESE_SINGLE_FILLERS = new Set(['嗯', '呃', '啊', '哦', '哎', '诶', '唉', '唔']);

const EXPLICIT_RAW_PREFIXES = [
  '原样转写：',
  '原样转写:',
  '原样转写，',
  '原样转写',
  '原文输出：',
  '原文输出:',
  '原文输出，',
  '原文输出',
  '不要改写：',
  '不要改写:',
  '不要改写，',
  '不要改写',
  '别改写：',
  '别改写:',
  '别改写，',
  '别改写',
  '纯原文：',
  '纯原文:',
  '纯原文，',
  '纯原文',
];

const LEADING_LABEL_PREFIXES = [
  '改写后的提示词：',
  '改写后的提示词:',
  '改写结果：',
  '改写结果:',
  '最终提示词：',
  '最终提示词:',
  '提示词：',
  '提示词:',
  'Rewritten Prompt:',
  'Final Prompt:',
  'Prompt:',
];

const ROUTE_HEADER_REGEX = /^\s*\[\[POTETO_ROUTE\s+([^\]]+)\]\]\s*/i;

export function stripOuterCodeFence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('```') || !trimmed.endsWith('```')) {
    return trimmed;
  }
  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 3 || !lines[0].trim().startsWith('```') || lines[lines.length - 1].trim() !== '```') {
    return trimmed;
  }
  const inner = lines.slice(1, -1).join('\n').trim();
  return inner || trimmed;
}

export function cleanRewriteOutput(rawOutput: string): string {
  let text = stripOuterCodeFence(rawOutput).trim();
  for (const prefix of LEADING_LABEL_PREFIXES) {
    if (text.toLowerCase().startsWith(prefix.toLowerCase())) {
      const candidate = text.slice(prefix.length).trim();
      if (candidate) {
        text = candidate;
        break;
      }
    }
  }
  text = stripOuterCodeFence(text).trim();

  const quotePairs: Array<[string, string]> = [
    ['"', '"'],
    ['“', '”'],
    ['「', '」'],
  ];
  for (const [open, close] of quotePairs) {
    if (text.length >= 4 && text.startsWith(open) && text.endsWith(close)) {
      const inner = text.slice(1, -1);
      if (!inner.includes(open) && !inner.includes(close)) {
        text = inner.trim();
        break;
      }
    }
  }
  return text;
}

export function isEmptyOrNoise(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  const stripped = trimmed.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
  if (!stripped) return true;
  if (FILLER_TOKENS.has(stripped)) return true;
  if ([...stripped].every((ch) => CHINESE_SINGLE_FILLERS.has(ch))) return true;
  return false;
}

function stripExplicitRawPrefix(text: string): string | null {
  for (const prefix of EXPLICIT_RAW_PREFIXES) {
    if (text.startsWith(prefix)) {
      return text.slice(prefix.length).trim();
    }
  }
  return null;
}

export function preRouteAuto(params: {
  rawTranscript: string;
  config: PotetoConfig;
  frontmostProcessName?: string | null;
  frontmostAppName?: string | null;
}): PotetoAutoPreRouteDecision {
  const trimmed = params.rawTranscript.trim();
  if (isEmptyOrNoise(trimmed)) {
    return { kind: 'emptyOrNoise', reason: '空文本或仅含语气词/标点' };
  }

  const strippedRaw = stripExplicitRawPrefix(trimmed);
  if (strippedRaw !== null) {
    if (isEmptyOrNoise(strippedRaw)) {
      return { kind: 'emptyOrNoise', reason: '仅含原样转写口令，无正文内容' };
    }
    return { kind: 'directRaw', cleanedText: strippedRaw, reason: '命中原样转写口令' };
  }

  if (
    params.config.autoSwitchForNonCodingApps &&
    isCasualMessagingApp(params.frontmostProcessName, params.frontmostAppName)
  ) {
    return { kind: 'directProofread', reason: '当前为聊天/日常软件，自动切至轻度纠错' };
  }

  return { kind: 'llmAutoRoute', candidateModes: [...LLM_AUTO_CANDIDATE_MODES] };
}

function parseHeaderAttributes(header: string): Record<string, string> {
  const keys = ['mode', 'confidence', 'candidates', 'reason'];
  const matches: Array<{ key: string; start: number; valueStart: number }> = [];

  for (const key of keys) {
    const regex = new RegExp(`(?:^|\\s)(${key})=`, 'i');
    const found = regex.exec(header);
    if (found) {
      const fullIdx = found.index;
      const eqIdx = header.indexOf('=', fullIdx);
      matches.push({ key, start: fullIdx, valueStart: eqIdx + 1 });
    }
  }

  matches.sort((a, b) => a.start - b.start);
  const attrs: Record<string, string> = {};
  for (let i = 0; i < matches.length; i++) {
    const end = i + 1 < matches.length ? matches[i + 1].start : header.length;
    const val = header.slice(matches[i].valueStart, end).trim();
    if (val) attrs[matches[i].key] = val;
  }
  return attrs;
}

function parseConcreteMode(raw: string): RewriteMode | null {
  switch (raw.trim().toLowerCase()) {
    case 'reframe':
      return 'reframe';
    case 'hundredx':
    case '100x':
      return 'hundredX';
    case 'align':
      return 'align';
    case 'directexec':
    case 'direct':
      return 'directExec';
    case 'proofread':
      return 'proofread';
    default:
      return null;
  }
}

function parseConfidence(raw?: string): PotetoRouteConfidence {
  if (!raw) return 'unverified';
  switch (raw.trim().toLowerCase()) {
    case 'high':
      return 'high';
    case 'medium':
    case 'med':
      return 'medium';
    case 'low':
      return 'low';
    default:
      return 'unverified';
  }
}

function parseCandidates(raw?: string): RewriteMode[] {
  if (!raw) return [];
  const seen = new Set<RewriteMode>();
  const list: RewriteMode[] = [];
  for (const token of raw.split(/[,|/]/)) {
    const mode = parseConcreteMode(token);
    if (mode && !seen.has(mode)) {
      seen.add(mode);
      list.push(mode);
    }
  }
  return list;
}

function finalizeOutcome(
  selectedMode: RewriteMode,
  confidence: PotetoRouteConfidence,
  candidates: RewriteMode[],
  reason: string,
  rewrittenText: string,
  usedLowConfidenceFallback: boolean
): PotetoAutoRouteOutcome {
  const shortLabel = REWRITE_MODE_META[selectedMode].autoRouteShortLabel;
  let historyBadge: string;
  let hudWarningMessage: string | null = null;

  if (confidence === 'high' || confidence === 'medium') {
    historyBadge = `自动→${shortLabel}`;
  } else if (confidence === 'low') {
    historyBadge = selectedMode === 'raw' ? '自动·低置信(原文)' : `自动·低置信(${shortLabel})`;
    hudWarningMessage =
      selectedMode === 'raw'
        ? '自动判别信心较低，已保留原文'
        : `低置信（候选多义）· 已按${shortLabel}输出`;
  } else {
    historyBadge = '自动·未标定';
    hudWarningMessage = '自动路由未返回有效标签 · 请核对结果';
  }

  return {
    selectedMode,
    confidence,
    candidates,
    reason,
    rewrittenText,
    usedLowConfidenceFallback,
    historyBadge,
    hudWarningMessage,
    hudSuccessPrefix: `自动→${shortLabel}`,
  };
}

export function parseLLMAutoRouteResponse(
  rawLLMOutput: string,
  rawTranscript: string,
  lowConfidencePolicy: PotetoLowConfidencePolicy
): PotetoAutoRouteOutcome {
  const trimmedRaw = rawTranscript.trim();
  const strippedOuter = stripOuterCodeFence(rawLLMOutput).trim();
  const match = ROUTE_HEADER_REGEX.exec(strippedOuter);

  if (!match) {
    const cleaned = cleanRewriteOutput(strippedOuter);
    return finalizeOutcome(
      cleaned ? 'reframe' : 'raw',
      'unverified',
      [],
      '模型未返回 [[POTETO_ROUTE ...]] 路由头',
      cleaned || trimmedRaw,
      true
    );
  }

  const attrs = parseHeaderAttributes(match[1]);
  const bodyRaw = strippedOuter.slice(match[0].length);
  const cleanedBody = cleanRewriteOutput(bodyRaw);
  const parsedMode = attrs.mode ? parseConcreteMode(attrs.mode) : null;

  if (!parsedMode) {
    return finalizeOutcome(
      cleanedBody ? 'reframe' : 'raw',
      'unverified',
      [],
      `路由头包含未知模式：${attrs.mode ?? '空'}`,
      cleanedBody || trimmedRaw,
      true
    );
  }

  const confidence = parseConfidence(attrs.confidence);
  const candidates = parseCandidates(attrs.candidates);
  if (!candidates.includes(parsedMode)) {
    candidates.unshift(parsedMode);
  }
  const reason = attrs.reason?.trim() || '模型自动路由';

  if (!cleanedBody) {
    return finalizeOutcome(
      'raw',
      'unverified',
      candidates,
      '路由头存在但改写正文为空，已回退原文',
      trimmedRaw,
      true
    );
  }

  if (confidence === 'low') {
    if (lowConfidencePolicy === 'keepRawTranscript') {
      return finalizeOutcome('raw', 'low', candidates, reason, trimmedRaw, true);
    }
    return finalizeOutcome(parsedMode, 'low', candidates, reason, cleanedBody, true);
  }

  if (confidence === 'unverified') {
    return finalizeOutcome(parsedMode, 'unverified', candidates, '模型未提供合法置信度字段', cleanedBody, true);
  }

  return finalizeOutcome(parsedMode, confidence, candidates, reason, cleanedBody, false);
}
