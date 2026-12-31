import {
  AppConfig,
  hasValidLLMCredentials,
  isCasualMessagingApp,
  LLMProfile,
  REWRITE_MODE_META,
  RewriteMode,
} from './config';
import { correctWithFailover } from './llmClient';
import {
  parseLLMAutoRouteResponse,
  PotetoRouteConfidence,
  preRouteAuto,
} from './potetoAutoRouter';
import { ActiveWindowContext, buildPotetoPrompt } from './potetoPromptBuilder';
import { PotetoSkillSnapshot } from './potetoSkillLoader';

export interface RewritePipelineResult {
  finalText: string;
  rawText: string;
  requestedMode: RewriteMode;
  resolvedMode: RewriteMode;
  confidence: PotetoRouteConfidence | null;
  candidates: RewriteMode[];
  reason: string | null;
  historyModeBadge: string;
  hudPrefix: string | null;
  warningMessage: string | null;
  providerName: string | null;
  didFallback: boolean;
  llmElapsedMs: number | null;
  blockedEmptyOrNoise: boolean;
}

export async function runRewritePipeline(params: {
  rawText: string;
  config: AppConfig;
  forceRaw?: boolean;
  modeOverride?: RewriteMode;
  activeWindow?: ActiveWindowContext | null;
  snapshot?: PotetoSkillSnapshot;
  llmRunner?: (userMessage: string, profile: LLMProfile, systemPrompt: string) => Promise<string>;
}): Promise<RewritePipelineResult> {
  const rawText = params.rawText.trim();
  const requestedMode: RewriteMode = params.forceRaw
    ? 'raw'
    : (params.modeOverride ?? params.config.poteto.activeMode);

  if (requestedMode === 'raw') {
    return {
      finalText: rawText,
      rawText,
      requestedMode,
      resolvedMode: 'raw',
      confidence: null,
      candidates: [],
      reason: '手动纯原文模式',
      historyModeBadge: REWRITE_MODE_META.raw.shortBadge,
      hudPrefix: null,
      warningMessage: null,
      providerName: null,
      didFallback: false,
      llmElapsedMs: null,
      blockedEmptyOrNoise: false,
    };
  }

  let effectiveMode: RewriteMode = requestedMode;
  let forcedAutoBadge: string | null = null;
  let forcedHudPrefix: string | null = null;

  if (requestedMode === 'auto') {
    const pre = preRouteAuto({
      rawTranscript: rawText,
      config: params.config.poteto,
      frontmostProcessName: params.activeWindow?.processName,
      frontmostAppName: params.activeWindow?.appName,
    });
    if (pre.kind === 'emptyOrNoise') {
      return {
        finalText: '',
        rawText,
        requestedMode,
        resolvedMode: 'raw',
        confidence: 'unverified',
        candidates: [],
        reason: pre.reason,
        historyModeBadge: '自动·空内容',
        hudPrefix: null,
        warningMessage: `未识别到有效内容（${pre.reason}）`,
        providerName: null,
        didFallback: false,
        llmElapsedMs: 0,
        blockedEmptyOrNoise: true,
      };
    }
    if (pre.kind === 'directRaw') {
      return {
        finalText: pre.cleanedText,
        rawText,
        requestedMode,
        resolvedMode: 'raw',
        confidence: 'high',
        candidates: ['raw'],
        reason: pre.reason,
        historyModeBadge: '自动→原文',
        hudPrefix: '自动→原文',
        warningMessage: null,
        providerName: null,
        didFallback: false,
        llmElapsedMs: 0,
        blockedEmptyOrNoise: false,
      };
    }
    if (pre.kind === 'directProofread') {
      effectiveMode = 'proofread';
      forcedAutoBadge = '自动→日常';
      forcedHudPrefix = '自动→日常';
    }
  } else if (
    REWRITE_MODE_META[requestedMode].isPotetoMode &&
    params.config.poteto.autoSwitchForNonCodingApps &&
    isCasualMessagingApp(params.activeWindow?.processName, params.activeWindow?.appName)
  ) {
    effectiveMode = 'proofread';
    forcedAutoBadge = '日常纠错·自动';
    forcedHudPrefix = '日常纠错·自动';
  }

  const hasLLM =
    params.config.llmPipeline.enabled &&
    params.config.llmPipeline.profiles.some((p) => p.enabled && hasValidLLMCredentials(p));
  if (!hasLLM) {
    const warn = REWRITE_MODE_META[effectiveMode].isPotetoMode ? '未启用或未配置有效 AI 模型，已输出原文' : null;
    return {
      finalText: rawText,
      rawText,
      requestedMode,
      resolvedMode: 'raw',
      confidence: null,
      candidates: [],
      reason: warn,
      historyModeBadge: forcedAutoBadge ?? REWRITE_MODE_META[effectiveMode].shortBadge,
      hudPrefix: null,
      warningMessage: warn,
      providerName: null,
      didFallback: false,
      llmElapsedMs: 0,
      blockedEmptyOrNoise: false,
    };
  }

  const start = Date.now();
  const isPoteto = REWRITE_MODE_META[effectiveMode].isPotetoMode;
  let result;

  if (isPoteto) {
    const prepared = buildPotetoPrompt({
      rawTranscript: rawText,
      mode: effectiveMode,
      config: params.config.poteto,
      context: params.activeWindow,
      snapshot: params.snapshot,
    });
    result = await correctWithFailover({
      text: rawText,
      pipeline: {
        ...params.config.llmPipeline,
        systemPrompt: prepared.systemPrompt,
      },
      options: {
        bypassSpeechKernel: true,
        temperature: prepared.temperature,
        maxTokensOverride: prepared.maxTokens,
        rawUserMessage: prepared.userMessage,
      },
      runner: params.llmRunner,
    });
  } else {
    result = await correctWithFailover({
      text: rawText,
      pipeline: params.config.llmPipeline,
      options: {
        bypassSpeechKernel: false,
        temperature: 0.1,
      },
      runner: params.llmRunner,
    });
  }

  const llmElapsedMs = Date.now() - start;

  if (result.allFailed) {
    const detail = result.lastErrorMessage ? `AI 失败（${result.lastErrorMessage}），已输出原文` : 'AI 失败，已输出原文';
    return {
      finalText: rawText,
      rawText,
      requestedMode,
      resolvedMode: 'raw',
      confidence: effectiveMode === 'auto' ? 'unverified' : null,
      candidates: [],
      reason: result.lastErrorMessage,
      historyModeBadge: effectiveMode === 'auto' ? '自动·AI失败(原文)' : REWRITE_MODE_META[effectiveMode].shortBadge,
      hudPrefix: null,
      warningMessage: detail,
      providerName: null,
      didFallback: false,
      llmElapsedMs,
      blockedEmptyOrNoise: false,
    };
  }

  if (effectiveMode === 'auto') {
    const parsed = parseLLMAutoRouteResponse(
      result.text,
      rawText,
      params.config.poteto.lowConfidencePolicy
    );
    return {
      finalText: parsed.rewrittenText,
      rawText,
      requestedMode,
      resolvedMode: parsed.selectedMode,
      confidence: parsed.confidence,
      candidates: parsed.candidates,
      reason: parsed.reason,
      historyModeBadge: parsed.historyBadge,
      hudPrefix: parsed.usedLowConfidenceFallback ? null : parsed.hudSuccessPrefix,
      warningMessage: parsed.hudWarningMessage,
      providerName: result.providerName,
      didFallback: result.didFallback,
      llmElapsedMs,
      blockedEmptyOrNoise: false,
    };
  }

  return {
    finalText: result.text.trim(),
    rawText,
    requestedMode,
    resolvedMode: effectiveMode,
    confidence: null,
    candidates: [effectiveMode],
    reason: null,
    historyModeBadge: forcedAutoBadge ?? REWRITE_MODE_META[effectiveMode].shortBadge,
    hudPrefix: forcedHudPrefix,
    warningMessage: null,
    providerName: result.providerName,
    didFallback: result.didFallback,
    llmElapsedMs,
    blockedEmptyOrNoise: false,
  };
}
